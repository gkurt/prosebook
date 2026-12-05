/**
 * `lint --fix` over generated catalogs: the fixed catalog loads with no new problems, and fixing it again changes
 * nothing, as the safe fixes leave nothing a rule would fix again.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import fc from 'fast-check';

import { loadCatalog, type Catalog } from '#src/tools/catalog.ts';
import type { ResolvedConfig } from '#src/tools/config.ts';
import { applyFixes } from '#src/tools/entry.ts';
import { lint } from '#src/tools/lint.ts';

import { fixture } from '#test/fixture.ts';
import { params, RUNS, timeout } from './messages.ts';

/** Words the rules with fixes find, beside ordinary ones, per language. */
const FRAGMENTS: Record<string, string[]> = {
  en: [
    'Save',
    'the file',
    'do not',
    'Do not',
    'DO NOT',
    'can not',
    'it is',
    "it's",
    '...',
    '  ',
    ' — ',
    ' - ',
    '1-5',
    'Mar 30 - Apr 6',
    '"quoted"',
    "'single'",
    'rel="me"',
    'Settings > General',
    'Settings / Privacy',
    'e.g.',
    'utilize',
    'click here',
    'please',
    '!',
    '?',
    ',',
    '.',
    ' ',
    '{name}',
    '"{name}"',
    '<b>bold</b>',
    '<b>"in" tag</b>',
    '{count, plural, one {# file...} other {# "files"}}',
    '{kind, select, a {do not} other {it is}}',
  ],
  fr: ['Bonjour !', 'oui ?', 'a : b', '"citation"', '« mot »', '«mot»', 'vraiment ;', ' ', '{name}', '...', '<b>gras</b>'],
  de: ['"Zitat"', '„Zitat“', 'Hallo', ' ', '{name}', '...', ' - '],
  ja: ['こんにちは!', '本当?', '(注)', 'はい,', ' ', '{name}', '...'],
};

const textIn = (locale: string) =>
  fc
    .array(fc.constantFrom(...FRAGMENTS[locale]!), { minLength: 1, maxLength: 6 })
    .map((parts) => parts.join(''))
    .filter((t) => t.trim() !== '');

const entry = fc.record({
  en: textIn('en'),
  fr: fc.option(textIn('fr'), { nil: undefined }),
  de: fc.option(textIn('de'), { nil: undefined }),
  ja: fc.option(textIn('ja'), { nil: undefined }),
});

const catalogs = fc.array(entry, { minLength: 1, maxLength: 4 });

type Entry = { en: string; fr?: string; de?: string; ja?: string };

/** The catalog's files: one source file, one per translated locale, every text written as a JSON string, which YAML reads. */
function filesOf(entries: Entry[]): Record<string, string> {
  const files: Record<string, string> = {};
  files['copy/catalog/app.yaml'] = entries
    .map((e, i) => `app.k${i}:\n  context: A label on the settings page.\n  en: ${JSON.stringify(e.en)}\n`)
    .join('');
  for (const locale of ['fr', 'de', 'ja'] as const) {
    const lines = entries.flatMap((e, i) => (e[locale] === undefined ? [] : [`app.k${i}: ${JSON.stringify(e[locale])}\n`]));
    if (lines.length > 0) files[`copy/locales/${locale}/app.yaml`] = lines.join('');
  }
  return files;
}

/** Every file under the project's copy folder, by path. */
function snapshot(config: ResolvedConfig): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (dir: string) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, d.name);
      if (d.isDirectory()) visit(path);
      else out[relative(config.root, path).replaceAll('\\', '/')] = readFileSync(path, 'utf8');
    }
  };
  visit(join(config.root, 'copy'));
  return out;
}

const loaded = (config: ResolvedConfig): Catalog => loadCatalog(config, undefined, { partial: true });
const problemsOf = (catalog: Catalog) => catalog.problems.filter((p) => p.severity === 'error').map((p) => `${p.key}: ${p.message}`);
const fixable = (config: ResolvedConfig, catalog: Catalog) =>
  lint(catalog.messages, config).filter((f) => f.fix !== undefined && f.unsafe !== true);

/** One `lint --fix`, as the CLI runs it: the safe fixes of every finding, written only where the catalog still loads. */
function fix(config: ResolvedConfig) {
  const catalog = loaded(config);
  return applyFixes(config, catalog, fixable(config, catalog));
}

describe('lint --fix', () => {
  test(
    'leaves a catalog that loads as before and that a second fix leaves alone',
    () => {
      fc.assert(
        fc.property(catalogs, (entries) => {
          const config = fixture(filesOf(entries), { lint: { extends: 'strict' } });
          const before = problemsOf(loaded(config));
          const first = fix(config);
          expect(first.problems).toEqual([]);
          const once = snapshot(config);
          const after = loaded(config);
          expect(problemsOf(after)).toEqual(before);
          const left = fixable(config, after).map((f) => `${f.locale} ${f.key} [${f.rule}] ${f.message}`);
          expect({ once, left }).toEqual({ once, left: [] });
          fix(config);
          expect(snapshot(config)).toEqual(once);
        }),
        params(Math.ceil(RUNS / 4)),
      );
    },
    timeout(Math.ceil(RUNS / 4), 200),
  );
});

/** The cases the property shrank to, kept as they were found. */
describe('found by the property', () => {
  test('one fix spaces every separator of a path, not only the first kind', () => {
    const config = fixture(filesOf([{ en: 'Open Settings > General / Privacy / Data' }]), { lint: { extends: 'strict' } });
    expect(fix(config).problems).toEqual([]);
    expect(fixable(config, loaded(config)).map((f) => f.message)).toEqual([]);
  });

  test('a contraction of a word in capitals stays in capitals', () => {
    const config = fixture(filesOf([{ en: 'Do not close. DO NOT save.' }]), { lint: { extends: 'strict' } });
    fix(config);
    expect(snapshot(config)['copy/catalog/app.yaml']).toContain(`"Don't close. DON'T save."`);
  });
});
