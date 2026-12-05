/**
 * The compiler against the reference: a message compiled into a locale module and read through `createCopy`, as an app
 * reads it, says what `renderer` says, missing values included; and, where every value is given, what
 * `intl-messageformat`, formatjs's own runtime over the same parser, says.
 */
import { describe, expect, test } from 'bun:test';

import fc from 'fast-check';
import { IntlMessageFormat } from 'intl-messageformat';

import { createCopy, defineCatalog } from '#src/runtime/copy.ts';
import { relativeTime } from '#src/runtime/relative.ts';
import { renderer } from '#src/tools/compile.ts';
import { TYPE, walk, type MessageFormatElement } from '#src/tools/icu.ts';
import { toMf1 } from '#src/tools/mf1.ts';

import { compiled } from '#test/fixture.ts';
import { clock, NOW, params, samples, tree, valuesOf, timeout } from './messages.ts';

const LOCALES = ['en', 'ru', 'ar', 'ja'];

const cases = fc.tuple(tree(), fc.constantFrom(...LOCALES), fc.array(samples, { minLength: 1, maxLength: 3 }));

/** The message as an app reads it: compiled, in a catalog, through a copy; each value refused reported, never thrown. */
function read(ast: MessageFormatElement[], locale: string) {
  const copy = createCopy(
    defineCatalog({
      source: locale,
      locales: [locale],
      messages: { [locale]: compiled([['m', ast]]) },
      loaders: {},
      relative: relativeTime,
    }),
    { locale, now: () => NOW, onError: () => {}, onMissing: (key) => key },
  );
  return (values: Record<string, unknown>) => copy.rich('m' as never, values as never).join('');
}

/**
 * Where prosebook means something formatjs doesn't: its own placeholders, which formatjs can't read, and MF1's named
 * date and time styles, which prosebook takes as `Intl`'s `dateStyle` and `timeStyle` and formatjs as its own options.
 */
function formatjsReads(ast: MessageFormatElement[]): boolean {
  let reads = true;
  walk(ast, (el) => {
    if ((el.type as number) >= 100) reads = false;
    if ((el.type === TYPE.date || el.type === TYPE.time) && (typeof el.style === 'string' || el.style === null || el.style === undefined))
      reads = false;
  });
  return reads;
}

describe('compiled messages', () => {
  test(
    'read through a copy, say what the reference renderer says, values missing or not',
    () => {
      fc.assert(
        fc.property(cases, fc.boolean(), ([ast, locale, drawn], missing) => {
          const app = read(ast, locale);
          const reference = renderer(ast, locale, clock);
          for (const values of drawn.map((d) => valuesOf(ast, d, missing))) {
            const message = toMf1(ast);
            expect({ message, values, text: app(values) }).toEqual({ message, values, text: reference(values) });
          }
        }),
        params(),
      );
    },
    timeout(),
  );

  test(
    'say what intl-messageformat says, every value given',
    () => {
      fc.assert(
        fc.property(
          fc.tuple(
            tree({ extensions: false }).filter(formatjsReads),
            fc.constantFrom(...LOCALES),
            fc.array(samples, { minLength: 1, maxLength: 3 }),
          ),
          ([ast, locale, drawn]) => {
            const message = toMf1(ast);
            const formatjs = new IntlMessageFormat(ast, locale);
            const ours = renderer(ast, locale, clock);
            for (const values of drawn.map((d) => valuesOf(ast, d))) {
              const theirs = [formatjs.format(values as never)].flat().join('');
              expect({ message, values, text: ours(values) }).toEqual({ message, values, text: theirs });
            }
          },
        ),
        params(),
      );
    },
    timeout(),
  );
});
