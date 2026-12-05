/**
 * `rename` there and back: a key renamed and renamed back leaves the catalog, its translations, the lock and the code
 * as they were, byte for byte. Renamed within its area an entry keeps its place; moved to another area and back it
 * comes back last in its file, as a moved entry is appended and nothing remembers where it stood, so there the
 * catalog's files compare entry by entry, each whole with its comment.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

import fc from 'fast-check';

import { SCHEMA_LINE } from '#src/tools/catalog.ts';
import type { ResolvedConfig } from '#src/tools/config.ts';
import { generate } from '#src/tools/generate.ts';
import { applyRename, planRename } from '#src/tools/rename.ts';

import { fixture } from '#test/fixture.ts';
import { params, RUNS, timeout } from './messages.ts';

/** Keys a catalog may hold, some under others, in two areas. */
const KEYS = ['cart.items', 'cart.checkout', 'cart.checkout.hint', 'cart.total', 'pay.button', 'pay.button.label'];
/** Names a key may be renamed to: in its area, in the other, under another key, in an area of its own. */
const NAMES = ['cart.basket', 'pay.renamed', 'cart.items.more', 'help.title', 'cart.checkout-now'];

const entry = fc.record({
  long: fc.boolean(),
  comment: fc.boolean(),
  de: fc.boolean(),
  fr: fc.boolean(),
});

const project = fc
  .tuple(fc.subarray(KEYS, { minLength: 1 }), fc.array(entry, { minLength: KEYS.length, maxLength: KEYS.length }), fc.boolean())
  .chain(([keys, entries, perArea]) =>
    fc.tuple(fc.constant({ keys, entries, perArea }), fc.constantFrom(...keys), fc.constantFrom(...NAMES)),
  );

function filesOf({
  keys,
  entries,
  perArea,
}: {
  keys: string[];
  entries: { long: boolean; comment: boolean; de: boolean; fr: boolean }[];
  perArea: boolean;
}) {
  const files: Record<string, string[]> = {};
  const add = (file: string, line: string) => (files[file] ??= []).push(line);
  keys.forEach((key, i) => {
    const e = entries[i]!;
    const area = key.split('.')[0]!;
    const words = `Words of ${key}`;
    const source = `copy/catalog/${area}.yaml`;
    files[source] ??= [SCHEMA_LINE];
    if (e.comment) add(source, `# Said of ${key}.`);
    add(source, e.long ? `${key}:\n  context: Says ${key}.\n  en: ${words}` : `${key}: ${words}`);
    for (const locale of ['de', 'fr'] as const)
      if (e[locale]) add(perArea ? `copy/locales/${locale}/${area}.yaml` : `copy/locales/${locale}.yaml`, `${key}: ${locale} ${words}`);
  });
  const code = [
    `export const all = (t) => [${keys.map((k, i) => (i % 2 === 0 ? `t('${k}')` : `t("${k}")`)).join(', ')}];`,
    'export const some = (t, x) => t(`cart.${x}`);',
    '',
  ].join('\n');
  return { ...Object.fromEntries(Object.entries(files).map(([f, lines]) => [f, `${lines.join('\n')}\n`])), 'src/App.tsx': code };
}

/** Every file of the project but the generated ones, by path. */
function snapshot(config: ResolvedConfig): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (dir: string) => {
    for (const d of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, d.name);
      if (path === config.out) continue;
      if (d.isDirectory()) visit(path);
      else out[relative(config.root, path).replaceAll('\\', '/')] = readFileSync(path, 'utf8');
    }
  };
  visit(config.root);
  return out;
}

/** A catalog file's entries, each with the comment above it, in key order: the file as a set of entries. */
function entries(file: string): string {
  const blocks: string[] = [];
  let comment = '';
  for (const line of file.split('\n')) {
    if (line === '' || line === SCHEMA_LINE) continue;
    if (line.startsWith('#')) {
      comment += `${line}\n`;
    } else if (/^\s/.test(line)) {
      blocks[blocks.length - 1] += `${line}\n`;
    } else {
      blocks.push(`${comment}${line}\n`);
      comment = '';
    }
  }
  return [...blocks.sort(), comment].join('');
}

const unordered = (files: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(files).map(([path, text]) => [path, path.startsWith('copy/') && path.endsWith('.yaml') ? entries(text) : text]),
  );

function rename(config: ResolvedConfig, from: string, to: string) {
  const plan = planRename(config, from, to);
  if (plan.problems.length > 0) return plan.problems.map((p) => p.message);
  applyRename(plan);
  return [];
}

describe('rename', () => {
  test(
    'there and back leaves every file as it was',
    () => {
      fc.assert(
        fc.property(project, ([shape, from, to]) => {
          const config = fixture(filesOf(shape), { require: [] });
          generate(config);
          const before = snapshot(config);
          const there = rename(config, from, to);
          // A name taken, or one under the key moving, is refused, and nothing is written.
          if (there.length > 0) {
            expect(snapshot(config)).toEqual(before);
            return;
          }
          expect(rename(config, to, from)).toEqual([]);
          const after = snapshot(config);
          if (from.split('.')[0] === to.split('.')[0]) expect(after).toEqual(before);
          else expect(unordered(after)).toEqual(unordered(before));
        }),
        params(Math.ceil(RUNS / 4)),
      );
    },
    timeout(Math.ceil(RUNS / 4), 400),
  );
});
