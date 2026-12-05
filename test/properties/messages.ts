/**
 * Generated ICU message trees, as `parseMessage` reads them: text with every character ICU quotes,
 * plain, number and date placeholders, plurals with exact arms, offsets and `#`, selects, ordinals,
 * tags, prosebook's list, duration, relative and entry placeholders, nested. Shared by the property
 * tests of the writers, the compiler and `migrate`.
 */
import fc from 'fast-check';

import { relativeTime } from '#src/runtime/relative.ts';
import {
  argsOf,
  asElement,
  DURATION,
  ENTRY,
  LIST,
  parseMessage,
  RELATIVE,
  tagsOf,
  TYPE,
  type MessageFormatElement,
} from '#src/tools/icu.ts';

/** How many cases each property runs: modest by default, so `bun run test` stays fast; `PROPERTY_RUNS` for long runs. */
export const RUNS = Number(process.env.PROPERTY_RUNS ?? 100);

/** A test's time limit, for runs of a property that may each take up to `each` milliseconds. */
export const timeout = (runs = RUNS, each = 50) => Math.max(5000, runs * each);

/** Every case of a property: the run count, and a fixed seed, so a failure reproduces, unless `PROPERTY_SEED` gives one or says `random`. */
export const params = (runs = RUNS): fc.Parameters<unknown> => ({
  numRuns: runs,
  seed:
    process.env.PROPERTY_SEED === undefined ? 1 : process.env.PROPERTY_SEED === 'random' ? Date.now() : Number(process.env.PROPERTY_SEED),
});

/** The characters a writer has to think about, and ordinary ones. */
const CHARS = ["'", '{', '}', '#', '<', '>', '|', ' ', ' ', '/', '\\', '"', ',', '.', 'a', 'b', 'é', 'ж', '日', '😀', '\n'];
const text = fc.array(fc.constantFrom(...CHARS), { minLength: 1, maxLength: 6 }).map((cs) => cs.join(''));
/** The argument names; tags are named apart, as both are given in one object. */
const WORDS = ['a', 'x', 'item', 'count', 'name', 'n2', 'snake_case'];
const word = fc.constantFrom(...WORDS);
const tagName = fc.constantFrom('b', 'link', 'em', 'x-y', 'a1');

export interface Shape {
  /** Directly in a plural's arm, where `#` is its value. */
  inPlural: boolean;
  depth: number;
}

const NUMBER_STYLES = [null, 'integer', 'percent', '::currency/EUR', '::.00', '::compact-short', '::sign-always'];
const DATE_STYLES = [null, 'short', 'medium', 'long', 'full', '::yMMMd', '::EEEE'];
const TIME_STYLES = [null, 'short', 'medium'];

/** A style as `parseMessage` reads it: a word stays a word, a skeleton becomes its object. */
function styleOf(kind: 'number' | 'date' | 'time', style: string | null): MessageFormatElement {
  return parseMessage(style === null ? `{v, ${kind}}` : `{v, ${kind}, ${style}}`)[0]!;
}

const formatted = fc.oneof(
  fc.tuple(word, fc.constantFrom(...NUMBER_STYLES)).map(([value, style]) => ({ ...styleOf('number', style), value })),
  fc.tuple(word, fc.constantFrom(...DATE_STYLES)).map(([value, style]) => ({ ...styleOf('date', style), value })),
  fc.tuple(word, fc.constantFrom(...TIME_STYLES)).map(([value, style]) => ({ ...styleOf('time', style), value })),
);

const extension = fc.oneof(
  fc.tuple(word, fc.constantFrom(null, 'disjunction', 'unit short')).map(([value, style]) => asElement({ type: LIST, value, style })),
  fc.tuple(word, fc.constantFrom(null, 'short', 'digital')).map(([value, style]) => asElement({ type: DURATION, value, style })),
  fc.tuple(word, fc.constantFrom(null, 'narrow')).map(([value, style]) => asElement({ type: RELATIVE, value, style })),
  fc
    .tuple(fc.constantFrom('app.title', 'shop.name'), fc.constantFrom(null, 'genitive'))
    .map(([value, form]) => asElement({ type: ENTRY, value, form })),
);

