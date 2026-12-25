/**
 * Holds every source message to the mechanical half of a writing guide: budgets, periods, case,
 * dashes, spelling, contractions, the product's one word per concept, and banned words. What needs
 * judgment stays with review. An entry a rule is wrong about says so under `allow`, with the reason,
 * and an exemption that no longer matches anything fails too, so none outlive the words they excused.
 *
 * The core rules are written as a plugin's are: a project adds its own through `lint.plugins`, as
 * code or as data, and they read the same readings of a message and are exempted the same way.
 */
import { formatIn } from '#src/runtime/formats.ts';

import type { Message } from './catalog.ts';
import type { ResolvedConfig } from './config.ts';
import { apart, entriesSaying } from './duplicates.ts';
import {
  beyondOptions,
  categoriesOf,
  inlined,
  namedOf,
  selectionOf,
  shownAs,
  staticLiteral,
  TYPE,
  walk,
  type MessageFormatElement,
} from './icu.ts';
import { asWritten, fixed, HOLE, literalsIn, placesOf, takesInHole, type Literal } from './places.ts';
import { byLocale, formalityIn, FORMS, FULL_WIDTH, QUOTED, toneIn, type Formality, type KindRule, type Severity } from './presets.ts';

/** What a rule is given about one message in one locale. */
export interface RuleContext {
  /** The entry, as the source catalog has it. */
  message: Message;
  /** The locale read: the source, or a translation's. */
  locale: string;
  /** The message in that locale. */
  ast: MessageFormatElement[];
  /** The message in that locale as its file writes it, where `asWritten` finds a match. */
  written: string;
  /** The shape the message's kind is held to, when it names a kind the config defines. */
  kind: KindRule | undefined;
  /** The message in that locale, as prose. */
  text: Readings;
  /** The source message as prose, to hold a translation to it: `text` itself in the source locale. */
  source: Readings;
  /** Every entry of the catalog, for a rule that holds one entry to the others. */
  catalog: readonly Message[];
  config: ResolvedConfig;
}

interface RuleBase {
  /** One sentence: what the rule holds a string to. */
  description: string;
  /** Its severity under `extends: 'recommended'`; off when unset. */
  recommended?: Severity;
  /** Its severity under `extends: 'strict'`; `error` when unset. */
  strict?: Severity;
  /**
   * Only entries of these kinds, on these surfaces, or in these areas (a key's first segment); an
   * entry that says no kind or surface is skipped by a rule that names some. Only the source unless
   * `locale` says otherwise, since most writing rules are written for one language: `all` reads
   * every locale, and a list those languages and their regions (`de` covers `de-CH`).
   */
  on?: { kind?: string[]; surface?: string[]; area?: string[]; locale?: 'all' | string[]; docs?: boolean };
  /** Said in the writing guide too, before the writing, for a rule worth knowing before the lint finds it. */
  guide?: boolean;
  /**
   * Reads each entry's `context` too, in the source, beside the message: a writer copies the context's
   * words into the copy, so a rule against a habit of prose holds the context to the same words.
   */
  context?: boolean;
}

/** A rule written as code. */
export interface CheckRule extends RuleBase {
  /** What is wrong with the message, a sentence each that states the fix; none when it passes. */
  check(context: RuleContext): (string | Report)[];
}

/** A finding that can say where it is, and what to write instead. */
export interface Report {
  message: string;
  /**
   * The words the finding is about, as a reading has them: found in the message's text, in any case,
   * a `HOLE` in them as the placeholder written there (and then with no fix). A regular expression
   * finds its places itself, in the text between placeholders.
   */
  match?: string | RegExp;
  /**
   * What `prosebook lint --fix` writes in place of `match`, wherever it stands; its case follows the
   * text's. For a regular expression, a replacement as `String.replace` takes it (`$1`).
   */
  fix?: string;
  /**
   * Findings that are one problem across entries, which the text output says once, at `key`'s entry:
   * `duplicate`'s group. Each entry still has its own finding, for its exemption and for SARIF.
   */
  group?: { key: string; message: string };
}

/** A replacement in a message's text, by offset. */
export interface Edit {
  start: number;
  end: number;
  text: string;
}

/*
 * Rules written as data, after Vale's, so a JSON config can carry them. Words and patterns are looked
 * for in every reading, so one in a `one` arm is found; counts and case read the `other` arms. A
 * pattern is a regular expression with the `u` flag, and sees a placeholder as `HOLE`. A message
 * names what was found with `{match}`, and the other fields its rule lists.
 */

/** Words or patterns a string never uses. */
export interface ExistenceRule extends RuleBase {
  type: 'existence';
  /** Words or phrases, matched whole and in any case. `{match}` is the one listed. */
  words?: string[];
  /** `{match}` is the text matched, as the message writes it: `{team}’s` for `${HOLE}'s`. */
  patterns?: string[];
  ignoreCase?: boolean;
  message: string;
}

/** A word or phrase the product writes another way. */
export interface SubstitutionRule extends RuleBase {
  type: 'substitution';
  /** A word or phrase, matched whole and in any case, and the one written instead. */
  swap: Record<string, string>;
  /** `{match}` and `{use}`; `"{match}" is written "{use}"` when unset. */
  message?: string;
}

/** A budget, beside the one a kind sets: per surface, say, or in characters. */
export interface OccurrenceRule extends RuleBase {
  type: 'occurrence';
  /** Every word, placeholders included; sentences; or characters, placeholders not included. */
  count: 'words' | 'sentences' | 'characters';
  max?: number;
  min?: number;
  /** `max` and `min` are multiples of the source's count: `max: 1.4` is 40% longer than the source at most. */
  relative?: boolean;
  /** `{count}`, `{max}`, `{min}`, and with `relative`, `{source}` (the source's count) and `{limit}`. */
  message?: string;
}

export interface CapitalizationRule extends RuleBase {
  type: 'capitalization';
  /** `sentence` capitalizes only the first word and proper nouns, `title` every word but short function words. */
  case: 'sentence' | 'title' | 'lower' | 'upper';
  /** Words that keep their case, beside `lint.properNouns`. */
  exceptions?: string[];
  /** `{match}` is the first word out of case. */
  message?: string;
}

/** A string that matches `when` (every string, when unset) matches `require` too. */
export interface ConditionalRule extends RuleBase {
  type: 'conditional';
  when?: string;
  require: string;
  ignoreCase?: boolean;
  /** `{match}` is the text `when` matched, as the message writes it. */
  message: string;
}

/**
 * Advice no pattern can check: "an error says what to do next". Said in the writing guide only, as its
 * description, and on under either preset unless it says otherwise, since no finding comes of it.
 */
export interface GuidelineRule extends RuleBase {
  type: 'guideline';
}

export type Rule = CheckRule | ExistenceRule | SubstitutionRule | OccurrenceRule | CapitalizationRule | ConditionalRule | GuidelineRule;

/** A set of rules, named `<name>/<rule>` in `lint.rules` and in an entry's `allow`. */
export interface Plugin {
  name: string;
  rules: Record<string, Rule>;
}

/** Typed plugin, for `lint.plugins`. */
export function definePlugin(plugin: Plugin): Plugin {
  return plugin;
}

export interface Finding {
  key: string;
  /** The catalog file, or for a translation, the locale's file. */
  file: string;
  /** The locale whose text the finding is about; the source for an `allow` finding. */
  locale: string;
  /** The rule's name, or `allow` for an exemption that is itself wrong. */
  rule: string;
  severity: Exclude<Severity, 'off'>;
  message: string;
  /** Where in the locale's message text, when the rule named a match and it is written there as read. */
  at?: { start: number; end: number };
  /** The edits that fix it, at every place the match stands. */
  fix?: Edit[];
  /** The problem it is part of, said once for every entry in it (`Report.group`), at `key` in `file`. */
  group?: { key: string; file: string; message: string };
  /** For a guideline a judge found broken, the text it suggested in the entry's place, which `fix` writes. */
  suggestion?: string;
  /** Its `fix` is a rewrite, not a mechanical change: written by `lint --fix --unsafe` only. */
  unsafe?: boolean;
  /** The rule whose exemption the entry no longer needs, which `lint --fix --unsafe` takes out of its `allow`. */
  unallow?: string;
}

/** Tags whose content is code or a literal the reader types, not prose. */
const VERBATIM_TAGS = new Set(['code', 'mono', 'kbd', 'keycap', 'nums']);

