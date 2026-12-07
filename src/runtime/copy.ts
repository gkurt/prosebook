import {
  durationParts,
  formatIn,
  formatWith,
  stepOf,
  type DateFormatOptions,
  type DurationFormatOptions,
  type FormatKind,
  type Formats,
  type Formatters,
  type ListFormatOptions,
  type NumberFormatOptions,
  type RelativeFormatOptions,
} from './formats.ts';
import { createHelpers, dateFormat, flatten, joinList, NO_RELATIVE, shownItems } from './helpers.ts';
import type { NumberLadderTool } from './ladder.ts';
import { chainOf, dirOf, negotiate } from './locale.ts';
import type { RelativeTime } from './relative.ts';
import type {
  AnyTagFn,
  ArgsParam,
  Chunks,
  Compiled,
  CompiledMessages,
  DateFormatName,
  DurationFormatName,
  Helpers,
  DevHooks,
  ListFormatName,
  MessageKey,
  MessageShapes,
  NumberFormatName,
  RegisteredLocale,
  RelativeFormatName,
  RegisteredMessages,
  ListItem,
  RichKey,
  RichParam,
  Values,
} from './types.ts';

type Loader = () => Promise<{ default: CompiledMessages }>;

/** Messages that ship in the bundle and loaders for the rest, per locale: a catalog's, or one area's. */
interface Pieces<L extends string = string> {
  readonly messages: { readonly [locale in L]?: CompiledMessages };
  readonly loaders: { readonly [locale in L]?: Loader };
}

/**
 * The contract between generated code and this runtime: the helpers compiled messages call and the
 * catalog's fields. Raise it when generated code needs what an older runtime lacks, and raise `OLDEST`
 * only when this runtime stops reading what an older generator wrote.
 */
export const RUNTIME = 1;
const OLDEST = 1;

/** A generated catalog: which locales exist, which ship in the bundle and how to fetch the rest. */
export interface Catalog<M extends MessageShapes = MessageShapes, L extends string = string> {
  /** The `RUNTIME` the generator wrote it for. Unset before there was one, which reads as 1. */
  readonly runtime?: number;
  /** The locale the catalog is written in, which every other falls back to. */
  readonly source: L;
  readonly locales: readonly L[];
  /** Locales whose messages ship in the bundle. Always holds the source. */
  readonly messages: { readonly [locale in L]?: CompiledMessages };
  /** Locales fetched when first asked for. */
  readonly loaders: { readonly [locale in L]?: Loader };
  /**
   * Set when a build splits the catalog by area (the Vite plugin's `split`): `messages` and `loaders`
   * are empty, and each area adds its own (`addArea`) as the code reading it loads.
   */
  readonly split?: { readonly id: string; readonly areas: readonly string[] };
  /**
   * Set in a server build whose client is split (the Vite plugin's `split`): the file the browser
   * loads each area's messages from, per lazy locale, which `CopyOptions.preload` is handed.
   */
  readonly areaFiles?: { readonly [area: string]: { readonly [locale in L]?: string } };
  /** The formats the config names, which `number` and `date` take by name. */
  readonly formats?: Formats;
  /** The app's own formats, from the module the config's `formatters` names, which `formats` name by `formatter`. */
  readonly formatters?: Formatters;
  /** What says relative times, where a message or a format of the config's says one (`relativeTime`). */
  readonly relative?: RelativeTime;
  /** What shows a number by a ladder of units, where a number format of the config's has one (`numberLadder`). */
  readonly ladder?: NumberLadderTool;
  /** Type-only: carries the message shapes from the generated module to `createCopy`. */
  readonly '~messages'?: M;
}

/**
 * A split catalog's parts, as they load, and each copy's hook for taking a new one in. A part holds
 * some keys of one area, and is named `area` or `area~n` (`areaOfPart`).
 */
interface Registry {
  parts: Map<string, Pieces>;
  copies: Set<(part: string) => Promise<unknown>>;
}

// By `split.id`, not by catalog: in dev an edit runs the index again, and an area that loads after it
// must still reach the copies made from the catalog before.
const registries = new Map<string, Registry>();

function registry(id: string): Registry {
  let r = registries.get(id);
  if (r === undefined) registries.set(id, (r = { parts: new Map(), copies: new Set() }));
  return r;
}

/**
 * Adds a part of an area to a split catalog: in a build, the keys of the area the same chunks read;
 * in dev, the whole area. Called by generated code, from a module beside the code that reads the
 * part; settles once every copy holds the part in its locale, so that code's first render reads it.
 * A locale that fails to load reads in its fallback, and is reported.
 */