export interface TreeOptions {
  /** prosebook's own placeholders: list, duration, relative and entry. */
  extensions?: boolean;
  /** Date and time placeholders. */
  dates?: boolean;
  /** Tags. */
  tags?: boolean;
}

/** A message tree; `depth` bounds the nesting of plurals, selects and tags. */
export function tree(options: TreeOptions = {}, depth = 3): fc.Arbitrary<MessageFormatElement[]> {
  const { extensions = true, dates = true, tags = true } = options;
  const elements = (shape: Shape): fc.Arbitrary<MessageFormatElement[]> => fc.array(element(shape), { maxLength: 4 }).map(normalize);
  const arms = (shape: Shape, names: fc.Arbitrary<string[]>) =>
    names.chain((keys) =>
      fc
        .tuple(...[...new Set([...keys, 'other'])].map((k) => elements(shape).map((value) => [k, { value }] as const)))
        .map((entries) => Object.fromEntries(entries)),
    );
  const element = (shape: Shape): fc.Arbitrary<MessageFormatElement> => {
    const leaves: fc.Arbitrary<MessageFormatElement>[] = [
      text.map((value) => ({ type: TYPE.literal, value })),
      word.map((value) => ({ type: TYPE.argument, value })),
      dates ? formatted : formatted.filter((el) => el.type === TYPE.number),
    ];
    if (extensions) leaves.push(extension);
    if (shape.inPlural) leaves.push(fc.constant({ type: TYPE.pound }));
    if (shape.depth <= 0) return fc.oneof(...leaves);
    const inner = { depth: shape.depth - 1 };
    const nested: fc.Arbitrary<MessageFormatElement>[] = [
      fc
        .tuple(word, arms({ ...inner, inPlural: false }, fc.uniqueArray(fc.constantFrom('male', 'female', 'a_b', 'x1'), { maxLength: 2 })))
        .map(([value, options]) => ({ type: TYPE.select, value, options })),
      fc
        .tuple(
          word,
          fc.constantFrom('cardinal', 'ordinal'),
          fc.constantFrom(0, 0, 1, 2),
          fc.uniqueArray(fc.constantFrom('zero', 'one', 'two', 'few', 'many', '=0', '=1', '=2', '=10'), { maxLength: 3 }),
        )
        .chain(([value, pluralType, offset, keys]) =>
          arms({ ...inner, inPlural: true }, fc.constant(keys)).map((options) => ({
            type: TYPE.plural,
            value,
            pluralType: pluralType,
            offset,
            options,
          })),
        ),
    ];
    if (tags) {
      nested.push(
        fc
          .tuple(tagName, elements({ ...inner, inPlural: shape.inPlural }))
          .map(([value, children]) => ({ type: TYPE.tag, value, children })),
      );
    }
    return fc.oneof({ depthSize: 'small' }, ...leaves, ...nested);
  };
  // A name used as two kinds of value the catalog refuses, so a message never does.
  return elements({ inPlural: false, depth }).filter((ast) => {
    let clash = false;
    argsOf(ast, () => (clash = true));
    return !clash;
  });
}

/** The tree as a writer and a reader agree on it: adjacent literals joined, empty ones dropped, `location` gone. */
export function normalize(elements: MessageFormatElement[]): MessageFormatElement[] {
  const out: MessageFormatElement[] = [];
  for (const el of elements) {
    const { location: _, ...rest } = el;
    let next = rest as MessageFormatElement;
    if (next.type === TYPE.literal && next.value === '') continue;
    if (next.type === TYPE.select || next.type === TYPE.plural)
      next = { ...next, options: Object.fromEntries(Object.entries(next.options).map(([k, o]) => [k, { value: normalize(o.value) }])) };
    if (next.type === TYPE.tag) next = { ...next, children: normalize(next.children) };
    const last = out.at(-1);
    if (next.type === TYPE.literal && last?.type === TYPE.literal) out[out.length - 1] = { ...last, value: last.value + next.value };
    else out.push(next);
  }
  return out;
}

