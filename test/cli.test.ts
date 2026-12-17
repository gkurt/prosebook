import { describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { editEntry, importTranslations } from 'prosebook/tools';

import { cli, fixture } from './fixture.ts';

const read = (root: string, file: string) => readFileSync(join(root, file), 'utf8');

describe('a broken entry', () => {
  const files = {
    'copy/catalog/app.yaml': 'app.title:\n  context: The header.\n  en: My app\n',
    'copy/catalog/cart.yaml': [
      'cart.title:\n  context: The heading of the cart.\n  en: Your cart\n',
      'cart.items:\n  context: Counts the cart.\n  en: "{count, plural, one {# item} other {# items}"\n',
    ].join(''),
    'copy/locales/de.yaml': 'app.title: Meine App\ncart.items: "{count, plural, one {# Artikel} other {# Artikel}}"\n',
    'copy/lock.json': JSON.stringify({ version: 2, sources: {}, translations: { de: { 'cart.items': 'aaaaaaaaaa:bbbbbbbbbb' } } }),
  };

  const leftOut = ', with 1 left out for errors: copy/catalog/cart.yaml cart.items';

  test('is reported, and generate writes the rest of the catalog and fails', () => {
    const { root } = fixture(files);
    const run = cli(root, 'generate');
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('error copy/catalog/cart.yaml cart.items: is not valid ICU MessageFormat');
    expect(run.stderr).toContain("1 error(s) in the catalog: those entries are left out until they're fixed.");
    // Its translation is left out with it, not reported as unused.
    expect(run.stderr).not.toContain('no such key in the catalog');
    const index = read(root, 'src/copy/index.ts');
    expect(index).toContain('"app.title"');
    expect(index).toContain('"cart.title"');
    expect(index).not.toContain('"cart.items"');
    // The lock keeps what it knew of the translations it couldn't read.
    expect(JSON.parse(read(root, 'copy/lock.json')).translations.de['cart.items']).toBe('aaaaaaaaaa:bbbbbbbbbb');
  });

  test('lint, scan, status and check run over the rest, and fail', () => {
    const { root } = fixture(files);
    cli(root, 'generate');
    for (const command of ['lint', 'scan', 'status', 'check']) {
      const run = cli(root, command);
      expect(run.code).toBe(1);
      // Said once, even by check, which renders the catalog for each of its parts.
      expect(run.stderr.split('cart.items: is not valid ICU').length).toBe(2);
    }
    expect(cli(root, 'lint').stdout).toContain(`2 messages pass the writing rules${leftOut}`);
  });

  test('is named in the last line of each command, so a pipe that drops stderr still says it', () => {
    const { root } = fixture(files);
    for (const args of [['generate'], ['generate'], ['generate', '--check'], ['scan'], ['status']])
      expect(cli(root, ...args).stdout.trimEnd()).toEndWith(leftOut);
    rmSync(join(root, 'copy/locales/de.yaml'));
    expect(cli(root, 'status').stdout).toContain(`no translations yet${leftOut}`);
  });

  test("is named after lint's totals, which don't say that warnings alone exit 0", () => {
    const { root } = fixture({
      'copy/catalog/app.yaml': [
        'app.hint:\n  context: A hint.\n  en: Look over there\n',
        "app.build:\n  context: The platform.\n  args: { os: The platform }\n  en: '{os, select, darwin-arm64 {Mac} other {PC}}'\n",
      ].join(''),
    });
    const run = cli(root, 'lint');
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('0 error(s), 1 warning(s)');
    expect(run.stderr).not.toContain('Warnings alone exit 0');
    expect(run.stderr.trimEnd()).toEndWith('This still fails, with 1 left out for errors: copy/catalog/app.yaml app.build');
  });

  test("doesn't stop an edit to another entry, or an import", () => {
    const config = fixture(files);
    const fields = {
      message: 'Your basket',
      translations: {},
      context: ['The heading of the cart.'],
      kind: '',
      surface: '',
      fragment: false,
      args: {},
      comment: '',
      remove: false,
    };
    const edited = editEntry(config, 'cart.title', fields);
    expect(edited.problems).toEqual([]);
    expect([...edited.files.values()][0]).toContain('en: Your basket');
    const imported = importTranslations(config, 'de', 'cart.title: Dein Warenkorb\n');
    expect(imported).toEqual({ written: ['cart.title'], unchanged: [], problems: [] });
  });

  test('an import of thousands of keys writes each file once', () => {
    const keys = Array.from({ length: 2000 }, (_, i) => `app.k${i}`);
    const config = fixture({ 'copy/catalog/app.yaml': keys.map((k, i) => `${k}: Item ${i}\n`).join('') }, { require: [] });
    const started = performance.now();
    const imported = importTranslations(config, 'de', keys.map((k, i) => `${k}: Eintrag ${i}\n`).join(''));
    expect(imported.written).toHaveLength(2000);
    // Parsed and printed once per key, 2,011 keys took 44 s.
    expect(performance.now() - started).toBeLessThan(15_000);
    expect(read(config.root, 'copy/locales/de.yaml')).toContain('app.k1999: Eintrag 1999');
  });

  test('an edit that breaks an entry is still refused', () => {
    const config = fixture(files);
    const imported = importTranslations(config, 'de', 'cart.title: "{oops"\n');
    expect(imported.written).toEqual([]);
    expect(imported.problems.map((p) => p.key)).toEqual(['cart.title']);
    expect(read(config.root, 'copy/locales/de.yaml')).toBe(files['copy/locales/de.yaml']);
  });
});

test('init writes a catalog that generates, with nothing for scan to report', () => {
  const root = join(fixture({}).root, 'fresh');
  mkdirSync(root);
  expect(cli(root, 'init', '--no-install').code).toBe(0);
  expect(read(root, 'copy/catalog/app.yaml')).toContain('# app.title:');
  expect(cli(root, 'generate').code).toBe(0);
  expect(cli(root, 'scan').stdout).toContain('0 hardcoded string(s), 0 formatted in code, 0 unused key(s)');
});

test('init in a project with no src scans from its root and generates beside the catalog', () => {
  const root = join(fixture({}).root, 'next');
  mkdirSync(join(root, 'app'), { recursive: true });
  writeFileSync(join(root, 'app', 'page.tsx'), 'export default () => <h1>Welcome back</h1>;\n');
  const init = cli(root, 'init', '--no-install');
  expect(init.stdout).toContain('`createCopy(catalog)` from the generated copy/generated.');
  expect(read(root, 'prosebook.config.ts')).toContain("scan: { dirs: ['.'] },");
  expect(cli(root, 'generate').code).toBe(0);
  expect(existsSync(join(root, 'src'))).toBe(false);
  expect(cli(root, 'scan').stderr).toContain('app/page.tsx:1:26 hardcoded text "Welcome back"');
  expect(init.stdout).toContain('`prosebook extract`');
});

/** An app of its own under the test folder: a package.json ends the self-reference to prosebook, so it's linked in. */
function app(name: string, manifest: object): { root: string; [Symbol.dispose]: () => void } {
  const root = join(fixture({}).root, name);
  mkdirSync(join(root, 'src'), { recursive: true });
  mkdirSync(join(root, 'node_modules'));
  writeFileSync(join(root, 'package.json'), JSON.stringify(manifest));
  const link = join(root, 'node_modules', 'prosebook');
  symlinkSync(join(import.meta.dir, '..'), link, 'junction');
  // Unlinked after, so nothing walking the test folder later goes round the repo.
  return { root, [Symbol.dispose]: () => unlinkSync(link) };
}

test("init writes a config Next builds with, whose index imports what Turbopack resolves, and leaves Vite's as it was", () => {
  using next = app('next-app', { dependencies: { next: '16' } });
  expect(cli(next.root, 'init', '--no-install').code).toBe(0);
  expect(read(next.root, 'prosebook.config.ts')).toContain("importExtension: '',");
  expect(cli(next.root, 'generate').code).toBe(0);
  expect(read(next.root, 'src/copy/index.ts')).not.toContain("'./en.js'");
  using vite = app('vite-app', { devDependencies: { vite: '8' } });
  expect(cli(vite.root, 'init', '--no-install').code).toBe(0);
  expect(read(vite.root, 'prosebook.config.ts')).not.toContain('importExtension');
});

test('init offers extract only where there is JSX, which extract alone reads, and says a file it leaves as it is', () => {
  const root = join(fixture({}).root, 'vue');
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'App.vue'), '<template><h1>Welcome back</h1></template>\n');
  const init = cli(root, 'init', '--no-install');
  expect(init.stdout).not.toContain('prosebook extract');
  expect(cli(root, 'extract', 'src/App.vue').stderr).toContain(
    'src/App.vue: extract reads JSX, in .tsx and .jsx files, so this one is left as it is',
  );
});

