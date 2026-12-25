# prosebook API reference

The full reference. For an overview, see the [README](README.md).

- [Integrations](#integrations): [Vite](#vite) · [Next.js](#nextjs) · [Bun](#bun) · [Astro](#astro) · [Options](#integration-options)
- [Runtime](#runtime): [`createCopy`](#createcopy) · [A copy](#a-copy) · [Locales](#locales) · [Locale in the URL](#locale-in-the-url) · [Types](#types) · [Errors](#errors)
- [Bindings](#bindings): [React](#react) · [Preact](#preact) · [Vue](#vue) · [Svelte](#svelte) · [Solid](#solid) ·
  [Plain JavaScript](#plain-javascript) · [On a server](#on-a-server) · [In tests](#in-tests)
- [The catalog](#the-catalog): [Fields](#fields) · [The writing guide](#the-writing-guide)
- [Messages](#messages): [ICU](#icu-messageformat) · [Named formats](#named-formats) · [Relative times](#relative-times) · [Formatters](#formatters) · [Tags](#tags) ·
  [MessageFormat 2](#messageformat-2)
- [Translations](#translations): [Stale](#stale-translations) · [With a model](#translating-with-a-model) ·
  [Translation tools](#translation-tools) · [Pseudo-locale](#pseudo-locale)
- [CLI](#cli): [Lint](#lint) · [Judge](#judge) · [Scan](#scan) · [SARIF](#sarif) · [Extract](#extract) · [Find](#find) · [Rename](#rename) · [Diff](#diff) · [GitHub action](#github-action)
- [Builds](#builds): [Pruning](#pruning) · [Splitting](#splitting)
- [Inspector](#inspector)
- [Native targets](#native-targets): [Rust, Swift, Kotlin](#rust-swift-kotlin) · [Android](#android-resources) ·
  [Apple](#apple-string-tables)
- [Config](#config)

## Integrations

Without an integration, run `prosebook generate` yourself, which writes `src/copy/`: a module per locale and an `index.ts` with
the types. In a project with no `src`, `prosebook init` sets `out` to `copy/generated` and `scan.dirs` to the root.

A dev server generates on start and on every edit. A build writes nothing, so a checkout stays as committed whatever builds it.
The build bundles the catalog as it reads then, and needs the generated modules on disk only to resolve their imports. Commit
`src/copy/`, or run `prosebook generate` before the build; one missing fails it with that fix.

What `generate` writes is checked byte for byte by `generate --check`, so a formatter or linter must leave it as written. The
modules say so to every tool that reads a comment for it: `/* eslint-disable */` (ESLint, oxlint, `bun lint`), Biome's
`biome-ignore-all`, Deno's and dprint's `ignore-file`, and `// prettier-ignore` before each statement, as oxfmt, Prettier and
`bun fmt` skip no whole JavaScript file; `WRITING.md` sits between `prettier-ignore-start` and `-end`, and native targets carry
their languages' own (`rustfmt_skip`, `swiftlint:disable all`, ktlint's `Suppress`). JSON takes no comment, so keep
`copy/catalog/catalog.schema.json` out yourself, and better still `src/copy/` too (Prettier's `.prettierignore`, oxfmt's and
`bun fmt`'s `ignorePatterns`, Biome's `files.includes`), since a rule on the file's name, such as `unicorn/filename-case` on
`en-XA.ts`, can't be turned off from inside it, and a linter reporting unused disable comments reports the module's own.

### Vite

```ts
// vite.config.ts
import { prosebook } from 'prosebook/vite';

export default defineConfig({ plugins: [react(), prosebook()] });
```

Generates on start and on every catalog edit; the page shows the new text without reloading, in the locale and state it was in.
A plugin watching the catalog's files too, as Tailwind's scanner watches every file it reads classes from, reloads
nothing for them, as prosebook takes the catalog, the lock and the writing guide first.
TanStack Start, React Router and other frameworks built on Vite take the plugin as it is.

Several apps sharing one catalog each point at its folder, so every app reads the same files:

```ts
prosebook({ root: '../../packages/copy' });
```

### Next.js

```ts
// next.config.ts
import { withProsebook } from 'prosebook/next';

export default withProsebook({/* your Next config */});
```

- Takes the config as an object or as Next's phase function; [options](#integration-options) go second.
- `next dev` generates first and again on every edit; `next build` writes nothing.
- Turbopack doesn't resolve `./en.js` to `en.ts`: set `importExtension: ''` in the prosebook config, as `prosebook init`
  does in a Next app.
- Turbopack only: Next 16 fails a Turbopack build whose config has a `webpack` key.

### webpack and Rspack

```ts
// webpack.config.ts or rspack.config.ts
import { ProsebookPlugin } from 'prosebook/webpack';

export default {
  plugins: [new ProsebookPlugin()],
  // The generated index imports `./en.js`, as TypeScript writes it, for `en.ts`.
  resolve: { extensionAlias: { '.js': ['.ts', '.js'] } },
};
```

- In `development` mode, generates before each build; watching, and so under the dev server, again on every edit, and the page
  shows the new text without reloading, in the locale and state it was in. A `production` build writes nothing.
- In `production` mode, the default, the build ships only the messages the code reads and leaves the pseudo-locale out.
- Without `extensionAlias`, set `importExtension: ''` in the prosebook config instead.
- `ProsebookPlugin` takes every [option](#integration-options). `split` splits a build for the browser; one for Node
  (`target: 'node'`) reads whole locales. The [inspector](#inspector) comes in `development` mode. Rsbuild adds the plugin under
  `tools.rspack.plugins`.

### React Native and Expo

```js
// metro.config.js
const { getDefaultConfig } = require('expo/metro-config'); // or @react-native/metro-config
const { withProsebook } = require('prosebook/metro');

module.exports = withProsebook(getDefaultConfig(__dirname));
```

```tsx
import { getLocales } from 'expo-localization';
import { Text } from 'react-native';

const copy = createCopy(catalog, { locale: getLocales().map((l) => l.languageTag) });

function Cart({ count }: { count: number }) {
  const { t } = useCopy(); // prosebook/react
  return <Text>{t('cart.items', { count })}</Text>;
}
```

- Generates as Metro reads the config, and again on every edit while the dev server runs; the app shows the new text without
  reloading, in the same locale and state. Metro reads the same config to bundle as to serve, so `metro build` and
  `expo export` generate too.
- A production bundle ships only the messages the code reads and leaves the pseudo-locale out; a read whose key it can't see
  fails it, as `prune` says, while the dev server still starts.
- Takes `config`, `root`, `prune` and `keep` ([options](#integration-options)), the Metro config as an object, a promise or a
  function, and returns a promise, which Metro waits for. Not `split`, and no [inspector](#inspector).
- prosebook is ESM: `require('prosebook/metro')` needs Node 20.19 or later.
- React Native renders text only inside `<Text>`: read with `t`, or put prosebook's `<Text>` inside React Native's. Hermes
  implements part of `Intl`: a placeholder in a format that Hermes lacks shows as
  `{name}`, and `onError` gets the reason.

### Bun

```toml
# bunfig.toml: the dev server's plugins
[serve.static]
plugins = ["prosebook/bun"]
```

```ts
// src/server.ts: the inspector's routes, in dev only
const dev = process.env.NODE_ENV !== 'production';

Bun.serve({
  routes: { ...(dev ? await (await import('prosebook/bun')).inspector() : {}), '/': index },
  development: dev && { hmr: true },
});
```

```ts
// build.ts: `bun build` reads no plugins, so a build that prunes calls Bun.build
import { prosebook } from 'prosebook/bun';

await Bun.build({
  entrypoints: ['./src/server.ts'],
  target: 'bun',
  outdir: './dist',
  external: ['prosebook/bun'], // keeps the dev-only routes out
  plugins: [prosebook()],
});
```

bunfig.toml takes a module's default export, so options go in a file of your own:

```ts
// prosebook.plugin.ts, named in bunfig.toml: plugins = ["./prosebook.plugin.ts"]
import { prosebook } from 'prosebook/bun';

export default prosebook({ split: true });
```

### Astro

```ts
// astro.config.ts
import { prosebook } from 'prosebook/astro';

export default defineConfig({ integrations: [prosebook()] });
```

```astro
---
import { rich, t } from '../copy.ts'; // export const { t, rich } = createCopy(catalog);
---

<h1>{t('home.title')}</h1>
<p>{rich('home.terms', { link: (chunks) => <a href="/terms">{chunks}</a> })}</p>
```

- The Vite plugin, with its [options](#integration-options), and the [inspector](#inspector) on every page in dev, a page with no
  script included.
- A page reads as the server renders it; a `<script>` reads in the browser. Each build ships only the messages its side reads.
- An edit reloads the page, rendered again with the new text.
- With Astro's i18n routing, a copy per page: `createCopy(catalog, { locale: Astro.currentLocale })`, then `await copy.ready`.

### Integration options

Each of `prosebook()` (Vite), `withProsebook(config, options)`, `new ProsebookPlugin()` (webpack), `prosebook()` (Bun) and
`prosebook()` (Astro) takes, and `withProsebook()` (Metro) the first four:

| Option       | Default    |                                                                                                                                 |
| ------------ | ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `config`     |            | The config, inline. When `config` is unset, `prosebook.config.*` at `root` is read.                                             |
| `root`       | the app's  | The folder the config is found in and its paths resolve from.                                                                   |
| `prune`      | `'strict'` | Ship only the messages the code reads. `'loose'` skips the [unseen read](#pruning) check, `false` ships all.                    |
| `keep`       | `[]`       | Keys a build always keeps, exactly or as `prefix.*`.                                                                            |
| `serverOnly` | `[]`       | Keys that only a server reads, exactly or as `prefix.*`, [left out of the browser's build](#pruning). Metro has no such option. |
| `split`      | `false`    | [Split](#splitting) each locale by key.                                                                                         |
| `inspect`    | `true`     | The [inspector](#inspector), in dev, with deictic, and its [shortcut](#inspector).                                              |

In dev, an edit to `prosebook.config.*` restarts Vite's and Astro's server. Next, webpack, Metro, Bun and `generate --watch`
regenerate with
the new config, but keep the paths (`catalog`, `locales`, `out`) they started with, so restart them after moving one. A module the
config file imports is read once per process.

## Runtime

### `createCopy`

```ts
import { createCopy } from 'prosebook';
import { catalog } from './copy';

const copy = createCopy(catalog, {
  locale: navigator.languages, // a locale, or the reader's, most preferred first
  tags: { b: (chunks) => `**${chunks.join('')}**` },
  onMissing: (key, locale) => key,
  onError: (error, key, locale) => report(error, { key, locale }),
  preload: (href) => preloadModule(href, { as: 'script' }),
  timeZone: 'Europe/Berlin',
  now: renderedAt, // what relative times are measured from: a server's render time, or a clock
  live: false,
});
await copy.ready;
```

| Option      |                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| `locale`    | The locale to start in, or the locales a reader prefers. Defaults to the source.                       |
| `tags`      | Tag renderers every rich read gets unless it passes its own.                                           |
| `onMissing` | What a key the catalog lacks reads as. Defaults to the key.                                            |
| `onError`   | Told of a placeholder with no value or one `Intl` refuses. Defaults to `console.error`.                |
| `preload`   | On a server, handed each file a [split](#splitting) client will load for the areas this copy reads.    |
| `timeZone`  | The IANA zone a copy shows dates in, unless a message names a zone; the environment's zone by default. |
| `now`       | The clock [relative times](#relative-times) are measured by, or the time a server rendered at.         |
| `live`      | Keeps relative times read outside any binding fresh, by changing `version` when they next change.      |

### A copy

```ts
copy.t('cart.items', { count: 3 }); // "3 items in your cart."
copy.rich('cart.terms', { link: (chunks) => h('a', chunks) }); // ['By checking out you agree to our ', <a>…</a>, '.']
copy.number(9, 'price'); // "€9.00", a named format or Intl options
copy.date(when, { weekday: 'long' });
copy.list(['a', 'b', 'c']); // "a, b, and c"; a named format too, with its max and more, or its separator
copy.list([author, draft && 'Draft'], 'facts'); // "Ann · Draft": empty items, null and false left out
copy.duration(185_400, 'compact'); // "3m 5s": milliseconds, with a named format or options
copy.relative(openedAt, 'recent'); // "2 hours ago", "yesterday": a Date, milliseconds or ISO string
repos.sort((a, b) => copy.compare(a.name, b.name, { numeric: true })); // "file9" before "file10", as the locale sorts
names.sort(copy.collator({ sensitivity: 'base' }).compare); // one collator per locale and options
copy.has(key); // narrows key to a key of the catalog
await copy.setLocale('de'); // once its messages and its fallbacks' are loaded
const stop = copy.subscribe(render); // after each locale switch, and each catalog edit in dev
copy.locale; // 'de'
copy.dir; // 'ltr', or 'rtl' in Arabic, Hebrew, Persian, Urdu...
copy.locales; // every locale of the catalog
copy.source; // 'en'
copy.timeZone; // 'Europe/Berlin', or undefined for the environment's
copy.version; // counts changes to what messages read as
copy.now(); // the copy's clock, in milliseconds
copy.nextChange(); // when the last read's relative time next reads differently, or undefined
copy.at(time, render); // runs render once the copy's clock reaches time; returns what cancels it
```

Methods don't use `this`: `const { t, rich } = copy` works.

Formatting from code is cheap enough for a value that changes every frame. Each formatter is made once per locale and
options, so `copy.number(fps, 'rate')` costs what `Intl.NumberFormat`'s `format` does, under a microsecond (about 0.4 µs in Bun
on a laptop, against 16 ms a frame). A named format, or options kept in a constant, is found by the object itself; options
written inline at the call, `{ maximumFractionDigits: 1 }`, are serialized each call to find it, about 0.2 µs more.

### Locales

```ts
import { acceptedLocales, chainOf, dirOf, negotiate, preferredLocales } from 'prosebook';

preferredLocales(); // the browser's languages
acceptedLocales('de;q=0.1, en;q=0.9'); // ['en', 'de'], by weight
negotiate(['de-AT', 'en'], catalog.locales, 'en'); // the best the catalog has, else the fallback
chainOf('pt-BR', catalog.locales, 'en'); // ['pt-BR', 'pt', 'en']: the fallback chain
dirOf('ar-EG'); // 'rtl': the direction its script runs in, for <html dir>
```

A key a locale leaves out falls back, key by key, through its parents to the source, and is formatted in its own locale.

`dirOf` reads the script a tag names, or its language's usual one (`pa-PK` is Arabic script). Set `<html lang={copy.locale}
dir={copy.dir}>`, and write layout with logical properties (`margin-inline-start`), which follow it.

### Locale in the URL

`localeRoutes` reads and writes a locale kept in the URL's path, `/de/cart` beside `/cart`, for any router:

```ts
import { acceptedLocales, localeRoutes } from 'prosebook';

const routes = localeRoutes({ locales: catalog.locales, source: 'en' });

routes.split('/de/cart'); // { locale: 'de', path: '/cart' }: what the router matches
routes.path('/de/cart?page=2', 'pt-BR'); // '/pt-BR/cart?page=2': the same page, for a language switch
routes.alternates('https://shop.example/cart'); // each locale's URL and x-default, for <link rel="alternate" hreflang>
routes.redirect('/cart', acceptedLocales(header)); // '/de/cart' for a German reader, else undefined
```

A middleware redirects where `redirect` returns a URL, and otherwise renders the path `split` returns, in the locale `split` found:

```ts
const picked = cookies.get('locale'); // what the reader chose in the language switch, first
const to = routes.redirect(request.url, picked ? [picked, ...asked] : asked);
if (to !== undefined) return Response.redirect(to, 307);
const { locale, path } = routes.split(request.url);
```

- **`prefix`** is `as-needed` unless set: the source's pages have no prefix, and `/en/cart` redirects to `/cart`. With
  `always` the source has one too, and a URL with no prefix redirects to the locale asked for.
- **`redirect`** sends a URL with no prefix to the best locale the reader asks for, so put the reader's own choice first, as
  above. A reader who picked English on a German browser stays on `/cart`. A URL with a prefix is served in that locale,
  whatever the browser asks for.
- **`base`** is the path the app is served under, `/docs`, kept before the locale.
- A path, a whole URL or a `URL` comes back as a string of the same kind, query and hash kept. `hreflang` needs whole URLs.
- Call `redirect` for pages only, not for assets or API routes.

### Types

```ts
import type { MessageKey, Translate } from 'prosebook';

const STATUS: Record<Status, MessageKey> = { started: 'run.started', done: 'run.done' };
const summary = (t: Translate, run: Run) => t(STATUS[run.status]);
```

`MessageKey` is any key of the catalog; `Translate` is a copy's `t`. A map of labels holds keys rather than text, so each is read in
the locale of the moment it renders. A [pruned build](#pruning) sees reads through a module's `const` map of keys.

Code that names a key ahead of the read, as an error class or an API contract does, marks it with `key`:

```ts
import { key, type Key } from 'prosebook';

export class NotFound extends AppError {
  readonly key: Key<'api-errors'> = key('api-errors.connectors.not-found');
}

if (copy.has(error.key)) toast(copy.t(error.key));
```

`key` returns the key as given, typed as that key; `Key<'api-errors'>` is any key of that area. A read of a `const` holding a
marked key is seen. A key that travels as data, such as an error from the server, is read under `copy.has`: a build that dropped its
message makes `has` false, so the read never shows a raw key.

Tags the provider renders by default needn't be passed at each call. List those tags in the types:

```ts
declare module 'prosebook' {
  interface Register {
    tags: 'link' | 'b';
  }
}
```

### Errors

A message never throws. A placeholder with no value, or one `Intl` refuses (an invalid date, `currency: 'euro'`), shows as `{name}`
(`{$name}` in MF2), the rest renders, and the problem goes to `onError`.

Generated code names the runtime it was written for. A catalog generated by a prosebook whose output the installed runtime
can't read, newer or much older, throws as it loads and says which to update, rather than garbling messages one by one.

## Bindings

Every binding's reader has `t`, `rich`, `setLocale` and the rest of [a copy](#a-copy), and a `<Text>` component. A message
saying a [relative time](#relative-times) stays current, as a `<Text>` or as a string from `t`: when it next reads
differently, what read it renders again, and nothing else does. React and Preact render again the component whose
`useCopy()` read it; Vue, Svelte and Solid run again only the template, effect or `computed` that read it.

### React

```tsx
import { CopyProvider, Text, useCopy, useLocale } from 'prosebook/react';

<CopyProvider copy={copy} tags={{ link: (chunks) => <a href="/terms">{chunks}</a> }}>
  <App />
</CopyProvider>;

function Cart({ count }: { count: number }) {
  const { t, rich } = useCopy(); // re-renders when the locale changes
  const locale = useLocale();
  return (
    <>
      <h2>{t('cart.title')}</h2>
      <Text id="cart.items" values={{ count }} />
      <p>{rich('cart.terms')}</p>
    </>
  );
}
```

- What `useCopy()` returns keeps its identity until the locale changes (or, in dev, the catalog), so `t` can be an effect's
  dependency.
- Give `tags` as a module constant or a `useMemo`: a new object on each render makes a new reader.
- It runs on React 18 and 19. `prosebook/react/server` needs React 19, as server components do.

### Preact

```tsx
import { CopyProvider, Text, useCopy, useLocale } from 'prosebook/preact';
```

Used as in React. Written on `preact/hooks`, so it needs no `preact/compat`.

### Vue

```ts
// main.ts
import { copyPlugin } from 'prosebook/vue';

createApp(App)
  .use(copyPlugin(copy, { tags: { link: (chunks) => h('a', { href: '/terms' }, chunks) } }))
  .mount('#app');
```

```vue
<script setup lang="ts">
import { Text, useCopy } from 'prosebook/vue';

const copy = useCopy();
</script>

<template>
  <h2>{{ copy.t('cart.title') }}</h2>
  <Text id="cart.items" :values="{ count }" />
  <Text id="cart.terms">
    <template #link="{ chunks }"
      ><RouterLink to="/terms"><component :is="chunks" /></RouterLink
    ></template>
  </Text>
</template>
```

- `provideCopy(copy)` in `setup` gives a subtree its own copy; `useLocale()` is a `ComputedRef`.
- Reads go through a ref, so templates and `computed`s that read a message run again on a locale switch.
- `rich` returns a `VNode`. Each tag becomes a slot of `<Text>` with the same name, given what the tag wraps as `chunks`.
- Templates are typed with `vue-tsc`, on TypeScript 6 until TypeScript 7 ships its API.

### Svelte

```svelte
<!-- App.svelte -->
<script lang="ts">
  import { setCopy, Text, type RichPart } from 'prosebook/svelte';

  let { copy } = $props();
  setCopy(copy, { tags: { link } });
</script>

{#snippet link(chunks: RichPart[])}<a href="/terms"><Text {chunks} /></a>{/snippet}
```

```svelte
<!-- Cart.svelte -->
<script lang="ts">
  import { getCopy, Text } from 'prosebook/svelte';

  const copy = getCopy();
</script>

<h2>{copy.t('cart.title')}</h2>
<Text id="cart.items" values={{ count }} />
<Text id="cart.terms" />
```

- Reads are reactive: markup, `$derived` and effects that read a message run again on a locale switch.
- Tags render through snippets, given to `<Text>` by name or to `setCopy` for every message.
- `Text` ships as a `.svelte` file, so an app needs Svelte 5 and the Svelte Vite plugin (or SvelteKit). `svelte-check` runs
  on TypeScript 6 for now.

### Solid

```tsx
import { CopyProvider, Text, useCopy } from 'prosebook/solid';

render(
  () => (
    <CopyProvider copy={copy} tags={{ link: (chunks) => <a href="/terms">{chunks}</a> }}>
      <Cart />
    </CopyProvider>
  ),
  root,
);

function Cart() {
  const copy = useCopy();
  const [count] = createSignal(2);
  return <Text id="cart.items" values={{ count: count() }} />;
}
```

Each read tracks a signal, so what reads a message updates in place and components never run again. `useLocale()` is an
accessor.

### Plain JavaScript

```js
import { createCopy } from 'prosebook';
import { catalog } from './copy/index.js';

const copy = createCopy(catalog, { locale: navigator.languages });
await copy.ready;
document.title = copy.t('app.title');
copy.subscribe(() => render());
```

Set `language: 'js'` to generate `.js` modules with a `.d.ts`, or `importExtension: '.ts'` to run the generated TypeScript in
Node as it is.

### On a server

One copy per request, in the locale it asks for:

```ts
import { acceptedLocales, createCopy } from 'prosebook';

const copy = createCopy(catalog, { locale: acceptedLocales(request.headers.get('accept-language')) });
await copy.ready;
```

**React Server Components** can't read context. `createServerCopy` gives each request one copy every server component shares,
through React 19's `cache`:

```ts
// server-copy.ts
import { cookies, headers } from 'next/headers';
import { acceptedLocales } from 'prosebook';
import { createServerCopy } from 'prosebook/react/server';

export const serverCopy = createServerCopy(catalog, async () => {
  const picked = (await cookies()).get('locale')?.value;
  const asked = acceptedLocales((await headers()).get('accept-language'));
  return picked === undefined ? asked : [picked, ...asked];
});
```

```tsx
export default async function Page() {
  const { t, rich, locale } = await serverCopy();
  return (
    <main lang={locale}>
      <h1>{t('app.title')}</h1>
      <p>{rich('app.terms', { link: (chunks) => <a href="/terms">{chunks}</a> })}</p>
    </main>
  );
}
```

`rich` on a server copy returns one node with each element keyed, as `rich` from `useCopy()` does.

**Hydration.** A server-rendered page must hydrate in the same locale, so the browser's copy waits too. Create the copy above
a `<Suspense>` and wait for it below, since a component that suspends before it mounts loses its state:

```tsx
function Providers({ locale, children }: { locale: Locale; children: ReactNode }) {
  const [copy] = useState(() => createCopy(catalog, { locale }));
  return (
    <Suspense>
      <Ready copy={copy}>{children}</Ready>
    </Suspense>
  );
}

function Ready({ copy, children }: { copy: Copy; children: ReactNode }) {
  use(copy.ready);
  return <CopyProvider copy={copy}>{children}</CopyProvider>;
}
```

**Time zones.** A date shows in the environment's zone, and a server's zone is rarely the reader's: `{when, date}` at 23:30 UTC is
tomorrow in Tokyo, and the page hydrates as another day. Give both copies the same `timeZone`: the reader's, kept in a cookie
the browser sets from `Intl.DateTimeFormat().resolvedOptions().timeZone`, or `'UTC'`. `createServerCopy` also takes a function
that returns the options, and calls the function per request:

```ts
export const serverCopy = createServerCopy(catalog, locale, async () => ({
  timeZone: (await cookies()).get('tz')?.value ?? 'UTC',
}));
```

A zone `Intl` refuses shows each date as its placeholder, `{when}`, and `onError` says why.

### In tests

A test finds the page's text through the catalog, by key, so a copy edit doesn't break it. `prosebook/test` reads the
catalog's YAML as it is now, with no generated modules and no setup:

```ts
import { copy } from 'prosebook/test';

test('checks out', async ({ page }) => {
  await page.getByRole('button', { name: copy.t('cart.checkout') }).click();
  await expect(page.getByText(copy.match('cart.items'))).toBeVisible();
  await expect(page.getByText(copy.match('cart.items', { count: 2 }))).toBeVisible();
});
```

- `copy.t` gives plain text, a tag's words without the tag, as `getByText` and an accessible name read them. It throws on a
  key the catalog lacks, and on a placeholder given no value.
- `copy.match` gives a regular expression matching every text the message can come to, for a test that doesn't know every value.
  A placeholder given is written as the app writes it (`{ sum: 9.5 }` as `€9.50`), any other matches any text, and a plural or
  select not given matches any of its arms. Whitespace matches any run of it, so the no-break spaces `Intl` writes match too.
  It matches the whole text; `copy.match('cart.items', {}, { partial: true })` matches inside it, `partial: 'start'` a text
  opening with it and `partial: 'end'` one closing with it. Playwright, Vitest, Cypress and Testing Library all take a regular
  expression where they take text.
- `copy.match('cart.checkout', {}, { distance: 1 })` also matches text a character off, `Checkout` or `Check-out`: up to
  that many characters of the message's own words inserted, deleted or replaced, in all. It's for a page built from a catalog
  a little older or newer than the test's, such as a deployed one. Values given and placeholders aren't counted. The
  expression grows with the distance and the message's length, and past a few characters it throws, saying to give a smaller one.
- `copy.in('de')` reads another locale, falling back as the app does.
- `copy.number`, `copy.date`, `copy.list`, `copy.duration` and `copy.relative` write a value as the app's copy does, with
  options or a named format, so a test checking a date shown outside a message needn't repeat the app's `Intl` options.
- `copy` is the project whose config is nearest from the working directory up. `loadCopy({ root, locale, timeZone, now })`
  loads another, or with options such as the app's `timeZone` and a fixed clock, `now: () => Date.UTC(2026, 10, 9)`, which reads a
  relative time the same on every run.
- The keys are typed where the tests' tsconfig includes the generated index, so a test naming a removed key fails `tsc`.
- The Vite example's `e2e/` is a Playwright suite written this way.

`prosebook scan` finds tests that say the copy's words instead (`test-text`, a warning), and `prosebook scan --fix`
rewrites each to read the catalog:

```
warn  e2e/cart.spec.ts:4:42 test says "Check out", the text of cart.checkout: read copy.t('cart.checkout') from prosebook/test, which follows the catalog (prosebook scan --fix writes it)
warn  e2e/cart.spec.ts:5:31 test says "3 items", the text of cart.items: read copy.match('cart.items') from prosebook/test, which follows the catalog (prosebook scan --fix writes it)
```

- It reads every source file under `scan.tests` (`e2e`, `tests`, `test`, `cypress` and `playwright` by default, those
  there are) and the test files under `scan.dirs` (`*.test.ts`, `*.spec.tsx`). `scan.ignore['test-text']` leaves a folder
  out, and `prosebook-ignore` a line.
- Only what a test expects of the page is read: a matcher's argument, `expect(…).toHaveText('…')`, and a locator's text,
  `getByText`, `getByRole`'s name, `getByLabel`, `filter({ hasText })` or Cypress's `contains`. What a test puts in, typed
  with `fill`, seeded, sent or scripted, isn't, and nor is a literal the same file also puts in, as a test finding its own
  data again says no copy.
- A literal is text the catalog returns. The whole of it matches the message, each arm of a plural or select apart. A
  number the message shows matches only text with no letters, so `'12 items'` is `{count, plural, …}` but `'the items'`
  isn't. A placeholder taking words counts only where the message has four words of its own around it:
  `"localhost isn't a public address."` is `{host} isn't a public address.`, but `'On it.'` isn't `On {branch}`. A single
  word, `'Canvas'` or `'Default'`, isn't read, being more often test data equal to a label than copy repeated; a literal
  that reads as code, `'npm run dev'`, is only a message that says that alone. A test's title, an
  import, an object's key and what a read of the copy is given (`copy.t('cart.checkout', { source: 'GitHub' })`) aren't
  read.
- A literal two messages say is reported with both, and not rewritten. A file with a `copy` of its own gets `copy.t` for a
  message with no placeholders, and is told to read `prosebook/test` for the rest.
- `prosebook check` also warns of these literals, `scan --strict` fails on them, and [`prosebook diff`](#diff) lists the
  tests that still hold the text a change rewrote.

## The catalog

One file per area, `copy/catalog/<area>.yaml`. A key's first segment names its file: `cart.items` lives in `cart.yaml`.

```yaml
# yaml-language-server: $schema=./catalog.schema.json
cart.checkout:
  kind: action
  surface: action
  context: The button that starts paying for the cart.
  en: Check out

cart.title: Cart # the shorthand, with `require: []`
```

`generate` writes `catalog.schema.json` beside the catalog and starts each file with the line naming the schema, so an editor
completes and explains every field. `generate --check` fails on a file without that line. A file that names another schema
keeps the line as written.

### Fields

| Field      |                                                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `en`       | The message. The field is named after `source` in the config.                                                                                  |
| `context`  | One sentence telling a translator where the string appears, or a list of them where the string appears in several places. Required by default. |
| `args`     | What each placeholder holds, and what each tag wraps. Required for every placeholder when `context` is.                                        |
| `kind`     | `name`, `action`, `description` or `state`. The lint holds each to its budget.                                                                 |
| `surface`  | Where it sits: `label`, `heading`, `tooltip`, `error`, `empty`, `hint`, …                                                                      |
| `closed`   | Selects that take only the arms they name: `closed: [mode]` types `mode` as `'dark' \| 'light'`.                                               |
| `min`      | The least a plural's count can be: with `min: { sites: 2 }`, English needs no `one`, and Russian still does.                                   |
| `fragment` | `true` where it completes something beside it, so sentence rules don't apply.                                                                  |
| `allow`    | Lint rules the entry is exempt from, each with the reason.                                                                                     |
| `comment`  | A change asked of whoever edits the entry next. A warning until made and deleted.                                                              |
| `remove`   | `true` marks the entry for removal, with the entry's translations and the code reading the entry. A warning until the entry is gone.           |

Kinds and surfaces are configurable. A key can name an entry and prefix others: `alerts.mute` and `alerts.mute.hint`.

### The writing guide

`generate` writes `copy/catalog/WRITING.md`: where an entry goes, what each kind and surface is for, the named formats, and the
rules with no check. Point your agent at it:

```markdown
<!-- AGENTS.md -->

Before writing or changing UI copy, read copy/catalog/WRITING.md.
```

Claude Code reads the guide with `@copy/catalog/WRITING.md` in CLAUDE.md. Set `guide` to write the guide to another path, or
`guide: false` for no guide. The guide lists a checked rule only when the rule sets `guide: true`.

Each format's samples are written as the runtime's `Intl` writes them, which differs between Bun and Node and between ICU
versions. A guide whose samples differ only that way, its formats unchanged, is kept as it is, so neither runtime rewrites the
other's and `generate --check` passes on both.

#### Voice guidelines

The guide also lists nine guidelines against the habits an agent shows when writing copy from the code:

| Rule                       | Guideline                                                                                                      |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `voice/field-names`        | The label over a value should name the field as a noun: `Reporter` instead of `Reported by`                    |
| `voice/own-words`          | Use the product's own words. A schedule runs instead of coming                                                 |
| `voice/no-instructions`    | The text on a control should say what the control does: `Replay` instead of `Click this if you want to replay` |
| `voice/placeholder-values` | A message should read correctly with every value: `{team}'s usage` can turn into `Sales's usage`               |
| `voice/familiar-context`   | Use `it` only for a thing the message names, and avoid `its`: `The workflow's name` instead of `Its name`      |
| `voice/phrases`            | A status, a detail, a toast or a label should be a phrase: `Saved` instead of `Your changes have been saved.`  |
| `voice/state-consequence`  | Write a condition as a clause: `When worktrees are enabled, a session…` instead of `Enabled, a session…`       |
| `voice/performing`         | Don't write like an ad. Write the plain fact instead of a slogan or a claim the reader can't check             |
| `voice/development-status` | Don't mention the work behind the product: `Windows isn't supported` instead of "not tested on Windows yet"    |

A judge's `voice/performing` finding is an error, so `check` fails on it. The guide tells an agent to rewrite the line, and
leaves `approve` to a person.

They're guidelines, not checks. Each is about meaning, which a word list would flag in sound copy as often as it caught, but a
model can judge, with [`prosebook judge`](#judge). A switch's state is one example `voice/own-words` gives: `Enabled` or
`Disabled`, never a phrase for what the switch does, such as `Starts work`.

Eight habits are found reliably by a pattern, so the `voice` plugin checks them too, as warnings under `recommended` and errors
under `strict`. `voice/pointing` stays a warning, as an `its` right after the name reads well:

| Rule                     | Finds                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| `voice/pointing`         | `its`, `their`, and `there` for a place: `The agent has no files there`                          |
| `voice/of-its-own`       | `of its own`, `of their own`, `of {name}'s own`: `a folder of its own` is `a separate folder`    |
| `voice/semicolons`       | Two facts joined with a semicolon, which make two sentences                                      |
| `voice/colon-clause`     | A lowercase clause after a colon in a `description`, a `state` or the docs, a cause excepted     |
| `voice/figurative-verbs` | `comes`, `says` and `asks for`: a schedule `runs`, a setting `sets`, a tool `requests`           |
| `voice/fronted-modifier` | A sentence opening with a modifier and a comma: `Enabled, a session…`, `Opened from the Finder,` |
| `voice/tagline`          | A noun and a participle after a comma: `Slop, named`, `Every word in your app, written well.`    |
| `voice/unfinished-work`  | Words such as `not tested yet`, `not yet implemented`, `untested` and `TODO: …`                  |

`There is` and `is there` point at no place, and pass, as do words in double quotes, which a message mentions rather than
uses. `Region: {region}`, a list after a colon (two items or more of three words at most, or five or more of six), and
`Build failed: npm
run build exited with code 1.` on the `error` surface pass `voice/colon-clause`, and so does a colon after an announcement,
`two bundlers: Vite for apps, and Bun for servers`, or, in the docs, after a label of three words or fewer, `Default: the
root`. Read and write are left to `voice/own-words`,
since a tool named `Read` or a `Cache read` is the product's own word.

`voice/fronted-modifier` finds the modifier whether the modifier describes the subject after the comma or a thing the
sentence leaves out, as both read compressed. `When worktrees are enabled, a session…` and `On a server,` open with a
conjunction or a preposition, and pass, as do `Named values, with…`, an adjective on a noun, and `Added {name},`, a verb
and the verb's object.

`voice/tagline` reads each sentence: a heading, a title or a caption says the phrase whole, as `Guidelines against slop`. Two
states, `Saved, synced`, and a clause after the comma, `Saved, but not published`, pass, and so does any entry on the
`status`, `aria`, `label` or `choice` surface, where `Wi-Fi, connected` or `Email, required` reads right.

`voice/unfinished-work` passes the `status` surface, where `Not tested yet` is the state of the reader's own connection, and
leaves `verified` and `supported` to `voice/development-status`, as `Email not verified yet` reads right. The docs are held to
the rule too.

Each entry's `context` is held to `voice/pointing`, `voice/of-its-own`, `voice/semicolons`, `voice/figurative-verbs` and
`voice/unfinished-work` too, since the next writer copies the words of a context into the copy:

```text
warn  copy/catalog/cart.yaml:72:1 cart.saved: [voice/pointing] in the context, "its" points at a thing in place of naming the thing: …
```

A rule of your own reads the context with `context: true`. An `allow` exempts the message and the context alike.

The `voice` plugin is written in English, so the plugin is on only where the source is. Turn the plugin off, or one rule, or the
plugin in an area:

```ts
lint: {
  rules: { 'voice/*': 'off', 'voice/own-words': 'warn' }, // <plugin>/* sets every rule of a plugin, a rule's own name wins
  areas: { marketing: { 'voice/*': 'off' } },
},
```

#### Tone

A preset gives the copy a tone, said in the guide with an example per kind of string, in `prosebook todo --prompt` with the
form of `you` translations take, and to the judge, beside the rules that go with it:

```ts
export default defineConfig({
  extends: 'friendly',
  tone: {
    notes: 'We sell to bakeries: warm, no puns.', // said after the preset's tone
    formality: { '*': 'informal', fr: 'formal' }, // over the preset's, by locale and language; or one for all: 'formal'
    areas: { legal: 'plain' }, // an area's own preset: its tone said for it, its rules held there alone
  },
});
```

| Preset         | Audience                          | Rules                                                                                                                        |
| -------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `plain`        | government, health, banking       | `formal`'s, `plain/words` (`commence` is `start`), and `plain/idioms`, a guideline                                           |
| `professional` | tools people use at work          | `formal`'s                                                                                                                   |
| `friendly`     | apps people choose to use         | `contractions` on                                                                                                            |
| `technical`    | developers and operators          | none                                                                                                                         |
| `playful`      | games, hobbies, lifestyle         | `contractions` on, `voice/performing` off, and `playful/serious-moments`, a guideline keeping errors and confirmations plain |
| `formal`       | the formal form of `you`, no more | `contractions` off, `formal/expanded` (`can't` is `cannot`) and `formal/exclamation` on                                      |

A preset's severities sit over `lint.extends` and under `lint.rules`: `off` turns a rule off, and `warn` or `error` turns it
on at least that high, so `friendly` under `strict` keeps `contractions` an error. A team's preset can extend prosebook's
presets. Each `tone` field the team sets replaces the field of the preset extended, and the team's rules and words are added:

```ts
import { definePreset } from 'prosebook/config';

export const house = definePreset({
  name: 'house',
  extends: ['professional'],
  tone: { doc: 'Calm and exact, for the people who run a kitchen.' },
  lint: { rules: { 'formal/exclamation': 'error' }, banned: [{ words: ['synergy'], why: 'is jargon' }], plugins: [] },
});
// prosebook.config.ts: extends: [house]
```

An area's preset may not add words (`banned`, `spelling`, `concepts`, `properNouns`), which hold for the whole catalog.

`formality` is said in each language's own words: `du, dich, dir, dein, not Sie, Ihnen, Ihr` to a German translator, the
polite forms (`です`, `ます`) to a Japanese one, nothing where a language has one form of `you` (English, Swedish, Danish,
Norwegian). The `formality` rule finds the other form's pronouns in German, French, Spanish, Italian, Dutch, Polish, Czech,
Russian, Ukrainian, Turkish and Chinese, in the source and every translation; a capitalized one (`Sie`, `Ihr`) only past a
sentence's start, where it may mean "they". Without `tone.formality`, it holds a locale to the form most of its entries take.

## Messages

### ICU MessageFormat

```yaml
en: 'Hello, {name}.' # name: string
en: '{n, plural, =0 {No files} one {# file} other {# files}}' # n: number
en: '{rank, selectordinal, one {#st} two {#nd} few {#rd} other {#th}}'
en: '{mode, select, dark {Dark} other {Light}}' # mode: 'dark' | (string & {})
en: '{mode, select, dark {Dark} light {Light} other {Light}}' # with closed: [mode], mode: 'dark' | 'light'
en: '{on, select, true {On} other {Off}}' # on: boolean
en: 'Assigned to {name}{role, select, null {} other {, as {role}}}' # role?: string | null
en: '{size, number, ::.0 unit/megabyte}' # 1.4 MB
en: '{total, number, ::currency/EUR}' # €9.00
en: '{views, number, ::compact-short}' # 1.4K
en: '{line, number, ::group-off}' # 1234 in every locale: a number that names, not counts
en: '{when, date, medium} at {when, time, short}' # Oct 28, 2026 at 2:05 PM
en: '{when, date, ::yMMMdjmm}' # j: the locale's hour cycle
en: 'With {names, list}' # names: readonly string[]; "With Ann, Bob, and Cy", "Mit Ann, Bob und Cy"
en: '{names, list, disjunction}' # "Ann, Bob, or Cy"; conjunction, disjunction, unit and long, short, narrow
en: 'Took {took, duration}' # took: number of milliseconds; "Took 3 min, 5 sec"
en: '{took, duration, narrow}' # "3m 5s", "850ms"; long, short, narrow, digital ("0:03:05")
en: 'Opened {at, relative}' # at: Date | number | string; "Opened 3 days ago", "Opened yesterday", "Opened now"
en: 'Due {at, relative, short}' # "Due in 2 hr."; long, short, narrow
en: 'By checking out you agree to our <link>terms</link>.' # a tag
```

- A bare `{n}` is a `string`. `{n, number}` is a number, shown as `1,234` in English and `1.234` in German.
- A placeholder holds a value, never a translated fragment. A word that changes with the sentence belongs in an arm.
- An argument used twice must agree. A select's argument can be printed too, and two selects take both's arms. A number and a
  select on one argument fail.
- A skeleton the formatter would drop (`::compact-shortt`) fails the build.
- A select arm's name is letters, digits and `_`. Map a value like `application/pdf` to one in code.
- `list` and `duration` are prosebook's, beyond ICU: `{names, list}` joins with `Intl.ListFormat`, `{took, duration}` writes
  milliseconds with `Intl.DurationFormat`, from the largest unit it reaches, two units at most, the last rounded. In MF2,
  `{$names :list type=disjunction}` and `{$took :duration style=narrow}`. Where a browser lacks `Intl.DurationFormat`, the
  placeholder's fallback shows and `onError` gets the reason. Native targets support neither, so pass the text formatted in
  code.
- `relative` is prosebook's too: `{at, relative}` shows a point in time relative to now, as `3 days ago` or `in 2 hours`
  ([relative times](#relative-times)). In MF2, `{$at :relative style=short}`.

### Named formats

```ts
// prosebook.config.ts
formats: {
  number: {
    price: { style: 'currency', currency: 'EUR' },
    views: { notation: 'compact', maximumSignificantDigits: 3 },
    dollars: { style: 'currency', currency: 'USD', steps: [{ from: 10, maximumFractionDigits: 0 }] }, // $9.99, $13
    // 512B, 1.5 kB, 12 kB, 1 MB (999,999 bytes): tenths below 10, in the largest unit it has a whole one of
    bytes: {
      maximumFractionDigits: 1,
      steps: [{ from: 10, maximumFractionDigits: 0 }],
      ladder: { units: [{ unit: 'byte', unitDisplay: 'narrow' }, 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] },
    },
    took: { maximumFractionDigits: 1, ladder: { units: ['millisecond', 'second', { unit: 'minute', per: 60 }] } }, // 850 ms, 1.5 min
  },
  date: {
    receipt: { dateStyle: 'medium', timeStyle: 'short' },
  },
  list: {
    tools: { type: 'unit', max: 3, more: { entry: 'common.more' } }, // "grep, sed, awk, 2 more"
    facts: { separator: ' · ' }, // "Ann · Draft · 2 new commits"
  },
  duration: {
    compact: { style: 'narrow', smallest: 'seconds' }, // "3m 5s"; largest, smallest, units (2)
    tenths: { style: 'narrow', fractionalDigits: 1 }, // "4.2s", "12s", "3m 5s"
  },
  relative: {
    recent: { now: { entry: 'time.now' }, date: { after: 7 * 86_400_000, format: 'receipt' } }, // "just now", "5 minutes ago", "Oct 28, 2026"
  },
  locales: {
    de: { date: { receipt: { dateStyle: 'long', timeStyle: 'short' } } },
    ja: { list: { facts: { separator: '・' } } }, // "重大・トリガー済み"
  },
},
```

```yaml
en: 'Total: {total, number, price}' # €9.00
en: 'Ordered {when, date, receipt}'
en: 'Total: {$total :number format=price}' # MF2; :date, :time and :datetime take format= too
en: 'Used {tools, list, tools}' # {$tools :list format=tools}
en: 'Took {took, duration, compact}' # {$took :duration format=compact}
en: 'Opened {at, relative, recent}' # {$at :relative format=recent}
```

```yaml
common.more:
  context: Counts the items a list leaves out.
  en: '{count, plural, other {# more}}'
```

```ts
copy.number(total, 'price');
copy.date(when, 'receipt');
copy.list(tools, 'tools');
copy.duration(took, 'compact');
copy.relative(at, 'recent');
```

- One change in the config changes every message and call, in every locale.
- Names are typed: a misspelled one fails to compile in code and fails `generate` in a message.
- A name can't be a built-in style (`short`, `medium`, `long`, `full`, `integer`, `percent`, `currency`), and options are checked
  as the config loads.
- In MF2, `format=` stands alone, and a variant is another name.
- What a format says itself, a list's `more` and `separator` and a relative time's `now`, is text or an entry. Text is a
  message in the catalog's syntax, `' · '` or `'{count, plural, other {# more}}'`, set per locale under `locales`. `{ entry:
  'common.more' }` names the entry that says it, translated as any entry is, and kept in every build. Either may hold a tag,
  `'<dot> · </dot>'`: a rich read and `<Text>` render it as the message's own tags, through the renderers the read is given,
  and `t` reads its text. A message is compiled with what is said in the locale it is read in.
- A list format's `separator` joins the items with it alone, in place of the locale's commas and "and": a line of facts,
  `{facts, list, facts}` given `[author, draft && 'Draft', commits]`. `type` and `style`, which pick the locale's words, don't
  go with it. `copy.list(items, { separator: ' · ' })` takes it in code too, as plain text.
- Every list leaves out an empty item, `''`, `null`, `undefined` or `false`, so an optional one needs no filtering in code.
- A list format's `max` is how many items to show. `more` is the text for the rest, shown as the last item in each locale's
  words, with their number as `{count}`. `max` and `more` go together, and only in a named format.
- A number format's `steps` show a number otherwise from a size up, either side of 0. Each is options over the format's
  own from its `from`, listed from the smallest size up. The size is the number as shown, so 9.996, "$10.00" in cents, is in
  the step from 10, "$10". A message can't `.match` on a format with steps, and native targets refuse it.
- A number format's `ladder` shows a number in the largest of its units it has one whole of, as `style: 'unit'` would,
  for file sizes, rates (`'bit-per-second'`, `'megabit-per-second'`), or any series of the units `Intl.NumberFormat` names. Each
  unit is `per` of the one before, 1000 unless said: `{ per: 1024, units: [...] }` counts bytes in binary, and a unit's own
  `per` sets its own, 60 minutes to the hour. A unit given as options has its own beside the format's, `unitDisplay` above all
  ("512B" beside "1.5 kB"). `steps` read the number in its unit, so "tenths below 10" is one step. The unit is checked after
  rounding: `999,999` bytes rounds to `1,000 kB`, so it shows "1 MB". The format names no `style` or `unit` of its own. A message
  can't `.match` on it, and native targets refuse it. What climbs the ladder ships only in an app whose config has one.
- A duration format's `largest` and `smallest` units bound what it counts in (`hours` writes a day as 24 hours), and `units` how
  many it shows from the largest it reaches. `fractionalDigits` (1 to 3) shows the milliseconds as the seconds' fraction, "4.2s"
  where milliseconds would show "4s 200ms", rounded to its last digit and without trailing zeros ("12s"). The fraction is one of
  the `units`, so with 2, "3m 5s" shows none; `units: 3` shows "3m 5.2s". Digital keeps every digit, "0:03:05.40".
- A relative format's options are under [relative times](#relative-times).
- The `named-format` lint warns of a message that spells out a named format's options.

### Relative times

`{at, relative}` shows a point in time, a `Date`, milliseconds or an ISO 8601 string, as how long ago or ahead of now it is,
worked out as the message is read. The translator sees a time, not finished text, and code says the same with `copy.relative`:

```yaml
pr.opened:
  context: When the pull request was opened, on its card.
  en: 'Opened {at, relative, recent}'
time.now:
  context: A time under a minute from now, in place of "0 minutes ago".
  en: '{tense, select, future {in a moment} other {just now}}'
```

```ts
formats: {
  date: { day: { dateStyle: 'medium' } },
  relative: {
    recent: {
      now: { entry: 'time.now' }, // what a time under the smallest unit reads as, or text: now: 'just now'; Intl's "now" unless said
      date: { after: 7 * 86_400_000, format: 'day' }, // a date past a week, either way
      // largest: 'year', smallest: 'minute', skip: ['quarter'], rounding: 'nearest',
      // numeric: 'auto', style: 'long' are the defaults
    },
  },
},
```

```tsx
<Text id="pr.opened" values={{ at: pr.createdAt }} /> // "Opened just now", "Opened 5 minutes ago", "Opened yesterday"
```

- A time is counted in the largest unit it has a whole one of, from `largest` down to `smallest`, `skip` left out (quarters
  unless said). The units' lengths are fixed: a day is 24 hours, a week 7 days, a month 30 days, a quarter 90 days, a year 365
  days, so every page and every locale counts alike.
- `rounding: 'nearest'` (the default) rounds the time in the unit shown, and uses the unit above once the rounded time
  reaches that unit: 2 days and 14 hours is "3 days ago", 23 hours and 40 minutes "yesterday". A day is the exception. As in
  other date libraries, a time up to 42 hours back is one day, so 38 hours back, most likely yesterday by the calendar, shows
  as "yesterday". `down` counts whole
  units only.
- `numeric` and `style` are `Intl.RelativeTimeFormat`'s: `auto` (the default) says "yesterday", `always` "1 day ago".
- A time less than one of the smallest unit away shows as now. The text is `Intl`'s word for now, or `now` in the format, as
  text or an entry, which gets `{tense}` as `past` or `future`. The `now` text is checked as the catalog loads, and tags in
  the text render as the message's tags do.
- When a time is more than `date.after` milliseconds away, before or after now, the time shows in the date format
  `date.format` names.
- A message without a format reads with the defaults; `long`, `short` and `narrow` set the style alone.
- The generated index imports what says relative times only where a message or a format says one, so an app that says none
  ships none of it. `copy.relative` in such an app throws, naming the fix.

**Now.** A copy measures from `Date.now()` unless given `now`. A function is the copy's clock, such as `() => fixed` in a
test. A number is the time a server rendered the page at. The browser's copy uses that time as now until a binding
subscribes, once the page has hydrated, so the server's "5 minutes ago" hydrates as the same text:

```tsx
// the server puts its render time in the page; the browser's copy starts from it
const [copy] = useState(() => createCopy(catalog, { locale, now: renderedAt }));
```

**Staying fresh.** Each read notes when its text next reads differently, as when a count or a unit changes, or the time turns
now or a date. A binding waits for it and renders again what read it, alone, such as a `<Text>` or a component that read the
time as a string with `t` (an incident's line, "Service · Triggered 5 minutes ago", measured to truncate) or `rich`. One
timer serves every time on the page, and a hidden tab catches up when it shows. `live: true` keeps fresh a time read straight
from the copy, outside any binding, by changing its `version`, which renders every reader again, at the soonest such moment.
For code that updates text without a binding, `copy.nextChange()` returns when the last read changes, and
`copy.at(time, run)` calls `run` at that time, on the same timer.

### Formatters

For what options and steps can't say, a format of the app's own, as code. The config names the module:

```ts
// prosebook.config.ts
formatters: 'src/copy/formatters.ts',
```

```ts
// src/copy/formatters.ts
import { defineFormatters } from 'prosebook';

export default defineFormatters({
  number: {
    money: (value, { locale }) => (value < 1 ? `${Math.round(Number(value) * 100)}¢` : new Intl.NumberFormat(locale).format(value)),
  },
  date: {
    stamp: (value, { locale, timeZone }) => new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'short' }).format(value),
  },
  relative: {
    // Given the time and the copy's clock; `next` says when it reads differently, for <Text> and `live`.
    hours: (at, { now }) => {
      const hours = Math.floor((now - at.getTime()) / 3_600_000);
      return { text: `${hours}h`, next: at.getTime() + (hours + 1) * 3_600_000 };
    },
  },
});
```

```yaml
en: 'Total: {total, number, money}' # MF2: {$total :number format=money}
```

```ts
copy.number(total, 'money');
```

- Each formatter is named as a format of the config's is, typed, and checked. A name `formats` has too, or a built-in style,
  fails as the config loads. A formatter is given the value and the locale, and the copy's `timeZone` where it has one, and
  gives back the text.
- The generated index imports the module, so it ships to the browser, and everything it imports with it. Keep it small, free
  of secrets and of server-only code, and its text a function of the value and the locale alone, so the server and the browser
  show the same.
- `generate` and every dev server run it, as they run the config. On a checkout you don't trust, both are code you run.
- A formatter that throws shows the placeholder's fallback, and `onError` gets the error, as when `Intl` refuses a value.
- The writing guide shows samples of each formatter. A message can't `.match` on a formatter, native targets don't support
  formatters, and the `named-format` lint never suggests one. Dev servers read the module again when it changes.

### Tags

```yaml
cart.terms:
  args:
    link: links to the terms of sale
  en: 'By checking out you agree to our <link>terms</link>.'
```

```tsx
t('cart.terms'); // the tag as its text
rich('cart.terms', { link: (chunks) => <a href="/terms">{chunks}</a> });
<Text id="cart.terms" values={{ link: (chunks) => <a href="/terms">{chunks}</a> }} />;
```

A tag keeps a sentence with a link inside it as one entry, so a translator can move the link.

### Names in other messages

```yaml
# copy/catalog/app.yaml
app.title:
  kind: name
  en: Corner Shop
app.welcome: 'Welcome to {app.title, entry}, {name}.' # MF2: {app.title :pb:entry}
app.reviews: 'Reviews of {app.title, entry}' # "Reviews of Corner Shop"

# copy/locales/de.yaml
app.title: '{case, select, genitive {des Eckladens} other {Eckladen}}'
app.reviews: 'Bewertungen {app.title, entry, genitive}' # MF2: {app.title :pb:entry form=genitive}
```

- Only an entry of kind `name` can be said, and it is text, with selects for its forms and other names, and no placeholders or tags.
- A name is said where it stands, never handed to another formatter. In MF2 a `.local` may hold one, said as `{$shop}`; no other
  function, option or `.match` takes it.
- The form picks the arm of that name in each of the name's selects, `other` without one. A name's translation may select on a
  form its source doesn't have.
- Each locale shows the name from that locale's catalog, or from the nearest parent's. A message that isn't translated falls
  back whole, names included.
- Filled in as the catalog loads. The message compiles to the name's text, no key is read for another as the app runs, and
  native targets write it as text. Lint reads the message with the name in it.
- A key the catalog lacks, an entry of another kind, a form the name doesn't have and a name saying itself fail `generate`.
  `prosebook rename` renames the references with the entry.

### MessageFormat 2

Set `messageFormat: 2`. The types, checks, lint and runtime are the same.

```yaml
en: 'Hello, {$name}.'
en: 'Total: {$total :currency currency=EUR}'
en: '{$size :unit unit=megabyte maximumFractionDigits=1}'
en: '{$when :datetime dateLength=long}'
en: '{$line :integer useGrouping=never}'
en: 'By checking out you agree to our {#link}terms{/link}.'
en: |-
  .input {$n :number}
  .match $n
  0 {{No files}}
  one {{{$n} file}}
  * {{{$n} files}}
```

- Functions: `:string`, `:number`, `:integer`, `:percent`, `:currency`, `:unit`, `:offset`, `:date`, `:time`, `:datetime` (still a
  draft in the spec, followed as the `messageformat` package does), and prosebook's `:list`, `:duration`, `:relative` and
  `:pb:entry`.
- `.match` selects as MF2 does. An exact number beats its category, and a number matches as shown (`1.0` is `other`).
  `:integer` matches the value rounded, `:percent` times 100.
- **Text direction.** In right-to-left locales each placeholder is wrapped in isolation marks. `u:dir=ltr` picks a direction;
  `isolate: 'always'` isolates everywhere, `false` nowhere.
- **Options from arguments.** `currency`, `currencyDisplay`, `currencySign`, `unit`, `unitDisplay`, `signDisplay`, the digit
  counts, `timeZone` and `calendar` can be set by an argument, which is typed with the rest:

  ```yaml
  en: 'Total: {$price :currency currency=$code}' # t('cart.total', { price: 9, code: 'USD' }): $9.00
  ```

**Switching.** `prosebook migrate 2` rewrites the catalog and translations in MF2, `migrate 1` goes back. The command is a
dry run without `--write`. After a run with `--write`, set `messageFormat`. The command first renders each message both ways,
reports any that would differ, and stops at a message the other syntax can't express.

## Translations

`copy/locales/<locale>/<area>.yaml`, or one `copy/locales/<locale>.yaml`, holds only `key: translation`:

```yaml
# copy/locales/de/cart.yaml
cart.items: '{count, plural, =0 {Dein Warenkorb ist leer.} other {# Artikel im Warenkorb.}}'
```

A translation whose placeholders or tags differ from the source fails the build. A missing key falls back through the locale's
parents (`pt-BR` → `pt`) to the source.

### Stale translations

`copy/lock.json` records the source text each translation was made from. Edit an English message and its translations are stale
until edited or accepted:

```bash
prosebook status            # coverage and stale counts per locale
prosebook todo de > de.yaml # missing and stale entries, with context
prosebook import de de.yaml # each filled-in entry into its file, checked first
prosebook accept de cart.items
```

```text
$ prosebook todo de
# The button on a product that adds one to the cart.
# kind: action, surface: action
# en: Add one to cart
# stale, the source changed: Add {+one +}to cart
cart.add: In den Warenkorb
```

Stale translations still show; `stale: 'fallback'` shows the source instead.

### Translating with a model

`prosebook translate` asks the config's model for each locale's missing and stale entries, and writes the translations that pass the checks:

```ts
// prosebook.config.ts
import { anthropic } from '@ai-sdk/anthropic';
import { languageTranslator } from 'prosebook/ai';

export default defineConfig({
  translate: { model: languageTranslator(anthropic('claude-sonnet-5-5'), { price: { input: 3, output: 15 } }) },
});
```

```text
$ prosebook translate de
prosebook: de 12 of 12 entries
prosebook: translated 11 entries into de, and accepted 1 stale one(s) as still right
  1 request(s) to anthropic.messages/claude-sonnet-5-5; 2,104 input tokens, 611 output; $0.0155
```

- **The model gets the prompt `todo --prompt` writes**: how to reply, the locale's plural forms, the kinds and surfaces, the
  tone, and the guidelines that read the locale. The reply is checked as `import` checks one.
- **An entry whose placeholders, tags or syntax don't hold is left out** and asked again with its problem, `attempts` times
  (2 unless set). An entry still wrong then stays untranslated, the command says which, and it exits with 1.
- **A stale translation given back unchanged is accepted.** The written ones are linted in their locale.
- **Each batch is written as its reply is read**, so a run that fails or is killed keeps every batch before, and the next
  run asks only what is still missing. A request that fails leaves its batch and the run goes on; three failing in a row
  stop the locale. Ctrl+C stops before the next batch, and the command exits with 130.
- **`batch`** is how many entries one request holds, 40 unless set. When the command names no locale, prosebook
  translates every locale the catalog has. To translate a locale with no file yet, name the locale, as `prosebook translate fr`.
- `languageTranslator` takes any AI SDK language model, with `ai` installed, and a `price` in US dollars per million tokens
  to calculate the cost of a run. `proseTranslator` from `prosebook/prose` uses [Prose](#prose), and `cloudTranslator` from
  `prosebook/cloud` uses [Prosebook's cloud](#prosebooks-cloud), both with no `ai` installed. `claudeTranslator` and
  `codexTranslator` from `prosebook/subscription` use [your Claude or ChatGPT plan](#your-own-ai-plan). A `Translator` of
  your own is `{ id, translate({ prompt, locale }) }`, returning `{ text }`.

When the config has no model, `todo --prompt` writes the same prompt for a model of your own choosing, and `import` reads the
YAML block out of the reply:

```bash
prosebook todo de --prompt | pbcopy
prosebook import de reply.md
```

### Translation tools

```bash
prosebook export de de.xlf   # what todo lists, as XLIFF 2.0; --all for every entry
prosebook export en en.json  # the source, for a tool that translates JSON
prosebook import de de.xlf   # or de.json, flat or nested
```

- An XLIFF unit carries its key, context, kind, surface, args and, when stale, the word diff. Messages travel as ICU or MF2 text,
  not inline codes, so a target with a `<ph>` is left out.
- A missing translation goes out `initial`, a stale one `initial` with its translation, a current one `translated`. A stale one
  comes back accepted only once the tool has moved it past `initial`.
- A unit whose source changed since it was exported is left out until exported again.

### Pseudo-locale

```ts
pseudo: 'en-XA'; // ⟦Ýóóúúŕ çááŕţ ·····⟧
```

Plain text on screen is hardcoded, a missing bracket is clipped text, and brackets inside brackets are a spliced sentence. Each
message is padded to the length a translation is likely to reach. Builds through the integrations leave it out.

## CLI

| Command                  |                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| `init`                   | A config and a first catalog file, deictic installed and prosebook added to the bundler's config (`--no-install`).                    |
| `generate`               | The typed modules (`--check`, `--watch`).                                                                                             |
| `lint`                   | The words against the writing rules (`--fix`, `--fix --unsafe`, [rewrites](#suggestions), `--strict`); [in code](#without-a-catalog). |
| `status`                 | Coverage and stale translations per locale (`--strict`, `--verbose`).                                                                 |
| `accept <locale> [keys]` | Marks stale translations as still right (`--all`).                                                                                    |
| `todo <locale>`          | Missing and stale entries, ready to translate (`--prompt`).                                                                           |
| `export <locale> [file]` | XLIFF 2.0 or JSON for a translation tool (`--all`, `--format xliff\|json`).                                                           |
| `import <locale> [file]` | Translations from `todo`'s YAML, a model's reply, XLIFF or JSON (stdin without a file).                                               |
| `translate [locales]`    | Missing and stale entries translated by the config's `translate.model`, each reply checked as `import` checks one.                    |
| `scan`                   | Hardcoded text, unread keys and unseen reads (`--strict`, `--lint`).                                                                  |
| `extract [paths]`        | Hardcoded JSX text into the catalog, from `.tsx` and `.jsx` files (`--write`, `--area`).                                              |
| `migrate <1\|2>`         | The catalog in ICU MessageFormat or MessageFormat 2 (`--write`).                                                                      |
| `diff [base]`            | The copy changed since a git revision (`--format markdown`).                                                                          |
| `rename <from> <to>`     | A key, or an area, everywhere it's written (`--write`).                                                                               |
| `find <words>`           | The entries saying the words given, to read before adding one (`--kind`, `--surface`).                                                |
| `judge`                  | Holds each entry to the guidelines with a model, and asks only about entries that changed (`--check`).                                |
| `approve [keys]`         | Pass entries as written against the rules they break, until they change ([Judge](#approving)).                                        |
| `check`                  | `generate --check`, `lint` and `status --strict`, for CI, failing on an entry not judged as written.                                  |

`--root <dir>` sets the project root. `lint`, `scan`, `status`, `judge` and `check` take `--format sarif`. `--version` says
the version. An option a command doesn't read is refused: `--rule` and `--locale` are `approve`'s, `--kind` and `--surface`
`find`'s and `--area` `extract`'s. `check` ends naming the steps that failed.

**Before any setup**, `npx prosebook lint` runs in any codebase. With no config file and no catalog, `lint` and `scan` read
the [text in the code](#without-a-catalog) under the strict rules, from `src`, or the whole project where there is no `src`,
and write nothing. `scan` also lists the formatting done in code, which `--strict` fails on. `approve` writes the lock,
so it needs a config first, and one with `catalog: false` keeps the text in the code.

**Broken entries** (a message that doesn't parse, a missing field, drifted placeholders) are reported with their fix and left out;
every command carries on with the rest and fails at the end, its last line naming what it left out. An edit, fix or import is
refused only for the problems it brings.

### Lint

`recommended` checks shape; `strict` adds sentence case, contractions, em dashes, `…`, American spelling, one path separator
(`Settings › General`) and banned filler words. A spaced hyphen between numbers or dates is a range, which takes an en dash
(`9am–5pm`, `Mar 30 – Apr 6`); an arrow with nothing after it (`View loop →`), a lone separator with no capital after it
(`origin → {hops}`) and a single slash (`Read / Write`) are no paths.

| Kind          | Words                                                | Period                                           | No period | Case                       |
| ------------- | ---------------------------------------------------- | ------------------------------------------------ | --------- | -------------------------- |
| `name`        | 4                                                    |                                                  | yes       | sentence case, `bare-name` |
| `action`      | 3                                                    |                                                  | yes       | sentence case              |
| `description` | 2 sentences                                          | always                                           |           |                            |
| `state`       | 1 sentence (2 on `error`, `empty`, `hint`, `status`) | on `hint`, `status`, `error`, `empty`, `confirm` |           |                            |

An entry with no kind is held to none of these; `fragment: true` lifts the period and sentence rules.

| Rule                 | Catches                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------- |
| `plural-count`       | `{count} files` outside a plural, which reads "1 files"                                 |
| `plural-one`         | a `one` arm that writes `other`'s plural (`# files`), or `1` where `#` belongs          |
| `plural-forms`       | a plural missing a form its locale counts in (Polish's `few` and `many`); error         |
| `plural-unused-form` | an arm for a form the locale never picks (English's `zero`)                             |
| `arm-endings`        | arms where some end with a stop and some don't                                          |
| `formatted-by-hand`  | `${price}`, `{rate}%`, `{hours}h`, or digits grouped by hand; `{count}M` isn't          |
| `named-format`       | a [named format](#named-formats)'s options spelled out                                  |
| `source-ending`      | a translation ending with a stop where its source doesn't, or the other way             |
| `duplicate`          | an entry saying what another says, as the same kind on the same surface                 |
| `quotes`             | `"Einstellungen"` in German, which quotes `„Einstellungen“` (`lint.quotes`)             |
| `formality`          | `Sie` in German copy that uses `du`, as set by `tone.formality` or used by most entries |
| `french-spacing`     | `Prêt?` in French, which takes a narrow no-break space before `?`                       |
| `inverted-marks`     | a Spanish question that doesn't open with `¿`                                           |
| `full-width`         | `,` after Chinese or Japanese text, which take `，`                                     |

`plural-forms` requires `one` even where `one` repeats `other` (`one {# failed} other {# failed}`), for translators whose
language has both forms; `plural-one` warns only where `other` counts a plural noun, and of a written `1` only in the source
or a language whose `one` is more than 1 (French's 0, Russian's 21). A language ICU has no plural rules for, such as Toki
Pona under Node, isn't held to any forms. For a count that is never 1, set `min: { count: 2 }`. The plural then needs only
the forms that counts from 2 take in each language, and `todo` and `export` show the minimum to translators.

Translations are linted by the rules that hold in any language. Spellings, concepts, contractions, `…`, spacing and punctuation are
fixable: `prosebook lint --fix` writes them, checking the whole catalog first.

Paths keep `lint` and `judge` to the entries in those files: catalog and translation files, or under `catalog: false` the
code's. Files, folders and globs from the config's folder, a `!` before one leaving it out. The whole catalog is still read,
so `duplicate` compares an entry with the rest, and `judge` asks only of the entries named, keeping what the lock said of the
others. A path holding no entry fails, saying what to name instead. `--fix` writes only the fixes in those files, and
`--fix --unsafe` merges only the duplicate groups with an entry there, each group whole, its entries in other files too.

```bash
prosebook lint copy/catalog/billing.yaml copy/locales/de
prosebook judge src/settings '!src/settings/legacy'
```

The summary counts each rule's findings, and names words `sentence-case` finds capitalized in 3 or more strings and
never written in lowercase, for `lint.properNouns`. Warnings alone exit 0. `lint --strict` fails on a warning too, and a
rule CI should fail on wherever it runs is set to `'error'` under `lint.rules`.

`duplicate` says each group once, at the entry to keep. Entries with no kind or surface are in the same role only where
their translations agree: words a translator wrote apart are two entries. `prosebook lint --fix --unsafe` also merges each group: the first entry
stays, the others go with their translations, and every string literal naming one reads the kept key. A group spanning areas
keeps the entry `extract.shared` already holds, or moves the first there under a key from its words (`common.saving`, then
`common.saving-state` where that is taken). The kept entry's `context` is a list of every context the group had, each as written. It's unsafe because words alike may be translated apart: a group whose translations differ in a
locale is left and named, and an entry exempt from `duplicate` is never merged. A read through a key prefix is named, to fix by
hand. The code rewritten is the project's, [as a rename's is](#rename).

**Exemptions.** Where a rule is wrong about an entry, say why:

```yaml
legal.privacy:
  kind: name
  context: Links to the privacy policy.
  allow:
    sentence-case: The title of a legal document, which keeps its published capitals.
  en: Privacy Policy
```

```ts
lint: {
  reasons: { 'card-detail': "A card's detail line, which reads as a label." }, // allow: { period: card-detail }
  areas: { native: { 'sentence-case': 'off' } }, // a severity per area
  banned: ['simply'],
  spelling: { colour: 'color' },
  concepts: { tablet: 'device' }, // one word per concept
  properNouns: ['GitHub'],
},
```

A shrug (`Intentional.`) fails, and so does an exemption the entry no longer needs, which `lint --fix --unsafe` removes: unsafe, as
the words it excused may be on their way back.

**Plugins as code.** A rule gets the entry and its readings, and returns findings:

```ts
import { defineConfig, definePlugin, words } from 'prosebook/config';

const house = definePlugin({
  name: 'house',
  rules: {
    'error-says-what-to-do': {
      description: 'An error says what failed and what to do next.',
      on: { surface: ['error'] }, // and kind, area, locale: 'all' or ['de']
      recommended: 'warn',
      check: ({ text }) => (words(text.primary).length < 4 ? ['say what to do next, not only what failed'] : []),
    },
  },
});

export default defineConfig({ lint: { plugins: [house], rules: { 'house/error-says-what-to-do': 'error' } } });
```

- `text.primary` takes every `other` arm, `text.variants` one reading per arm, `text.skeleton` the words every arm carries.
  Placeholders read as `HOLE`, and `’` as `'` in `variants`. `asWritten(match, context)` is a match as the message writes it
  (`{team}’s` for `${HOLE}'s`), which is what `{match}` shows in a data rule's message.
- With `on.locale`, a rule also gets `locale`, `ast` and the `source` readings. `catalog` holds every entry.
- A finding can be `{ message, match, fix, group }`: `match` (words or a regular expression) is what it points at, `fix` what
  `--fix` writes, and `group` (`{ key, message }`) a problem across entries, said once at `key`. A `match` taking in a `HOLE`
  points at the placeholder too, and has no fix, since a fix can't write the placeholder back.
- `recommended` and `strict` set the severity under each preset; `guide: true` puts the description in the writing guide.
  `context: true` reads each entry's `context` too, as plain text, its findings said `in the context, …` with no fix.
  `lint.rules` and `lint.areas` set one rule's (`house/error-says-what-to-do`) or every rule's of the plugin (`house/*`).

**Plugins as data**, after [Vale](https://vale.sh)'s rule types, in a `prosebook.config.json` too:

| `type`           | Fields                                                                 | Failure                                                       |
| ---------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------- |
| `existence`      | `words`, `patterns`, `message`                                         | the string contains one of the words or matches a pattern     |
| `substitution`   | `swap: { word: use }`, `message`                                       | the string says a word the product writes another way         |
| `occurrence`     | `count` (`words`, `sentences`, `characters`), `max`, `min`, `relative` | the count is out of bounds, or out of ratio with the source's |
| `capitalization` | `case` (`sentence`, `title`, `lower`, `upper`), `exceptions`           | a word is out of case                                         |
| `conditional`    | `when`, `require`, `message`                                           | the string matches `when` but not `require`                   |
| `guideline`      | `description`                                                          | a model judges it broken, with [`judge`](#judge)              |

```json
{
  "lint": {
    "plugins": [
      {
        "name": "house",
        "rules": {
          "toast-budget": {
            "type": "occurrence",
            "description": "A toast is read in passing.",
            "on": { "surface": ["toast"] },
            "count": "characters",
            "max": 40,
            "recommended": "warn"
          },
          "button-growth": {
            "type": "occurrence",
            "description": "A translated button is half again as long as the source at most.",
            "on": { "surface": ["action"], "locale": "all" },
            "count": "characters",
            "max": 1.5,
            "relative": true
          },
          "sign-in": { "type": "substitution", "description": "One verb for signing in.", "swap": { "log in": "sign in" } },
          "du": { "type": "guideline", "description": "Address the reader as du, never Sie.", "on": { "locale": ["de"] } }
        }
      }
    ]
  }
}
```

Every rule is checked when the config loads.

### Judge

A guideline is about meaning, so no rule finds a string breaking it. A decision model can: `prosebook judge` asks one, or
several, whether each entry keeps to each guideline that reads it, the [voice guidelines](#voice-guidelines) and your own.
The author is a judge too: `prosebook approve` passes an entry as written, whatever the models say.

```bash
npm install ai @ai-sdk/typesafe-ai # TYPESAFE_AI_API_KEY; or ai alone, through the AI Gateway
```

```ts
// prosebook.config.ts
import { typeSafeAi } from '@ai-sdk/typesafe-ai';
import { decisionJudge } from 'prosebook/ai';
import { defineConfig } from 'prosebook/config';

export default defineConfig({
  judge: {
    models: [decisionJudge(typeSafeAi.decisionModel('jev-latest'), { price: { input: 0.042 } })], // dollars per million tokens
    prompt: 'An incident tool for on-call engineers, read mid-incident.', // beside every entry, as `notes`
    threshold: 0.5, // the probability from which an entry breaks a guideline
    thresholds: { 'voice/phrases': 0.7 }, // a guideline's own, over every model's
    unjudged: 'error', // what `check` makes of an entry not judged as written, or 'warn'
    concurrency: 8, // requests in flight
  },
});
```

```text
prosebook: judged 1,345 of 1,345 entries (1,345 requests, 18,830 questions) in 35.7s; the lock had the other 0
  207ms a request (median), 451ms at most; 4,250,907 input tokens, 353,735 output; $0.1785
warn  copy/catalog/form.yaml:12:1 form.assignee: [voice/field-names, voice/own-words] breaks these guidelines, the models judge

Guidelines:
  voice/field-names: The label over a value should name the field as a noun. …
```

Each entry's broken guidelines are one line, and each guideline's words are said once, after them; SARIF has a result per
guideline, with its words.

- **One request per entry, locale and model**, through the AI SDK's `experimental_decide`. The entry is the state: its
  message, key, context, kind, surface, what its placeholders hold, the source beside a translation, the `prompt` as `notes`,
  and every guideline it's held to. Each guideline is two yes-or-no questions: whether it speaks of a message in this role,
  and whether the message breaks it, weighed with the other guidelines, which give way to one another where they pull apart.
  The probability it's broken is their product.
- **Several models** each answer, listed the one trusted most first. The first model that answered an entry decides whether
  the entry breaks a guideline, and the next decides where the first hasn't answered. A model of your own, for one the AI SDK
  doesn't reach, is a `Judge` from `prosebook/config`: an `id`, which names its answers in the lock, and
  `judge({ state, questions, guidelines })` giving each question's probability of a yes. Each question holds the guideline it asks
  about, for a model that answers one question at a time. A language model can read `guidelines` instead, where each is said once.
- **A model's own `threshold`** reads the model's answers over `judge.threshold`, as models spread answers differently.
- **A guideline's own threshold**, under `thresholds` by rule name, reads every model's answers of the guideline, over a model's
  `threshold`: a guideline a model finds broken too readily takes a higher one. `voice/phrases` is 0.7 unless set, since Jev at 0.5
  found phrases such as `Link sent to {email}` breaking the guideline.
- **`ask: false`** declares a model that can't be asked on this machine, as when the model's key isn't set. No run asks the
  model, and `--check` waits on none of the model's answers, but the answers the lock holds count, so every machine reads the
  same verdicts whatever keys the machine has.

  ```ts
  languageJudge(anthropic('claude-haiku-5-5'), { ask: Boolean(process.env.ANTHROPIC_API_KEY) }),
  ```

- **`id`** names a model in the lock. Without an `id`, the lock names the model `<provider>/<model>`, as
  `anthropic.messages/claude-haiku-5-5`, so a model reached through another provider, such as the AI Gateway, is asked
  about every entry again. An `id` stays the same across providers. To keep the answers a lock already has, give the `id`
  the lock has.

  ```ts
  languageJudge('anthropic/claude-haiku-5.5', { id: 'anthropic.messages/claude-haiku-5-5' }),
  ```

- **Verdicts live in the lock**, under `judged`, one line per entry and locale, by guideline and judge, each beside a hash of everything its
  request said (the model, the prompt, the entry and the guidelines), so changing one asks again of every entry it reads. A
  run asks only of what changed since, and only the models that haven't answered, and says how long it took, the tokens and
  what they cost.
- **Progress** is one line in a terminal, rewritten as each request ends, with the time left and the cost so far. Without a
  terminal, as an agent or CI reads the output, the same line is printed at each tenth of the run.
- **A run saves the lock every few seconds**, so one killed or crashing midway keeps the answers it had, and the next run
  asks only the rest. Ctrl+C ends a run the same way. The answers are written, and the command exits with 130.
- **A request that fails is said, and the run goes on** to the next entry, exiting with 1 at the end. A model failing five in a
  row, as without a key or a network, is asked no more in that run; the other models go on, and every answer is kept.
- **`lint` and `check` read the verdicts** from the lock, with no model and no key. The lock keeps the probability, so a new
  `threshold` needs no new run.
- **`check` fails on an entry not judged as written**, naming each, so an entry nobody ran `prosebook judge` on fails CI:
  `unjudged: 'warn'` warns instead. A model set `ask: false` waits on no answer, as `--check` does.
- **`--check`** asks nothing and fails on any entry not judged as it is now.

#### Suggestions

A language model answers the same questions, each a probability, through structured output. The request holds each guideline
once, so it is less than half as long as one that spells out every question. Where the model finds a guideline
broken, writes the entry again: `languageJudge`, for Claude Haiku or any model the AI SDK reaches.

```ts
import { anthropic } from '@ai-sdk/anthropic';
import { decisionJudge, languageJudge } from 'prosebook/ai';

judge: {
  models: [decisionJudge(typeSafeAi.decisionModel('jev-latest')), languageJudge(anthropic('claude-haiku-5-5'), { price: { input: 0.1, output: 0.5 } })],
},
```

```text
warn  copy/catalog/home.yaml:4:1 home.greeting: [voice/own-words] breaks this guideline, the models judge
      suggested: "Welcome, {name}."
1 entry has a judge's rewrite: read it, then write it with prosebook lint --fix --unsafe.
```

- A suggestion keeps to every guideline the entry is held to, in its language and syntax. One that drops or changes a
  placeholder or a tag, or doesn't parse, is left out.
- The lock keeps each suggestion under `suggested`, beside a hash of the entry as the model read the entry, so a suggestion
  is dropped once the entry changes. With several models, the first in `models` that suggested one is shown.
- **`lint --fix --unsafe`** writes it in the entry's place, as it merges duplicates: a rewrite is a guess, so `--fix` alone
  leaves it. Read it first. The docs and text in code show it, as they'd be written, and are edited by hand.
- `{ suggest: false }` asks for the answers alone. A `Judge` of your own suggests by giving `suggestion` beside
  `probabilities`; `decisionJudge` gives none.

#### Prose

[Prose](https://labs.slashy.com) is Slashy's writing model. `prosebook/prose` asks it over its own API, with no `ai`
package to install: `proseJudge` answers the questions and rewrites an entry that breaks a guideline, as `languageJudge`
does, and `proseTranslator` translates.

```ts
import { proseJudge, proseTranslator } from 'prosebook/prose';

export default defineConfig({
  judge: { models: [decisionJudge(typeSafeAi.decisionModel('jev-latest')), proseJudge()] },
  translate: { model: proseTranslator() },
});
```

- **The key** is `SLASHY_API_KEY`, from labs.slashy.com/keys, or `apiKey`. Without a key, `proseJudge` is `ask: false`, so
  the answers already in the lock count, and `proseTranslator` fails with an error about the missing key.
- **`references`** are up to five samples of the copy's voice, which Prose matches in its rewrites and translations. Each
  is a public link Prose reads, the text itself, or `{ text, author: 'me' }`.

  ```ts
  proseJudge({ references: [{ text: 'Your order ships tomorrow. We’ll email the tracking link.', author: 'me' }] }),
  ```

- **The lock names the judge `prose/echo`**, unless you set `id`. A run's cost is at Prose's prices, $1 per million input
  tokens and $2.50 per million output, unless you set `price`.
- Prose gives no logprobs, so its probabilities are the numbers it writes, as any language model's are. Put a decision
  model first in `models` to decide, and Prose's rewrite is shown, as the decision model gives none.
- `model`, `baseURL`, `temperature`, `maxRetries` (2: a request refused with 429, 502 or 503 is asked again), `headers` and
  `fetch` are passed through.

#### Your own AI plan

`prosebook/subscription` asks Claude through [Claude Code](https://code.claude.com/docs), or an OpenAI model through
[Codex](https://learn.chatgpt.com/docs/codex), as whoever is signed in to the CLI on this machine. It needs no API key and no package:

```ts
import { claudeJudge, claudeTranslator, codexJudge, codexTranslator } from 'prosebook/subscription';

export default defineConfig({
  judge: { models: [claudeJudge()], concurrency: 4 }, // or codexJudge()
  translate: { model: claudeTranslator() }, // or codexTranslator()
});
```

- **Sign in with the CLI itself**, by `claude auth login` or `codex login`. prosebook runs the CLI you installed and reads no
  credential. A variable holding an API key, such as `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`, is kept from the CLI, so a request
  counts toward the plan's limits.
- **Each CLI runs stripped**, in an empty folder: prosebook's instructions replace its system prompt, and your settings, MCP
  servers, skills and the project's instructions are left out. Claude Code still adds a short note of the system and the date,
  and the email you signed in with.
  Codex still sends a few tool definitions and the `AGENTS.md` in its home, which the model is told to disregard. To leave
  that file out, sign in to a second home and name it: `env: { CODEX_HOME: '/path/to/home' }`.
- **`model`** is a name the CLI's `--model` takes. A judge asks `claude-haiku-5-5` or `gpt-6-luna`, and a translator asks `sonnet` or
  Codex's own default. **`effort`** is `low` for a judge, and the model's own for a translator.
- **The lock names a judge `claude-code/<model>` or `codex/<model>`**, unless you set `id`. Name a judge's model in full. An
  alias such as `haiku` switches to each new model, while the lock keeps the answers of the old model.
- **Each request starts the CLI**, which takes a second or two, and a judge makes one per entry. A large catalog's first run can reach the
  plan's limit. The answers so far are kept, and the next run asks the rest.
- **CI needs no sign-in**, since `check` reads the verdicts in the lock. Without the CLI, `check` still fails on an entry nobody
  judged, unless you set `ask: false`.
- `command` is the path of a CLI that isn't on the PATH, and `args` adds arguments to the command. `threshold` and `suggest` work as they do for
  `languageJudge`. A run reports the tokens and no cost.

#### Prosebook's cloud

Prosebook's cloud judges and translates for whoever is signed in, with no model key and no package to install:

```bash
prosebook login    # approve a code in the browser (--no-browser: only print the address)
prosebook whoami   # who is signed in, and what's left this month
prosebook logout
```

```ts
import { cloudJudge, cloudTranslator } from 'prosebook/cloud';

export default defineConfig({
  judge: { models: [cloudJudge()] },
  translate: { model: cloudTranslator() },
});
```

- **Signing in sends no copy anywhere.** The two lines in the config do: `prosebook judge` and `prosebook translate` then send
  the entries they ask about. The cloud keeps the tokens and the cost of each request, never the copy.
- **Each person has $1 of requests a month.** A request past it is refused with the day the allowance renews.
- **CI needs no token**, since `check` reads the verdicts in the lock. `cloudJudge` counts as asked even when nobody is signed in, so
  `check` fails on an entry nobody judged.
- **The token** is saved in `~/.config/prosebook/credentials.json`, or under `XDG_CONFIG_HOME`, never in the project.
  `PROSEBOOK_TOKEN` is read over the saved token, for a machine with no browser.
- **The lock names the judge `prosebook/judge-1`.** The model behind a name stays the same. A new model gets a new name, which
  asks about every entry again: `cloudJudge({ model })` and `cloudTranslator({ model })` choose one.
- `judge-1` gives no rewrites. `threshold`, `maxRetries` (2) and `fetch` work as they do for `proseJudge`.

#### Approving

Where the models, or a rule, are wrong about an entry, its author approves it as written:

```bash
prosebook approve form.assignee            # every rule it breaks, and every guideline it's held to, in the source
prosebook approve form.assignee --rule voice/field-names --locale de
prosebook approve --all                    # every entry breaking one
```

An approval is the author's verdict, kept in the lock as `author` beside the models', under a hash of the entry and the
rule alone. It passes the entry whatever the rule or the models say, and no model is asked of it, until the entry's words,
role or context change, or the rule's description; a new model or prompt keeps it. It needs no `judge` for a rule that isn't
a guideline. `allow: { voice/own-words: <why> }` passes an entry for good instead, through every edit, and is called stale
only once a verdict says the entry keeps to the guideline.

The probability an entry breaks a guideline is the product of the two answers, so the default threshold, 0.5, asks for about
0.7 on each. Jev judges a guideline's own bad examples broken from 0.7 up, but an app's real breaks from about 0.5: on the
copy of one app, 0.7 found 1 break in about twelve thousand answers, and 0.5 found 174. The product, rather than the mean, keeps a doubtful
answer to whether a guideline concerns the entry from passing on a sure answer to whether the entry breaks the guideline.

### Scan

```bash
prosebook scan
```

Finds text a person reads that is still in the code: JSX text, readable attributes (`title`, `alt`, `placeholder`, `aria-label`),
a component's text props (`scan.componentAttributes`: `text`, `description`, `heading`, `subtitle`, `tooltip`, `content`, and
names ending in `Text`, `Label`, `Title`, `Message` and the like, as `buttonText`), what expressions render (`{pending ?
'Saving…' : 'Save'}`, `{name ?? 'Guest'}`), the text given to `scan.calls` (`toast`, `alert`, `confirm`, `Alert.alert`;
`window.alert` is `alert`), the values of `scan.properties` in components and, in any other script, in a record that also
names a link, an icon, items or a value, as a menu's data or an option list is written (`{ title: 'Dashboard', url: '/', icon }`),
and of `scan.scriptProperties` (`message`) in any script. Also catalog
keys no code reads, [unseen reads](#pruning), and [tests saying the copy's words](#in-tests) where they could read it by key. Tests
and stories are left out of the rest, and their helpers (`A.spec.helper.tsx`, `button-test.jsx`), the folders that hold
them and mocks (`__tests__`, `__mocks__`, `mocks`, `testing`, `test-data`, `fixtures`), tools' configs (`*.config.*`) and `eslint-rules`; mark a deliberate literal with `prosebook-ignore` on its line or the line above.
`scan.dirs` names the folders read (`src` unset), or single files: `['src', 'desktop/app.config.ts']`.
JSX is read in `.jsx` and `.tsx` files and in `.js` files that hold it, as Create React App writes components. A file that
doesn't parse is named, with the parser's error, as its text past that isn't read. A sentence is found whole, as
`extract` writes it. Its values and its inline elements (`<a>`, `<b>`, `<code>`, `<kbd>`, `<Link>`) are in it, each element
a tag, and a `<br />` or a component between its words an empty tag: `<code>useForm</code> takes an <b>optional</b>
argument.` A component at either end, as an icon before a label, is left out, and so is a block JSX renders with no
space before it, a capital glued by a line break.

```ts
scan: {
  calls: ['toast', 'alert', 'confirm', 'Alert.alert', /.Error$/], // new TeamError('…'), super('…') in a class extending one
  skipCalls: ['generateText'], // a prompt for a model: no person reads it
  scriptProperties: ['message', 'problem'], // { problem: '…' } in server code too
}
```

- A name is written out or matched by a regular expression, against the call's whole name, `PlatformError.systemError`, and
  its first part. `/.Error$/` names every error subclass and leaves out `Error`, whose messages are mostly checks for
  developers. A class a name covers counts with the classes extending it in the same module.
- A component's text props are read on components only, as `<meta content>` is no text, and not on react-intl's or
  i18next's (`<FormattedMessage defaultMessage>`, `<Trans>`), whose text their catalog holds. A lowercase value with no
  space, `content="center"`, is a code there too.
- In a call or a property, a string with no space in lowercase or camel case is a code or a category, not text:
  `new TeamError('not-found')`, `NotYourMessageError('sendNow')`, `{ message: 'messages' }`; so is a constant's name given to a
  call, `ORPCError('UNAUTHORIZED')`.
- In an options object a call is given, a property `scan.properties` or `scan.scriptProperties` names is text; any other is read
  only where it is more than a word, so `{ _tag: 'Unknown', module: 'ChildProcess' }` passes.
- A message for developers opens with a name in brackets, and isn't read: `[React] useDrawer must be used inside a Drawer.`
  Write them so, and `Error` can stand in `scan.calls` too. `scan.developerText` is how such a message starts, a regular
  expression (its source as a string in JSON), or `false` to read them all.
- Nothing in a call `scan.skipCalls` names is read, its options and the templates in it included: unset, the logs
  (`log`, `logger`, `console`, `Sentry`, `captureMessage`, `captureException`).
- A call is named by its whole name or its first part one level down: `toast.error(…)` is `toast`'s, and
  `toast.classList.replace(…)` isn't.

JSX text is read as it renders: `&nbsp;` and `&ge;` as their characters, and a sentence with values in it as one string,
`Restart from {clientName}.` found as `Restart from ${clientName}.`. Classes aren't text: `className=`, what `cn`, `clsx`,
`cva`, `tv` and `twMerge` are given, and any string of utility classes (`block h-full cursor-[inherit]`).

It also finds numbers, dates, lists and relative times formatted in code, which show the browser's locale rather than the
copy's: `toLocaleString()`, `toLocaleDateString()`, `toDateString()` (always English), `new Intl.NumberFormat(…)` and the other `Intl` formatters, a relative
time's unit picked in code (`rtf.format(-days, 'day')`), and in components, items joined as text a person reads, `.join(', ')`
or with any separator, `.join(' · ')` (naming the list format with that separator; not `','`, `'/'`, spaces alone or classes,
which build ids, paths and lines), numbers rounded as text,
`n.toFixed(1)` and `n.toPrecision(3)`, which ignore the locale (1.5 stays "1.5" in German), a value with a unit written after it,
`{size} MB` or `` `${ms} ms` ``, which keeps English order and words, and text sorted in the environment's
locale, `a.localeCompare(b)` and `new Intl.Collator()` with no locale given (`copy.compare` sorts in the copy's; ids and ISO times,
`a.id`, `b.createdAt`, sort as raw strings and aren't reported). A rounded number in a style or an attribute no person reads,
before a CSS unit (`${w.toFixed(1)}px`) or turned back into a number (`Number(n.toFixed(2))`) isn't reported either. Each says what to read instead, naming the [format](#named-formats) its options match:

```
src/Usage.tsx:4:13 formatted in code: new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }): read copy.number(…, 'price'), which shows it as the format the config names
src/Metric.tsx:7:9 formatted in code: ms.toFixed(1): read copy.number(ms, { minimumFractionDigits: 1, maximumFractionDigits: 1, style: 'unit', unit: 'millisecond' }), or name them under formats.number and pass the name
```

`scan` reports them; `scan --strict` fails on them, as on hardcoded text. A formatter only asked its options, as in
`Intl.DateTimeFormat().resolvedOptions().timeZone`, formats nothing and isn't reported, nor is the [formatters](#formatters) module,
whose `Intl` calls are the copy's own formats.

Code whose text no person reads, as a server tool's results, leaves a check out by folder, file or glob:

```ts
scan: {
  ignore: {
    'formatted-in-code': ['src/server', '**/*.server.ts'], // and 'hardcoded-text', 'test-text'
    '*': ['src/admin'], // every check
  },
},
```

- Paths are from the config's folder; a folder covers everything under it, and `**/server` every folder named so.
- The keys an ignored file names still count, so they aren't reported unused.

`scan --lint` holds the hardcoded text to the writing rules too, as [without a catalog](#without-a-catalog), until `extract`
moves it into the catalog.

### Without a catalog

An app that keeps its text in the code can still hold it to the writing rules:

```ts
export default defineConfig({ catalog: false, lint: { extends: 'strict' } });
```

```bash
prosebook lint
```

```text
error src/Sync.tsx:12:7 "It syncs every five minutes.": [voice/stands-alone] …
```

- `lint`, `judge`, `approve` and `check` read the text `scan` finds, each string an entry of its own. A template's
  `${user.name}` reads as the placeholder `{name}`, and `${rate.toFixed(1)}` as `{rate}`. A pick between two strings
  stays in its sentence: `{n === 1 ? 'hop' : 'hops'}` reads as `{n, plural, one {hop} other {hops}}`, any other test as
  a select, so each arm is linted in place.
- Each takes the [kind and surface](#fields) its place says plainly, where the config defines them. A `<button>` or a
  component named `…Button` or `…MenuItem` is an action; `<h1>`–`<h6>`, `<th>` and `…Title` or `…Heading` a name on a heading;
  `<label>`, `<legend>`, `<dt>`, `…Label`, and `label=` or `label:` a name on a label, though `label=` takes its element's role
  where it has one (`<Tooltip label>` a tooltip, `<MenuItem label>` an action); `<option>` a choice; `placeholder=` a
  placeholder; `aria-label=` and `alt=` aria; `title=` and `…Tooltip` a tooltip; `toast(…)` a state on a toast, and
  `….error(…)` on an error; a `description:` a description. Words styled in a `<span>` or `<strong>` take the role of the
  element around them. Text anywhere else, in a `<p>` or a `<Link>`, has none, so rules that name one pass it by.
- A guess can be wrong, so `lint.guessed` sets severities for text whose role was guessed, as `lint.areas` does for an
  area, which text in code has none of. `scan.roles` turns guesses off: `false` for all of them, or a kind or surface named
  `false`, which takes every guess naming it with it.

  ```ts
  lint: { guessed: { 'word-budget': 'off', 'sentence-case': 'warn' } },
  scan: { roles: { heading: false } }, // a heading is no name either
  ```

- An exemption is a comment on the line or the line above, held to the reasons an `allow` is:
  `{/* prosebook-allow voice/stands-alone: the heading above names the sync */}`.
- `prosebook approve src/Sync.tsx:12`, or the text itself, approves the words. The approval holds wherever they move, and
  ends once they change. Each approval drops those of words no longer in the code.
- No `--fix`, and the commands that read a catalog, such as `generate` and `status`, are refused. So are config options only a
  catalog reads (`locales`, `out`, `messageFormat`, `native`, …).
- Set `catalog` to a folder and run `prosebook extract` to move the text into a catalog.

### Docs

The README and the guides can be held to the same rules and guidelines as the copy, with `--docs`:

```bash
prosebook lint --docs README.md docs
```

```text
error docs/setup.md:14:3 "It syncs every five minutes.": [voice/familiar-context] …
```

- `lint`, `judge` and `approve` read the docs only with `--docs`, and then only them. The copy is read without it, and
  `check` never reads the docs, so a CI job runs `prosebook lint --docs` as a step of its own.
- `--docs` takes Markdown files (`.md`, `.mdx`), folders and globs from the config's folder; a `!` before one leaves it
  out. With none, it reads those the config's `docs` names:

  ```ts
  export default defineConfig({ docs: ['README.md', 'docs', '!docs/changelog.md'] });
  ```

- The docs are read as [text in code](#without-a-catalog) is. Each heading, paragraph, list item, table cell and quote is
  an entry of its own, keyed by its words, and a finding is said at every place they stand.
- Front matter, code blocks, HTML blocks and MDX's imports and exports aren't prose: `<script>`, `<style>`, `<pre>` and
  an MDX statement run to their end, past blank lines. A container's fences, `:::warning Title` and `:::`, aren't either.
  A container's title is a heading, and its body is read as blocks. In the prose, a code span or a bare URL is a
  placeholder, `{code}` or `{link}`, so the rules read the words around it; links, emphasis and tags leave their words.
- A heading, and a table's column heading, is a name on a heading, so `sentence-case` reads it; the rest takes no kind.
  `lint.docs` sets severities for the docs over `lint.rules`. Off there unless set: `word-budget`,
  `voice/placeholder-values`, since a code span in a doc is fixed text, never a value that varies, `formatted-by-hand`,
  whose fix is a placeholder, `path`, since a doc writes a flow, `Crowdin -> Git`, and alternatives, `RSS / Atom`, far more
  often than a menu's path, and `voice/pointing`,
  `voice/of-its-own`, `voice/semicolons` and `voice/figurative-verbs`, since a guide's paragraphs run longer than a line of an app.
  `voice/colon-clause` warns there, as a guide joins a claim and its reason with a colon more often than an app does:

  ```ts
  lint: { docs: { 'word-budget': 'warn', contractions: 'off' } },
  ```

- A comment above a block asks of the block: `<!-- prosebook-ignore -->` passes the block by, and
  `<!-- prosebook-allow voice/phrases: a guide explains in sentences -->` exempts the block, a list's every item or a
  quote's every line included. In MDX, which takes no HTML comment, it's `{/* prosebook-ignore */}`, and a heading's id
  comment, `{/* #details */}`, is no words.
- `prosebook approve --docs docs/setup.md:14` approves the words as written, until they change. The lock keeps the docs'
  approvals and verdicts under `docs`, apart from the copy's.
- `prosebook lint --docs --fix` writes the safe fixes into the Markdown: `does not` to `doesn't`, `...` to `…`. A fix is
  placed by its words, never in a code span, a link's target or a tag, with as many of the words around it as it takes to
  stand once in its block; one it can't place so, as `is **not**` across emphasis, is left and counted for you to make.
  `--unsafe` is refused there, since a judge's rewrite of a paragraph is yours to write.
- `no-em-dash` passes a list item opening with its term, ``- `root` - the folder``, as Markdown writes a list of terms.

### SARIF

```yaml
- run: npx prosebook check --format sarif > prosebook.sarif
- uses: github/codeql-action/upload-sarif@v4
  if: always()
  with:
    sarif_file: prosebook.sarif
    category: prosebook
```

A [SARIF 2.1.0](https://docs.oasis-open.org/sarif/sarif/v2.1.0/sarif-v2.1.0.html) log on stdout, text on stderr, the same exit code.
Each result points at a line in the catalog, a translation or the JSX. `scan` writes a separate log, uploaded with a separate
`category`.

### Extract

```bash
prosebook extract                     # the plan, for every .tsx/.jsx under scan.dirs
prosebook extract src/Cart.tsx --write
prosebook extract src/settings --area settings --write
```

```tsx
// before
<p>Hi {user.name}, read the <a href="/terms">terms of <b>sale</b></a>.</p>
<input placeholder="Search items" />

// after
<p><Text id="profile.hi-read-the-terms" values={{ name: user.name, a: (chunks) => <a href="/terms">{chunks}</a>, b: (chunks) => <b>{chunks}</b> }} /></p>
<input placeholder={t('profile.search-items-placeholder')} />
```

```yaml
# TODO(prosebook extract): check the key, kind and context.
profile.hi-read-the-terms:
  context: 'TODO: say where this appears and what it does (found in Profile, the text of a <p>).'
  args:
    name: 'TODO: what `user.name` holds'
  en: Hi {name}, read the <a>terms of <b>sale</b></a>.
```

- Whole sentences, not fragments. Text, simple expressions and inline elements in one element become one message, a
  `<br />` or a component between the words an empty tag (`Renews in <days></days> days.`, given `days: () => <Days />`).
- The area is the file's name in kebab case (`CartPanel.tsx` → `cart-panel`). `extract: { shared: 'common' }` gathers words every
  feature says (`Cancel`) in one area.
- `kind` and `surface` come from the element (`<button>` an action, `<h2>` a heading).
- A server component, `async` or in a Next app's `app` folder in a file with no `"use client"`, reads the app's
  [server copy](#on-a-server): `const { t, rich } = await serverCopy()`, imported from the module exporting the reader
  `createServerCopy` made, and `t('…')` or `rich('…', { … })` where `<Text>` would stand. A page made `async` for it stays
  one. Without such a module, server components are left as they are, with a warning.
- `{n} {n === 1 ? 'file' : 'files'}` becomes one plural. A sentence whose parts code picks stays, with a warning.
- Placeholders are typed through the project's own TypeScript, 5 and up. A number becomes `{n, number}`, a `Date`
  `{when, date, medium}`, a number before a plural noun a plural, and strings and numbers both, as a page number or `…`,
  `String(page)`. Without TypeScript, or for a file no tsconfig holds, the placeholder's syntax decides the type. The
  report names the TypeScript it read, with its version.
- Code-like text, `<code>`, `<pre>`, `<kbd>` and `prosebook-ignore` lines stay.
- Draft contexts and args are warnings in `generate` and `check` until rewritten.

### Find

```text
$ prosebook find "check out" --kind action
prosebook: 1 entry says "check out" as kind action: read it rather than adding another
  cart.checkout (action, action): Check out  copy/catalog/cart.yaml:37
```

The entries saying those words, the closest first. Every arm of a message is read, without case or punctuation, and the words of
a key past its area. The writing guide tells whoever writes next to run it before adding an entry.

### Rename

```bash
prosebook rename cart.checkout pay.button   # and cart.checkout.hint with it
prosebook rename cart basket                 # an area: cart.yaml becomes basket.yaml
```

Renames the key in the catalog, every translation, the lock, every message [referencing the key](#names-in-other-messages) and
every string literal naming the key in the project's source, which is every file with one of `scan.extensions` under the config's
folder, `e2e/` and scripts included, and under `scan.dirs`. Renaming an area also rewrites a read through the area's prefix
(``t(`cart.${id}`)``). A prefix that may match a renamed key is reported, to rename by hand, unless the prefix is the argument
of a call other than `t` or `rich`, such as a test's name. A dry run unless `--write`, checked first, then regenerated.

### Diff

```text
$ prosebook diff origin/main
prosebook: 3 entries changed since origin/main: 2 changed, 1 added. 1 translation now stale.

changed  cart.checkout: [-Check out-]{+Pay now+}
         stale in de: their translations were made from the text before
changed  cart.title: Your cart
  de     [-Warenkorb-]{+Einkaufswagen+}
added    cart.total: {+Total: {sum, number, ::currency/EUR}+}
         not yet translated in de
```

The base is `HEAD` by default. A key gone and one come with the same words is a rename. An entry whose words changed, or that
went, names the tests still saying its text before (`still said in e2e/cart.spec.ts:12`), which the change breaks, as
they read the catalog [through `prosebook/test`](#in-tests). `--format markdown` writes a table for a pull request's comment, which
the [GitHub action](#github-action) posts.

### GitHub action

The repository is its own action. It checks the copy on a pull request, uploads the findings to code scanning, and comments the
copy the pull request changes, updating that comment on each push.

```yaml
# .github/workflows/copy.yml
name: Copy
on: pull_request
permissions:
  contents: read
  pull-requests: write # the comment
  security-events: write # code scanning
jobs:
  copy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: actions/setup-node@v7
      - run: npm ci
      - uses: gkurt/prosebook@main
```

| Input     | Default                 |                                                                                       |
| --------- | ----------------------- | ------------------------------------------------------------------------------------- |
| `root`    | `.`                     | The project's folder, where its prosebook config is. One comment is kept per `root`.  |
| `command` | `npx prosebook`         | How to run prosebook, once the workflow's own steps installed it: `bunx prosebook`.   |
| `check`   | `true`                  | Run `prosebook check`, and fail the job where it fails.                               |
| `sarif`   | `true`                  | Upload the check's findings to code scanning, as [SARIF](#sarif).                     |
| `comment` | `true`                  | Post the output of [`prosebook diff`](#diff) as a comment and in the job's summary.   |
| `base`    | the pull request's base | The revision to compare with. A shallow checkout is enough, as the action fetches it. |
| `token`   | the workflow's token    | The token that comments.                                                              |

- The job fails after the upload and the comment, so both show on a failing pull request. `changed` is the action's output:
  `true` where the pull request changes the copy.
- A pull request that changes no copy gets no comment. One posted before is updated, as when a push takes the change back.
- A pull request from a fork gets a token that can neither comment nor upload. The action warns, and the check still decides
  the job.
- Code scanning is free for public repositories. In a private one without it, set `sarif: false`.
- Pin the action to a commit, `gkurt/prosebook@<sha>`, so an update of the action doesn't change your workflow.

## Builds

### Pruning

A build ships only the messages some module names. Any string literal equal to a key counts, so keys in arrays and maps are kept;
``t(`status.${state}`)`` and `t('status.' + state)` keep every key under `status.`. For keys built another way:

```ts
prosebook({ keep: ['plan.*'] });
```

A pruned message would show as its key, so a build fails on a read whose key it can't see:

```ts
t(item.key); // fails the build
t(STATUS[s]); // fine: STATUS is a const map of keys in this module
t(NOT_FOUND); // fine: const NOT_FOUND = key('api-errors.not-found')
if (copy.has(error.key)) copy.t(error.key); // fine: has is false where the message was dropped
t(id); // prosebook-ignore: every key it reads is written elsewhere
```

A read also passes after a `has` check of the same key: in an `if`, a `?:`, after `&&`, or after an
`if (!copy.has(k)) return`. Reads are known by name: `t` and `rich`, alone, as methods or destructured, and `<Text>` from any binding, in
`.vue`, `.svelte` and `.astro` markup too. `prune: 'loose'` skips the check, `prune: false` ships everything. Under Next and
Bun the source under `scan.dirs` is read for keys.

A key only a server reads, as an API's error message, still ships wherever code in the browser names it, as a contract shared
with the page does. `serverOnly` keeps those keys out of the browser, whatever names them; a server build keeps the ones its
code names:

```ts
prosebook({ serverOnly: ['api-errors.*'] });
```

A read of one in the browser shows its key.

### Splitting

```ts
prosebook({ split: true }); // Vite and Bun
withProsebook(config, { split: true }); // Next.js
new ProsebookPlugin({ split: true }); // webpack and Rspack
```

Each locale is split by key, so `lazy(() => import('./Cart.tsx'))` brings the messages the cart names with it:

- A key goes in the chunk of the modules that name it: the main chunk, a route's, or a shared one. A shell naming one key of the
  `cart` area carries that key, not the area.
- The source and the `bundled` locales ship with their keys; other locales load area by area, a file per chunk.
- A lazy route renders in the reader's language from its first frame, with no change to the code reading it.
- Only a build for the browser splits. Dev and a server render load whole locales. A locale loading lazily needs top-level `await`.
- The build reads where each module loads from the imports under `scan.dirs`: relative ones, and those through `imports` in
  `package.json` or `paths` in `tsconfig.json`. An alias only the bundler knows splits a chunk's keys into more pieces, never
  loses a message.
- Bun's `Bun.build` needs `splitting: true`; in a full-stack build only the pages split. Under Next, client components split.
- A `prosebook-ignore` read finds its message only once some module loaded before it names the key. Before then the read
  shows the key, and `onError` gets a report where no key of the same area has loaded.

**Preloading.** A server-rendered page in a lazy locale hydrates once its areas' files load. Under Vite and Bun, the server can link
them ahead (build the client before the server):

```tsx
import { preloadModule } from 'react-dom';

const copy = createCopy(catalog, { locale, preload: (href) => preloadModule(href, { as: 'script' }) });
```

Under Next the server can't link the areas' files; only hydration waits one request more.

## Inspector

The copy inspector is a [deictic](https://github.com/gkurt/deictic) plugin. Install deictic beside prosebook and, in dev, with any
integration but Metro's. Hold <kbd>Alt</kbd> to see which entry each string comes from (its key, a purple tag in
deictic's caption), and Alt-click one to edit it on the page, in deictic's **Copy** tab.

```sh
npm install -D deictic
```

`prosebook init` installs it where it's missing, with the project's package manager (`--no-install` only says the command).

- The integration adds deictic with the plugin itself. When an app already has deictic, the two are merged into one, with the
  app's shortcut and plugins, and the Copy tab added. To set the plugin's options, list the plugin in the app's deictic:
  `deictic({ plugins: [prosebook({ shortcut: { modifiers: ['Shift'] } })] })`, from `prosebook/deictic`.
- The tab opens on the text pressed, in the locale it was read in, the source beside a translation, with lint's findings as you
  type and a **Fix** for each. **More** holds the rest of the entry: its other locales, context, kind, surface, what each
  placeholder holds, closed each time. A blank line in the context starts another of its notes. Hovering the key outlines the string on the page. Opened on an element some other way, it lists the strings in it to pick from.
- <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>Enter</kbd> saves after checking the whole catalog; the page updates in place, and deictic's
  undo takes the edit back. **Open entry** opens it in your editor, in the file of the field last in focus.
- **Comment**, under More, and **Mark for removal**, a toggle beside Save, write `comment:` and `remove: true`, warnings in `generate` and `check` for whoever edits
  next, a coding agent included.
- The inspector matches the text under the pointer to what the runtime read, so text changed after reading (`.toUpperCase()`)
  can't be traced. Under Vite and Astro that includes what the dev server rendered; under Next, webpack and Bun, only text
  read in the browser.
- `inspect: false` turns the inspector off, and hides the dev server's message about deictic not being installed.
  `inspect: { shortcut }` is a deictic shortcut that opens the Copy tab directly.

## Playground

`prosebook/playground` is the tools built for a browser, over files held in memory: what `generate`, `lint` and `lint --fix`
make of a catalog, for an editor or a demo of your own. The [homepage's demo](https://prosebook.dev/#try)
runs on it.

```ts
import { createCopy } from 'prosebook';
import { fix, play } from 'prosebook/playground';

const files = { 'copy/catalog/cart.yaml': yaml, 'copy/locales/de/cart.yaml': german };
const config = { pseudo: 'en-XA', lint: { extends: 'strict' }, native: [{ language: 'swift', out: 'ios/Copy.swift' }] };

const played = play(files, config);
played.generated['src/copy/index.ts']; // the types, as generate writes them; native targets' files too
played.problems; // an entry or translation with an error is left out, and said
played.findings; // the lint's, each with its fix where it has one
const copy = createCopy(played.catalog); // compiled and run, in every locale

const fixed = fix(files, played.findings, config); // the files with the fixes made, if the catalog still loads
```

- The config is the object `prosebook.config.ts` would export; nothing is read from disk, and `scan` doesn't run.
- The playground compiles messages with `new Function`, which a page's Content Security Policy must allow (`'unsafe-eval'`).

### The inspector without a dev server

A built page can run the [inspector](#inspector) too, as the homepage does, where deictic's `standalone` module answers it in the
browser, with `standalone`, over the catalog's files held in memory.

```ts
// vite.config.ts: deictic in the build too, its requests answered by a module of the page's
deictic({ standalone: 'src/standalone.ts', plugins: [prosebook()] }); // prosebook from 'prosebook/deictic'

// src/standalone.ts
import { standalone } from 'prosebook/playground';

export default standalone(files, config, {
  open: ({ file, line }) => window.open(`${repo}/blob/main/${file}#L${line}`),
  saved: (files) => show(play(files, config)), // an edit, undo or redo: read the catalog again
  reads: () => reads, // what the build read
});
```

- An edit is kept in memory, for the requests after it, and deictic's undo and redo take it back and make it again there;
  `saved` gets the files, for the page to show the new text.
- The DOM carries no keys, so the page carries what its build read: set `globalThis.__PROSEBOOK_READ__` (`ReadHook`) while
  building, and hand `reads` each text and its reads, `[text, [{ key, locale }]][]`.
- A page that renders no JSX in the browser imports deictic's client itself: `import('virtual:deictic/client')`.

## Native targets

### Rust, Swift, Kotlin

```ts
// prosebook.config.ts
native: [
  { language: 'rust', out: 'src-tauri/src/copy.rs', keys: ['tray', 'menu'] },
  { language: 'swift', out: 'mac/Sources/Copy.swift' },
  { language: 'kotlin', out: 'android/app/src/main/java/shop/Copy.kt', package: 'shop' },
],
```

```rust
let copy = Locale::negotiate(&["de-AT", "en"]); // de-AT, then de, then the source
let quit: &'static str = copy.quit();           // tray.quit, less the `keys` prefix
let count = copy.recordings(3);                 // "3 Aufnahmen"
copy.printed(copy::DateTime::from_unix(seconds, offset));
```

```swift
let copy = Copy.negotiate(Locale.preferredLanguages)
label.stringValue = copy.trayRecordings(count: 3)
```

```kotlin
val copy = Copy.negotiate(listOf(Locale.getDefault().toLanguageTag()))
label.text = copy.trayRecordings(3)
```

- A file per target, holding every locale, with no dependencies. Members are named for their keys (`tray_recordings`,
  `trayRecordings`); `keys` takes only the keys under those prefixes.
- Plurals, numbers and dates are checked against `Intl` as they're generated, so they say what the browser says.
- A date is a `Date` in Swift and an `Instant` in Kotlin, in the device's time zone; Rust's `DateTime::from_unix` takes the offset.
- `generate` fails, with the fix, on what can't be written: tags, compact notation, significant digits, a long unit, a time zone
  name, a non-Gregorian calendar, an MF2 option from an argument. Leave such keys out of `keys`.

### Android resources

```ts
native: [{ language: 'android', out: 'android/app/src/main/res', keys: ['android'] }],
```

```xml
<!-- Counts the cart. count: how many items the cart holds. -->
<plurals name="cart_items">
    <item quantity="one">%1$d item in the cart.</item>
    <item quantity="other">%1$d items in the cart.</item>
</plurals>
```

- `values/strings.xml` for the source and `values-de`, `values-pt-rBR`, `values-b+sr+Latn` for the rest. `name` renames the file.
- `android.sign-in.denied` is `R.string.sign_in_denied`; read a plural with `getQuantityString(R.plurals.cart_items, count, count)`.
- Holds text, `{name}` placeholders as `%1$s`, and one cardinal plural. A select, a date, a formatted number, an ordinal, an offset,
  an exact arm or a tag fails `generate`.

### Apple string tables

```ts
native: [{ language: 'apple', out: 'src-tauri/Resources', keys: ['macos'], plist: 'src-tauri/Info.plist' }],
```

```c
/* Asks for the camera. */
"NSCameraUsageDescription" = "Corner Shop scans a product's barcode with the camera.";
```

- A `<locale>.lproj/<name>.strings` per locale: plain `.strings`, which any bundler can copy into `Contents/Resources`.
- With `plist`, the table is `InfoPlist`, and `macos.ns-camera-usage-description` is `NSCameraUsageDescription`. The key must be in
  the plist, and the plist's text must be the source's.
- Without `plist`, the table is `Localizable`, placeholders `%1$@`. A plural goes into a `.stringsdict` beside the table, its
  count `%N$lld`.
- A select, a date, a formatted number, a tag or a nested plural fails `generate`; use the Swift target for those.

## Config

```ts
// prosebook.config.ts
import { defineConfig } from 'prosebook/config';

export default defineConfig({
  catalog: 'copy/catalog', // source YAML; false to lint the text in code
  locales: 'copy/locales', // translations
  out: 'src/copy', // generated modules
  lock: 'copy/lock.json',
  source: 'en',
  messageFormat: 1, // or 2
  isolate: 'rtl', // MF2: isolate placeholders in right-to-left locales; 'always', or false
  formats: {}, // named number, date, list, duration and relative formats
  formatters: undefined, // a module of the app's own number, date and relative formats, as code
  bundled: [], // locales shipped in the main bundle; the rest load on first use
  pseudo: false, // or 'en-XA', in dev only
  stale: 'use', // or 'fallback'
  language: 'ts', // or 'js'
  importExtension: '.js', // '.ts' for Node's type stripping, '' for bundler resolution
  require: ['context'],
  extends: [], // presets: 'plain', 'professional', 'friendly', 'technical', 'playful', 'formal', or a team's own
  tone: {}, // notes, formality, areas: over the presets' tone
  kinds: {/* name, action, description, state */},
  surfaces: {/* label, heading, tooltip, ... */},
  lint: {
    extends: 'recommended', // or 'strict'
    plugins: [],
    rules: {},
    areas: {},
    guessed: {}, // severities for text in code whose role was guessed
    docs: {}, // severities for the docs' prose; word-budget and four voice rules off unless set
    reasons: {},
    quotes: {}, // { de: ['»', '«'] }
    banned: [],
    spelling: {},
    concepts: {},
    properNouns: [],
    pathSeparator: '›',
  },
  judge: undefined, // { models, prompt, threshold: 0.5, thresholds, concurrency: 8, unjudged: 'error' }: models for `prosebook judge`
  translate: undefined, // { model, batch: 40, attempts: 2 }: the model for `prosebook translate`
  guide: 'copy/catalog/WRITING.md', // false for none
  native: [], // Rust, Swift, Kotlin, Android, Apple
  extract: {}, // shared: an area for words every feature says
  scan: { dirs: ['src'] }, // and attributes, calls, properties, ignore, roles
  docs: [], // Markdown files, folders and globs --docs reads where it names none
});
```