/**
 * The tree as plain data compared by meaning: normalized, and a plain `{n, number}` in a plural on `n` with no offset
 * written `#`, which is how the MF1 writer says it.
 */
export function plain(elements: MessageFormatElement[]): unknown {
  const pounds = (els: MessageFormatElement[], plural: string | undefined): MessageFormatElement[] =>
    els.map((el) => {
      if (el.type === TYPE.number && el.value === plural && (el.style === null || el.style === undefined)) return { type: TYPE.pound };
      if (el.type === TYPE.plural) {
        const own = el.offset === 0 ? el.value : undefined;
        return { ...el, options: Object.fromEntries(Object.entries(el.options).map(([k, o]) => [k, { value: pounds(o.value, own) }])) };
      }
      if (el.type === TYPE.select) {
        return {
          ...el,
          options: Object.fromEntries(Object.entries(el.options).map(([k, o]) => [k, { value: pounds(o.value, undefined) }])),
        };
      }
      if (el.type === TYPE.tag) return { ...el, children: pounds(el.children, plural) };
      return el;
    });
  return JSON.parse(JSON.stringify(normalize(pounds(elements, undefined))));
}

/** The moment relative times are read at, and dates sampled around. */
export const NOW = Date.UTC(2026, 0, 5, 14, 30, 15);
/** The helpers' clock, so relative times render alike every run. */
export const clock = { relative: relativeTime, now: () => NOW };

/** What a value is drawn from, for each name a tree may use, so values shrink apart from the tree (`valuesOf`). */
export interface Sample {
  number: number;
  /** Which date, time, select arm or string. */
  pick: number;
  list: string[];
  /** Left out, where values may be missing. */
  missing: boolean;
}

const sample: fc.Arbitrary<Sample> = fc.record({
  number: fc.oneof(fc.integer({ min: -3, max: 25 }), fc.constantFrom(0, 1, 2, 3, 5, 11, 21, 101, 1.5, 0.25, 1234.5, 1e6)),
  pick: fc.nat(9),
  list: fc.array(fc.constantFrom('tea', 'milk', 'honey'), { maxLength: 4 }),
  missing: fc.boolean(),
});

/** A sample for every argument name the trees use. */
export const samples: fc.Arbitrary<Record<string, Sample>> = fc.record(Object.fromEntries(WORDS.map((w) => [w, sample])));

const DATES = [new Date(NOW), new Date(Date.UTC(1999, 11, 31, 23, 59))];
const AGO = [20_000, 300_000, 86_400_000, 864_000_000, -7_200_000];

function valueOf(type: string, s: Sample): unknown {
  // A name used both as text and as a number (`{n}` beside `{n, plural, …}`) is given a number.
  if (type.startsWith('readonly')) return s.list;
  if (type === 'number' || (/\bnumber\b/.test(type) && !type.includes('Date'))) return s.number;
  if (type === 'Date | number') return DATES[s.pick % DATES.length];
  if (type === 'Date | number | string') return NOW - AGO[s.pick % AGO.length]!;
  if (type.startsWith('boolean')) return s.pick % 2 === 0;
  const arms = [...type.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`) as string);
  const choices = arms.length > 0 ? [...arms, 'zzz'] : ['Ada', 'x', ''];
  return choices[s.pick % choices.length];
}

/** Values for a message's arguments from `drawn`, as their types say, some left out where `missing`; tags render as `<t>…</t>`. */
export function valuesOf(ast: MessageFormatElement[], drawn: Record<string, Sample>, missing = false): Record<string, unknown> {
  const values: Record<string, unknown> = Object.fromEntries(tagsOf(ast).map((t) => [t, (c: unknown[]) => `<${t}>${c.join('')}</${t}>`]));
  for (const [name, type] of argsOf(ast, () => {})) {
    const s = drawn[name];
    if (s === undefined || (missing && s.missing)) continue;
    values[name] = valueOf(type, s);
  }
  return values;
}