function renderAs(elements: MessageFormatElement[], arm: string | null): string {
  let out = '';
  for (const el of elements) {
    if (el.type === TYPE.literal) {
      out += el.value;
    } else if (el.type === TYPE.tag) {
      // A tag with no children is a slot the app fills, `Active <time></time> ago`: a value, as a placeholder is.
      out += VERBATIM_TAGS.has(el.value) || el.children.length === 0 ? HOLE : renderAs(el.children, arm);
    } else if (el.type === TYPE.plural || el.type === TYPE.select) {
      const option = arm === null ? undefined : (el.options[arm] ?? el.options['other']);
      out += option === undefined ? HOLE : renderAs(option.value, arm);
    } else {
      out += HOLE;
    }
  }
  return out;
}

/** A term then what it means, `{code} - the folder`, with no other dash after it. */
const DEFINITION = new RegExp(String.raw`^${HOLE}\s[–-]\s(?!.*(?:—|\s[–-]\s))`, 'u');

/** The message as prose: placeholders and verbatim tags read as `HOLE`, and `’` as `'` in `variants`. */
export interface Readings {
  /** Every `other` arm taken: what a budget is measured on. */
  primary: string;
  /** One reading per arm, so a word hidden in `one` is still found. */
  variants: string[];
  /** Only the words the message always carries. */
  skeleton: string;
}

export function readings(written: MessageFormatElement[]): Readings {
  // A name the message says is read as its text, as the reader sees it.
  const message = inlined(written);
  const literal = staticLiteral(message);
  const ast = literal === undefined ? message : ([{ type: TYPE.literal, value: literal }] as MessageFormatElement[]);
  const arms = new Set<string>();
  const collect = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.plural || el.type === TYPE.select) {
        for (const [name, option] of Object.entries(el.options)) {
          arms.add(name);
          collect(option.value);
        }
      }
      if (el.type === TYPE.tag) collect(el.children);
    }
  };
  collect(ast);
  const primary = renderAs(ast, 'other');
  const variants = new Set([primary, ...[...arms].map((arm) => renderAs(ast, arm))]);
  return { primary, variants: [...variants].map((v) => v.replace(/\u2019/g, "'")), skeleton: renderAs(ast, null) };
}

/** What a reader sees end to end, less a placeholder appended at the very end. */
const prose = (text: string) => text.replace(new RegExp(`[\\s${HOLE}]+$`), '');

const FREE = new Set('a an the this that these those it its them your and or to of for by in on at from with'.split(' '));

const tokens = (text: string) => text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w) || w.includes(HOLE));

/** The words a budget counts: articles, short prepositions and asides in parentheses are free. */
export function words(text: string): string[] {
  return tokens(text.replace(/\s*\([^)]*\)/g, '')).filter((w) => !FREE.has(w.toLowerCase().replace(/[^\p{L}]/gu, '')));
}

const ABBREVIATIONS = /\b(?:e\.g|i\.e|vs|etc)\.$/i;

/** Marks that trail off rather than stop: `Importing {name}… 3 files left.` is one sentence. */
const ELLIPSIS = /^(?:…|\.{3})+$/;

