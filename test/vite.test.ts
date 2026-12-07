import { expect, test } from 'bun:test';
import { readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { build, createServer, type Plugin } from 'vite';

import type { EntryView } from 'prosebook/tools';

import { SCHEMA_LINE } from '#src/tools/catalog.ts';
import { prosebook } from '#src/vite.ts';
import { fixture, generated, route, type RouteApp } from './fixture.ts';

test('a build ships only the messages the code names', async () => {
  const config = await generated(
    {
      'copy/catalog/app.yaml': [
        'app.used: Used message',
        'app.unused: Unused message',
        'app.status.ok: Status ok',
        'app.status.down: Status down',
      ].join('\n'),
      'copy/locales/de/app.yaml': 'app.used: Benutzte Nachricht\napp.unused: Unbenutzte Nachricht\n',
      'index.html': '<script type="module" src="/src/main.ts"></script>',
      'src/main.ts': [
        "import { createCopy } from 'prosebook';",
        "import { catalog } from './copy/index.ts';",
        'const copy = createCopy(catalog);',
        "const state = location.hash ? 'ok' : 'down';",
        "document.body.textContent = copy.t('app.used') + copy.t(`app.status.${state}`);",
      ].join('\n'),
    },
    { require: [] },
  );
  const outDir = join(config.root, 'dist');
  await build({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    plugins: [prosebook({ config: { require: [] } })],
    resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
    build: { outDir, minify: false },
  });
  const js = readdirSync(join(outDir, 'assets'))
    .map((f) => readFileSync(join(outDir, 'assets', f), 'utf8'))
    .join('\n');
  expect(js).toContain('Used message');
  expect(js).toContain('Benutzte Nachricht');
  expect(js).toContain('Status ok');
  expect(js).toContain('Status down');
  expect(js).not.toContain('Unused message');
  expect(js).not.toContain('Unbenutzte Nachricht');
});

test("a lazy locale's placeholder is filled where it's read, not in a binding Rollup names after it", async () => {
  const config = await generated(
    {
      'copy/catalog/app.yaml': 'app.used: Used message\n',
      'copy/locales/de/app.yaml': 'app.used: Benutzte Nachricht\n',
      'index.html': '<script type="module" src="/src/main.ts"></script>',
      'src/main.ts': [
        "import { createCopy } from 'prosebook';",
        "import { catalog } from './copy/index.ts';",
        "document.body.textContent = createCopy(catalog).t('app.used');",
      ].join('\n'),
    },
    { require: [] },
  );
  const [plugin] = prosebook({ config: { require: [] } }) as [Plugin];
  await build({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    plugins: [plugin],
    resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
    build: { outDir: join(config.root, 'dist'), minify: false },
  });
  // Rollup's SSR output, unminified, where Rolldown names it `de_default`.
  const chunk = 'const __PROSEBOOK_LOCALE_0__$1 = __PROSEBOOK_LOCALE_0__;\nexport { __PROSEBOOK_LOCALE_0__$1 as default };\n';
  const { code } = (plugin.renderChunk as (code: string) => { code: string })(chunk);
  expect(code).toStartWith('const __PROSEBOOK_LOCALE_0__$1 = (() => {');
  // A locale's messages, whichever the first placeholder stands for.
  expect(code).toMatch(/"app.used": "(Used message|Benutzte Nachricht)"/);
  expect(code).toContain('export { __PROSEBOOK_LOCALE_0__$1 as default };');
});

test('a build leaves the pseudo-locale out, which the generated files keep', async () => {
  const config = await generated(
    {
      'copy/catalog/app.yaml': 'app.used: Used message\n',
      'copy/locales/de/app.yaml': 'app.used: Benutzte Nachricht\n',
      'index.html': '<script type="module" src="/src/main.ts"></script>',
      'src/main.ts': [
        "import { createCopy } from 'prosebook';",
        "import { catalog } from './copy/index.ts';",
        "document.body.textContent = createCopy(catalog).t('app.used') + catalog.locales.join();",
      ].join('\n'),
    },
    { require: [], pseudo: 'en-XA' },
  );
  const outDir = join(config.root, 'dist');
  await build({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    plugins: [prosebook({ config: { require: [], pseudo: 'en-XA' } })],
    resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
    build: { outDir, minify: false },
  });
  expect(readFileSync(join(config.root, 'src/copy/index.ts'), 'utf8')).toContain('locales: ["en", "de", "en-XA"]');
  const assets = readdirSync(join(outDir, 'assets'));
  const js = assets.map((f) => readFileSync(join(outDir, 'assets', f), 'utf8')).join('\n');
  expect(js).toContain('Benutzte Nachricht');
  expect(js).not.toContain('en-XA');
  expect(js).not.toContain('⟦');
});

test('a split build loads each area with the code that reads it, and each lazy locale by area', async () => {
  const config = await generated(
    {
      'copy/catalog/app.yaml': 'app.title: Shop front\napp.unused: Unused message\n',
      'copy/catalog/cart.yaml': 'cart.title: Cart page\n',
      'copy/catalog/promo.yaml': 'promo.banner: Promo banner\n',
      'copy/locales/de/app.yaml': 'app.title: Ladenfront\n',
      'copy/locales/de/cart.yaml': 'cart.title: Warenkorbseite\n',
      'src/cart.ts': "export const title = (copy: { t(key: string): string }) => copy.t('cart.title');",
      'src/main.ts': [
        "import { createCopy } from 'prosebook';",
        "import { catalog } from './copy/index.ts';",
        'export async function first(locale: string) {',
        '  const errors: string[] = [];',
        '  const copy = createCopy(catalog, { locale, onError: (e) => errors.push(e.message) });',
        '  await copy.ready;',
        '  // prosebook-ignore: cart.ts names the key, as an ignored read relies on',
        "  const before = copy.t(['cart', 'title'].join('.') as never);",
        "  const { title } = await import('./cart.ts');",
        "  return [copy.t('app.title'), before, title(copy), copy.t('promo.banner'), ...errors];",
        '}',
        'export async function later(start: string, next: string) {',
        '  const copy = createCopy(catalog, { locale: start });',
        "  const { title } = await import('./cart.ts');",
        '  await copy.setLocale(next);',
        '  return title(copy);',
        '}',
      ].join('\n'),
    },
    { require: [] },
  );
  const outDir = join(config.root, 'dist');
  await build({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    plugins: [prosebook({ config: { require: [] }, split: true, keep: ['promo.*'] })],
    resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
    build: { outDir, minify: false, lib: { entry: join(config.root, 'src', 'main.ts'), formats: ['es'], fileName: 'main' } },
  });
  const files = new Map(readdirSync(outDir).map((f) => [f, readFileSync(join(outDir, f), 'utf8')]));
  const holding = (text: string) => [...files].filter(([, js]) => js.includes(text)).map(([f]) => f);
  // The shell and the areas `keep` names ship in the entry; the cart ships beside the code reading it.
  expect(holding('Shop front')).toEqual(['main.js']);
  expect(holding('Promo banner')).toEqual(['main.js']);
  expect(holding('Cart page')).toHaveLength(1);
  expect(holding('Cart page')).not.toContain('main.js');
  expect(holding('Unused message')).toEqual([]);
  // A lazy locale loads area by area: German for the cart is a file of its own.
  const [cartDe] = holding('Warenkorbseite');
  expect(holding('Warenkorbseite')).toHaveLength(1);
  expect(files.get(cartDe!)).not.toContain('Ladenfront');

  const main = (await import(join(outDir, 'main.js'))) as {
    first: (locale: string) => Promise<string[]>;
    later: (start: string, next: string) => Promise<string>;
  };
  // In German from the first render of the code that reads the cart; before it loads, a read is reported.
  expect(await main.first('de')).toEqual([
    'Ladenfront',
    'cart.title',
    'Warenkorbseite',
    'Promo banner',
    "the cart area has not loaded: name one of its keys in the module that reads it, or keep it: `keep: ['cart.*']`",
  ]);
  expect(await main.later('en', 'de')).toBe('Warenkorbseite');
});

test('a split build ships each key of an area with the code naming it, so the shell carries only its own', async () => {
  const config = await generated(
    {
      'copy/catalog/app.yaml': 'app.title: Shop front\napp.cart: Cart heading\napp.status.open: Status open\n',
      'copy/locales/de/app.yaml': 'app.title: Ladenfront\napp.cart: Warenkorbkopf\napp.status.open: Status offen\n',
      'src/cart.ts': [
        'export const heading = (copy: { t(key: string): string }, state: string) =>',
        "  [copy.t('app.cart'), copy.t(`app.status.${state}`)];",
      ].join('\n'),
      'src/main.ts': [
        "import { createCopy } from 'prosebook';",
        "import { catalog } from './copy/index.ts';",
        'export async function page(locale: string) {',
        '  const errors: string[] = [];',
        '  const copy = createCopy(catalog, { locale, onError: (e) => errors.push(e.message) });',
        '  await copy.ready;',
        "  const { heading } = await import('./cart.ts');",
        "  return [copy.t('app.title'), ...heading(copy, 'open'), ...errors];",
        '}',
      ].join('\n'),
    },
    { require: [] },
  );
  const outDir = join(config.root, 'dist');
  await build({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    plugins: [prosebook({ config: { require: [] }, split: true })],
    resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
    build: { outDir, minify: false, lib: { entry: join(config.root, 'src', 'main.ts'), formats: ['es'], fileName: 'main' } },
  });
  const files = new Map(readdirSync(outDir).map((f) => [f, readFileSync(join(outDir, f), 'utf8')]));
  const holding = (text: string) => [...files].filter(([, js]) => js.includes(text)).map(([f]) => f);
  // The shell's key ships in the entry; the route's keys, the template's too, ship beside the route alone.
  expect(holding('Shop front')).toEqual(['main.js']);
  expect(holding('Cart heading')).toHaveLength(1);
  expect(holding('Cart heading')).not.toContain('main.js');
  expect(holding('Status open')).toEqual(holding('Cart heading'));
  // A lazy locale still loads the area in one file, for both parts.
  expect(holding('Warenkorbkopf')).toEqual(holding('Ladenfront'));

  const main = (await import(join(outDir, 'main.js'))) as { page: (locale: string) => Promise<string[]> };
  expect(await main.page('en')).toEqual(['Shop front', 'Cart heading', 'Status open']);
  expect(await main.page('de')).toEqual(['Ladenfront', 'Warenkorbkopf', 'Status offen']);
});

test('a split build with every locale shipped waits on nothing, so its parts merge into the chunks naming them', async () => {
  const config = await generated(
    {
      'copy/catalog/app.yaml': 'app.title: Shop front\napp.cart: Cart heading\n',
      'src/cart.ts': "export const heading = (copy: { t(key: string): string }) => copy.t('app.cart');",
      'src/main.ts': [
        "import { createCopy } from 'prosebook';",
        "import { catalog } from './copy/index.ts';",
        'export async function page() {',
        '  const copy = createCopy(catalog);',
        "  const { heading } = await import('./cart.ts');",
        "  return [copy.t('app.title'), heading(copy)];",
        '}',
      ].join('\n'),
    },
    { require: [] },
  );
  const outDir = join(config.root, 'dist');
  await build({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    plugins: [prosebook({ config: { require: [] }, split: true })],
    resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
    build: { outDir, minify: false, lib: { entry: join(config.root, 'src', 'main.ts'), formats: ['es'], fileName: 'main' } },
  });
  const files = new Map(readdirSync(outDir).map((f) => [f, readFileSync(join(outDir, f), 'utf8')]));
  const holding = (text: string) => [...files].filter(([, js]) => js.includes(text)).map(([f]) => f);
  // Each part ships in the chunk of the code naming it, as no module of its own.
  expect(holding('Shop front')).toEqual(['main.js']);
  expect(holding('Cart heading')).toEqual(holding('heading = '));
  expect([...files.values()].join('\n')).not.toMatch(/await addArea/);

  const main = (await import(join(outDir, 'main.js'))) as { page: () => Promise<string[]> };
  expect(await main.page()).toEqual(['Shop front', 'Cart heading']);
});

test.each([false, true])(
  'a build for the browser, split %p, ships no key only a server reads, which a server build keeps',
  async (split) => {
    const config = await generated(
      {
        'copy/catalog/app.yaml': 'app.title: Shop front\napp.secret: Server secret\n',
        'copy/catalog/api.yaml': 'api.not-found: Nothing here\n',
        // The contract names its errors' keys, which the server reads and the page never does.
        'src/contract.ts': "export const errors = { NOT_FOUND: 'api.not-found', SECRET: 'app.secret' };",
        'src/main.ts': [
          "import { createCopy } from 'prosebook';",
          "import { catalog } from './copy/index.ts';",
          "import { errors } from './contract.ts';",
          'export async function page() {',
          '  const copy = createCopy(catalog);',
          '  await copy.ready;',
          "  return [copy.t('app.title'), Object.keys(errors).length];",
          '}',
          'export function render(key: string) {',
          '  // prosebook-ignore: the contract names every key it reads',
          '  return createCopy(catalog).t(key as never);',
          '}',
        ].join('\n'),
      },
      { require: [] },
    );
    const shared = {
      root: config.root,
      logLevel: 'silent' as const,
      configFile: false as const,
      plugins: [prosebook({ config: { require: [] }, split, serverOnly: ['api.*', 'app.secret'] })],
      resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
    };
    const client = join(config.root, 'dist', 'client');
    const entry = join(config.root, 'src', 'main.ts');
    await build({ ...shared, build: { outDir: client, minify: false, lib: { entry, formats: ['es'], fileName: 'main' } } });
    const js = readdirSync(client)
      .map((f) => readFileSync(join(client, f), 'utf8'))
      .join('\n');
    expect(js).toContain('Shop front');
    expect(js).not.toContain('Nothing here');
    expect(js).not.toContain('Server secret');
    // No module of the area only a server reads loads in the page.
    expect(js).not.toMatch(/"src\/copy", "api/);
    const main = (await import(join(client, 'main.js'))) as { page: () => Promise<[string, number]> };
    expect(await main.page()).toEqual(['Shop front', 2]);

    const server = join(config.root, 'dist', 'server');
    await build({ ...shared, build: { outDir: server, minify: false, ssr: entry } });
    const { render } = (await import(join(server, 'main.js'))) as { render: (key: string) => string };
    expect([render('api.not-found'), render('app.secret')]).toEqual(['Nothing here', 'Server secret']);
  },
);

test("a split build loads a lazy locale's areas in one file per chunk", async () => {
  const config = await generated(route, { require: [] });
  const outDir = join(config.root, 'dist');
  await build({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    plugins: [prosebook({ config: { require: [] }, split: true })],
    resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
    build: { outDir, minify: false, lib: { entry: join(config.root, 'src', 'main.ts'), formats: ['es'], fileName: 'main' } },
  });
  const files = new Map(readdirSync(outDir).map((f) => [f, readFileSync(join(outDir, f), 'utf8')]));
  const holding = (text: string) => [...files].filter(([, js]) => js.includes(text)).map(([f]) => f);
  // The route's three areas, read in two of its modules, are one file in German; the shell's two another.
  expect(holding('Warenkorbseite')).toHaveLength(1);
  expect(holding('Jetzt zahlen')).toEqual(holding('Warenkorbseite'));
  expect(holding('Lieferung')).toEqual(holding('Warenkorbseite'));
  expect(holding('Ladenfront')).toHaveLength(1);
  expect(holding('Startseite')).toEqual(holding('Ladenfront'));
  expect(holding('Kontoseite')).toHaveLength(1);
  expect(holding('Kontoseite')).not.toEqual(holding('Warenkorbseite'));

  const main = (await import(join(outDir, 'main.js'))) as RouteApp;
  expect(await main.cart('en', 'de')).toEqual(['Ladenfront', 'Startseite', 'Warenkorbseite', 'Jetzt zahlen', 'Lieferung', 'Ladenfront']);
  expect(await main.account('de')).toBe('Kontoseite');
});

test('the server build after a split client lists its area files, which a copy hands on as it reads', async () => {
  const config = await generated(
    {
      ...route,
      'src/server.ts': [
        "import { createCopy } from 'prosebook';",
        "import { catalog } from './copy/index.ts';",
        'export async function render(locale: string, keys: string[]) {',
        '  const files: string[] = [];',
        '  const copy = createCopy(catalog, { locale, preload: (href) => files.push(href) });',
        '  await copy.ready;',
        '  for (const key of keys) copy.t(key as never);',
        '  return files;',
        '}',
      ].join('\n'),
    },
    { require: [] },
  );
  const shared = {
    root: config.root,
    logLevel: 'silent' as const,
    configFile: false as const,
    // The server reads keys it is handed, which a pruned build would refuse.
    plugins: [prosebook({ config: { require: [] }, split: true, prune: false })],
    resolve: { alias: [{ find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') }] },
  };
  const client = join(config.root, 'dist', 'client');
  await build({
    ...shared,
    build: { outDir: client, minify: false, lib: { entry: join(config.root, 'src', 'main.ts'), formats: ['es'], fileName: 'main' } },
  });
  const server = join(config.root, 'dist', 'server');
  await build({ ...shared, build: { outDir: server, minify: false, ssr: join(config.root, 'src', 'server.ts') } });

  const { render } = (await import(join(server, 'server.js'))) as { render: (locale: string, keys: string[]) => Promise<string[]> };
  // The route's areas share a file, which the copy hands on once; the shell's is another.
  const files = await render('de', ['cart.title', 'checkout.pay', 'app.title', 'shipping.title']);
  expect(files).toHaveLength(2);
  const text = (href: string) => readFileSync(join(client, href), 'utf8');
  expect(['Warenkorbseite', 'Jetzt zahlen', 'Lieferung'].every((s) => text(files[0]!).includes(s))).toBe(true);
  expect(text(files[1]!)).toContain('Ladenfront');
  expect(await render('en', ['cart.title', 'app.title'])).toEqual([]);
});

test('in dev, a split catalog serves each area its generated locales whole, imported by the modules that name its keys', async () => {
  const config = fixture({
    'copy/catalog/app.yaml': 'app.title: Shop\n',
    'copy/catalog/cart.yaml': 'cart.title: Cart\n',
    'copy/locales/de/cart.yaml': 'cart.title: Warenkorb\n',
  });
  const plugin = prosebook({ config: { require: [] }, split: true, inspect: false })[0] as Plugin;
  type Hook = (...args: unknown[]) => unknown;
  await (plugin.configResolved as Hook)({ command: 'serve', base: '/', root: config.root, plugins: [] });
  (plugin.buildStart as Hook).call({});
  const transform = (code: string, id: string, ssr = false) =>
    ((plugin.transform as { handler: Hook }).handler(code, join(config.root, id).replaceAll('\\', '/'), { ssr }) as { code: string } | null)
      ?.code;
  const load = (id: string, ssr = false) => (plugin.load as Hook)(id, { ssr }) as string | null;

  const out = join(config.root, 'src', 'copy').replaceAll('\\', '/');
  expect(load(join(out, 'index.ts'))).toContain('"split":{"id":"src/copy","areas":["app","cart"]}');
  expect(load(join(out, 'index.ts'), true)).toBeNull();
  const area = load('\0prosebook/area/cart')!;
  expect(area).toContain(`import m0 from "${out}/en.ts";`);
  expect(area).toContain(`await addArea("src/copy", "cart", { "en": m0 }, { "de": () => import("${out}/de.ts") });`);

  const code = "const a = t('cart.title');\nconst b = t(`app.${id}`);";
  expect(transform(code, 'src/page.ts')).toBe(`${code}\nimport "virtual:prosebook/area/app";import "virtual:prosebook/area/cart";\n`);
  expect(transform(code, 'src/page.ts', true)).toBeUndefined();
  expect(transform("<script setup>\nt('cart.title')\n</script>\n<p />", 'src/Page.vue')).toBe(
    `<script setup>\nt('cart.title')\n;import "virtual:prosebook/area/cart";</script>\n<p />`,
  );
});

const ALIASES = [
  { find: /^prosebook$/, replacement: join(import.meta.dir, '..', 'src', 'index.ts') },
  { find: /^prosebook\/react$/, replacement: join(import.meta.dir, '..', 'src', 'react', 'index.tsx') },
];

test('a strict build fails on a read whose key it cannot see, unless the line is marked', async () => {
  const files = (marked: boolean) => ({
    'copy/catalog/app.yaml': 'app.a: A\napp.b: B\n',
    'index.html': '<script type="module" src="/src/main.tsx"></script>',
    'src/main.tsx': [
      "import { createCopy } from 'prosebook';",
      "import { Text } from 'prosebook/react';",
      "import { catalog } from './copy/index.ts';",
      'const copy = createCopy(catalog);',
      "const keys = ['app.a', 'app.b'] as const;",
      'const key: (typeof keys)[number] = keys[location.hash.length % 2]!;',
      ...(marked ? ['// prosebook-ignore: every key is in the array above'] : []),
      'document.title = copy.t(key);',
      'export const el = <Text id={key} />;',
    ].join('\n'),
  });
  /** The build's error, or nothing when it succeeds. */
  const run = async (marked: boolean, prune?: 'loose') => {
    const config = await generated(files(marked), { require: [] });
    try {
      await build({
        root: config.root,
        logLevel: 'silent',
        configFile: false,
        plugins: [prosebook({ config: { require: [] }, prune })],
        resolve: { alias: ALIASES },
        build: { outDir: join(config.root, 'dist'), minify: false },
      });
      return '';
    } catch (e) {
      return String(e);
    }
  };
  // Lines and JSX as written: the reads are found before TypeScript and JSX are compiled away.
  expect(await run(false)).toMatch(
    /2 read\(s\) whose key the build can't see[^]*src\/main.tsx:7:18 {2}copy\.t\(key\)\n {2}src\/main.tsx:8:19 {2}<Text id=\{key\} \/>\n/,
  );
  expect(await run(true)).toMatch(/1 read\(s\)[^]*:\n {2}src\/main.tsx:9:19 {2}<Text id=\{key\} \/>\n/);
  expect(await run(false, 'loose')).toBe('');
});

test('with root, an app beside the catalog reads its config and bundles its catalog', async () => {
  const shared = await generated({
    'prosebook.config.json': JSON.stringify({ require: [] }),
    'copy/catalog/app.yaml': 'app.a: Shared title\n',
    'app/index.html': '<script type="module" src="/main.ts"></script>',
    'app/main.ts':
      "import { createCopy } from 'prosebook';\nimport { catalog } from '../src/copy/index.ts';\ndocument.title = createCopy(catalog).t('app.a');",
  });
  await build({
    root: join(shared.root, 'app'),
    logLevel: 'silent',
    configFile: false,
    plugins: [prosebook({ root: '..' })],
    resolve: { alias: ALIASES },
    build: { outDir: join(shared.root, 'dist'), minify: false },
  });
  const assets = join(shared.root, 'dist', 'assets');
  expect(
    readdirSync(assets)
      .map((f) => readFileSync(join(assets, f), 'utf8'))
      .join('\n'),
  ).toContain('Shared title');
});

test("in dev, the index brings the hot hooks and the record of reads to the page, the generated modules accept their updates, and deictic's copy inspector edits entries, undoably", async () => {
  const config = fixture({
    'copy/catalog/app.yaml': `${SCHEMA_LINE}\napp.used: Used message\n`,
    'src/App.tsx': 'export const App = () => <h1>{t("app.used")}</h1>;\n',
    'index.html': '<html><head></head><body></body></html>',
  });
  const server = await createServer({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    server: { port: 0 },
    plugins: [prosebook({ config: { require: [] } })],
  });
  try {
    await server.listen();
    // In the browser only: a server render's copies are made per request, and it has no page.
    expect((await server.transformRequest('/src/copy/index.ts'))?.code).toContain('import "/@id/__x00__prosebook/dev"');
    expect((await server.transformRequest('/src/copy/index.ts', { ssr: true }))?.code).not.toContain('prosebook/dev');
    const origin = server.resolvedUrls!.local[0]!;
    const dev = await (await fetch(`${origin}@id/__x00__prosebook/dev`)).text();
    expect(dev).toContain('globalThis.__PROSEBOOK_HOT__ ??= new Set()');
    expect(dev).toContain('listenForReads();');
    // deictic's client, which its plugin imports only from JSX modules: a Vue or Svelte page has none.
    expect(dev).toContain('import "/@id/__x00__deictic/client"');
    expect(await (await fetch(new URL(/from "([^"]+)"/.exec(dev)![1]!, origin))).text()).toContain('function listen');
    expect(await (await fetch(`${origin}src/copy/en.ts`)).text()).toContain('update("en", next.default)');
    expect(await (await fetch(`${origin}src/copy/index.ts`)).text()).toContain('next.catalog.locales.join() !== catalog.locales.join()');
    // deictic marks the app's elements, and its client starts the overlay with the Copy tab.
    expect((await server.transformRequest('/src/App.tsx'))?.code).toContain('src/App.tsx:1:26');
    // The page half by its package's path, as Vite resolves it: `dist` once built, the source before.
    expect(await (await fetch(`${origin}@id/__x00__deictic/client`)).text()).toMatch(/prosebook\/(dist|src)\/deictic\/client\.[jt]s/);

    const routes = `${origin}__deictic/plugins/prosebook/`;
    const missing = await fetch(`${routes}place?key=app.gone&locale=en`);
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain('no entry for "app.gone"');
    expect(await (await fetch(`${routes}place?key=app.used&locale=en`)).json()).toEqual({
      file: 'copy/catalog/app.yaml',
      line: 2,
      column: 1,
    });

    const read = (await (await fetch(`${routes}entry?key=app.used`)).json()) as EntryView;
    expect(read.fields.message).toBe('Used message');
    const post = (url: string, body: object, headers: Record<string, string> = { Origin: origin.replace(/\/$/, '') }) =>
      fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
    expect(read.findings).toEqual([]);
    // Checked unsaved, as the tab does while typing: lint's findings come back, with each fix made.
    const typed = await post(`${routes}entry`, { key: 'app.used', fields: { ...read.fields, message: 'Used  message' } });
    const { view } = (await typed.json()) as { view: EntryView };
    expect(view.findings.map((f) => [f.rule, f.at, f.fixed])).toEqual([['whitespace', { start: 4, end: 6 }, 'Used message']]);
    const catalog = () => readFileSync(join(config.root, 'copy/catalog/app.yaml'), 'utf8');
    expect(catalog()).toBe(`${SCHEMA_LINE}\napp.used: Used message\n`);

    const target = { loc: { file: 'src/App.tsx', line: 1, column: 26 }, tag: 'h1' };
    const apply = (message: string, headers?: Record<string, string>) =>
      post(
        `${origin}__deictic/apply`,
        { plugin: 'prosebook', target, op: { key: 'app.used', fields: { ...read.fields, message } } },
        headers,
      );
    expect((await apply('Still used', { Origin: 'https://elsewhere.example' })).status).toBe(403);
    expect((await apply('Broken {')).status).toBe(422);
    expect((await apply('Still used')).status).toBe(200);
    expect(catalog()).toBe(`${SCHEMA_LINE}\napp.used: Still used\n`);
    expect((await post(`${origin}__deictic/undo`, { plugin: 'prosebook', target })).status).toBe(200);
    expect(catalog()).toBe(`${SCHEMA_LINE}\napp.used: Used message\n`);
  } finally {
    await server.close();
  }
});

test("in dev, a catalog file another plugin watches is prosebook's, so that plugin doesn't reload the page for it", async () => {
  const config = fixture({
    'prosebook.config.mjs': 'export default { require: [] };\n',
    'copy/catalog/app.yaml': `${SCHEMA_LINE}\napp.a: A\n`,
    'src/app.css': 'p { color: red }\n',
    'index.html': '<html><head></head><body></body></html>',
  });
  const catalog = join(config.root, 'copy/catalog/app.yaml');
  const lock = join(config.root, 'copy/lock.json');
  // As `@tailwindcss/vite` does: each file it scans is watched by the CSS, and a change to one no module holds reloads.
  const seen: number[] = [];
  const scanner: Plugin = {
    name: 'scanner',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('.css')) return null;
      this.addWatchFile(catalog);
      this.addWatchFile(lock);
      return code;
    },
    hotUpdate({ file, modules }) {
      if (file.endsWith('.yaml') || file.endsWith('lock.json')) seen.push(modules.length);
    },
  };
  const server = await createServer({
    root: config.root,
    logLevel: 'silent',
    configFile: false,
    server: { port: 0 },
    plugins: [scanner, prosebook()],
  });
  try {
    await server.listen();
    await server.transformRequest('/src/app.css');
    writeFileSync(catalog, `${SCHEMA_LINE}\napp.a: Edited\n`);
    server.watcher.emit('change', catalog);
    server.watcher.emit('change', lock);
    for (let i = 0; i < 100 && seen.length < 2; i++) await Bun.sleep(20);
    // Once per environment the file is in, and again as the lock is written: never with a module to reload.
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((n) => n > 0)).toEqual([]);
    expect(readFileSync(join(config.root, 'src/copy/en.ts'), 'utf8')).toContain('Edited');
  } finally {
    await server.close();
  }
});

test('in dev, an edit to the config file restarts the server, and later catalog edits generate with the new config', async () => {
  const config = fixture({
    'prosebook.config.mjs': 'export default { require: [] };\n',
    'copy/catalog/app.yaml': `${SCHEMA_LINE}\napp.a: A\n`,
    'index.html': '<html><head></head><body></body></html>',
  });
  const read = (path: string) => readFileSync(join(config.root, path), 'utf8');
  const until = async (done: () => boolean) => {
    for (let i = 0; i < 250 && !done(); i++) await Bun.sleep(20);
    expect(done()).toBe(true);
  };
  const said: string[] = [];
  const quiet = () => {};
  const customLogger = {
    info: (m: string) => said.push(m),
    warn: quiet,
    warnOnce: quiet,
    error: quiet,
    clearScreen: quiet,
    hasErrorLogged: () => false,
    hasWarned: false,
  };
  const server = await createServer({ root: config.root, customLogger, configFile: false, server: { port: 0 }, plugins: [prosebook()] });
  try {
    await server.listen();
    expect(read('src/copy/index.ts')).not.toContain('price');
    const file = join(config.root, 'prosebook.config.mjs');
    writeFileSync(file, "export default { require: [], formats: { number: { price: { style: 'currency', currency: 'EUR' } } } };\n");
    // A file changed within the clock's resolution would read as the module already imported.
    utimesSync(file, new Date(Date.now() + 10_000), new Date(Date.now() + 10_000));
    await until(() => said.includes('server restarted.'));
    expect(read('src/copy/index.ts')).toContain('price');
    // The new server's watcher is still reading the folder, so the edit is handed to it.
    const catalog = join(config.root, 'copy/catalog/app.yaml');
    writeFileSync(catalog, `${SCHEMA_LINE}\napp.a: Edited\n`);
    server.watcher.emit('change', catalog);
    expect(read('src/copy/en.ts')).toContain('Edited');
    expect(read('src/copy/index.ts')).toContain('price');
  } finally {
    await server.close();
  }
}, 20_000);
