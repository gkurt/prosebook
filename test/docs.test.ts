import { describe, expect, test } from 'bun:test';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { docFiles, docMessageOf, docsOf, proseIn, proseOf, readLock, resolveConfig, type ProsebookConfig } from 'prosebook/tools';

import { cli, fixture } from './fixture.ts';

/** A rule that finds "click here", as a JSON config would carry it, and the guidelines off. */
const LINT: ProsebookConfig['lint'] = {
  plugins: [
    {
      name: 'house',
      rules: {
        'no-click-here': {
          type: 'existence',
          description: 'A link says where it goes.',
          words: ['click here'],
          message: '"{match}" hides where the link goes: name the destination',
          recommended: 'error',
        },
      },
    },
  ],
  rules: { 'voice/*': 'off' },
};

const CONFIG = (catalog: string, docs: string[]) =>
  `export default { catalog: ${catalog}, docs: ${JSON.stringify(docs)}, lint: ${JSON.stringify(LINT)} };\n`;

const GUIDE = `---
title: Guide
---

# Getting started

Install it, then [click here](https://example.com) for the \`init\` command.

\`\`\`sh
click here to run nothing: this is code
\`\`\`

- Each item is **its own** entry.
- A second item
  runs on to a second line.
  1. A nested item.

> [!NOTE]
> Click here to read the note.

| Option | What it does |
| ------ | ------------ |
| \`root\` | Names the config's folder. |

<p align="center"><img src="x.png"></p>

Setext heading
--------------
`;