describe('the arguments', () => {
  const { root } = fixture({ 'copy/catalog/app.yaml': 'app.title:\n  context: The header.\n  en: My app\n' });

  test('an unknown option is said in a line, with no stack', () => {
    const run = cli(root, 'lint', '--bogus');
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("prosebook: Unknown option '--bogus': prosebook --help lists the options");
    expect(run.stderr).not.toContain('    at ');
  });

  test('--version says the version', () => {
    const run = cli(root, '--version');
    expect(run.code).toBe(0);
    expect(run.stdout.trim()).toBe(JSON.parse(readFileSync(join(import.meta.dir, '..', 'package.json'), 'utf8')).version);
  });

  test("an option the command doesn't read is refused", () => {
    const run = cli(root, 'lint', '--rule', 'period');
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('prosebook: lint takes no --rule, which only approve reads');
  });

  test('check names the steps that failed', () => {
    writeFileSync(join(root, 'copy', 'catalog', 'app.yaml'), 'app.title:\n  context: The header.\n  en: My app\n');
    const run = cli(root, 'check');
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('check failed on generate --check: each says why above');
  });
});

test("scan and check report a read whose key a pruned build can't see", () => {
  const { root } = fixture({
    'copy/catalog/app.yaml': 'app.title:\n  context: The header.\n  en: My app\n',
    'src/App.tsx': "export const App = ({ t, id }) => <h1>{t('app.title')}{t(id)}</h1>;\n",
  });
  cli(root, 'generate');
  const scan = cli(root, 'scan');
  expect(scan.code).toBe(0);
  expect(scan.stderr).toContain("warn  src/App.tsx:1:56 a pruned build can't see the key t(id) reads: write the key at the read");
  expect(scan.stdout).toContain('1 unseen read(s)');
  expect(cli(root, 'scan', '--strict').code).toBe(1);
  const check = cli(root, 'check');
  expect(check.code).toBe(0);
  expect(check.stderr).toContain("src/App.tsx:1:56 a pruned build can't see the key t(id) reads");
});

