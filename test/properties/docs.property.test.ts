/**
 * `lint --docs --fix` over generated Markdown: the fixes touch only prose, so the blocks, their markers, code, link
 * targets and tags stay byte for byte, and a second run changes nothing.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import fc from 'fast-check';

import type { ResolvedConfig } from '#src/tools/config.ts';
import { docsOf, fixDocs } from '#src/tools/docs.ts';

import { fixture } from '#test/fixture.ts';
import { params, RUNS, timeout } from './messages.ts';

/** Prose with what the rules with fixes find: contractions, ellipses, spaces, dashes, quotes, paths. */
const WORDS = [
  'It does not run',
  'do not',
  'DO NOT',
  'it is fine',
  'Wait...',
  'the  file',
  '1 - 5',
  'Settings > General',
  'a "quoted" word',
  'plain words',
  'the config',
  'Every session',
];

/** Inline Markdown around or beside the prose, which a fix must pass by. */
const INLINE = [
  '`does not` code',
  '`a...b`',
  '[does not](https://example.com/does-not...)',
  '[it is](#it-is "does not")',
  '**not** bold',
  '*do not*',
  '<kbd>Do not</kbd>',
  '<a href="does-not.html">link</a>',
  '&amp; entity',
  String.raw`\*escaped\*`,
  'text[^1]',
  '[ref][r1]',
  'https://example.com/do-not',
];

const sentence = fc
  .array(fc.oneof(fc.constantFrom(...WORDS), fc.constantFrom(...INLINE)), { minLength: 1, maxLength: 5 })
  .map((parts) => `${parts.join(' ')}.`);

const block: fc.Arbitrary<string> = fc.oneof(
  sentence.map((s) => `## ${s.slice(0, -1)}`),
  fc.array(sentence, { minLength: 1, maxLength: 3 }).map((ss) => ss.join(' ')),
  fc.array(sentence, { minLength: 1, maxLength: 3 }).map((ss) => ss.map((s) => `- ${s}`).join('\n')),
  fc.array(sentence, { minLength: 1, maxLength: 3 }).map((ss) => ss.map((s, i) => `${i + 1}. ${s}`).join('\n')),
  sentence.map((s) => `- \`term\` - ${s}`),
  sentence.map((s) => `> ${s}`),
  sentence.map((s) => `\`\`\`js\n// ${s}\nconst a = "do not";\n\`\`\``),
  sentence.map((s) => `~~~\n${s}\n~~~`),
  sentence.map((s) => `    ${s}`),
  fc.tuple(sentence, sentence).map(([a, b]) => `| Name | What |\n| --- | --- |\n| ${a} | ${b} |`),
  sentence.map((s) => `<div class="note">\n${s}\n</div>`),
  sentence.map((s) => `<!-- ${s} -->`),
  sentence.map((s) => `:::note Do not miss this\n${s}\n:::`),
  sentence.map((s) => `[^1]: ${s}`),
  fc.constant('[r1]: https://example.com/does-not "It does not"'),
  fc.constant('---'),
);

const markdown = fc.array(block, { minLength: 1, maxLength: 6 }).map((blocks) => `${blocks.join('\n\n')}\n`);
const frontMatter = fc.constantFrom('', '---\ntitle: It does not run...\n---\n\n');
const mdx = fc
  .tuple(markdown, fc.constantFrom('', 'import { Note } from "./note.tsx";\n\n'), fc.constantFrom('', '{/* do not... */}\n\n'))
  .map(([md, head, comment]) => `${head}${comment}${md}\n<Note title="Do not">It does not run.</Note>\n`);

/** What a fix must leave as it was, line by line: everything but the prose. */
function structure(source: string) {
  const lines = source.split('\n');
  return {
    lines: lines.length,
    // Each line's block markers: a heading's hashes, a list's bullet or number, a quote, a table's bar, a fence, an indent.
    markers: lines.map((l) => /^(?:\s*(?:#{1,6} |[-*+] |\d+\. |> |\||```|~~~|:::|<\/?\w+|\[\^?\w+\]:)|\s{4})?/.exec(l)![0]),
    fences: source.match(/^(```|~~~)[^\n]*\n[\s\S]*?^\1$/gm) ?? [],
    code: source.match(/`[^`\n]+`/g) ?? [],
    // An inline link's target, a reference definition's (not a footnote's), and a bare URL.
    targets: source.match(/\]\([^)]*\)|^\[[^\]^][^\]]*\]:\s*\S+|https?:\/\/\S+/gm) ?? [],
    tags: source.match(/<[^>\n]+>/g) ?? [],
    comments: source.match(/<!--[\s\S]*?-->|\{\/\*[\s\S]*?\*\/\}/g) ?? [],
    frontMatter: /^---\n[\s\S]*?\n---\n/.exec(source)?.[0] ?? '',
    escapes: source.match(/\\./g) ?? [],
  };
}

const files = (config: ResolvedConfig) =>
  Object.fromEntries(
    readdirSync(config.root)
      .filter((f) => /\.mdx?$/.test(f))
      .map((f) => [f, readFileSync(join(config.root, f), 'utf8')]),
  );

const fix = (config: ResolvedConfig) => fixDocs(config, docsOf(config));

describe('lint --docs --fix', () => {
  test(
    'changes only prose, and a second run changes nothing',
    () => {
      fc.assert(
        fc.property(fc.tuple(frontMatter, markdown), mdx, ([head, md], page) => {
          const config = fixture(
            { 'README.md': head + md, 'page.mdx': page },
            { catalog: false, docs: ['README.md', 'page.mdx'], lint: { extends: 'strict' } },
          );
          const before = files(config);
          fix(config);
          const once = files(config);
          for (const [file, source] of Object.entries(before)) {
            const after = once[file]!;
            expect({ file, before: source, after, structure: structure(after) }).toEqual({
              file,
              before: source,
              after,
              structure: structure(source),
            });
          }
          fix(config);
          expect(files(config)).toEqual(once);
        }),
        params(Math.ceil(RUNS / 4)),
      );
    },
    timeout(Math.ceil(RUNS / 4), 300),
  );
});

/** The cases the property shrank to, kept as they were found: each page fixed in one run, as written here. */
describe('found by the property', () => {
  test.each([
    ['a footnote mark beside the words', 'It does not[^1] run, it does not stop.\n\n[^1]: A note.\n'],
    ['emphasis beside the words', '**It** does not run, *it* does not stop.\n'],
    ['an escape beside the words', 'It does not \\*run\\*, it does not stop.\n'],
    ['a link beside the words', '[It](#a) does not run, [it](#b) does not stop.\n'],
    ['list items alike', '- It does not run.\n- It does not run.\n- It does not stop.\n'],
    ['table cells alike', '| Name | What |\n| --- | --- |\n| It does not run | It does not run |\n'],
    ['a phrase said thrice', 'does not does not does not\n'],
    ['an apostrophe in the paragraph', "It's here and it does not run.\n"],
  ])('%s', (_, page) => {
    const config = fixture({ 'README.md': page }, { catalog: false, docs: ['README.md'], lint: { extends: 'strict' } });
    fix(config);
    expect(files(config)['README.md']).toBe(page.replaceAll('does not', "doesn't"));
  });
});