describe("a doc's prose", () => {
  test('each heading, paragraph, item, cell and quote is a piece, where its words start', () => {
    const found = proseIn('docs/guide.md', GUIDE).map(({ line, column, where, text }) => [line, column, where, text]);
    expect(found).toEqual([
      [5, 3, 'heading', 'Getting started'],
      [7, 1, 'paragraph', 'Install it, then click here for the `init` command.'],
      [13, 3, 'item', 'Each item is its own entry.'],
      [14, 3, 'item', 'A second item runs on to a second line.'],
      [16, 6, 'item', 'A nested item.'],
      [19, 3, 'quote', 'Click here to read the note.'],
      [21, 3, 'header', 'Option'],
      [21, 12, 'header', 'What it does'],
      [23, 12, 'cell', "Names the config's folder."],
      [27, 1, 'heading', 'Setext heading'],
    ]);
  });

  test('links, emphasis and tags leave their words; code spans and URLs stay as written', () => {
    expect(proseOf('A [link](/a "Title") and ![an image](x.png) and **bold** and _it_ and snake_case.')).toBe(
      'A link and and bold and it and snake_case.',
    );
    expect(proseOf('Press <kbd>Alt</kbd>, see <https://x.dev>, \\*not emphasis\\*.')).toBe(
      'Press `Alt`, see https://x.dev, *not emphasis*.',
    );
    expect(proseOf('`npm install`')).toBeUndefined();
    expect(proseOf('src/index.ts')).toBeUndefined();
  });

  test('code spans and URLs are placeholders, the same one twice one placeholder', () => {
    const { text, args } = docMessageOf("Run `a` or `b`, then `a`, at https://x.dev. It's {done}.");
    expect(text).toBe("Run {code} or {code2}, then {code}, at {link}. It's '{'done'}'.");
    expect([...args.keys()]).toEqual(['code', 'code2', 'link']);
  });

  test('script, style and pre run to their closing tag, and an MDX export to its end, blank lines and all', () => {
    const md = [
      '<style>',
      '.a { color: red; }',
      '',
      '.b { color: blue; }',
      '</style>',
      '',
      '<script setup>',
      'const a = 1;',
      '',
      'const b = "not prose at all";',
      '</script>',
      '',
      'export const meta = {',
      '  title: "Basics",',
      '',
      "  description: 'Learn the basics of the tool here',",
      '};',
      '',
      'The prose after them.',
    ].join('\n');
    expect(proseIn('a.mdx', md).map((p) => p.text)).toEqual(['The prose after them.']);
  });

  test("MDX comments ask of the block below as HTML's do, and a heading's id comment is no words", () => {
    const md = [
      '{/* prosebook-ignore */}',
      'This paragraph is ignored.',
      '',
      '## Rule details {/* #details */}',
      '',
      '{/* A comment',
      '   that spans lines */}',
      '',
      'Linted, with {/* a comment */} in it.',
    ].join('\n');
    expect(proseIn('n.mdx', md).map((p) => [p.where, p.text])).toEqual([
      ['heading', 'Rule details'],
      ['paragraph', 'Linted, with in it.'],
    ]);
  });

  test("a container's fences are no prose, its title a heading, and its body blocks", () => {
    const md = [
      ':::warning SECURITY NOTES',
      '`envPrefix` should not be set to an empty string.',
      ':::',
      '',
      '::: tip',
      'A tip, in the container.',
      ':::',
    ].join('\n');
    expect(proseIn('c.md', md).map((p) => [p.line, p.where, p.text])).toEqual([
      [1, 'heading', 'SECURITY NOTES'],
      [2, 'paragraph', '`envPrefix` should not be set to an empty string.'],
      [6, 'paragraph', 'A tip, in the container.'],
    ]);
  });

  test('a comment above a block passes it by or exempts it', () => {
    const md = `<!-- prosebook-ignore -->
Click here, ignored.

<!-- prosebook-allow house/no-click-here: the button beside it names the page -->
- Click here, allowed.
- And here.

Click here, linted.
`;
    const found = proseIn('a.md', md);
    expect(found.map((p) => [p.text, p.allow])).toEqual([
      ['Click here, allowed.', { 'house/no-click-here': 'the button beside it names the page' }],
      ['And here.', { 'house/no-click-here': 'the button beside it names the page' }],
      ['Click here, linted.', undefined],
    ]);
  });

  test('docs names files, folders and globs, and leaves out those after a !', () => {
    const config = fixture(
      { 'README.md': '# A\n', 'docs/a.md': 'A\n', 'docs/b.mdx': 'B\n', 'docs/old/c.md': 'C\n', 'notes/d.md': 'D\n', 'docs/e.txt': '' },
      { docs: ['README.md', 'docs', '!docs/old', 'notes/*.md'] },
    );
    expect(docFiles(config)).toEqual(['README.md', 'docs/a.md', 'docs/b.mdx', 'notes/d.md']);
    expect(() => docFiles(resolveConfig(config.root, { docs: ['missing.md'] }))).toThrow("missing.md isn't there");
  });

  test('a heading is a name on a heading, held to lint.docs, where word-budget is off unless set', () => {
    const config = fixture({ 'a.md': '# Every one of these words in a long heading\n\nA paragraph.\n' }, { docs: ['a.md'] });
    const [heading, paragraph] = docsOf(config);
    expect([heading!.kind, heading!.surface, heading!.context]).toEqual(['name', 'heading', ['A heading in the doc a.md.']]);
    expect([paragraph!.kind, paragraph!.surface]).toEqual([undefined, undefined]);
    expect(config.lint.docs).toMatchObject({ 'word-budget': 'off', 'voice/placeholder-values': 'off' });
    expect(() => resolveConfig(config.root, { lint: { docs: { nope: 'off' } } })).toThrow('lint.docs.nope');
  });
});