test('generate run again, as after a dev server wrote the files, says they are current', () => {
  const { root } = fixture({ 'copy/catalog/app.yaml': 'app.title:\n  context: The header.\n  en: My app\n' });
  expect(cli(root, 'generate').stdout).toContain('wrote');
  expect(cli(root, 'generate').stdout).toContain('prosebook: the generated files are current (1 messages, 1 locale(s))');
});

test("lint's summary counts each rule, says warnings pass, and names the words capitalized often but never lowercase", () => {
  const entry = (key: string, en: string) => `${key}:\n  kind: action\n  context: A button.\n  en: ${en}\n`;
  const { root } = fixture({
    'prosebook.config.ts': "export default { lint: { extends: 'none', rules: { 'sentence-case': 'warn', ellipsis: 'warn' } } };",
    'copy/catalog/app.yaml': [
      entry('app.a', 'Open Delta'),
      entry('app.b', 'Close Delta'),
      entry('app.c', 'Rename Delta'),
      entry('app.d', 'Save...'),
      entry('app.e', 'Open Pipeline'),
      entry('app.f', 'Close Pipeline'),
      entry('app.g', 'Rename Pipeline'),
      entry('app.h', 'Save the pipeline'),
    ].join(''),
  });
  const run = cli(root, 'lint');
  expect(run.code).toBe(0);
  expect(run.stderr).toContain('0 error(s), 7 warning(s).');
  expect(run.stderr).toContain('By rule: sentence-case 6, ellipsis 1.');
  expect(run.stderr).toContain(
    "Warnings alone exit 0: to fail CI on a rule, set it to 'error' under lint.rules, or run lint --strict to fail on any.",
  );
  expect(run.stderr).toContain('lint: { properNouns: ["Delta"] } stops these findings.');
  // --strict fails on the warnings, and says nothing of warnings passing.
  const strict = cli(root, 'lint', '--strict');
  expect(strict.code).toBe(1);
  expect(strict.stderr).toContain('0 error(s), 7 warning(s).');
  expect(strict.stderr).not.toContain('Warnings alone exit 0');
});

