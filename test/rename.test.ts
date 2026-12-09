import { describe, expect, test } from 'bun:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { generate, loadCatalog } from 'prosebook/tools';

import { SCHEMA_LINE } from '#src/tools/catalog.ts';
import { readLock } from '#src/tools/lock.ts';
import { applyRename, planRename } from '#src/tools/rename.ts';
import { cli, fixture } from './fixture.ts';

const shop = () => {
  const config = fixture(
    {
      'copy/catalog/cart.yaml': [
        SCHEMA_LINE,
        'cart.items: Items in the cart',
        '# The button that ends the visit.',
        'cart.checkout:',
        '  context: A button.',
        '  en: Check out',
        'cart.checkout.hint: Pays securely.',
        '',
      ].join('\n'),
      'prosebook.config.json': '{ "require": [] }',
      'copy/locales/de.yaml': 'cart.items: Artikel im Warenkorb\ncart.checkout: Zur Kasse\n',
      'copy/locales/fr/cart.yaml': 'cart.checkout: Payer\n',
      'src/Cart.tsx': [
        "export const Cart = ({ t, x }) => <p title={t('cart.checkout.hint')}>{t(\"cart.checkout\")}{t('cart.items')}</p>;",
        'export const label = (t, x) => t(`cart.${x}`);',
        "export const hint = (t, x) => t('cart.checkout.' + x);",
        '',
      ].join('\n'),
    },
    { require: [] },
  );
  generate(config);
  return config;
};

const read = (root: string, file: string) => readFileSync(join(root, file), 'utf8');

