/**
 * The writers against the readers: a tree written as MF1 or MF2 and read back is the same message, and `migrate`'s
 * path, MF1 to MF2 and back, says the same text for the same values.
 */
import { describe, expect, test } from 'bun:test';

import fc from 'fast-check';

import { renderer } from '#src/tools/compile.ts';
import { formatProblems, parseMessage, TYPE, walk, type MessageFormatElement } from '#src/tools/icu.ts';
import { toMf1 } from '#src/tools/mf1.ts';
import { parseMf2, toMf2 } from '#src/tools/mf2.ts';

import { clock, normalize, params, plain, samples, tree, valuesOf, timeout } from './messages.ts';

const LOCALES = ['en', 'ru', 'ar', 'ja'];

/** MF2 written from the tree, or why MF2 can't say it: an `Error` the writer threw on purpose, never a crash. */
function mf2Of(ast: MessageFormatElement[], locale: string): string | undefined {
  try {
    return toMf2(ast, locale);
  } catch (e) {
    expect(e).not.toBeInstanceOf(TypeError);
    expect(e).not.toBeInstanceOf(RangeError);
    return undefined;
  }
}

/**
 * How many arguments a tree selects on. MF2 says a tree as one `.match` over every combination of their keys, which
 * grows as their product, so the MF2 properties keep to two.
 */
function selectors(ast: MessageFormatElement[]): number {
  const names = new Set<string>();
  walk(ast, (el) => {
    if (el.type === TYPE.plural || el.type === TYPE.select) names.add(el.value);
  });
  return names.size;
}

/**
 * Whether the tree has a date or time in one of MF1's styles (`{d, date, medium}`): `Intl`'s `dateStyle` and
 * `timeStyle`, which MF2's `:date` and `:time` say only in part: `short` is `1/5/26` in English and `:date length=short`
 * `1/5/2026`, `medium` is `2026/01/05` in Japanese and `:date` `2026年1月5日`. An open question of the mapping, left out
 * here rather than counted as passing.
 */
function styledDates(ast: MessageFormatElement[]): boolean {
  let found = false;
  walk(ast, (el) => {
    if ((el.type === TYPE.date || el.type === TYPE.time) && typeof el.style === 'string') found = true;
  });
  return found;
}

/** A tree MF2 is asked to write, a locale, and samples to render it with. */
const cases = fc.tuple(
  tree({}, 2).filter((ast) => selectors(ast) <= 2 && !styledDates(ast)),
  fc.constantFrom(...LOCALES),
  fc.array(samples, { minLength: 1, maxLength: 3 }),
);

describe('MF1', () => {
  test(
    'a tree written and read back is the same tree',
    () => {
      fc.assert(
        fc.property(tree(), (ast) => {
          const written = toMf1(ast);
          expect({ written, ast: plain(parseMessage(written)) }).toEqual({ written, ast: plain(normalize(ast)) });
        }),
        params(),
      );
    },
    timeout(),
  );
});

describe('MF2', () => {
  test(
    'a tree written and read back says the same, and writes back to the same text',
    () => {
      fc.assert(
        fc.property(cases, ([ast, locale, drawn]) => {
          const written = mf2Of(ast, locale);
          if (written === undefined) return;
          const back = parseMf2(written, locale, { isolate: false });
          expect({ written, again: toMf2(back, locale) }).toEqual({ written, again: written });
          const before = renderer(ast, locale, clock);
          const after = renderer(back, locale, clock);
          for (const values of drawn.map((d) => valuesOf(ast, d)))
            expect({ written, values, text: after(values) }).toEqual({ written, values, text: before(values) });
        }),
        params(),
      );
    },
    timeout(),
  );

  test(
    "migrate's path, MF1 to MF2 and back, says the same text",
    () => {
      fc.assert(
        fc.property(cases, ([ast, locale, drawn]) => {
          const mf1 = toMf1(ast);
          const written = mf2Of(parseMessage(mf1), locale);
          if (written === undefined) return;
          const again = toMf1(parseMf2(written, locale, { isolate: false }));
          const before = renderer(parseMessage(mf1), locale, clock);
          const after = renderer(parseMessage(again), locale, clock);
          for (const values of drawn.map((d) => valuesOf(ast, d)))
            expect({ mf1, written, again, values, text: after(values) }).toEqual({ mf1, written, again, values, text: before(values) });
        }),
        params(),
      );
    },
    timeout(),
  );
});

/** The cases the properties shrank to, kept as they were found. */
describe('found by the properties', () => {
  const literal = (value: string): MessageFormatElement[] => [{ type: TYPE.literal, value }];
  const inArm = (value: string): MessageFormatElement[] => [
    { type: TYPE.select, value: 'a', options: { other: { value: literal(value) } } },
  ];

  test.each(["x'", "it's", '{}', "'{", '<b>', "a'>", "''", "'#"])('MF1 writes %p as the literal it is, alone and in an arm', (text) => {
    expect(parseMessage(toMf1(literal(text)))).toEqual(literal(text));
    expect(plain(parseMessage(toMf1(inArm(text))))).toEqual(plain(inArm(text)));
  });

  test("a quote before | or, outside a plural, before # is ICU's text, not a quote hiding what follows", () => {
    for (const message of ["a'|b {x, list}", "a'#b {x, duration}", "{n, select, other {a'#b {x, list}}}"])
      expect(toMf1(parseMessage(message))).toBe(message);
  });

  test.each([
    ['{count, plural, one {# item} other {# items}} ({count})', { count: 1234.5 }],
    ['{a, selectordinal, one {#st} other {#th}} {a}', { a: 2 }],
    ['{a, selectordinal, offset:1 other {<b>#</b>}}', { a: 3, b: (c: unknown[]) => `<b>${c.join('')}</b>` }],
    ['{n, plural, other {x} one {y} =0 {z} =1 {w}}', { n: 1 }],
  ])('MF2 writes %p to say the same, and writes it back the same', (mf1, values) => {
    const ast = parseMessage(mf1);
    const written = toMf2(ast, 'en');
    const back = parseMf2(written, 'en', { isolate: false });
    expect(toMf2(back, 'en')).toBe(written);
    expect(renderer(back, 'en', clock)(values)).toBe(renderer(ast, 'en', clock)(values));
  });

  test("a skeleton's scale is refused, as the formatter would drop it", () => {
    expect(formatProblems(parseMessage('{n, number, ::percent scale/100}'))).toEqual([
      '{n} has a skeleton scaling the number, which the formatter drops without a word: percent already shows the number times 100; scale the value you pass instead',
    ]);
  });
});