describe('a project with no config and no catalog', () => {
  const files = { 'src/App.tsx': 'export const App = () => <button>Unlock seamless sync.</button>;\n' };
  const bare = () => {
    const { root } = fixture(files);
    rmSync(join(root, 'copy'), { recursive: true });
    return root;
  };

  test('is linted as its text in code, under the strict rules, and nothing is written', () => {
    const root = bare();
    const run = cli(root, 'lint');
    expect(run.code).toBe(1);
    expect(run.stderr).toContain('no config and no catalog here');
    expect(run.stderr).toContain('src/App.tsx:1:34 "Unlock seamless sync.": [banned-word] "seamless"');
    expect(run.stderr).toContain('[no-period] an action ends without a period');
    expect(readdirSync(root)).toEqual(['src']);
  });

  test('is scanned from its root where it has no src, and other commands still ask for a catalog', () => {
    const { root } = fixture({ 'app/page.tsx': files['src/App.tsx'] });
    rmSync(join(root, 'copy'), { recursive: true });
    expect(cli(root, 'scan').stdout).toContain('app/page.tsx:1:34 "Unlock seamless sync."');
    expect(cli(root, 'status').stderr).toContain('no catalog folder here');
  });

  test('reads JSX in .js files, and says which files it could not parse', () => {
    const { root } = fixture({
      'src/App.js': 'export const App = () => <button>Sign in to your account</button>;\n',
      'src/Broken.js': 'export const B = () => <p>Unclosed;\n',
    });
    rmSync(join(root, 'copy'), { recursive: true });
    const run = cli(root, 'scan');
    expect(run.stdout).toContain('src/App.js:1:34 "Sign in to your account"');
    expect(run.stderr).toContain("src/Broken.js: couldn't parse it (");
    expect(cli(root, 'lint').stderr).toContain("src/Broken.js: couldn't parse it (");
  });

  test('is scanned for formatting done in code too, which --strict fails and SARIF lists', () => {
    const { root } = fixture({ 'src/Total.tsx': 'export const Total = ({ n }) => <p>Total: {n.toLocaleString()}</p>;\n' });
    rmSync(join(root, 'copy'), { recursive: true });
    const run = cli(root, 'scan');
    expect(run.code).toBe(0);
    expect(run.stderr).toContain('src/Total.tsx:1:44 formatted in code: n.toLocaleString()');
    expect(run.stdout).toContain('1 string, which prosebook lint holds to the writing rules; 1 formatted in code');
    expect(cli(root, 'scan', '--strict').code).toBe(1);
    expect(cli(root, 'scan', '--format', 'sarif').stdout).toContain('"ruleId": "formatted-in-code"');
  });

  test('asks for a config before approve, which has no lock to write without one', () => {
    const run = cli(bare(), 'lint');
    expect(run.stderr).toContain('add a prosebook.config.ts with `catalog: false` first');
    expect(run.stderr).not.toContain('or run `prosebook approve');
  });

  test("says under --docs that it reads the docs, not the code's text", () => {
    const { root } = fixture({ 'README.md': '# Setup\n\nRun it once.\n' });
    rmSync(join(root, 'copy'), { recursive: true });
    const run = cli(root, 'lint', '--docs', 'README.md');
    expect(run.stderr).toContain('so the docs are read under the strict rules');
    expect(run.stderr).not.toContain('the text in the code is read');
  });

  test('suggests names by the strings they stand in, not their places', () => {
    const page = 'export const P = () => <a href="/">Back to Home</a>;\n';
    const { root } = fixture({ 'src/A.tsx': page, 'src/B.tsx': page, 'src/C.tsx': page, 'src/D.tsx': page });
    rmSync(join(root, 'copy'), { recursive: true });
    expect(cli(root, 'lint').stderr).not.toContain('properNouns');
  });

  test('is read by its config once it has one', () => {
    const { root } = fixture({ ...files, 'prosebook.config.json': '{}' });
    rmSync(join(root, 'copy'), { recursive: true });
    expect(cli(root, 'lint').stderr).toContain('no catalog folder here');
  });
});
