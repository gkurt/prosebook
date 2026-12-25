# <img src="https://prosebook.dev/icon.svg" width="40" height="40" alt="" align="top"> prosebook

Every string your app shows, in one typed catalog. For React, React Native, Preact, Vue, Svelte, Solid and any JavaScript.

[Homepage](https://prosebook.dev/) · [Try it](https://prosebook.dev/#try) · [API reference](API.md)

The words live in YAML, one entry per string, with the context a translator needs beside them. The code
holds only keys, so changing what the app says is an edit to the catalog, not to the code.

```yaml
# copy/catalog/cart.yaml
cart.items:
  kind: state
  surface: status
  context: Under the cart heading, counts what is in the cart.
  args:
    count: how many items are in the cart
  en: '{count, plural, =0 {Your cart is empty.} one {# item in your cart.} other {# items in your cart.}}'
```

```tsx
const { t } = useCopy();
<p>{t('cart.items', { count })}</p>; // "3 items in your cart."
```

- **Typed.** A missing key, a misspelled key or a missing argument is a type error, and completing a key shows its text.
- **Compiled.** ICU MessageFormat or MessageFormat 2, compiled to plain functions. No parser ships; the runtime is under 4.8 KB gzipped.
- **Checked.** Placeholders that drift between the source and a translation fail the build, and a translation whose source
  changed is marked stale.
- **Pruned.** Vite, Next.js, webpack, Rspack, Metro, Bun and Astro builds ship only the messages the code reads; all but Metro
  can split them by route.
- **Times as times.** `{at, relative}` says "5 minutes ago" from the time itself, and every binding keeps it fresh, as
  `<Text>` or as a string from `t`: [relative times](API.md#relative-times).
- **Numbers by size.** A named format's `ladder` shows "512B", "1.5 kB", "1 MB", and a list's `separator` joins items into one
  line, "Ann · Draft": [named formats](API.md#named-formats).
- **Written well.** A lint holds the words to a writing guide: word budgets, periods, case, plurals, punctuation per language.
- **Native too.** The same catalog generates Rust, Swift and Kotlin, and Android's and Apple's string resources.

## Quick start

To see what prosebook finds in a codebase before setting anything up, run `npx prosebook lint` in the codebase. When the
codebase has no config and no catalog, the command lints the [text in the code](API.md#without-a-catalog) under the strict
rules, and writes nothing.

```bash
bun add prosebook
bunx prosebook init       # prosebook.config.ts, copy/catalog/app.yaml, the bundler's config, and deictic
bunx prosebook generate   # src/copy/ (copy/generated/ with no src): a module per locale, and the types
```

With a bundler, the dev server generates on start and on every catalog edit, and the page updates in place:

```ts
// vite.config.ts
import { prosebook } from 'prosebook/vite';

export default defineConfig({ plugins: [react(), prosebook()] });
```

```ts
// next.config.ts
import { withProsebook } from 'prosebook/next';

export default withProsebook({/* your Next config */});
```

```toml
# bunfig.toml
[serve.static]
plugins = ["prosebook/bun"]
```

`generate --check` compares what it writes byte for byte. The modules and `WRITING.md` carry the comments that keep linters
and formatters off them; keep `copy/catalog/catalog.schema.json`, which can't, and ideally `src/copy/` out of yours
([why](API.md#integrations)). See [Integrations](API.md#integrations) for Next.js, [webpack and Rspack](API.md#webpack-and-rspack),
[React Native and Expo](API.md#react-native-and-expo), Bun, [Astro](API.md#astro) and shared catalogs.

## Reading messages

```tsx
import { createCopy, preferredLocales } from 'prosebook';
import { CopyProvider, Text, useCopy } from 'prosebook/react';
import { catalog } from './copy';

const copy = createCopy(catalog, { locale: preferredLocales() });

root.render(
  <CopyProvider copy={copy} tags={{ link: (chunks) => <a href="/terms">{chunks}</a> }}>
    <App />
  </CopyProvider>,
);

function Cart({ count }: { count: number }) {
  const { t, rich, setLocale } = useCopy();
  return (
    <>
      <h2>{t('cart.title')}</h2>
      <Text id="cart.items" values={{ count }} />
      <p>{rich('cart.terms')}</p>
      <button onClick={() => setLocale('de')}>Deutsch</button>
    </>
  );
}
```

| Framework         | Import                   | Reference                                   |
| ----------------- | ------------------------ | ------------------------------------------- |
| React             | `prosebook/react`        | [React](API.md#react)                       |
| Server Components | `prosebook/react/server` | [On a server](API.md#on-a-server)           |
| Preact            | `prosebook/preact`       | [Preact](API.md#preact)                     |
| Vue               | `prosebook/vue`          | [Vue](API.md#vue)                           |
| Svelte 5          | `prosebook/svelte`       | [Svelte](API.md#svelte)                     |
| Solid             | `prosebook/solid`        | [Solid](API.md#solid)                       |
| Anything else     | `prosebook`              | [Plain JavaScript](API.md#plain-javascript) |

## Writing messages

```yaml
en: 'Hello, {name}.'
en: '{n, plural, one {# file} other {# files}}'
en: '{mode, select, dark {Dark} other {Light}}'
en: 'Total: {total, number, ::currency/EUR}'
en: '{when, date, medium} at {when, time, short}'
en: 'Ran {tools, list} in {took, duration}' # "Ran grep, sed, and awk in 3 min, 5 sec"
en: 'By checking out you agree to our <link>terms</link>.'
```

Each placeholder's type comes from the message: `n: number`, `mode: 'dark' | (string & {})`, `when: Date | number`, `tools: readonly string[]`. Set
`messageFormat: 2` to write [MessageFormat 2](API.md#messageformat-2) instead, name formats used across the app once in
the config with [named formats](API.md#named-formats), and use a name in other messages with
[`{app.title, entry}`](API.md#names-in-other-messages).

## Translating

Translations hold only `key: translation`; the context stays in the catalog.

```yaml
# copy/locales/de/cart.yaml
cart.items: '{count, plural, =0 {Dein Warenkorb ist leer.} other {# Artikel im Warenkorb.}}'
```

```bash
prosebook status              # coverage and stale translations per locale
prosebook todo de > de.yaml   # what German is missing, with context
prosebook todo de --prompt    # the same, as a prompt for a model
prosebook translate de        # or ask the config's model, each reply checked first
prosebook import de de.yaml   # written back, each entry checked first
prosebook export de de.xlf    # XLIFF 2.0 or JSON for a translation tool
```

## Checking

```bash
prosebook lint      # the words against the writing rules (--fix)
prosebook scan      # hardcoded text, and keys no code reads
prosebook find "Save" # the entries that say it already, before adding one
prosebook extract   # move hardcoded JSX text into the catalog
prosebook check     # all of it, for CI (--format sarif for code scanning)
```

```text
error copy/catalog/cart.yaml:25:1 cart.add: [no-period] an action ends without a period
error copy/locales/de/cart.yaml:4:1 cart.add: [source-ending] the source ends with a stop, and this does not: end it as the source does
```

Add your own rules as code or as data, scoped by kind, surface, area and locale. What no rule can check goes in
`copy/catalog/WRITING.md`, generated for a coding agent to read before it writes, with [guidelines and checks against the habits of
generated copy](API.md#voice-guidelines), held to the messages and their contexts alike. See [Lint](API.md#lint).

## More features

- [**Inspector**](API.md#inspector): in dev, with [deictic](https://github.com/gkurt/deictic), Alt-click any text on the page to edit its entry there.
- [**Splitting**](API.md#splitting): each route loads only the messages it reads, in every locale.
- [**Rename**](API.md#rename): a key or an area, renamed in the catalog, every translation and the code.
- [**Diff**](API.md#diff): the copy a pull request changes, as words, posted as a comment.
- [**In tests**](API.md#in-tests): `copy.t('cart.checkout')` and `copy.match('cart.items')` from `prosebook/test` find the page's text by key, and `scan --fix` rewrites tests that say it.
- [**GitHub action**](API.md#github-action): `uses: gkurt/prosebook@main` checks the copy on a pull request, shows the findings in code scanning and posts the diff.
- [**Translate**](API.md#translating-with-a-model): `prosebook translate` asks a model for what a locale is missing, and writes only what holds.
- [**Locale in the URL**](API.md#locale-in-the-url): `localeRoutes` reads `/de/cart`, writes a page's URL in another locale, lists `hreflang` alternates and gives the address to redirect to.
- [**Docs**](API.md#docs): `lint --docs` holds the README and the guides to the same rules and guidelines as the copy.
- [**Without a catalog**](API.md#without-a-catalog): the text in the code held to the same rules, for an app that hasn't moved it into a catalog.
- [**Tone**](API.md#tone): `extends: 'friendly'`, or `plain`, `professional`, `technical`, `playful`: a tone said in the writing guide, the translation prompt and to the judge, with the rules that go with it.
- [**Judge**](API.md#judge): each entry held to the guidelines no rule can check by decision models, asking only of what changed, and passed by its author's approval where they're wrong.
- [**Your own AI plan**](API.md#your-own-ai-plan): `claudeJudge()` or `codexJudge()`, and a translator beside each, on your Claude or ChatGPT plan with no API key.
- [**Prosebook's cloud**](API.md#prosebooks-cloud): `prosebook login`, then a judge and a translator with no model key.
- [**Native targets**](API.md#native-targets): Rust, Swift, Kotlin, Android resources and Apple string tables.
- [**Pseudo-locale**](API.md#pseudo-locale): accented, padded text that shows what was missed.
- [**Playground**](API.md#playground): the tools in a browser, over files in memory, as the homepage's demo runs them.

## Examples

Each is a small shop in English, German and the pseudo-locale.

| Example                                              |                                                                     |
| ---------------------------------------------------- | ------------------------------------------------------------------- |
| [`examples/vite`](examples/vite)                     | React with Vite and the inspector; the cart is a lazy route, split. |
| [`examples/preact`](examples/preact)                 | Preact with Vite.                                                   |
| [`examples/vue`](examples/vue)                       | Vue single-file components, typed by `vue-tsc`.                     |
| [`examples/svelte`](examples/svelte)                 | Svelte 5 with runes, typed by `svelte-check`.                       |
| [`examples/solid`](examples/solid)                   | Solid, updating in place on a locale switch.                        |
| [`examples/rspack`](examples/rspack)                 | React with Rspack, pruned in production.                            |
| [`examples/next`](examples/next)                     | Next.js, with server components reading a copy per request.         |
| [`examples/tanstack-start`](examples/tanstack-start) | TanStack Start, rendered on the server in the request's locale.     |
| [`examples/bun`](examples/bun)                       | `Bun.serve` with a React page and the inspector.                    |
| [`examples/node`](examples/node)                     | A Node script prints a receipt, with no framework or bundler.       |

The homepage, [`site`](site), is an Astro site reading its words from a catalog of its own.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