describe('the docs, linted with --docs', () => {
  test("lint reads the docs only with --docs: the config's, or the paths named", () => {
    const config = fixture({
      'prosebook.config.ts': CONFIG("'copy/catalog'", ['docs']),
      'copy/catalog/app.yaml': 'app.title:\n  context: The page title.\n  en: Docs\n',
      'docs/guide.md': GUIDE,
      'README.md': '# Readme\n\nRead the guide.\n',
    });
    const copy = cli(config.root, 'lint');
    expect(copy.stdout).toContain('1 messages pass the writing rules');
    expect(copy.stderr).not.toContain('docs/guide.md');
    expect(copy.code).toBe(0);

    const run = cli(config.root, 'lint', '--docs');
    expect(run.stderr).toContain('error docs/guide.md:7:1 "Install it, then click here for the `init` command.": [house/no-click-here]');
    expect(run.stderr).toContain('error docs/guide.md:19:3 "Click here to read the note.": [house/no-click-here]');
    expect(run.stderr).not.toContain('this is code');
    expect(run.stderr).toContain('in the docs');
    expect(run.code).toBe(1);

    const named = cli(config.root, 'lint', '--docs', 'README.md');
    expect(named.stdout).toContain('2 strings in the docs pass the writing rules');
    expect(named.code).toBe(0);
    expect(cli(config.root, 'lint', 'README.md').stderr).toContain(
      'README.md holds no entry the lint reads: it holds docs, which lint reads with --docs',
    );
    expect(cli(config.root, 'status', '--docs').stderr).toContain('--docs works with lint, judge, approve');
  });

  test('--fix writes the fixes into the Markdown by their words, past code, and leaves one across emphasis', () => {
    const readme = [
      '# Readme',
      '',
      'It does not run `does not` code. Wait... the [does not](https://example.com/does-not) link.',
      '',
      'A word is **not** shown.',
      '',
      '**DO NOT** edit it.',
      '',
      '- `root` - the folder the config sits in.',
      '',
    ].join('\n');
    const rules = { 'voice/*': 'off', contractions: 'error', ellipsis: 'error', 'no-em-dash': 'error' };
    const config = fixture({
      'prosebook.config.ts': `export default { catalog: false, docs: ['README.md'], lint: { rules: ${JSON.stringify(rules)} } };
`,
      'README.md': readme,
    });
    const run = cli(config.root, 'lint', '--docs', '--fix');
    expect(run.stdout).toContain('fixed 4 finding(s) in 1 file');
    expect(run.stderr).toContain("1 fix(es) couldn't be placed in the Markdown");
    expect(readFileSync(join(config.root, 'README.md'), 'utf8')).toBe(
      readme
        .replace('It does not run', "It doesn't run")
        .replace('Wait...', 'Wait…')
        .replace('[does not]', "[doesn't]")
        .replace('DO NOT', "DON'T"),
    );
    // A term and what it means is how a doc's list is written, not a dash standing in for a comma.
    expect(run.stderr).not.toContain('no-em-dash');
    expect(cli(config.root, 'lint', '--docs', '--fix', '--unsafe').code).toBe(1);
  });

  test('colon-clause reads the docs, past a colon after a label or an announcement', () => {
    const readme = [
      '# Readme',
      '',
      'The setting changes one thing: every session gets a folder of its own.',
      '',
      'Default: the same as the root.',
      '',
      'It works with two bundlers: Vite for apps, and Bun for servers.',
      '',
    ].join('\n');
    const config = fixture({
      'prosebook.config.ts': 'export default { catalog: false, docs: ["README.md"] };\n',
      'README.md': readme,
    });
    const run = cli(config.root, 'lint', '--docs');
    const found = run.stderr.split('\n').filter((l) => l.includes('voice/colon-clause'));
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('README.md:3:');
  });

  test('--docs with no docs to read says how to name them', () => {
    const config = fixture({ 'prosebook.config.ts': CONFIG('false', []) });
    expect(cli(config.root, 'lint', '--docs').stderr).toContain('prosebook lint --docs README.md docs, or set docs in the config');
  });

  test("approve --docs passes a piece by its file and line into the lock's docs, apart from the copy's", () => {
    const page = 'export const Page = () => <a href="/docs">Click here for the docs</a>;\n';
    const config = fixture({
      'prosebook.config.ts': CONFIG('false', []),
      'src/Page.tsx': page,
      'README.md': '# Readme\n\nClick here for the docs.\n',
    });
    expect(cli(config.root, 'lint', '--docs', 'README.md').code).toBe(1);
    expect(cli(config.root, 'approve', 'src/Page.tsx:1').code).toBe(0);
    expect(cli(config.root, 'approve', '--docs', 'README.md:3').stdout).toContain(
      'approved "Click here for the docs." (en) against house/no-click-here',
    );
    const lock = readLock(config.lock);
    expect(Object.keys(lock.docs!['en']!)).toEqual(['Click here for the docs.']);
    // The copy's approval stays: each kind of text drops only its own approvals of words gone.
    expect(Object.keys(lock.judged!['en']!)).toEqual(['Click here for the docs']);
    expect(cli(config.root, 'lint', '--docs', 'README.md').code).toBe(0);
    expect(cli(config.root, 'lint').code).toBe(0);

    writeFileSync(join(config.root, 'README.md'), '# Readme\n\nClick here for the guide.\n');
    expect(cli(config.root, 'lint', '--docs', 'README.md').code).toBe(1);
  });
});

