/**
 * `extract` over generated JSX: a component whose text runs mix words, entities, values, inline elements, `<br />`,
 * components and conditionals renders the same HTML after extraction as before, for every value of its props.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import fc from 'fast-check';

import { createCopy, type Catalog } from '#src/index.ts';
import { CopyProvider } from '#src/react/index.tsx';
import { applyExtract, planExtract } from '#src/tools/extract.ts';
import { generate } from '#src/tools/generate.ts';

import { fixture } from '#test/fixture.ts';
import { RUNS, timeout } from './messages.ts';

/** A word's ending picked in code, which no other language makes so: extract leaves its sentence as it is, with a warning. */
const ENDING = "{count > 1 ? 's' : ''}";

/**
 * What a run of JSX children is made of. No plural noun: after a count extract drafts the plural English needs, so
 * `{count} changes` says "1 change" once extracted, on purpose, marked for review.
 */
const PIECES = [
  'Save',
  'your',
  'work',
  'Hi',
  'Read the',
  ',',
  '.',
  ':',
  '!',
  '?',
  ' ',
  '&amp;',
  '&nbsp;',
  '&copy;',
  "it's",
  '"quoted"',
  '{name}',
  '{count}',
  '{user.name}',
  '<b>bold</b>',
  '<b>{name}</b>',
  '<a href="/terms">the terms</a>',
  '<em>very <strong>much</strong></em>',
  '<br />',
  '<Icon />',
  '<code>npm i</code>',
  "{show ? 'on' : 'off'}",
  '{show && <em>new</em>}',
  "{' '}",
  '{`${count} left`}',
  "{show ? ' Save now' : 'Off '}",
  '{"Literal text"}',
  "{'  spaced  '}",
  "{count === 1 ? 'file' : 'files'}",
  "{name}'s",
  '{/* note */}',
  '<span>inner</span>',
  ENDING,
  '\n        ',
];

const run = fc.array(fc.constantFrom(...PIECES), { minLength: 1, maxLength: 7 }).map((pieces) => pieces.join(' ').trim());

/** A component's source, each run in a block of the tag given. */
const viewOf = (blocks: [tag: string, text: string][]) =>
  [
    'const Icon = () => <svg />;',
    '',
    'export function View({ name, count, show, user }: { name: string; count: number; show: boolean; user: { name: string } }) {',
    '  return (',
    '    <section>',
    ...blocks.map(([tag, text]) => `      <${tag}>${text}</${tag}>`),
    '    </section>',
    '  );',
    '}',
    '',
  ].join('\n');

/** A component holding a few runs, some in a block of their own. */
const component = fc
  .array(fc.tuple(fc.constantFrom('p', 'div', 'li', 'button', 'h2', 'span'), run), { minLength: 1, maxLength: 3 })
  .map(viewOf);

const PROPS = [
  { name: 'Ada', count: 3, show: true, user: { name: 'Grace' } },
  { name: '<x> & y', count: 1, show: false, user: { name: '' } },
];

type View = ComponentType<(typeof PROPS)[number]>;

/** Extracts the component, checks it renders as before for every prop, and says how many runs extract wrote. */
async function rendersAsBefore(code: string): Promise<number> {
  const config = fixture({ 'src/Before.tsx': code, 'src/After.tsx': code }, { scan: { dirs: ['src'] } });
  const plan = await planExtract(config, [join(config.root, 'src', 'After.tsx')], { area: 'view', types: false });
  applyExtract(config, plan);
  generate(config);
  const after = readFileSync(join(config.root, 'src', 'After.tsx'), 'utf8');
  // A sentence picking a word's ending is refused whole: the text either side of the pick stays as written.
  const picks = [...code.matchAll(/[^{}<>]*\{count > 1 \? 's' : ''\}[^{}<>]*/g)].map(([m]) => m);
  for (const pick of picks) expect({ pick, after }).toEqual({ pick, after: expect.stringContaining(pick) });
  if (picks.some((p) => /\p{L}/u.test(p.replace(ENDING, ''))))
    expect(plan.files.flatMap((f) => f.warnings).join(' ')).toContain("picks a word's ending");
  const { catalog } = (await import(join(config.out, 'index.ts'))) as { catalog: Catalog };
  const copy = createCopy(catalog, { onError: () => {} });
  const { View: Before } = (await import(join(config.root, 'src', 'Before.tsx'))) as { View: View };
  const { View: After } = (await import(join(config.root, 'src', 'After.tsx'))) as { View: View };
  for (const props of PROPS) {
    const render = (C: View) => renderToStaticMarkup(createElement(CopyProvider, { copy }, createElement(C, props)));
    expect({ code, after, props, html: render(After) }).toEqual({ code, after, props, html: render(Before) });
  }
  return plan.files.flatMap((f) => f.extractions).length;
}

describe('extract', () => {
  test(
    'the rewritten component renders what the hardcoded one did, for every prop',
    async () => {
      // Runs extract wrote, and runs it left: the property says nothing where it extracts nothing.
      let extracted = 0;
      await fc.assert(
        fc.asyncProperty(component, async (code) => {
          extracted += await rendersAsBefore(code);
        }),
        {
          numRuns: Math.ceil(RUNS / 10),
          seed:
            process.env.PROPERTY_SEED === undefined
              ? 1
              : process.env.PROPERTY_SEED === 'random'
                ? Date.now()
                : Number(process.env.PROPERTY_SEED),
        },
      );
      expect(extracted).toBeGreaterThan(0);
    },
    timeout(Math.ceil(RUNS / 10), 2000),
  );
});

/** The cases the property shrank to, kept as they were found. */
describe('found by the property', () => {
  test.each([
    ['a no-break space at the end of a run', '<p>Save&nbsp;</p>'],
    ['a no-break space at the start of a run', '<p>&nbsp;Save your work</p>'],
    ['a picked literal with spaces of its own', "<p>{show ? ' Save now' : 'Off '}</p>"],
  ])('%s', async (_, text) => {
    expect(await rendersAsBefore(viewOf([['div', text]]))).toBeGreaterThan(0);
  });
});