export async function addArea(id: string, part: string, messages: Pieces['messages'], loaders: Pieces['loaders']): Promise<void> {
  const r = registry(id);
  if (r.parts.has(part)) return;
  r.parts.set(part, { messages, loaders });
  for (const result of await Promise.allSettled([...r.copies].map((take) => take(part))))
    if (result.status === 'rejected') console.error(`prosebook: the ${part} part did not load:`, result.reason);
}

/**
 * Marks a string as a key of the catalog, where code names one ahead of the read that says it: an
 * error's, a route's, a contract's. It returns the key as given, typed as that key, and the tools take
 * it for a key: pruning keeps its message, and a read of a `const` holding one is seen.
 */
export const key = <K extends MessageKey>(named: K): K => named;

/**
 * Ties a generated catalog to its message shapes. Called by generated code. Throws where the generated
 * code and this runtime don't read each other, which would otherwise garble messages one by one.
 */
export function defineCatalog<M extends MessageShapes, L extends string = string>(
  catalog: Omit<Catalog<M, L>, '~messages'>,
): Catalog<M, L> {
  const wrote = catalog.runtime ?? 1;
  if (wrote > RUNTIME || wrote < OLDEST) {
    throw new Error(
      `prosebook: the catalog was generated for runtime ${wrote}, and this prosebook reads ${OLDEST} to ${RUNTIME}: generate it with the installed prosebook`,
    );
  }
  return catalog;
}

export interface CopyOptions<L extends string> {
  /** The locale to start in, or the locales a reader prefers, most preferred first. Defaults to the source. */
  locale?: L | (string & {}) | readonly string[];
  /** Tag renderers every rich read gets unless it supplies its own, such as `b` or `link`. */
  tags?: { [tag: string]: AnyTagFn };
  /** What a key the catalog lacks reads as. Defaults to the key itself. */
  onMissing?: (key: string, locale: L) => string;
  /**
   * Told of a placeholder that had no value, or one `Intl` refused (`currency: 'euro'`): the message
   * still renders, showing `{name}` there. In a split build, also of a key read before its area
   * loaded. Defaults to `console.error`.
   */
  onError?: (error: Error, key: string, locale: L) => void;
  /**
   * On a server, handed each file the browser will load for the areas this copy reads, once each,
   * so the page can link it and the browser fetch it beside the code reading it rather than after:
   * `(href) => preloadModule(href, { as: 'script' })` under React. Only a catalog built for a split
   * client has such files (`Catalog.areaFiles`), and only its lazy locales.
   */
  preload?: (href: string) => void;
  /**
   * The IANA time zone dates are shown in, `'Europe/Berlin'`, unless a message names its own. Defaults
   * to the environment's, which a server and its readers rarely share: give both the same zone, or a
   * server-rendered date hydrates as another. A zone `Intl` refuses shows dates as their placeholders.
   */
  timeZone?: string;
  /**
   * What relative times are measured from. A function is the clock, `() => fixed` in a test. A number
   * is the moment a server rendered the page at: the copy reads it as now until it is first subscribed
   * to, which a binding does once the page has hydrated, then reads `Date.now()`, so a "5 minutes ago"
   * the server wrote hydrates as the same text. `Date.now` unless given.
   */
  now?: number | (() => number);
  /**
   * Keeps relative times fresh copy-wide: while the copy has subscribers, its `version` changes, and
   * they render again, when a relative time read outside any binding next reads differently. A binding
   * keeps its own reads fresh either way, `<Text>` and `t` alike, rendering only what read them again.
   */
  live?: boolean;
}

/** Its methods don't use `this`, so they can be passed around and destructured: `const { t } = copy`. */
/**
 * A copy's `t`, for a function that reads messages it is handed: `(t: Translate) => t('cart.title')`.
 * Every binding's reader has the same one.
 */
export type Translate<M extends MessageShapes = RegisteredMessages, L extends string = RegisteredLocale> = Copy<M, L>['t'];

/** Options, or a format's name where the config names some of that kind. */
type OrName<O, N extends string> = [N] extends [never] ? O : O | N;