describe('lint <paths>', () => {
  const CLICK = (key: string) => `${key}:\n  context: A link to the docs.\n  en: Click here for the docs\n`;

  test("keeps the catalog's findings to the files named, and fails on a path holding no entry", () => {
    const config = fixture({
      'prosebook.config.ts': CONFIG("'copy/catalog'", []),
      'copy/catalog/app.yaml': 'app.title:\n  context: The page title.\n  en: Docs\n',
      'copy/catalog/billing.yaml': CLICK('billing.link'),
      'README.md': '# Readme\n',
      'docs/guide.md': '# Guide\n',
    });
    const billing = cli(config.root, 'lint', 'copy/catalog/billing.yaml');
    expect(billing.stderr).toContain('billing.link: [house/no-click-here]');
    expect(billing.code).toBe(1);
    const app = cli(config.root, 'lint', 'copy/catalog/app.yaml');
    expect(app.stdout).toContain('1 messages pass the writing rules');
    expect(app.code).toBe(0);
    expect(cli(config.root, 'lint', 'copy/catalog', '!copy/catalog/billing.yaml').code).toBe(0);

    const none = cli(config.root, 'lint', 'src', 'README.md');
    expect(none.stderr).toContain('error src holds no entry the lint reads: name catalog or translation files, or a folder of them');
    expect(none.stderr).toContain('error README.md holds no entry the lint reads: it holds docs, which lint reads with --docs');
    expect(none.code).toBe(1);
    // A folder of docs alone, named without --docs, fails as a doc does: lint would read nothing there.
    const docs = cli(config.root, 'lint', 'copy/catalog', 'docs');
    expect(docs.stderr).toContain('error docs holds no entry the lint reads: it holds docs, which lint reads with --docs');
    expect(docs.code).toBe(1);
    expect(cli(config.root, 'lint', '--fix', '--unsafe', 'copy/catalog').stderr).toContain('without paths');
  });

  test('keeps text in code to the folders named', () => {
    const config = fixture({
      'prosebook.config.ts': CONFIG('false', []),
      'src/billing/Link.tsx': 'export const Link = () => <a href="/docs">Click here for the docs</a>;\n',
      'src/other/Note.tsx': 'export const Note = () => <p>Saved every five minutes.</p>;\n',
    });
    expect(cli(config.root, 'lint', 'src/billing').code).toBe(1);
    expect(cli(config.root, 'lint', 'src/other').code).toBe(0);
    expect(cli(config.root, 'lint', 'lib').stderr).toContain(
      'lib holds no entry the lint reads: name files or folders under scan.dirs (src)',
    );
  });

  test('--docs says a file that is not there as an error', () => {
    const config = fixture({ 'prosebook.config.ts': CONFIG('false', []) });
    const run = cli(config.root, 'lint', '--docs', 'nope.md');
    expect(run.stderr).toContain("error nope.md isn't there");
    expect(run.code).toBe(1);
  });
});
