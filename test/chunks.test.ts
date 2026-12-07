import { expect, test } from 'bun:test';

import { splitPlan } from '#src/tools/chunks.ts';
import { generate } from '#src/tools/generate.ts';
import { fixture } from './fixture.ts';

test('areas group as a bundler chunks the modules naming them, by the entries that load them', () => {
  const areas = ['app', 'nav', 'cart', 'checkout', 'help', 'account', 'promo', 'banner', 'orphan'];
  const config = fixture(
    {
      ...Object.fromEntries(areas.map((a) => [`copy/catalog/${a}.yaml`, `${a}.title: ${a}\n`])),
      'src/main.ts': [
        "t('app.title'); t('nav.title');",
        "export const cart = () => import('./cart.ts');",
        'export const account = () => import("./account.ts");',
        // Any module the template names, so none in particular.
        'export const page = (name: string) => import(`./pages/${name}.ts`);',
      ].join('\n'),
      // The shell's area, read in the route too, is in memory whenever the route loads.
      'src/cart.ts': "import { row } from './row.js';\nexport * from './summary';\nt('cart.title'); t('app.title'); row();",
      'src/row.ts': "export const row = () => t('checkout.title');",
      'src/summary/index.ts': "export const help = () => t('help.title');",
      // A type loads no code, and a test loads in no page.
      'src/account.ts': "import type { row } from './row.ts';\nt('account.title');",
      'src/row.test.ts': "import { row } from './row.ts';\nrow();",
    },
    { require: [] },
  );
  const { groups } = splitPlan(config, generate(config), ['promo.*', 'banner.*']);
  expect(Object.fromEntries(groups)).toEqual({
    app: 'app',
    nav: 'app',
    cart: 'cart',
    checkout: 'cart',
    help: 'cart',
    account: 'account',
    orphan: 'orphan',
    banner: 'banner',
    promo: 'banner',
  });
});

test("an area's keys part by the chunks that load the code naming them, and keys no code names part alone", () => {
  const config = fixture(
    {
      'copy/catalog/app.yaml': ['app.both: Both', 'app.cart: Cart', 'app.orphan: Orphan', 'app.title: Title'].join('\n'),
      'copy/catalog/cart.yaml': 'cart.a: A\ncart.b: B\n',
      'src/main.ts': "t('app.title'); t('app.both');\nexport const cart = () => import('./cart.ts');",
      // The shell's key, read in the route too, is in memory whenever the route loads.
      'src/cart.ts': "t('app.cart'); t('app.both'); t('cart.a'); t('cart.b');",
    },
    { require: [] },
  );
  const { parts } = splitPlan(config, generate(config));
  expect(Object.fromEntries(parts)).toEqual({
    'app.both': 'app~0',
    'app.title': 'app~0',
    'app.cart': 'app~1',
    'app.orphan': 'app~2',
    // An area the same chunks read whole is one part, named by its area.
    'cart.a': 'cart',
    'cart.b': 'cart',
  });
});

test("the app's own aliases resolve as its bundler reads them, so a module imported through one loads with its importer", () => {
  const config = fixture(
    {
      'copy/catalog/app.yaml': 'app.a: A\napp.b: B\napp.c: C\napp.d: D\n',
      'package.json': JSON.stringify({ name: 'app', imports: { '#/*': { types: './types/*', default: './src/*' } } }),
      'tsconfig.json': '{\n  // Comments, as a tsconfig may hold.\n  "compilerOptions": { "paths": { "@/*": ["./src/*"] } },\n}\n',
      'src/main.ts': "import '#/head.ts';\nimport '@/foot';\nt('app.a');\nexport const page = () => import('#/page.ts');",
      'src/head.ts': "t('app.b');",
      'src/foot.ts': "t('app.c');",
      'src/page.ts': "t('app.d');",
    },
    { require: [] },
  );
  const { parts } = splitPlan(config, generate(config));
  expect(Object.fromEntries(parts)).toEqual({ 'app.a': 'app~0', 'app.b': 'app~0', 'app.c': 'app~0', 'app.d': 'app~1' });
});