export interface Copy<M extends MessageShapes = MessageShapes, L extends string = string> {
  /** The locale messages are coming back in. */
  readonly locale: L;
  /** The direction the locale's text runs in, for `<html dir>`. */
  readonly dir: 'ltr' | 'rtl';
  readonly locales: readonly L[];
  readonly source: L;
  /** The zone dates are shown in, from `CopyOptions.timeZone`; `undefined` for the environment's. */
  readonly timeZone: string | undefined;
  /** The tag renderers rich reads fall back to, from `CopyOptions.tags`. */
  readonly tags: { readonly [tag: string]: AnyTagFn };
  /** Settles once the starting locale's messages are loaded. */
  readonly ready: Promise<void>;
  /** A message as plain text. Tags render as the text they wrap. */
  t<K extends keyof M & string>(this: void, key: K, ...args: ArgsParam<M[K]>): string;
  /** A message with elements inside it: each tag's function turns what it wraps into a node. */
  rich<K extends RichKey<M>, N = unknown>(this: void, key: K, ...values: RichParam<M[K], N>): Chunks<N>;
  has(this: void, key: string): key is keyof M & string;
  /** Switches locale once its messages (and its fallbacks') are loaded. */
  setLocale(this: void, next: L | (string & {}) | readonly string[]): Promise<void>;
  /** Counts changes to what messages read as: each locale switch, and each catalog edit in dev. */
  readonly version: number;
  /** Called after each locale switch, and in dev after each catalog edit. Returns the unsubscribe. */
  subscribe(this: void, listener: () => void): () => void;
  /** Formats a number in the current locale, with `Intl` options or a format the config names (`formats.number`). */
  number(this: void, value: number | bigint, format?: Intl.NumberFormatOptions | NumberFormatName): string;
  /** Formats a date in the current locale, with `Intl` options or a format the config names (`formats.date`). */
  date(this: void, value: Date | number, format?: Intl.DateTimeFormatOptions | DateFormatName): string;
  /**
   * Joins items as a list in the current locale, `a, b and c`, with `Intl` options or a format the config
   * names (`formats.list`), whose `max` shows that many and says the rest with the entry its `more` names.
   */
  list(this: void, items: Iterable<ListItem>, format?: OrName<ListFormatOptions, ListFormatName>): string;
  /** Milliseconds as a duration in the current locale, `3 min, 5 sec`, with options or a format the config names (`formats.duration`). */
  duration(this: void, ms: number, format?: OrName<DurationFormatOptions, DurationFormatName>): string;
  /**
   * A point in time as how long ago or ahead of now it is, `3 days ago`, `yesterday`, in the current
   * locale: a `Date`, milliseconds or an ISO 8601 string, with options or a format the config names
   * (`formats.relative`), as `{at, relative, …}` shows it in a message.
   */
  relative(this: void, at: Date | number | string, format?: OrName<RelativeFormatOptions, RelativeFormatName>): string;
  /**
   * Compares two strings as the current locale sorts them, for `items.sort((a, b) => copy.compare(a.name, b.name))`:
   * `numeric` puts "file9" before "file10", `sensitivity: 'base'` reads "a", "á" and "A" as one. Ids and ISO
   * times sort as raw strings, with `<`.
   */
  compare(this: void, a: string, b: string, options?: Intl.CollatorOptions): number;
  /**
   * The current locale's collator for `options`, made once per locale and options: `names.sort(copy.collator().compare)`.
   * Read it again after a locale switch, as `compare` does on every call.
   */
  collator(this: void, options?: Intl.CollatorOptions): Intl.Collator;
  /** The copy's clock: what relative times are measured from (`CopyOptions.now`). */
  now(this: void): number;
  /**
   * When, by the copy's clock, what the latest read (`t`, `rich`, `relative`) said next reads
   * differently, for a relative time in it; nothing where it never will. Whoever asks keeps it fresh
   * from then on, so a `live` copy leaves that read to them: every binding asks after each read.
   */
  nextChange(this: void): number | undefined;
  /**
   * Runs `run` once the copy's clock reaches `time`, as `nextChange` gives it, in a catalog that says
   * relative times. Returns what cancels it.
   */
  at(this: void, time: number, run: () => void): () => void;
}

/**
 * A locale's messages, from each part loaded in it so far, with the names of those parts and their areas, whose keys an
 * edit in dev swaps in. A part's name is its area's only where the part is the whole area.
 */
type Layer = { messages: CompiledMessages; h: Helpers; areas: Set<string> };

/** The one area of a catalog that isn't split. */
const WHOLE = '';

const areaOf = (key: string) => key.slice(0, key.indexOf('.'));