/** What stands before a mark that ends no sentence, as nothing follows a word: `Type . or .. for the folder.` */
const NOT_AFTER_WORD = /^$|[\s"'`([“‘]$/u;

export function sentences(text: string): number {
  let count = 1;
  const boundary = /([.!?…]+)["')\]”’]*\s+(?=\S)/gu;
  for (let m = boundary.exec(text); m !== null; m = boundary.exec(text)) {
    if (ELLIPSIS.test(m[1]!) || NOT_AFTER_WORD.test(text.slice(0, m.index))) continue;
    if (!ABBREVIATIONS.test(text.slice(0, m.index + m[0].trimEnd().length))) count += 1;
  }

  return count;
}

/** A word or phrase on its own, not inside a longer word or a hyphenated compound. */
export function phrase(p: string): RegExp {
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+');
  return new RegExp(`(?<![\\p{L}\\p{N}'-])${escaped}(?![\\p{L}\\p{N}'-])`, 'iu');
}

// "Just now" says when, not that something is easy: a relative time's now reads so.
const SAYS_WHEN = /(?<![\p{L}\p{N}'-])just\s+now(?![\p{L}\p{N}'-])/giu;

/** The words and phrases of `list` that some reading carries. */
const listed = (variants: string[], list: string[]) => list.filter((w) => variants.some((v) => phrase(w).test(v)));

const unquoted = (token: string) => token.replace(/^[("'“‘]+|[)"'”’.,:;!?]+$/g, '');

/** A name by its case or a code name by its dot, never a word capitalized by mistake: `GitHub`, `Client.Link`. */
const NAMED = /^.\p{L}*\p{Lu}|\p{L}\.\p{L}/u;

function capitalizedWord(text: string, proper: Set<string>): string | undefined {
  const parts = text.split(/\s+/).filter(Boolean);
  // The sentence starts at its first word: past an emoji, and past a label in brackets, `[Beta] Export data`.
  let first = parts.findIndex((p) => /\p{L}/u.test(p));
  if (parts[first]?.startsWith('[') === true) {
    const closed = parts.findIndex((p, i) => i >= first && p.endsWith(']'));
    if (closed !== -1) first = parts.findIndex((p, i) => i > closed && /\p{L}/u.test(p));
  }
  if (first === -1) return undefined;
  for (let i = first + 1; i < parts.length; i++) {
    const word = unquoted(parts[i]!);
    if (!/^\p{Lu}\p{Ll}/u.test(word) || proper.has(word) || NAMED.test(word)) continue;
    if (/[.:?!]["')]*$/.test(parts[i - 1]!)) continue;
    return word;
  }
  return undefined;
}

/** Words a count is followed by that are not plural nouns, though they end in s. */
const NOT_PLURAL = new Set('is was has does this its plus minus less yes us as bus gas news series'.split(' '));

/**
 * The singular of an English plural noun, or nothing where it doesn't look like one. A word with no
 * vowel is a unit or an abbreviation (`kbps`, `fps`, `hrs`), which reads the same after 1.
 */
export function singularOf(word: string): string | undefined {
  const lower = word.toLowerCase();
  if (word.length < 3 || !lower.endsWith('s') || lower.endsWith('ss') || NOT_PLURAL.has(lower)) return undefined;
  if (!/[aeiouy]/.test(lower)) return undefined;
  if (/[^aeiou]ies$/.test(lower)) return `${word.slice(0, -3)}y`;
  if (/(?:s|x|z|ch|sh)es$/.test(lower)) return word.slice(0, -2);
  return word.slice(0, -1);
}

const MINOR = new Set('a an the and but or nor for so yet as at by in of off on per to up via with'.split(' '));

/** The first word out of `style` case, less those in `keep`. */
function outOfCase(text: string, style: CapitalizationRule['case'], keep: Set<string>): string | undefined {
  if (style === 'sentence') return capitalizedWord(text, keep);
  const list = text
    .split(/\s+/)
    .map(unquoted)
    .filter((w) => /\p{L}/u.test(w) && !keep.has(w));
  return list.find((w, i) => {
    if (style === 'lower') return /\p{Lu}/u.test(w);
    if (style === 'upper') return /\p{Ll}/u.test(w);
    return /^\p{Ll}/u.test(w) && (i === 0 || !MINOR.has(w));
  });
}

const CONTRACTIONS: [RegExp, string][] = [
  [/\bcannot\b/i, "can't"],
  [/\bcan not\b/i, "can't"],
  [/\bwill not\b/i, "won't"],
  [/\b(could|would|should|is|are|was|were|do|does|did|has|have|had|must|need) not\b/i, "n't"],
];

/** Calls `visit` on every run of elements that sit side by side, with the arguments a plural around it counts. */
function eachRun(
  elements: MessageFormatElement[],
  visit: (run: MessageFormatElement[], counted: ReadonlySet<string>) => void,
  counted: ReadonlySet<string> = new Set(),
): void {
  visit(elements, counted);
  for (const el of elements) {
    if (el.type === TYPE.plural) for (const o of Object.values(el.options)) eachRun(o.value, visit, new Set([...counted, el.value]));
    if (el.type === TYPE.select) for (const o of Object.values(el.options)) eachRun(o.value, visit, counted);
    if (el.type === TYPE.tag) eachRun(el.children, visit, counted);
  }
}

/**
 * The total of a ratio, `{used} of {total} tokens`: what it counts is a whole, which is one only as
 * the ratio's other side is, and "1 of 1 tokens" is rare enough to leave to `allow`.
 */
function isTotal(run: MessageFormatElement[], i: number): boolean {
  const before = run[i - 1];
  const part = run[i - 2];
  return (
    before?.type === TYPE.literal &&
    /^\s+of\s+$/.test(before.value) &&
    (part?.type === TYPE.number || part?.type === TYPE.argument || part?.type === TYPE.pound)
  );
}

/** A plain placeholder named as a count. A number placeholder is one whatever its name. */
const COUNT_NAME = /^(?:n|num|count|total|amount|quantity)$|(?:count|total)$/i;

/**
 * Whether an arm ends with a stop; nothing for an arm with no words, or one that trails off in an
 * ellipsis (`Saving…`, `Save as…`), which is neither. Which stop is the arm's own: a question in
 * `one` and a second sentence after it in `other` both end well.
 */
function endsWithStop(arm: MessageFormatElement[]): boolean | undefined {
  const text = prose(renderAs(arm, 'other')).trim();
  if (text.replaceAll(HOLE, '').trim() === '' || /(?:…|\.{3})["')”»」』]*$/u.test(text)) return undefined;
  return hasStop(text);
}

/** Ends with a stop in any script (`。`, `؟`, `;` as Greek writes `?`), though not a comma. */
const hasStop = (text: string) => /(?![,，、،])[\p{Terminal_Punctuation}…]["')”»」』]*$/u.test(prose(text).trim());

const CURRENCY_BEFORE = /[$€£¥₹]\s?$/;

/** A unit written after a number by hand (`{h, number}h`, `{size, number} MB`), and the `Intl` unit that writes it. */
const UNIT_AFTER = /^\s?(ms|sec|secs|min|mins|hrs?|[hmsd]|[kmgt]b|km|cm|mm|kg|lbs?|mi|ft)(?![\p{L}\d])/iu;
/** A capital letter alone is no unit: `{count}M` is millions, `{n}K` thousands. */
function unitAfter(text: string): string | undefined {
  const unit = UNIT_AFTER.exec(text)?.[1];
  return unit !== undefined && unit.length === 1 && unit !== unit.toLowerCase() ? undefined : unit;
}

const UNITS: Record<string, string> = {
  ms: 'millisecond',
  s: 'second',
  sec: 'second',
  secs: 'second',
  m: 'minute',
  min: 'minute',
  mins: 'minute',
  h: 'hour',
  hr: 'hour',
  hrs: 'hour',
  d: 'day',
  kb: 'kilobyte',
  mb: 'megabyte',
  gb: 'gigabyte',
  tb: 'terabyte',
  km: 'kilometer',
  cm: 'centimeter',
  mm: 'millimeter',
  kg: 'kilogram',
  lb: 'pound',
  lbs: 'pound',
  mi: 'mile',
  ft: 'foot',
};

/**
 * The ways a path through menus is written, the separator in a group: an arrow or `›` however
 * spaced, and `>` or `/` only spaced, each between words or placeholders, so "View loop →" is an
 * affordance and "2 > 1" no path. A slash takes a capital after it and, in the check, a second one
 * in the same text, since "Preference / Context" says "or"; any other separator standing alone takes
 * a capital after it, as a menu's name has, since "origin → {hops}" is a flow. The match takes the
 * spaces around, so the fix spaces the separator.
 */
const PATH_SEPARATORS = new RegExp(
  String.raw`(?<=[\p{L}\p{N}${HOLE}])\s*(→|->|›)\s*(?=[\p{L}\p{N}${HOLE}])|(?<=[\p{L}${HOLE}])\s+(>)\s+(?=[\p{L}${HOLE}])|(?<=\p{L})\s+(\/)\s+(?=\p{Lu})`,
  'gu',
);

/**
 * A spaced hyphen or en dash between numbers, or a date and a date: "1 - 5", "9am - 5pm",
 * "Mar 30 - Apr 6". A range, which an en dash writes: unspaced between two single terms, spaced
 * where a side holds a space.
 */
const RANGE = /(?<=\d[\p{L}.]*)\s[–-]\s(?=(?:\p{L}+\.?\s)?\d)/u;

const OFF_SCREEN = new Set(['aria']);

// One for every call, as making one takes most of the time of a name, and the judge asks for each entry's.
let languages: Intl.DisplayNames | undefined;

/** A locale's language in English words: `pl` is Polish. */
export function languageName(locale: string): string {
  try {
    return (languages ??= new Intl.DisplayNames(['en'], { type: 'language' })).of(locale) ?? locale;
  } catch {
    return locale;
  }
}

// Not Intl.ListFormat, whose English has the serial comma this prose doesn't.
const listOf = (items: string[], joiner = 'and') =>
  items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${joiner} ${items.at(-1)}`;

/**
 * The counts a plural's forms are required for: every whole number up to this. A form only larger
 * numbers or fractions reach (French `many`, for a million; Czech `many`, for 1.5) isn't required,
 * since most counts never reach it, though a plural may still write it.
 */
const COUNTS_UP_TO = 1000;

interface PluralForms {
  el: Extract<MessageFormatElement, { type: TYPE.plural }>;
  ordinal: boolean;
  /** The locale's rules, as the plural selects: with an MF2 selector's digit options. */
  rules: Intl.PluralRules;
  /** Every form the locale has. */
  forms: string[];
  /** The forms the plural's arms name. */
  written: Set<string>;
}

/** Calls `visit` on every plural that selects by form, with the forms its locale has and those it writes. */
function eachPlural(ast: MessageFormatElement[], locale: string, visit: (plural: PluralForms) => void): void {
  // Where ICU has no rules (Toki Pona), Intl gives the machine's default locale's: nothing to hold the arms to.
  if (!knowsPlurals(locale)) return;
  walk(ast, (el) => {
    if (el.type !== TYPE.plural) return;
    const selection = selectionOf(el);
    if (selection?.fn.options.select === 'exact') return;
    const ordinal = el.pluralType === 'ordinal';
    const rules = new Intl.PluralRules(locale, { ...selection?.options, type: ordinal ? 'ordinal' : 'cardinal' });
    visit({ el, ordinal, rules, forms: rules.resolvedOptions().pluralCategories, written: new Set(categoriesOf(el)) });
  });
}

const knowsPlurals = (locale: string) => Intl.PluralRules.supportedLocalesOf(locale).length > 0;

/** Whether a locale's `one` is 1 alone, so an arm writing 1 says it right: German's, not French's (0 too) or Russian's (21). */
function oneIsOne(locale: string): boolean {
  if (!knowsPlurals(locale)) return false;
  const rules = new Intl.PluralRules(locale);
  return [0, 0.5, 1.5, 21, 101].every((n) => rules.select(n) !== 'one');
}

/** Whether an arm shows the number it is picked by, as `#` or as the argument itself. */
function showsCount(arm: MessageFormatElement[], name: string): boolean {
  let shows = false;
  walk(arm, (el) => {
    if (el.type === TYPE.pound || ((el.type === TYPE.number || el.type === TYPE.argument) && el.value === name)) shows = true;
  });
  return shows;
}

/**
 * The words an arm counts: those after its count up to the phrase's end (`Notifications, # unread`
 * counts "unread"), or every word of an arm that doesn't show the count.
 */
function countedWords(arm: MessageFormatElement[], name: string): string[] {
  const COUNT = '\u0000';
  const render = (elements: MessageFormatElement[]): string =>
    elements
      .map((el) => {
        if (el.type === TYPE.pound || ((el.type === TYPE.number || el.type === TYPE.argument) && el.value === name)) return COUNT;
        if (el.type === TYPE.literal) return el.value;
        if (el.type === TYPE.tag) return VERBATIM_TAGS.has(el.value) ? HOLE : render(el.children);
        if (el.type === TYPE.plural || el.type === TYPE.select) return render(el.options['other']?.value ?? []);
        return HOLE;
      })
      .join('');
  const [before = '', ...after] = render(arm).split(COUNT);
  const phrases = after.length === 0 ? [before] : after.map((text) => /^[^.,;:!?()…—–]*/u.exec(text)![0]);
  return phrases.flatMap((phrase) => phrase.match(/\p{L}[\p{L}'’]*/gu) ?? []);
}

/** No-break spaces, as French sets them: written as escapes, since an editor shows neither. */
const NBSP = '\u00A0';
const NARROW_NBSP = '\u202F';

const an = (word = 'string') => `${/^[aeiou]/i.test(word) ? 'an' : 'a'} ${word}`;

export const CORE_RULES = {
  whitespace: {
    description: 'No leading, trailing or doubled spaces.',
    recommended: 'error',
    on: { locale: 'all' },
    check: ({ text }) => {
      const message = 'no leading, trailing or doubled spaces';
      // As a match, two spaces stand for a run of any length.
      if (text.variants.some((v) => v.includes('  '))) return [{ message, match: '  ', fix: ' ' }];
      return text.variants.some((v) => /^\s|\s$/.test(v.replaceAll(HOLE, 'x'))) ? [message] : [];
    },
  },
  'word-budget': {
    description: "A kind with `maxWords` stays within it. Articles, short prepositions and asides in parentheses don't count.",
    recommended: 'warn',
    check: ({ message: m, kind, text }) => {
      if (kind?.maxWords === undefined || OFF_SCREEN.has(m.surface ?? '')) return [];
      const n = words(text.primary).length;
      return n > kind.maxWords ? [`${an(m.kind)} is ${kind.maxWords} words at most, and this is ${n}`] : [];
    },
  },
  'sentence-budget': {
    description: 'A kind with `maxSentences` stays within it.',
    recommended: 'warn',
    check: ({ message: m, kind, text }) => {
      const most = (m.surface !== undefined ? kind?.maxSentencesOn?.[m.surface] : undefined) ?? kind?.maxSentences;
      if (most === undefined) return [];
      const n = sentences(prose(text.primary));
      return n > most
        ? [
            `${an(m.kind)}${kind?.maxSentencesOn?.[m.surface ?? ''] !== undefined ? ` on ${m.surface}` : ''} is ${most} sentence(s) at most, and this is ${n}`,
          ]
        : [];
    },
  },
  period: {
    description: 'A kind with `period: always` (or on a listed surface) ends with a period, unless the entry is a fragment.',
    recommended: 'warn',
    check: ({ message: m, kind, text }) => {
      const rule = kind?.period;
      const applies = rule === 'always' || (Array.isArray(rule) && rule.includes(m.surface ?? ''));
      return applies && !m.fragment && !/[.?!…:]["')”]*$/.test(prose(text.primary))
        ? [`${an(m.kind)} ends with a period, or is marked fragment: true`]
        : [];
    },
  },
  'no-period': {
    description: 'A kind with `period: never` ends without one.',
    recommended: 'warn',
    check: ({ message: m, kind, text }) =>
      kind?.period === 'never' && /[^.]\.$/.test(prose(text.primary)) ? [`${an(m.kind)} ends without a period`] : [],
  },
  'bare-name': {
    description: 'A kind with `bare: true` carries no explanation after a dash or a colon.',
    recommended: 'warn',
    // A colon before a value is a readout, as in "Zoom: 120%", not an explanation.
    check: ({ message: m, kind, text }) =>
      kind?.bare === true && new RegExp(`\\s[—–-]\\s|\\p{L}:\\s(?!${HOLE})`, 'u').test(text.skeleton)
        ? [`${an(m.kind)} carries no explanation after a dash or a colon`]
        : [],
  },
  'sentence-case': {
    description: 'A kind with `sentenceCase: true` capitalizes only its first word and proper nouns.',
    check: ({ message: m, kind, text, config }) => {
      if (kind?.sentenceCase !== true) return [];
      const word = outOfCase(text.primary, 'sentence', new Set(config.lint.properNouns));
      if (word === undefined) return [];
      return [
        {
          message: `"${word}" is capitalized in a sentence-case ${m.kind}: add the word to lint.properNouns if the word is a name`,
          match: word,
        },
      ];
    },
  },
  'banned-word': {
    description: 'A word or phrase from the banned lists.',
    recommended: 'warn',
    check: ({ text, config }) => {
      const variants = text.variants.map((v) => v.replace(SAYS_WHEN, ''));
      return config.lint.banned.flatMap(({ words: list, why }) =>
        listed(variants, list).map((w) => ({ message: `"${w}" ${why}`, match: w })),
      );
    },
  },
  spelling: {
    description: 'A spelling the product writes another way.',
    recommended: 'warn',
    check: ({ text, config: { lint } }) =>
      listed(text.variants, Object.keys(lint.spelling)).map((w) => ({
        message: `"${w}" is spelled "${lint.spelling[w]}"`,
        match: w,
        fix: lint.spelling[w],
      })),
  },
  'one-word': {
    description: 'A near-synonym for a concept the product has one word for.',
    recommended: 'warn',
    check: ({ text, config: { lint } }) =>
      listed(text.variants, Object.keys(lint.concepts)).map((w) => ({
        message: `"${w}" is "${lint.concepts[w]}" everywhere in the product`,
        match: w,
        fix: lint.concepts[w],
      })),
  },
  'no-em-dash': {
    description:
      'No em-dashes, and no spaced hyphen or en dash standing in for one. A range takes an en dash. A list item in the docs may open with its term, `` `root` - the folder ``.',
    check: ({ message, text }) => {
      // A doc's list of terms, as Markdown writes one: `` `root` - the config's folder ``, a code span and what it means.
      const definition = message.places?.[0]?.via === 'doc' && message.places[0].where === 'item';
      for (const v of text.variants) {
        if (definition && DEFINITION.test(v)) continue;
        const range = RANGE.exec(v);
        if (range !== null) {
          if (range[0].trim() === '–') continue;
          const single = /^\d/.test(v.slice(range.index + range[0].length));
          const fix = single ? '–' : ' – ';
          return [{ message: `a range is written with an en dash: "${single ? '1–5' : 'Mar 30 – Apr 6'}"`, match: range[0], fix }];
        }
        const found = /—|\s[–-]\s/.exec(v)?.[0];
        if (found === undefined) continue;
        const what = found === '—' ? 'an em-dash' : found.includes('–') ? 'a spaced en dash' : 'a spaced hyphen';
        return [{ message: `${what} stands in for punctuation: a comma, a period or a colon does the job`, match: found }];
      }
      return [];
    },
  },
  path: {
    description: 'A path through menus or settings is written with `lint.pathSeparator`, spaced: Settings › General.',
    check: ({ text, config }) => {
      const use = config.lint.pathSeparator;
      for (const v of text.variants) {
        const found = [...v.matchAll(PATH_SEPARATORS)];
        // One slash between two words is as often "or" as a path; two make a path.
        const slashes = found.filter((m) => m[3] !== undefined).length;
        // Each separator as written is one report, whose fix reaches every place it stands, so one fix spaces them all.
        const said = new Map<string, Report>();
        for (const m of found) {
          const separator = m[1] ?? m[2] ?? m[3];
          if (separator === use || (m[3] !== undefined && slashes < 2)) continue;
          if (found.length === 1 && !/^\p{Lu}/u.test(v.slice(m.index + m[0].length))) continue;
          said.set(m[0], { message: `a path is written with a spaced ${use}`, match: m[0], fix: ` ${use} ` });
        }
        if (said.size > 0) return [...said.values()];
      }
      return [];
    },
  },
  contractions: {
    description: '`could not`, `is not` and `cannot` are written as contractions.',
    check: ({ text }) =>
      CONTRACTIONS.flatMap(([pattern, short]) => {
        // Each phrase is one report, whose fix reaches every place it stands in any case, so one fix makes them all.
        const said = new Map<string, Report>();
        for (const found of text.variants.flatMap((v) => [...v.matchAll(new RegExp(pattern.source, 'gi'))])) {
          if (said.has(found[0].toLowerCase())) continue;
          // Lower case, which each place's case is put on (`inCaseOf`): `Do not` is `Don't`, `DO NOT` `DON'T`.
          const fix = short === "n't" ? `${found[1]!.toLowerCase()}n't` : short;
          said.set(found[0].toLowerCase(), { message: `"${found[0]}" is written as a contraction (${short})`, match: found[0], fix });
        }
        return [...said.values()];
      }),
  },
  ellipsis: {
    description: 'An ellipsis is one character, `…`, not three periods.',
    on: { locale: 'all' },
    check: ({ text }) =>
      text.variants.some((v) => v.includes('...')) ? [{ message: 'ellipses should be one character: …', match: '...', fix: '…' }] : [],
  },
  'plural-count': {
    description: 'A count followed by a plural noun, `{count} files`, is a plural, or it reads "1 files". English.',
    recommended: 'warn',
    check: ({ ast }) => {
      // By message, so the same words in each arm of a select are one finding.
      const said = new Map<string, Report>();
      eachRun(ast, (run, counted) =>
        run.forEach((el, i) => {
          if (el.type !== TYPE.number && el.type !== TYPE.argument) return;
          if (counted.has(el.value) || (el.type === TYPE.argument && !COUNT_NAME.test(el.value))) return;
          if (isTotal(run, i)) return;
          const next = run[i + 1];
          const word = next?.type === TYPE.literal ? /^\s+(\p{L}+)(?![\p{L}'])/u.exec(next.value)?.[1] : undefined;
          const one = word === undefined ? undefined : singularOf(word);
          if (word === undefined || one === undefined) return;
          const message = `${el.value} is followed by "${word}", which reads "1 ${word}": make it a plural with a "# ${one}" arm`;
          said.set(message, { message, match: word });
        }),
      );
      return [...said.values()];
    },
  },
  'plural-one': {
    description: "A plural's `one` arm writes the singular of what `other` counts, and says `#` rather than `1`.",
    recommended: 'warn',
    on: { locale: 'all' },
    check: ({ ast, locale, config }) => {
      const said: Report[] = [];
      walk(ast, (el) => {
        if (el.type !== TYPE.plural || el.pluralType !== 'cardinal') return;
        const { one, other } = el.options;
        if (one === undefined) return;
        // Turkish says "# dosya" for one and other alike, so only the source must tell them apart.
        if (locale === config.source && other !== undefined && renderAs(one.value, 'other') === renderAs(other.value, 'other')) {
          // `# failed` and `# unread` have no singular, and `plural-forms` wants their one arm written all the same.
          const word = countedWords(other.value, el.value).find((w) => singularOf(w) !== undefined);
          if (word !== undefined) {
            said.push({
              message: `the one and other arms of ${el.value} both write "${word}": write the singular, "${singularOf(word)}", in one`,
              match: word,
            });
          }
        }
        let literalOne = false;
        walk(one.value, (inner) => {
          if (inner.type === TYPE.literal && /(?<![\d.,])1(?![\d.,])/.test(inner.value)) literalOne = true;
        });
        // Russian's `one` is also 21 and 31, so a translator copying a written 1 gets it wrong there. A
        // translation into a language whose one is 1 alone says it right.
        if (!literalOne || (locale !== config.source && oneIsOne(locale))) return;
        const message = `the one arm of ${el.value} writes 1, which one is not in every language: write #, or make the arm =1`;
        said.push({ message, match: '1' });
      });
      return said;
    },
  },
  'arm-endings': {
    description: 'The arms of a plural or select end alike: all with a stop, or all without one.',
    recommended: 'warn',
    on: { locale: 'all' },
    check: ({ ast }) => {
      const said: string[] = [];
      walk(ast, (el) => {
        if (el.type !== TYPE.plural && el.type !== TYPE.select) return;
        const endings = new Set(Object.values(el.options).flatMap((o) => endsWithStop(o.value) ?? []));
        if (endings.size > 1) said.push(`some arms of ${el.value} end with a stop and some without: end them alike`);
      });
      return said;
    },
  },
  'formatted-by-hand': {
    description: 'A currency symbol or `%` typed beside a placeholder, or digits grouped by hand, which only suit one locale.',
    recommended: 'warn',
    on: { locale: 'all' },
    check: ({ ast, text, config }) => {
      const said = new Map<string, Report>();
      const say = (message: string, match: string) => said.set(message, { message, match });
      eachRun(ast, (run) =>
        run.forEach((el, i) => {
          if (el.type !== TYPE.number && el.type !== TYPE.argument) return;
          const before = run[i - 1];
          const after = run[i + 1];
          const symbol = before?.type === TYPE.literal ? CURRENCY_BEFORE.exec(before.value)?.[0].trim() : undefined;
          if (symbol !== undefined)
            say(`"${symbol}" is typed before ${el.value}: format it as a currency, which puts the symbol where the locale does`, symbol);
          if (after?.type === TYPE.literal && /^\s?%/.test(after.value))
            say(`"%" is typed after ${el.value}: format it as a percent, which takes the fraction (0.5 for 50%)`, '%');
          // A plain placeholder only where its name says it counts: `{name}s` is a word, not seconds.
          const unit = after?.type === TYPE.literal ? unitAfter(after.value) : undefined;
          if (unit !== undefined && (el.type === TYPE.number || COUNT_NAME.test(el.value))) {
            const name = UNITS[unit.toLowerCase()]!;
            const written =
              config.messageFormat === 2
                ? `{$${el.value} :unit unit=${name} unitDisplay=narrow}`
                : `{${el.value}, number, ::unit/${name} unit-width-narrow}`;
            say(`"${unit}" is typed after ${el.value}: format it as a unit, ${written}, which writes it as the locale does`, unit);
          }
        }),
      );
      const grouped = text.variants.map((v) => /\d{1,3}(?:,\d{3})+(?!\d)/.exec(v)?.[0]).find((g) => g !== undefined);
      if (grouped !== undefined)
        say(`"${grouped}" groups its digits the English way: make it a placeholder formatted as a number`, grouped);
      return [...said.values()];
    },
  },
  'named-format': {
    description: 'A number or date formatted as a format the config names (`formats`) says its name, so it changes with the rest.',
    recommended: 'warn',
    on: { locale: 'all' },
    check: ({ ast, locale, config }) => {
      const said = new Set<string>();
      walk(ast, (el) => {
        if (el.type !== TYPE.number && el.type !== TYPE.date && el.type !== TYPE.time) return;
        // A placeholder with no style asks for no format in particular.
        if (el.style === null || el.style === undefined || namedOf(el) !== undefined) return;
        const kind = el.type === TYPE.number ? 'number' : 'date';
        const shown = shownAs(el, locale);
        if (shown === undefined) return;
        // Two formats may show alike in one locale and apart in another, so a placeholder gets one finding naming each.
        // A format with steps, or the app's own formatter, shows values as no options written in a message do.
        const names = Object.keys(config.formats[kind] ?? {}).filter((name) => {
          const options = formatIn(config.formats, kind, name, locale);
          return options !== undefined && !beyondOptions(options) && shownAs(el, locale, options) === shown;
        });
        if (names.length === 0) return;
        const written = names.map((name) =>
          config.messageFormat === 2
            ? `{$${el.value} :${kind === 'number' ? 'number' : 'datetime'} format=${name}}`
            : `{${el.value}, ${el.type === TYPE.time ? 'time' : kind}, ${name}}`,
        );
        const formats = listOf(
          names.map((name) => `formats.${kind}.${name}`),
          'or',
        );
        said.add(`${el.value} is formatted as ${formats} is: name it, ${listOf(written, 'or')}, so it changes when the format does`);
      });
      return [...said];
    },
  },
  'source-ending': {
    description: 'A translation ends with a stop where its source does, and without one where it does not.',
    recommended: 'warn',
    on: { locale: 'all' },
    check: ({ text, source }) => {
      const ends = hasStop(text.primary);
      if (ends === hasStop(source.primary)) return [];
      return [
        ends
          ? 'ends with a stop, and the source does not: drop it'
          : 'the source ends with a stop, and this does not: end it as the source does',
      ];
    },
  },
  'plural-forms': {
    description: "A plural writes every form its locale's counts take.",
    recommended: 'error',
    on: { locale: 'all' },
    check: ({ ast, locale, message }) => {
      const said: string[] = [];
      eachPlural(ast, locale, ({ el, ordinal, rules, forms, written }) => {
        // Arms that are only exact numbers around an `other` that never shows the count pick by value, not by form.
        if ([...written].every((form) => form === 'other') && !showsCount(el.options['other']?.value ?? [], el.value)) return;
        const exact = new Set(Object.keys(el.options).flatMap((arm) => (arm.startsWith('=') ? [Number(arm.slice(1))] : [])));
        const reached = new Set<string>();
        const least = message.min.get(el.value) ?? 0;
        for (let n = least; n <= Math.max(least, COUNTS_UP_TO); n++) if (!exact.has(n)) reached.add(rules.select(n - el.offset));
        const missing = forms.filter((form) => form !== 'other' && reached.has(form) && !written.has(form));
        if (missing.length === 0) return;
        const takes = forms.filter((form) => form === 'other' || reached.has(form));
        said.push(
          `${languageName(locale)} writes {${el.value}} in the ${ordinal ? 'ordinal ' : ''}forms ${listOf(takes)}: add ${listOf(missing)}, even where an arm says what other says`,
        );
      });
      return said;
    },
  },
  'plural-unused-form': {
    description: 'A plural names no form its locale never picks: such an arm never shows. A count of its own is an exact arm, `=4`.',
    recommended: 'warn',
    strict: 'warn',
    on: { locale: 'all' },
    check: ({ ast, locale }) => {
      const said: string[] = [];
      eachPlural(ast, locale, ({ el, ordinal, forms, written }) => {
        const language = languageName(locale);
        for (const form of written) {
          if (forms.includes(form)) continue;
          said.push(
            form === 'zero' && !ordinal
              ? `${language} never picks zero for {${el.value}}, not even for 0: write =0, or remove the arm`
              : `${language} never picks ${form} for {${el.value}}: remove the arm, or write the count it is for as an exact arm, =4`,
          );
        }
      });
      return said;
    },
  },
  quotes: {
    description: "Quotes are its language's marks: „so“ in German, « ainsi » in French. `lint.quotes` sets them per locale.",
    recommended: 'warn',
    on: { locale: 'all' },
    check: ({ text, locale, config }) => {
      const marks = byLocale(config.lint.quotes, locale);
      if (marks === undefined) return [];
      const [open, close] = marks;
      const message = `${languageName(locale)} quotes with ${open.trim()}…${close.trim()}`;
      const said = new Map<string, Report>();
      for (const v of text.variants) {
        for (const m of v.matchAll(QUOTED)) {
          // An attribute the reader types as written, `rel="me"`, is code, not a quotation.
          if (v[m.index - 1] === '=') continue;
          const inner = m.slice(1).find((g) => g !== undefined)!;
          const right = `${open}${inner.trim()}${close}`;
          // The spaces inside French guillemets are `french-spacing`'s to find.
          if (m[0].replace(/\s/gu, '') === right.replace(/\s/gu, '')) continue;
          // Marks either side of a placeholder stand in two literals, which no fix can reach together.
          if (inner.includes(HOLE)) said.set(message, { message });
          else said.set(m[0], { message: `${message}: write ${right}`, match: m[0], fix: right });
        }
      }
      return [...said.values()];
    },
  },
  formality: {
    description: 'A locale addresses the reader in one form of `you`: the one `tone.formality` sets, else the one most of its entries use.',
    recommended: 'warn',
    on: { locale: 'all' },
    check: ({ message, locale, text, catalog, config }) => {
      const forms = byLocale(FORMS, locale);
      if (forms?.words === undefined) return [];
      const area = message.places === undefined ? message.area : undefined;
      const set = formalityIn(toneIn(config, area).formality, locale);
      const usual = set === undefined ? usualForm(catalog, locale, config.source, forms.words) : undefined;
      const wanted = set ?? usual?.form;
      if (wanted === undefined) return [];
      const other = wanted === 'formal' ? 'informal' : 'formal';
      const where =
        set === undefined
          ? `most of the ${languageName(locale)} copy is ${wanted} (${usual!.count} entries)`
          : `the ${languageName(locale)} copy is ${wanted} (tone.formality)`;
      return [...new Set(formWords(text.variants, forms.words[other]))].map((w) => ({
        message: `"${w}" is the ${other} you, where ${where}: write ${forms[wanted]}`,
        match: w,
      }));
    },
  },
  'french-spacing': {
    description: 'French sets a narrow no-break space before ; ! ? and inside « », and a no-break space before :.',
    recommended: 'warn',
    on: { locale: ['fr'] },
    check: ({ text, locale }) => {
      // Swiss French sets no space before ; ! and ?.
      const swiss = /^fr-ch\b/i.test(locale);
      const word = String.raw`[\p{L}\p{N}»)'’”${HOLE}]`;
      const found: [RegExp, string, string][] = [
        [new RegExp(String.raw`(?<=${word}) ?:(?=\s|${HOLE}|$)`, 'gu'), `${NBSP}:`, 'a no-break space before :'],
        [new RegExp(String.raw`« ?(?=[\p{L}\p{N}${HOLE}])`, 'gu'), `«${NARROW_NBSP}`, 'a narrow no-break space after «'],
        [new RegExp(String.raw`(?<=[\p{L}\p{N}.!?…${HOLE}]) ?»`, 'gu'), `${NARROW_NBSP}»`, 'a narrow no-break space before »'],
      ];
      if (!swiss)
        found.push([new RegExp(String.raw`(?<=${word}) ?([;!?])`, 'gu'), `${NARROW_NBSP}$1`, 'a narrow no-break space before ; ! and ?']);
      return found
        .filter(([pattern]) => text.variants.some((v) => new RegExp(pattern.source, 'u').test(v)))
        .map(([match, fix, what]) => ({ message: `French sets ${what}`, match, fix }));
    },
  },
  'inverted-marks': {
    description: 'Spanish opens a question with ¿ and an exclamation with ¡.',
    recommended: 'warn',
    on: { locale: ['es'] },
    check: ({ text }) => {
      const said = new Set<string>();
      for (const v of text.variants) {
        // Each sentence, up to the marks that end it: a question needs its ¿ after the stop before it.
        for (const m of v.matchAll(/[^.!?…]+([!?]+)/gu)) {
          const sentence = m[0].trim();
          const ends = m[1]!;
          if (ends.includes('?') && !sentence.includes('¿')) said.add(`a question in Spanish opens with ¿: ¿${sentence}`);
          if (ends.includes('!') && !ends.includes('?') && !sentence.includes('¡'))
            said.add(`an exclamation in Spanish opens with ¡: ¡${sentence}`);
        }
      }
      return [...said].map((message) => message.replaceAll(HOLE, '…'));
    },
  },
  'full-width': {
    description: 'Chinese and Japanese write the punctuation after their own text full-width: ，。？！ in Chinese, 、。 in Japanese.',
    recommended: 'warn',
    on: { locale: ['zh', 'ja'] },
    check: ({ text, locale }) => {
      const marks = byLocale(FULL_WIDTH, locale)!;
      const after = String.raw`(?<=[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー])`;
      return Object.entries(marks).flatMap(([half, full]) => {
        // A period before another is an ellipsis, which `ellipsis` writes as one character.
        const pattern = new RegExp(`${after}${half.replace(/[.?]/, '\\$&')}${half === '.' ? '(?!\\.)' : ''} *`, 'gu');
        if (!text.variants.some((v) => new RegExp(pattern.source, 'u').test(v))) return [];
        return [
          { message: `${languageName(locale)} writes ${half} after ${languageName(locale)} text as ${full}`, match: pattern, fix: full },
        ];
      });
    },
  },
  duplicate: {
    description: 'No two entries say the same words in the same role: one entry, read in both places, is translated once.',
    recommended: 'warn',
    check: ({ message, catalog, config }) => {
      if (message.remove) return [];
      const same = entriesSaying(catalog, message);
      // An exempt entry is still checked, so an exemption it no longer needs is found.
      if (apart(message)) return same.length > 1 ? [`says what ${same.find((m) => m !== message)!.key} says, in the same role`] : [];
      const group = same.filter((m) => !apart(m));
      const first = group[0];
      if (first === undefined || first === message) return [];
      const shared = config.extract.shared;
      const across = group.some((m) => m.area !== first.area) && shared !== undefined;
      const others = group.slice(1).map((m) => m.key);
      return [
        {
          message: across
            ? `repeats ${first.key} in the same role: move one into ${shared}.*, read that entry in both places, and remove the other`
            : `repeats ${first.key} in the same role: read ${first.key} where this entry is read, and remove this entry`,
          group: {
            key: first.key,
            message: `${others.length === 1 ? `${others[0]} says` : `${others.length} entries say`} this in the same role: ${
              across
                ? `move it into ${shared}.*, read it in their places, and remove them`
                : `read ${first.key} in their places, and remove them`
            }${others.length === 1 ? '' : ` (${listOf(others)})`}; prosebook lint --fix --unsafe merges them`,
          },
        },
      ];
    },
  },
} satisfies Record<string, CheckRule>;

export type CoreRule = keyof typeof CORE_RULES;

/** A word of a form of `you` as it may stand: see `FormsOfYou.words`. */
function formPattern(word: string): { pattern: RegExp; first: boolean } {
  if (/\p{Script=Han}/u.test(word)) return { pattern: new RegExp(word, 'gu'), first: true };
  const bounded = String.raw`(?<![\p{L}\p{N}])${word}(?![\p{L}\p{N}])`;
  const capital = word !== word.toLowerCase();
  return { pattern: new RegExp(bounded, capital ? 'gu' : 'giu'), first: !capital };
}

const FORM_PATTERNS = new Map<string, { pattern: RegExp; first: boolean }>();

/** The words of one form a message's readings say, a capitalized one only past a sentence's start. */
function formWords(variants: string[], words: string[]): string[] {
  const found: string[] = [];
  for (const word of words) {
    let compiled = FORM_PATTERNS.get(word);
    if (compiled === undefined) FORM_PATTERNS.set(word, (compiled = formPattern(word)));
    for (const v of variants) {
      for (const m of v.matchAll(compiled.pattern)) {
        const before = v.slice(0, m.index).trimEnd();
        if (!compiled.first && (before === '' || /[.!?:¿¡"“„«]$/u.test(before))) continue;
        found.push(m[0]);
      }
    }
  }
  return found;
}

// The form most of a locale's entries take, once per catalog read and locale.
const USUAL = new WeakMap<readonly Message[], Map<string, { form: Formality; count: number } | undefined>>();

/** The form more of a locale's entries take than the other, and how many; none where they're even. */
function usualForm(catalog: readonly Message[], locale: string, source: string, words: Record<Formality, string[]>) {
  let byLocale = USUAL.get(catalog);
  if (byLocale === undefined) USUAL.set(catalog, (byLocale = new Map()));
  if (byLocale.has(locale)) return byLocale.get(locale);
  const count = { formal: 0, informal: 0 };
  for (const m of catalog) {
    const ast = locale === source ? m.ast : m.translations.get(locale)?.ast;
    if (ast === undefined) continue;
    const { variants } = readings(ast);
    for (const form of ['formal', 'informal'] as const) if (formWords(variants, words[form]).length > 0) count[form]++;
  }
  const usual =
    count.formal === count.informal
      ? undefined
      : count.formal > count.informal
        ? { form: 'formal' as const, count: count.formal }
        : { form: 'informal' as const, count: count.informal };
  byLocale.set(locale, usual);
  return usual;
}

const fill = (message: string, values: Record<string, string | number | undefined>) =>
  message.replace(/\{(\w+)\}/g, (all, name: string) => (values[name] === undefined ? all : String(values[name])));

const graphemes = new Intl.Segmenter();

const COUNTERS: Record<OccurrenceRule['count'], (text: string) => number> = {
  words: (text) => tokens(text).length,
  sentences: (text) => sentences(prose(text)),
  characters: (text) => [...graphemes.segment(text.replaceAll(HOLE, ''))].length,
};

/** The rules compiled from guidelines, which no check holds a string to: only a model's judgment (`judge.ts`). */
const GUIDELINES = new WeakSet<CheckRule>();

export const isGuideline = (rule: CheckRule): boolean => GUIDELINES.has(rule);

/**
 * Whether an entry breaks a rule in a locale, as the lock's verdicts say (`verdictsOf` in `judge.ts`):
 * `false` where the author approved it as written, whatever the rule; for a guideline, the models'
 * judgment; undefined where none was given on the entry as it is now.
 */
export type Verdict = ((message: Message, locale: string, rule: string) => boolean | undefined) & {
  /** A judge's rewrite of the entry's text in the locale, where one holds for the entry as it reads. */
  suggestion?: (message: Message, locale: string) => string | undefined;
};

/** A finding's words for a guideline a model judged broken. */
export const judgedMessage = (description: string): string => `breaks a guideline, the model judges: ${description}`;

/** A rule as code, checked once when the config loads: a JSON config is not type-checked. */
export function compileRule(name: string, rule: Rule): CheckRule {
  const fail = (problem: string): never => {
    throw new Error(`lint rule ${name} ${problem}`);
  };
  const pattern = (source: unknown, field: string, ignoreCase: boolean | undefined) => {
    if (typeof source !== 'string') return fail(`${field} is not a string: write the pattern as one`);
    try {
      return new RegExp(source, ignoreCase === true ? 'iu' : 'u');
    } catch (e) {
      return fail(`${field} is not a regular expression: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  const said = (message: unknown) =>
    typeof message === 'string' && message !== '' ? message : fail('has no message: say what to write instead');
  if (typeof rule.description !== 'string' || rule.description === '') fail('has no description: say what it holds a string to');
  if ('check' in rule) return typeof rule.check === 'function' ? rule : fail('has a check that is not a function');
  const { description, recommended, strict, on, guide, context } = rule;
  const base = { description, recommended, strict, on, guide, context };
  switch (rule.type) {
    case 'guideline': {
      const compiled: CheckRule = { ...base, recommended: recommended ?? 'warn', guide: true, check: () => [] };
      GUIDELINES.add(compiled);
      return compiled;
    }
    case 'existence': {
      const list = rule.words ?? [];
      const patterns = (rule.patterns ?? []).map((p, i) => pattern(p, `patterns[${i}]`, rule.ignoreCase));
      if (list.length + patterns.length === 0) fail('has no words or patterns: list what a string never says');
      const message = said(rule.message);
      return {
        ...base,
        check: (context) => {
          const { variants } = context.text;
          const matched = patterns.flatMap((p) => variants.map((v) => p.exec(v)?.[0]).find((m) => m !== undefined) ?? []);
          return [...new Set([...listed(variants, list), ...matched])].map((match) => ({
            message: fill(message, { match: list.includes(match) ? match : asWritten(match, context) }),
            match,
          }));
        },
      };
    }
    case 'substitution': {
      const swap = rule.swap ?? {};
      if (Object.keys(swap).length === 0) fail('has nothing in swap: map a word to the one written instead');
      const message = rule.message === undefined ? '"{match}" is written "{use}"' : said(rule.message);
      return {
        ...base,
        check: ({ text }) =>
          listed(text.variants, Object.keys(swap)).map((match) => ({
            message: fill(message, { match, use: swap[match] }),
            match,
            fix: swap[match],
          })),
      };
    }
    case 'occurrence': {
      const { count: unit, max, min, relative } = rule;
      const counter = Object.hasOwn(COUNTERS, unit) ? COUNTERS[unit] : fail(`counts ${unit}: count words, sentences or characters`);
      if (max === undefined && min === undefined) fail('has no max or min: give it one');
      if (rule.message !== undefined) said(rule.message);
      return {
        ...base,
        check: ({ text, source }) => {
          const count = counter(text.primary);
          const of = relative === true ? counter(source.primary) : 1;
          const over = max !== undefined && count > max * of;
          const under = min !== undefined && count < min * of;
          if (!over && !under) return [];
          // The limit shown is one the count could meet: 1.5 times 11 characters is 16 at most, 17 at least.
          const limit = over && max !== undefined ? Math.floor(max * of) : Math.ceil((min ?? 0) * of);
          const bound = over ? 'at most' : 'at least';
          const fallback =
            relative === true
              ? `{limit} ${unit} ${bound} ({${over ? 'max' : 'min'}} times the source's {source}), and this is {count}`
              : `{${over ? 'max' : 'min'}} ${unit} ${bound}, and this is {count}`;
          return [fill(rule.message ?? fallback, { count, max, min, source: relative === true ? of : undefined, limit })];
        },
      };
    }
    case 'capitalization': {
      const style = rule.case;
      if (!['sentence', 'title', 'lower', 'upper'].includes(style)) fail(`has case ${style}: use sentence, title, lower or upper`);
      const message =
        rule.message === undefined
          ? `"{match}" is out of ${style} case: change it, or add it to exceptions if it is a name`
          : said(rule.message);
      const exceptions = rule.exceptions ?? [];
      return {
        ...base,
        check: ({ text, config }) => {
          const match = outOfCase(text.primary, style, new Set([...config.lint.properNouns, ...exceptions]));
          return match === undefined ? [] : [{ message: fill(message, { match }), match }];
        },
      };
    }
    case 'conditional': {
      const when = rule.when === undefined ? undefined : pattern(rule.when, 'when', rule.ignoreCase);
      const required = pattern(rule.require, 'require', rule.ignoreCase);
      const message = said(rule.message);
      return {
        ...base,
        check: (context) => {
          for (const v of context.text.variants) {
            const match = when === undefined ? '' : when.exec(v)?.[0];
            if (match !== undefined && !required.test(v)) return [fill(message, { match: match === '' ? '' : asWritten(match, context) })];
          }
          return [];
        },
      };
    }
    default:
      return fail(
        `has type ${String((rule as { type?: unknown }).type)}: use existence, substitution, occurrence, capitalization, conditional or guideline, or give it a check`,
      );
  }
}

/** What `allow` gives where it names a reason in `lint.reasons` rather than writing one. */
export const REASON_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** A reason is a sentence a reviewer can check, not a shrug. */
export function reasonProblem(why: string): string | undefined {
  if (why.split(/\s+/).length < 4) return 'is four words at least: say why the rule is wrong here';
  if (/^(?:intentional|needed|required|ok|fine|false positive|by design|legacy|todo)\b/i.test(why))
    return 'names the reason, not that there is one';
  return undefined;
}

/** A locale is one a rule reads when it names its language, or the locale and a region of it. */
const readsLocale = (locales: 'all' | string[] | undefined, locale: string, sourceLocale: string) =>
  locales === undefined
    ? locale === sourceLocale
    : locales === 'all' ||
      locales.some((l) => locale.toLowerCase() === l.toLowerCase() || locale.toLowerCase().startsWith(`${l.toLowerCase()}-`));

/** Whether a rule reads an entry in a locale, by its `on`. */
export function applies(rule: RuleBase, message: Message, locale: string, sourceLocale: string): boolean {
  const { kind, surface, area, locale: locales, docs } = rule.on ?? {};
  // A doc's paragraphs and items name no kind: `docs` reads them as a kind's.
  const docProse = docs === true && message.kind === undefined && message.places?.[0]?.via === 'doc';
  return (
    readsLocale(locales, locale, sourceLocale) &&
    (kind === undefined || docProse || (message.kind !== undefined && kind.includes(message.kind))) &&
    (surface === undefined || (message.surface !== undefined && surface.includes(message.surface))) &&
    (area === undefined || area.includes(message.area))
  );
}

/** The severity a set of them gives a rule: its own, else its plugin's, `voice/*` for `voice/no-intent`. */
export function severityIn(set: Record<string, Severity> | undefined, name: string): Severity | undefined {
  const slash = name.indexOf('/');
  return set?.[name] ?? (slash < 0 ? undefined : set?.[`${name.slice(0, slash)}/*`]);
}

/** Whether a key of `lint.rules` or `lint.areas` names a rule, or with `<plugin>/*` every rule of a plugin. */
export const namesRule = (name: string, rules: Record<string, unknown>): boolean =>
  name in rules || (name.endsWith('/*') && Object.keys(rules).some((r) => r.startsWith(name.slice(0, -1))));

/**
 * A rule's severity for an entry: its area's, where `lint.areas` sets one; for text in code, which has
 * no area, `lint.guessed`'s where its role was guessed; for a doc's prose, `lint.docs`'.
 */
export function severityOf(config: ResolvedConfig, name: string, message: Message): Severity | undefined {
  const own =
    message.places === undefined
      ? severityIn(config.lint.areas[message.area], name)
      : message.places[0]?.via === 'doc'
        ? severityIn(config.lint.docs, name)
        : message.kind !== undefined || message.surface !== undefined
          ? severityIn(config.lint.guessed, name)
          : undefined;
  return own ?? config.lint.rules[name]?.severity;
}

/** `text` with the edits made, leaving out any that overlaps one before it. */
export function applyEdits(text: string, edits: Edit[]): string {
  let out = '';
  let at = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    if (edit.start < at) continue;
    out += text.slice(at, edit.start) + edit.text;
    at = edit.end;
  }
  return out + text.slice(at);
}

/**
 * The findings on `messages`, held to the whole `catalog` where a rule compares entries, to the
 * guidelines where `verdict` gives a model's judgment of them, and to none the author approved.
 */
export function lint(messages: Message[], config: ResolvedConfig, catalog: readonly Message[] = messages, verdict?: Verdict): Finding[] {
  const findings: Finding[] = [];
  const rules = Object.entries(config.lint.rules);
  for (const message of messages) {
    const kind = message.kind === undefined ? undefined : config.kinds[message.kind];
    const source = readings(message.ast);
    const locales: { locale: string; ast: MessageFormatElement[]; written: string; file: string; context?: true }[] = [
      { locale: config.source, ast: message.ast, written: message.text, file: message.file },
      ...[...message.translations].map(([locale, t]) => ({ locale, ast: t.ast, written: t.text, file: t.file })),
    ];
    // The context, as plain text, for the rules that read one: a writer copies its words into the copy. Not a draft,
    // `TODO: say where this appears…`, which `loadCatalog` asks to rewrite, and which no writer copies.
    for (const note of message.context ?? []) {
      if (note.startsWith('TODO')) continue;
      const ast = [{ type: TYPE.literal, value: note }] as MessageFormatElement[];
      locales.push({ locale: config.source, ast, written: note, file: message.file, context: true });
    }
    // An exemption is the entry's, so it holds in every locale, and is still needed if any locale needs it.
    const fired = new Set<string>();
    // A guideline nobody judged the entry on may still be broken, so its exemption may still be needed.
    const unjudged = new Set<string>();
    for (const { locale, ast, written, file, context: ofContext } of locales) {
      const text = ofContext === true ? readings(ast) : locale === config.source ? source : readings(ast);
      const context: RuleContext = { message, locale, ast, written, kind, text, source, catalog, config };
      let literals: Literal[] | undefined;
      for (const [name, { rule }] of rules) {
        const severity = severityOf(config, name, message)!;
        if (severity === 'off' || !applies(rule, message, locale, config.source)) continue;
        if (ofContext === true && (rule.context !== true || isGuideline(rule))) continue;
        let said: (string | Report)[];
        try {
          if (isGuideline(rule)) {
            const broken = verdict?.(message, locale, name);
            if (broken === undefined) unjudged.add(name);
            said = broken === true ? [judgedMessage(rule.description)] : [];
          } else {
            said = rule.check(context);
            // Approved as written: it passes, as a guideline the author approved does.
            if (said.length > 0 && verdict?.(message, locale, name) === false) said = [];
          }
        } catch (cause) {
          throw new Error(`lint rule ${name} failed on ${message.key} in ${locale}: fix or turn off the rule`, { cause });
        }
        if (said.length === 0) continue;
        fired.add(name);
        if (message.allow.has(name)) continue;
        for (const s of said) {
          const { message: text, match, fix, group } = typeof s === 'string' ? { message: s } : s;
          // A finding in the context has no place in the message's text, and no fix written there.
          if (ofContext === true) {
            findings.push({ key: message.key, file, locale, rule: name, severity, message: `in the context, ${text}` });
            continue;
          }
          const finding: Finding = { key: message.key, file, locale, rule: name, severity, message: text };
          if (group !== undefined) finding.group = { ...group, file: catalog.find((m) => m.key === group.key)?.file ?? file };
          if (match !== undefined && match !== '') {
            literals ??= literalsIn(ast, written);
            const places = placesOf(match, literals, written);
            if (places.length > 0) finding.at = { start: places[0]!.start, end: places[0]!.end };
            // A fix over a placeholder would have to write the placeholder back, which it can't name.
            if (places.length > 0 && fix !== undefined && !takesInHole(match))
              finding.fix = places.map((p) => ({ start: p.start, end: p.end, text: fixed(p, match, fix) }));
          }
          // A judge's rewrite stands for the whole text, and is a guess: only `--unsafe` writes it.
          const suggestion = isGuideline(rule) ? verdict?.suggestion?.(message, locale) : undefined;
          if (suggestion !== undefined) {
            finding.suggestion = suggestion;
            finding.fix = [{ start: 0, end: written.length, text: suggestion }];
            finding.unsafe = true;
          }
          findings.push(finding);
        }
      }
    }
    for (const [name, why] of message.allow) {
      const at = { key: message.key, file: message.file, locale: config.source, rule: 'allow', severity: 'error' as const };
      const rule = config.lint.rules[name];
      if (rule === undefined) {
        findings.push({ ...at, message: `allow.${name} isn't a rule: ${rules.map(([n]) => n).join(', ')}` });
      } else if (severityOf(config, name, message) === 'off') {
        continue;
      } else if (!fired.has(name) && !unjudged.has(name)) {
        // Unsafe: the words it excused may be on their way back, or a judge yet to weigh them.
        findings.push({
          ...at,
          message: `allow.${name} exempts the entry from a rule the entry passes: remove the exemption`,
          unallow: name,
          unsafe: true,
        });
      } else if (REASON_NAME.test(why) && config.lint.reasons[why] === undefined) {
        const named = Object.keys(config.lint.reasons);
        findings.push({
          ...at,
          message: `allow.${name} names the reason "${why}", which lint.reasons doesn't hold${named.length > 0 ? `: ${named.join(', ')}` : ''}`,
        });
      } else if (config.lint.reasons[why] === undefined) {
        // A named reason was checked as the config loaded.
        const problem = reasonProblem(why);
        if (problem !== undefined) findings.push({ ...at, message: `allow.${name} ${problem}` });
      }
    }
  }
  return findings;
}