describe('rename', () => {
  test('a key and the keys under it move to their new area, with translations, lock and code', () => {
    const config = shop();
    const anchors = readLock(config.lock).translations;
    const plan = planRename(config, 'cart.checkout', 'pay.button');
    expect(plan.problems).toEqual([]);
    expect([...plan.keys]).toEqual([
      ['cart.checkout', 'pay.button'],
      ['cart.checkout.hint', 'pay.button.hint'],
    ]);
    // Only the prefix that may reach a renamed key without moving with it is named.
    expect(plan.prefixed).toEqual([{ file: 'src/Cart.tsx', line: 2, prefix: 'cart.' }]);
    applyRename(plan);

    expect(read(config.root, 'copy/catalog/cart.yaml')).toBe(`${SCHEMA_LINE}\ncart.items: Items in the cart\n`);
    expect(read(config.root, 'copy/catalog/pay.yaml')).toBe(
      [
        SCHEMA_LINE,
        '# The button that ends the visit.',
        'pay.button:',
        '  context: A button.',
        '  en: Check out',
        'pay.button.hint: Pays securely.',
        '',
      ].join('\n'),
    );
    expect(read(config.root, 'copy/locales/de.yaml')).toBe('cart.items: Artikel im Warenkorb\npay.button: Zur Kasse\n');
    // A locale's area file the move empties goes, and the new area's takes the translation.
    expect(existsSync(join(config.root, 'copy/locales/fr/cart.yaml'))).toBe(false);
    expect(read(config.root, 'copy/locales/fr/pay.yaml')).toBe('pay.button: Payer\n');
    expect(read(config.root, 'src/Cart.tsx')).toContain(
      "t('pay.button.hint')}>{t(\"pay.button\")}{t('cart.items')}</p>;\nexport const label = (t, x) => t(`cart.${x}`);\nexport const hint = (t, x) => t('pay.button.' + x);",
    );
    const after = readLock(config.lock).translations;
    expect(after['de']?.['pay.button']).toBe(anchors['de']?.['cart.checkout']);
    expect(after['de']?.['cart.checkout']).toBeUndefined();
    expect(after['fr']?.['pay.button']).toBe(anchors['fr']?.['cart.checkout']);

    const catalog = loadCatalog(config);
    expect(catalog.messages.map((m) => m.key)).toEqual(['cart.items', 'pay.button', 'pay.button.hint']);
    expect(catalog.messages[1]!.translations.get('fr')?.text).toBe('Payer');
  });

  test('an area renamed whole takes its prefixes in the code with it', () => {
    const config = shop();
    const plan = planRename(config, 'cart', 'basket');
    expect(plan.prefixed).toEqual([]);
    applyRename(plan);
    expect(existsSync(join(config.root, 'copy/catalog/cart.yaml'))).toBe(false);
    expect(read(config.root, 'copy/catalog/basket.yaml')).toStartWith(`${SCHEMA_LINE}\nbasket.items: Items in the cart\n`);
    expect(read(config.root, 'copy/locales/de.yaml')).toBe('basket.items: Artikel im Warenkorb\nbasket.checkout: Zur Kasse\n');
    expect(read(config.root, 'src/Cart.tsx')).toContain('t(`basket.${x}`)');
    expect(read(config.root, 'src/Cart.tsx')).toContain("t('basket.checkout.' + x)");
  });

  test('a rename that would break the catalog or lose a key writes nothing', () => {
    const config = shop();
    const problems = (from: string, to: string) => planRename(config, from, to).problems.map((p) => p.message);
    expect(problems('cart.total', 'cart.sum')).toEqual(['no key is cart.total or starts with cart.total.: name one the catalog has']);
    expect(problems('cart.checkout', 'cart.items')).toEqual(['cart.items is an entry already: rename or remove it first']);
    expect(problems('cart.items', 'Cart.Items')).toEqual(['Cart.Items is not a key: dotted lowercase, with two segments at least']);
    expect(problems('cart.items', 'items')).toEqual(['items is not a key: dotted lowercase, with two segments at least']);
    expect(problems('cart', 'cart.old')).toEqual(['cart.old is under cart, which moves with it: rename it in two steps']);
  });

  test('lint --fix --unsafe merges each group of duplicates into one entry, in shared where it spans areas', () => {
    const config = fixture(
      {
        'prosebook.config.json': '{ "require": [], "extract": { "shared": "common" } }',
        'copy/catalog/app.yaml': [
          SCHEMA_LINE,
          'app.save:\n  kind: action\n  en: Save',
          'app.store:\n  kind: action\n  en: Save',
          'app.accept:\n  kind: action\n  en: Accept',
          'app.take:\n  kind: action\n  en: Accept',
          '',
        ].join('\n'),
        'copy/catalog/editor.yaml': `${SCHEMA_LINE}\neditor.save:\n  kind: action\n  en: Save\n`,
        // Only one entry of the first group is translated, which the kept one takes; the second differs.
        'copy/locales/de.yaml': 'editor.save: Speichern\napp.accept: Annehmen\napp.take: Übernehmen\n',
        'src/App.tsx': "export const App = ({ t }) => [t('app.store'), t('editor.save'), t('app.save'), t('app.take')];\n",
      },
      { require: [], extract: { shared: 'common' } },
    );
    generate(config);
    const lint = cli(config.root, 'lint');
    // One line for the group, at the entry it keeps.
    expect(lint.stderr).toContain(
      'app.save: [duplicate] 2 entries say this in the same role: move it into common.*, read it in their places, and remove them (app.store and editor.save); prosebook lint --fix --unsafe merges them',
    );
    expect(lint.stderr).not.toContain('app.store: [duplicate]');

    const merged = cli(config.root, 'lint', '--fix', '--unsafe');
    expect(merged.stdout).toContain('merged app.store, editor.save into common.save');
    expect(merged.stderr).toContain('left app.accept, app.take apart: their de translations differ');
    expect(read(config.root, 'copy/catalog/common.yaml')).toBe(`${SCHEMA_LINE}\ncommon.save:\n  kind: action\n  en: Save\n`);
    expect(existsSync(join(config.root, 'copy/catalog/editor.yaml'))).toBe(false);
    expect(read(config.root, 'copy/catalog/app.yaml')).not.toContain('Save');
    expect(read(config.root, 'copy/locales/de.yaml')).toBe('common.save: Speichern\napp.accept: Annehmen\napp.take: Übernehmen\n');
    expect(read(config.root, 'src/App.tsx')).toContain("[t('common.save'), t('common.save'), t('common.save'), t('app.take')]");
    expect(Object.keys(readLock(config.lock).translations['de'] ?? {})).toContain('common.save');
    expect(cli(config.root, 'lint', '--unsafe').stderr).toContain('--unsafe goes with --fix');
  });

  test('lint --fix --unsafe with paths merges only the groups with an entry there, each whole', () => {
    const config = fixture(
      {
        'prosebook.config.json': '{ "require": [] }',
        'copy/catalog/app.yaml': `${SCHEMA_LINE}\napp.save:\n  kind: action\n  en: Save\napp.cancel:\n  kind: action\n  en: Cancel\n`,
        'copy/catalog/billing.yaml': `${SCHEMA_LINE}\nbilling.save:\n  kind: action\n  en: Save\n`,
        'copy/catalog/editor.yaml': `${SCHEMA_LINE}\neditor.cancel:\n  kind: action\n  en: Cancel\n`,
      },
      { require: [] },
    );
    generate(config);
    const merged = cli(config.root, 'lint', '--fix', '--unsafe', 'copy/catalog/billing.yaml');
    expect(merged.stdout).toContain('merged billing.save into app.save');
    expect(merged.stdout).not.toContain('cancel');
    expect(existsSync(join(config.root, 'copy/catalog/billing.yaml'))).toBe(false);
    expect(read(config.root, 'copy/catalog/editor.yaml')).toContain('editor.cancel');
  });

  test('a merged entry is named for its words, keeps every context, and stands apart as the file’s entries do', () => {
    const config = fixture(
      {
        'prosebook.config.json': '{ "require": [], "extract": { "shared": "common" } }',
        'copy/catalog/settings.yaml': [
          SCHEMA_LINE,
          '',
          'settings.password.saving:\n  kind: state\n  context: Under the password form while it saves.\n  en: Saving…',
          '',
          'settings.dismiss:\n  kind: action\n  context: Closes the cookie notice.\n  en: Decline',
          '',
          'settings.title: Settings',
          '',
          'settings.loading:\n  kind: state\n  en: Loading…',
          '',
          'settings.name:\n  kind: name\n  en: Name',
          '',
        ].join('\n'),
        'copy/catalog/editor.yaml': [
          SCHEMA_LINE,
          '',
          'editor.outputs.saving:\n  kind: state\n  context: Beside an output being saved.\n  en: Saving…',
          '',
          'editor.refuse:\n  kind: action\n  context: Closes the cookie notice.\n  en: Decline',
          '',
          'editor.loading:\n  kind: state\n  en: Loading…',
          '',
          'editor.name:\n  kind: name\n  en: Name',
          '',
        ].join('\n'),
        // Keys the words would take: one says other words, one the same words in another role, and one is the group's own.
        'copy/catalog/common.yaml': [
          SCHEMA_LINE,
          '',
          'common.dismiss:\n  kind: action\n  en: Dismiss',
          '',
          'common.loading:\n  kind: name\n  en: Loading…',
          '',
          'common.name:\n  kind: name\n  en: Name',
          '',
        ].join('\n'),
        'src/App.tsx': "export const App = ({ t }) => [t('settings.dismiss'), t('editor.name')];\n",
        // Outside `scan.dirs`, and a test's name that is no read beside a read that is one.
        'e2e/app.spec.ts': [
          "const key = 'editor.outputs.saving';",
          'test(`editor.outputs.${procedure}`, () => {});',
          'expect(copy.t(`editor.outputs.${state}`)).toBe(key);',
          '',
        ].join('\n'),
      },
      { require: [], extract: { shared: 'common' } },
    );
    generate(config);
    const merged = cli(config.root, 'lint', '--fix', '--unsafe');
    expect(merged.stdout).toContain('merged settings.password.saving into common.saving');
    expect(merged.stdout).toContain('merged settings.dismiss into common.decline');
    expect(merged.stdout).toContain('merged settings.loading into common.loading-state');
    expect(merged.stdout).toContain('merged editor.name, settings.name into common.name');
    expect(merged.stderr).not.toContain('apart');
    expect(read(config.root, 'copy/catalog/common.yaml')).toBe(
      [
        SCHEMA_LINE,
        '',
        'common.dismiss:\n  kind: action\n  en: Dismiss',
        '',
        'common.loading:\n  kind: name\n  en: Loading…',
        '',
        'common.name:\n  kind: name\n  en: Name',
        '',
        'common.loading-state:\n  kind: state\n  en: Loading…',
        '',
        'common.saving:\n  kind: state\n  context:\n    - Beside an output being saved.\n    - Under the password form while it saves.\n  en: Saving…',
        '',
        'common.decline:\n  kind: action\n  context: Closes the cookie notice.\n  en: Decline',
        '',
      ].join('\n'),
    );
    expect(read(config.root, 'copy/catalog/settings.yaml')).toBe(`${SCHEMA_LINE}\n\nsettings.title: Settings\n`);
    expect(existsSync(join(config.root, 'copy/catalog/editor.yaml'))).toBe(false);
    expect(read(config.root, 'src/App.tsx')).toContain("[t('common.decline'), t('common.name')]");
    expect(read(config.root, 'e2e/app.spec.ts')).toStartWith("const key = 'common.saving';");
    expect(merged.stderr).toContain('e2e/app.spec.ts:3 reads a key through `editor.outputs.`');
    expect(merged.stderr).not.toContain('e2e/app.spec.ts:2');
  });

  test('the command is a dry run until --write, then regenerates', () => {
    const config = shop();
    const dry = cli(config.root, 'rename', 'cart.items', 'cart.count');
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain('would rename 1 key(s):\n  cart.items → cart.count');
    expect(dry.stdout).toContain('1 reference(s) in 1 code file(s):\n  src/Cart.tsx (1)');
    expect(read(config.root, 'copy/catalog/cart.yaml')).toContain('cart.items:');

    const done = cli(config.root, 'rename', 'cart.items', 'cart.count', '--write');
    expect(done.code).toBe(0);
    expect(read(config.root, 'copy/catalog/cart.yaml')).toContain('cart.count: Items in the cart');
    expect(read(config.root, 'src/copy/en.ts')).toContain('cart.count');
  });
});