/** The area a part of a split catalog holds keys of: `cart` of `cart~1`. */
const areaOfPart = (part: string) => part.split('~')[0]!;

function pick(messages: CompiledMessages, keep: (key: string) => boolean): CompiledMessages {
  const out: Record<string, Compiled> = {};
  for (const key in messages) if (keep(key)) out[key] = messages[key]!;
  return out;
}

/** A message as the text it puts on screen: rendered again with its tags left as their text. */
function textOf(message: Compiled, values: Values, h: Helpers): string {
  if (typeof message === 'string') return message;
  const plain = Object.fromEntries(Object.entries(values).filter(([, v]) => typeof v !== 'function'));
  return flatten(message(plain, h)).join('');
}

/** A catalog reader with a current locale. Create one per app, or one per request on a server. */
export function createCopy<M extends MessageShapes, L extends string>(catalog: Catalog<M, L>, options: CopyOptions<L> = {}): Copy<M, L> {
  const loaded = new Map<L, Layer>();
  const pending = new Map<string, Promise<void>>();
  const listeners = new Set<() => void>();
  const defaultTags = options.tags ?? {};
  const formatters = new Map<
    string,
    Intl.NumberFormat | Intl.DateTimeFormat | Intl.ListFormat | Intl.RelativeTimeFormat | Intl.DurationFormat | Intl.Collator
  >();
  // The same formatters by the options object they were made for, in the current locale.
  let sameOptions = new WeakMap<object, Record<string, unknown>>();
  const split = catalog.split === undefined ? undefined : registry(catalog.split.id);
  // The key being rendered, which a helper's report names; none while the inspector renders it again.
  let reading: string | undefined;
  // The files handed to `preload`, and each area and locale read, which hands on nothing new after.
  const preloaded = new Set<string>();
  const report = (error: Error, key: string, l: L) => {
    if (options.onError) options.onError(error, key, l);
    else console.error(`prosebook: ${key} in ${l}: ${error.message}`);
  };
  // What keeps relative times fresh, where the catalog says any: an app saying none carries none of it.
  const times = catalog.relative?.clock(options.now, options.live === true, () => changed());
  // A public read, which notes when what it said next reads differently, for `nextChange` and `live`.
  const read = <T>(run: () => T): T => (times === undefined ? run() : times.read(run));
  const helpers = (l: L) =>
    createHelpers(l, {
      report: (error) => {
        if (reading !== undefined) report(error, reading, l);
      },
      timeZone: options.timeZone,
      formatters: catalog.formatters,
      relative: catalog.relative,
      ladder: catalog.ladder,
      now: times?.now,
      due: times?.due,
    });

  const parts = () => (split === undefined ? [WHOLE] : [...split.parts.keys()]);
  const piecesOf = (part: string): Pieces<L> => (part === WHOLE ? catalog : split!.parts.get(part)!);

  function layerOf(l: L): Layer {
    let layer = loaded.get(l);
    if (layer === undefined) loaded.set(l, (layer = { messages: {}, h: helpers(l), areas: new Set() }));
    return layer;
  }

  function take(l: L, part: string, messages: CompiledMessages) {
    const layer = layerOf(l);
    const area = areaOfPart(part);
    layer.areas.add(part).add(area);
    // In dev an area is handed its locales whole, and a lazy locale's file holds a group of areas; only the area's own
    // keys are its. A split layer's messages are its own, so each part adds to them in place.
    layer.messages =
      part === WHOLE
        ? messages
        : Object.assign(
            layer.messages,
            pick(messages, (key) => areaOf(key) === area),
          );
  }

  function takeBundled(part: string) {
    for (const [l, messages] of Object.entries(piecesOf(part).messages) as [L, CompiledMessages][]) take(l, part, messages);
  }

  for (const part of parts()) takeBundled(part);

  let locale = catalog.source;
  let chain: Layer[] = layers(chainOf(locale, catalog.locales, catalog.source));
  // The locales the latest switch asked for, which an area arriving during it loads in too.
  let wanted: L[] = chainOf(locale, catalog.locales, catalog.source);
  let latest = 0;
  let version = 0;

  function changed() {
    version++;
    for (const listener of listeners) listener();
  }

  // A layer's messages are swapped in place, so the chain that holds it reads the new ones.
  (globalThis as DevHooks).__PROSEBOOK_HOT__?.add((l, messages) => {
    const layer = loaded.get(l as L);
    if (layer === undefined) return;
    layer.messages = layer.areas.has(WHOLE) ? messages : pick(messages, (key) => layer.areas.has(areaOf(key)));
    changed();
  });

  // A part that loads after the copy was made comes in, in the locale shown and the one being switched to.
  split?.copies.add(async (part) => {
    takeBundled(part);
    const locales = new Set([...chainOf(locale, catalog.locales, catalog.source), ...wanted]);
    await Promise.all([...locales].map((l) => load(l, part)));
    changed();
  });

  function layers(locales: L[]): Layer[] {
    return locales.map(layerOf);
  }

  function load(l: L, part: string): Promise<void> {
    if (loaded.get(l)?.areas.has(part) === true) return Promise.resolve();
    const id = `${part}/${l}`;
    let p = pending.get(id);
    if (p === undefined) {
      // oxlint-disable-next-line typescript/no-unsafe-enum-assignment -- `L` is a string union, not an enum; the rule misreads the mapped type
      const loader = piecesOf(part).loaders[l];
      if (loader === undefined) {
        if (split === undefined) return Promise.reject(new Error(`prosebook: no messages for locale "${l}"`));
        // A part with nothing translated in a locale has no loader for it.
        take(l, part, {});
        return Promise.resolve();
      }
      p = loader().then((mod) => {
        take(l, part, mod.default);
        pending.delete(id);
      });
      p.catch(() => pending.delete(id));
      pending.set(id, p);
    }
    return p;
  }

  async function setLocale(next: L | (string & {}) | readonly string[]): Promise<void> {
    const target = negotiate(next, catalog.locales, catalog.source);
    const ticket = ++latest;
    const locales = chainOf(target, catalog.locales, catalog.source);
    wanted = locales;
    await Promise.all(locales.flatMap((l) => parts().map((part) => load(l, part))));
    // A slower load must not undo a later switch.
    if (ticket !== latest || target === locale) return;
    locale = target;
    chain = layers(locales);
    formatters.clear();
    sameOptions = new WeakMap();
    changed();
  }

  function find(key: string): [Compiled, Helpers] | undefined {
    for (const layer of chain) {
      const message = layer.messages[key];
      if (message !== undefined) return [message, layer.h];
    }
    return undefined;
  }

  function preload(area: string) {
    const files = catalog.areaFiles?.[area];
    const read = `${area}/${locale}`;
    if (files === undefined || options.preload === undefined || preloaded.has(read)) return;
    preloaded.add(read);
    for (const l of chainOf(locale, catalog.locales, catalog.source)) {
      const href = files[l];
      if (href === undefined || preloaded.has(href)) continue;
      preloaded.add(href);
      options.preload(href);
    }
  }

  function render(key: string, values: Values): unknown {
    preload(areaOf(key));
    const found = find(key);
    if (found === undefined) {
      const area = areaOf(key);
      // An area none of whose parts has loaded; a part of it may yet.
      if (split !== undefined && !parts().some((part) => areaOfPart(part) === area) && catalog.split!.areas.includes(area)) {
        const fix = `name one of its keys in the module that reads it, or keep it: \`keep: ['${area}.*']\``;
        report(new Error(`the ${area} area has not loaded: ${fix}`), key, locale);
      }
      return options.onMissing ? options.onMissing(key, locale) : key;
    }
    const [message, h] = found;
    reading = key;
    let out: unknown;
    try {
      out = typeof message === 'string' ? message : message(values, h);
    } finally {
      reading = undefined;
    }
    const read = (globalThis as DevHooks).__PROSEBOOK_READ__;
    if (read !== undefined) read(key, typeof out === 'string' ? out : textOf(message, values, h), h.locale);
    return out;
  }

  /** A named format's options in the current locale. The generated types allow only names the config gives. */
  function named<K extends FormatKind>(kind: K, name: string) {
    const options = formatIn(catalog.formats, kind, name, locale);
    if (options === undefined)
      throw new Error(`prosebook: no ${kind} format is named "${name}": name it under formats.${kind} in the config`);
    return options;
  }

  /**
   * What a format says itself, as the generated index ships it: text compiled to a message, a string or a function, or
   * the entry that says it, read by key. Options given in code are plain text.
   */
  function say(said: unknown, values: Values): unknown {
    if (typeof said === 'function') return (said as Exclude<Compiled, string>)(values, layerOf(locale).h);
    return typeof said === 'object' ? render((said as { entry: string }).entry, values) : said;
  }

  function formatter<F>(kind: string, options: object | undefined, make: () => F): F {
    // A named format's options, or a module constant, is the same object every call: found by identity,
    // it costs no `JSON.stringify`, which a value shown every frame or a sort's every comparison would pay.
    const byKind = options === undefined ? undefined : sameOptions.get(options);
    const known = byKind?.[kind] as F | undefined;
    if (known !== undefined) return known;
    const id = `${kind}${JSON.stringify(options ?? {})}`;
    let made = formatters.get(id) as F | undefined;
    if (made === undefined) formatters.set(id, (made = make()) as never);
    if (options !== undefined) sameOptions.set(options, { ...byKind, [kind]: made });
    return made;
  }

  function date(value: Date | number, format?: DateFormatOptions | string): string {
    const opts: DateFormatOptions | undefined = typeof format === 'string' ? named('date', format) : format;
    if (opts?.formatter !== undefined)
      return formatWith(catalog.formatters, 'date', opts.formatter, value, { locale, timeZone: options.timeZone });
    return formatter('d', opts, () => dateFormat(locale, options.timeZone, opts)).format(value);
  }

  const collator = (opts?: Intl.CollatorOptions) => formatter('c', opts, () => new Intl.Collator(locale, opts));

  const ready = options.locale === undefined ? Promise.resolve() : setLocale(options.locale);

  return {
    get locale() {
      return locale;
    },
    get dir() {
      return dirOf(locale);
    },
    get version() {
      return version;
    },
    locales: catalog.locales,
    source: catalog.source,
    timeZone: options.timeZone,
    tags: defaultTags,
    ready,
    t(key, ...args) {
      const out = read(() => render(key, (args[0] as Values | undefined) ?? {}));
      return typeof out === 'string' ? out : flatten(out).join('');
    },
    rich(key, ...values) {
      const out = read(() => render(key, { ...defaultTags, ...(values[0] as Values | undefined) }));
      return flatten(out) as Chunks<never>;
    },
    has(key): key is keyof M & string {
      return find(key) !== undefined;
    },
    setLocale,
    subscribe(listener) {
      listeners.add(listener);
      times?.watch(true);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) times?.watch(false);
      };
    },
    number(value, format) {
      const opts: NumberFormatOptions | undefined = typeof format === 'string' ? named('number', format) : format;
      if (opts?.formatter !== undefined)
        return formatWith(catalog.formatters, 'number', opts.formatter, value, { locale, timeZone: options.timeZone });
      const make = (o?: Intl.NumberFormatOptions) => formatter('n', o, () => new Intl.NumberFormat(locale, o));
      const ladder = catalog.ladder;
      const [shown, o] = ladder === undefined ? [value, stepOf(opts, value, make)] : ladder(opts, value, make);
      return make(o).format(shown);
    },
    date,
    list(items, format) {
      const opts = typeof format === 'string' ? named('list', format) : format;
      const { more, separator } = opts ?? {};
      const rest = more === undefined ? undefined : (count: number) => say(more, { count });
      const between = separator === undefined ? undefined : say(separator, {});
      return flatten(
        joinList(shownItems(items, opts, rest), between, () => formatter('l', opts, () => new Intl.ListFormat(locale, opts))),
      ).join('');
    },
    duration(ms, format) {
      const opts = typeof format === 'string' ? named('duration', format) : format;
      const { parts, display } = durationParts(ms, opts);
      const all = display === undefined ? opts : { ...opts, ...display };
      return formatter('u', all, () => new Intl.DurationFormat(locale, all as Intl.DurationFormatOptions)).format(parts);
    },
    relative(at, format) {
      if (times === undefined) throw new Error(NO_RELATIVE);
      return times.read(() => {
        const opts = typeof format === 'string' ? named('relative', format) : format;
        const now = opts?.now;
        const said = now === undefined ? undefined : (tense: string) => say(now, { tense });
        // A named format names its date format too, which `date` reads in the current locale.
        const tools = { locale, timeZone: options.timeZone, formatters: catalog.formatters, date };
        const { text, next } = catalog.relative!.text(at, opts, times.now(), tools, said);
        if (next !== undefined) times.due(next);
        return flatten(text).join('');
      });
    },
    compare: (a, b, opts) => collator(opts).compare(a, b),
    collator,
    now: () => (times === undefined ? Date.now() : times.now()),
    nextChange: () => times?.nextChange(),
    // Only a catalog that says relative times gives `nextChange` a time to wait for.
    at: (time, run) => times!.at(time, run),
  };
}
