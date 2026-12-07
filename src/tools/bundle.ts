/**
 * What the bundler integrations share: which messages a build ships, the reads that would show a key
 * once their message is pruned, and the code a dev server appends so an edit swaps messages in place.
 *
 * Vite sees every module before it writes a chunk, so it prunes after the fact (`vite.ts`). Next's
 * loaders and Bun's `onLoad` hand over a locale module before the code that reads it has been seen,
 * so they read the source under `scan.dirs` first (`scanSources`) and load the locale already pruned.
 */
import { existsSync, readFileSync, watch, type FSWatcher } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { RUNTIME } from '#src/runtime/copy.ts';
import { moreKeys, type Formats } from '#src/runtime/formats.ts';

import { CatalogError } from './catalog.ts';
import { compileLocale, localeModule, type Entry } from './compile.ts';
import { CONFIG_FILES, loadConfig, type ProsebookConfig, type ResolvedConfig } from './config.ts';
import { catalogLiteral, formatsCode, render, runtimeParts, type Generated } from './generate.ts';
import { isReferenced, keyRefs, READERS, SFC, sourceFiles, unseenReads, type KeyRefs, type Reads, type UnseenRead } from './scan.ts';

/** How a build prunes: `strict` also fails on a read whose key it can't see. */
export type Prune = 'strict' | 'loose' | false;

/** Whether `patterns`, each a key or `prefix.*`, name `key`. */
export const matches = (patterns: readonly string[], key: string) =>
  patterns.some((k) => (k.endsWith('.*') ? key.startsWith(k.slice(0, -1)) : k === key));

/** Whether a build keeps a key: some module names it, or `keep` lists it, exactly or as `prefix.*`. */
export function keeper(refs: KeyRefs, keep: string[] = [], formats?: Formats): (key: string) => boolean {
  // `copy.list` reads the entry a list format names for its rest, by the format's name.
  const more = new Set(moreKeys(formats));
  return (key) => more.has(key) || isReferenced(key, refs) || matches(keep, key);
}

/** What a build for the browser keeps of what `kept` does: none of the keys `serverOnly` names, whatever code names them. */
export const browserKept = (kept: (key: string) => boolean, serverOnly: readonly string[] = []) =>
  serverOnly.length === 0 ? kept : (key: string) => kept(key) && !matches(serverOnly, key);

/** The unseen reads that are a copy's: a name only counts once some module binds a reader to it. */
export function unseenOf(reads: Iterable<Reads>): UnseenRead[] {
  const all = [...reads];
  const readers = new Set([...READERS, ...all.flatMap((r) => [...r.aliases])]);
  return all.flatMap((r) => r.unseen).filter((u) => u.name === 'Text' || readers.has(u.name));
}

/** The error a strict build fails with, each read at its path from `root`. */
export function unseenMessage(unseen: UnseenRead[], root: string): string {
  const at = (file: string) => relative(root, file).replaceAll('\\', '/');
  return [
    `${unseen.length} read(s) whose key the build can't see, so their messages would be pruned and the key shown instead:`,
    ...unseen.map((u) => `  ${at(u.file)}:${u.line}:${u.column}  ${u.code}`),
    'Write each key at the read, as a literal or `area.${id}`, or in a `const` map of keys in the same module; or, where every key it reads is written elsewhere or listed in `keep`, mark the line `prosebook-ignore`. `prune: "loose"` turns this check off.',
  ].join('\n');
}

export interface SourceScan {
  refs: KeyRefs;
  unseen: UnseenRead[];
}

/**
 * Every key the app's source names and, with `strict`, its unseen reads. The generated modules are
 * left out, since they name every key.
 */
export function scanSources(config: ResolvedConfig, strict: boolean): SourceScan {
  const refs: KeyRefs = { exact: new Set(), prefixes: new Set() };
  const reads: Reads[] = [];
  for (const file of sourceFiles(config.scan.dirs, config.scan.extensions, [config.out])) {
    const code = readFileSync(file, 'utf8');
    keyRefs(code, refs);
    if (strict) reads.push(unseenReads(file, code));
  }
  return { refs, unseen: unseenOf(reads) };
}

/**
 * What a build ships: every locale but the pseudo-locale, which finds layout bugs and hardcoded text
 * in dev and has no reader in production. Its module is still generated, and `Locale` still names it.
 */
export function withoutPseudo(config: ResolvedConfig, generated: Generated): Generated {
  if (config.pseudo === false || !generated.entries.has(config.pseudo)) return generated;
  const entries = new Map(generated.entries);
  entries.delete(config.pseudo);
  return { ...generated, entries };
}

/**
 * What a build bundles: the catalog rendered in memory, strict and without the pseudo-locale. A build writes nothing, so a
 * checkout's files stay as committed, whichever runtime builds it; every generated module is served from here, the files
 * on disk only resolved, so one missing fails the build with the fix.
 */
export function buildGenerated(config: ResolvedConfig): Generated {
  const generated = withoutPseudo(config, render(config));
  const ext = config.language === 'ts' ? 'ts' : 'js';
  const missing = ['index', ...generated.entries.keys()].map((name) => join(config.out, `${name}.${ext}`)).filter((p) => !existsSync(p));
  if (missing.length === 0) return generated;
  const at = missing.map((p) => relative(config.root, p).replaceAll('\\', '/')).join(', ');
  throw new Error(`prosebook: ${at} missing: run \`prosebook generate\` before the build, which writes nothing`);
}

/** A generated module as `render` wrote it in memory: `name` is `index` or a locale. */
export function generatedModule(config: ResolvedConfig, generated: Generated, name: string): string | undefined {
  return generated.files.get(join(config.out, `${name}.${config.language === 'ts' ? 'ts' : 'js'}`));
}

/**
 * The index a build loads in place of the generated one, as JavaScript: the catalog with only the
 * locales `generated` holds, so a locale `withoutPseudo` left out is neither listed nor imported.
 */
export function buildIndex(config: ResolvedConfig, generated: Generated, from = config.out): string {
  const parts = runtimeParts(config, generated.catalog);
  const { imports, literal } = catalogLiteral(config, [...generated.entries.keys()], config.importExtension, parts, from);
  return ["import { defineCatalog } from 'prosebook';", ...imports, `export const catalog = defineCatalog(${literal});`, ''].join('\n');
}

/**
 * What a dev server says of a catalog generated `partial`: its broken entries, which are left out
 * while the rest is served, or nothing when there are none.
 */
export function brokenIn(generated: Generated): string | undefined {
  const errors = generated.catalog.problems.filter((p) => p.severity === 'error');
  if (errors.length === 0) return undefined;
  return `${new CatalogError(errors).message}\nThose entries are left out until they're fixed; the rest is served.`;
}

/**
 * Calls `change` once a burst of edits to the catalog, its translations or the config file settles,
 * with the config as it then reads: loaded again after an edit to its file, unless it was given
 * `inline`. A config that fails to load goes to `fail`, and the last one stays. Returns the stop.
 * Unless `persistent`, the watchers don't keep the process alive: for a config read by a build too.
 */
export function watchCatalog(
  config: ResolvedConfig,
  inline: ProsebookConfig | undefined,
  change: (config: ResolvedConfig) => void,
  fail: (e: unknown) => void,
  persistent = true,
): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reload = false;
  let dirs: FSWatcher[] = [];
  const settle = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), 50);
  };
  const run = async () => {
    if (reload) {
      reload = false;
      try {
        config = await loadConfig(config.root, inline);
      } catch (e) {
        return fail(e);
      }
      watchDirs();
    }
    change(config);
  };
  // Again after a reload, which may have moved them. The formatters module is loaded with the config,
  // so an edit to it, which may name a format anew, loads both again.
  const watchDirs = () => {
    for (const w of dirs) w.close();
    dirs = [config.catalog, config.locales]
      .filter((dir) => existsSync(dir))
      .map((dir) => watch(dir, { recursive: true, persistent }, (_event, file) => file?.endsWith('.yaml') === true && settle()));
    const formatters = config.formatters?.file;
    if (formatters !== undefined && existsSync(formatters)) {
      dirs.push(
        watch(formatters, { persistent }, () => {
          reload = true;
          settle();
        }),
      );
    }
  };
  watchDirs();
  // The folder, not the file, so a config file written in place of another is seen too.
  const own =
    inline === undefined
      ? watch(config.root, { persistent }, (_event, file) => {
          if (file === null || !CONFIG_FILES.includes(file)) return;
          reload = true;
          settle();
        })
      : undefined;
  return () => {
    clearTimeout(timer);
    for (const w of dirs) w.close();
    own?.close();
  };
}

/**
 * The Astro integration's own Vite plugin, beside the Vite plugin. Astro restarts for an edit to the
 * config file itself, as its restart does more than Vite's, so the Vite plugin doesn't where it is.
 */
export const ASTRO_PLUGIN = 'prosebook:astro';

/** The dev hooks and the record of reads, imported first by the index in the browser, or by a page that holds no copy. */
export const DEV = 'virtual:prosebook/dev';

/** `virtual:prosebook/area/cart`, and in a build `…/cart/de`, a lazy locale's part of the group `cart` leads. */
export const AREA = 'virtual:prosebook/area/';

/**
 * How a split catalog's modules are imported: an area (`cart`), a lazy locale's part of a group of
 * them, by the group's first area (`cart`, `de`), and a generated module, from its path. Vite's and Bun's are virtual modules (`VIRTUAL`);
 * Turbopack has none, so Next's are files.
 */
export interface Specifiers {
  area: (area: string, locale?: string) => string;
  generated: (path: string) => string;
}

export const VIRTUAL: Specifiers = {
  area: (area, locale) => AREA + area + (locale === undefined ? '' : `/${locale}`),
  generated: (path) => path,
};

/** `path` imported from a module in the folder `from`, as a relative specifier. */
export function relativeImport(from: string, path: string): string {
  const to = relative(from, path).replaceAll('\\', '/');
  return to.startsWith('.') ? to : `./${to}`;
}

/** An area's file, or a lazy locale's part of a group, where a bundler without virtual modules finds them. */
export const areaFile = (area: string, locale?: string) => (locale === undefined ? `${area}.js` : `${area}.${locale}.js`);

/** The specifiers of area files in `dir`, from a module in the folder `from`. */
export const fileSpecifiers = (from: string, dir: string): Specifiers => ({
  area: (area, locale) => relativeImport(from, join(dir, areaFile(area, locale))),
  generated: (path) => relativeImport(from, path),
});

export const areaOf = (key: string) => key.slice(0, key.indexOf('.'));

/** The entries of some areas: their keys start with an area's name. */
export const inAreas = (entries: Entry[], areas: readonly string[]) => entries.filter(([key]) => areas.includes(areaOf(key)));

/**
 * Each area to the group whose file its lazy locales load from, named by the group's first area: the
 * areas a bundler puts in one chunk (`splitPlan` in `chunks.ts`), so they load in one request.
 */
export type Groups = ReadonlyMap<string, string>;

/** The areas whose lazy locales load from the group `lead` names. */
export const membersOf = (groups: Groups, lead: string) => [...groups].filter(([, g]) => g === lead).map(([area]) => area);

export const areasOf = (generated: Generated) => new Set(generated.catalog.messages.map((m) => m.area));

/** Areas `keep` names, which load with the index of a split catalog, as no module may name their keys. */
export const eagerAreas = (generated: Generated, keep: string[] = []) => {
  const known = areasOf(generated);
  return new Set(keep.map(areaOf).filter((a) => known.has(a)));
};

/**
 * The areas that load with the code naming their keys: all but those `keep` loads with the index, and
 * those whose every key `serverOnly` names, which the browser never loads.
 */
export const lazyAreas = (generated: Generated, keep?: string[], serverOnly: readonly string[] = []) => {
  const eager = eagerAreas(generated, keep);
  const shipped = new Set(generated.catalog.messages.filter((m) => !matches(serverOnly, m.key)).map((m) => m.area));
  return new Set([...areasOf(generated)].filter((a) => !eager.has(a) && shipped.has(a)));
};

/** Which of `areas` the keys `code` names are in. */
export function areasNamed(code: string, areas: ReadonlySet<string>): string[] {
  const named = keyRefs(code);
  return [...new Set([...named.exact, ...named.prefixes].map(areaOf))].filter((a) => areas.has(a)).toSorted();
}

/**
 * Each key of a split catalog's lazy areas to the part of its area that holds it, in a build: the keys
 * of an area the same chunks read, so the code naming a key loads only the part holding it
 * (`splitPlan` in `chunks.ts`). A part is named by its area, or `area~n` where the area has more than one.
 * Without a plan, as in a server run's split page, each area is one part, whole.
 */
export type Parts = ReadonlyMap<string, string>;

/** The file beside the area files that holds each key's part (`Parts`), for the loader (`writeAreas`). */
export const PARTS_FILE = 'parts.json';

/** The area a part holds keys of. */
export const areaOfPart = (part: string) => part.split('~', 1)[0]!;

/** The part holding `key`: its area where `parts` doesn't split the area. */
export const partOf = (parts: Parts, key: string) => parts.get(key) ?? areaOf(key);

/** The keys of `keys` that `code` names, by literal or by a prefix a template or a sum leaves. */
export function keysNamed(code: string, keys: Iterable<string>): string[] {
  const named = keyRefs(code);
  return [...keys].filter((key) => isReferenced(key, named));
}

// Each area's keys in `parts`, once per plan: every module's transform reads them.
const areaKeys = new WeakMap<Parts, Map<string, string[]>>();
function keysByArea(parts: Parts): Map<string, string[]> {
  let byArea = areaKeys.get(parts);
  if (byArea !== undefined) return byArea;
  byArea = new Map();
  for (const key of parts.keys()) {
    const area = areaOf(key);
    if (!byArea.has(area)) byArea.set(area, []);
    byArea.get(area)!.push(key);
  }
  areaKeys.set(parts, byArea);
  return byArea;
}

/**
 * Which parts of `areas` hold the keys `code` names, as `areasNamed` finds them. A key `parts` places
 * is in its part, and a prefix names the part of each key under it.
 */
export function partsNamed(code: string, areas: ReadonlySet<string>, parts: Parts): string[] {
  if (parts.size === 0) return areasNamed(code, areas);
  const named = keyRefs(code);
  const found = new Set<string>();
  const byArea = keysByArea(parts);
  for (const area of areasNamed(code, areas)) {
    const own = byArea.get(area);
    // An area `parts` doesn't split is one part; a key of a split area that `parts` doesn't place, as one no entry has or
    // a server's alone, is in none.
    if (own === undefined) found.add(area);
    for (const key of own ?? []) if (isReferenced(key, named)) found.add(partOf(parts, key));
  }
  return [...found].toSorted();
}

/**
 * `code` importing each of `areas`. At the end, as imports run first wherever they are, so no line
 * moves; in a component file, at the end of its first script.
 */
export function importingAreas(code: string, path: string, areas: string[], specifier = VIRTUAL.area): string {
  const imports = areas.map((a) => `import ${JSON.stringify(specifier(a))};`).join('');
  if (!SFC.test(path)) return `${code}\n${imports}\n`;
  const close = code.indexOf('</script>');
  return close === -1 ? `${code}\n<script>${imports}</script>\n` : `${code.slice(0, close)};${imports}${code.slice(close)}`;
}

/** What a split catalog's areas register under: the generated folder, from the config's. */
const splitId = (config: ResolvedConfig) => relative(config.root, config.out).replaceAll('\\', '/');

/** A generated module's path, with forward slashes. */
const generatedPath = (config: ResolvedConfig, name: string) =>
  join(config.out, `${name}.${config.language === 'ts' ? 'ts' : 'js'}`).replaceAll('\\', '/');

/** The index of a split catalog, in the browser: no messages of its own, only the areas `keep` names. */
export function splitIndex(config: ResolvedConfig, generated: Generated, keep?: string[], where = VIRTUAL): string {
  const locales = [...generated.entries.keys()];
  const split = { id: splitId(config), areas: [...areasOf(generated)] };
  const literal = JSON.stringify({ runtime: RUNTIME, source: config.source, locales, messages: {}, loaders: {}, split });
  const formatters = config.formatters?.file;
  const parts = runtimeParts(config, generated.catalog);
  const formats = formatsCode(config);
  const own = [
    ...(formats === undefined ? [] : [`formats: ${formats}`]),
    ...(formatters === undefined ? [] : ['formatters']),
    ...parts.map((p) => `${p.field}: ${p.name}`),
  ];
  return [
    `import { ${['defineCatalog', ...parts.map((p) => p.name)].join(', ')} } from 'prosebook';`,
    ...[...eagerAreas(generated, keep)].map((a) => `import ${JSON.stringify(where.area(a))};`),
    ...(formatters === undefined ? [] : [`import formatters from ${JSON.stringify(where.generated(formatters))};`]),
    `export const catalog = defineCatalog(${own.length === 0 ? literal : `{ ...${literal}, ${own.join(', ')} }`});`,
    '',
  ].join('\n');
}

/** How an area's module holds a locale that ships with it in a build: as an expression, from its entries. */
export type Inline = (locale: string, entries: Entry[]) => string;

/**
 * A part's module: registers its messages in the locales that ship with it, and loaders for the
 * rest, and waits until every copy holds it. In a build, `inline` writes the first, the keys `parts`
 * puts in the part, and each of the rest loads its part of the area's group, shared with the areas
 * `groups` puts beside it, which the copy takes only this area's keys from; in dev, without it, each
 * locale is its generated module whole, so an edit updates it as it would without splitting.
 */
export function areaModule(
  config: ResolvedConfig,
  generated: Generated,
  part: string,
  inline?: Inline,
  where = VIRTUAL,
  groups: Groups = new Map(),
  parts: Parts = new Map(),
): string {
  const area = areaOfPart(part);
  const lines = ["import { addArea } from 'prosebook';"];
  const messages: string[] = [];
  const loaders: string[] = [];
  for (const [locale, entries] of generated.entries) {
    const name = JSON.stringify(locale);
    const own = inAreas(entries, [area]).filter(([key]) => partOf(parts, key) === part);
    const whole = JSON.stringify(where.generated(generatedPath(config, locale)));
    if (locale === config.source || config.bundled.includes(locale)) {
      if (inline !== undefined) {
        messages.push(`${name}: ${inline(locale, own)}`);
      } else {
        lines.push(`import m${messages.length} from ${whole};`);
        messages.push(`${name}: m${messages.length}`);
      }
    } else if (inline === undefined) {
      loaders.push(`${name}: () => import(${whole})`);
    } else if (own.length > 0) {
      loaders.push(`${name}: () => import(${JSON.stringify(where.area(groups.get(area) ?? area, locale))})`);
    }
  }
  const args = [JSON.stringify(splitId(config)), JSON.stringify(part), `{ ${messages.join(', ')} }`, `{ ${loaders.join(', ')} }`];
  // With every locale in the module, the copies hold the part as `addArea` returns, so nothing waits: a module that
  // awaits makes each module importing it wait too, which a bundler keeps out of the chunks it would merge it into.
  lines.push(`${loaders.length === 0 ? 'void ' : 'await '}addArea(${args.join(', ')});`, '');
  return lines.join('\n');
}

/** Each area's file per lazy locale, for a server build's catalog to list (`Catalog.areaFiles`). */
export type AreaFiles = Record<string, Record<string, string>>;

/** Where a split client build leaves its area files for the server build: apart from the source and the output. */
export const areaFilesPath = (root: string) => join(root, 'node_modules', '.prosebook', 'area-files.json');

/** The index with `areaFiles` among its catalog's fields, as `files` writes them: an object's JSON, or a placeholder. */
export const withAreaFiles = (index: string, files: string) =>
  index.replace(/defineCatalog(?:<[^>]*>)?\(\{/, (call) => `${call}\n  areaFiles: ${files},`);

/**
 * The files a client build wrote each lazy locale's part of a group to, `[lead, locale, href]`, as
 * each area's: every area of the group the locale translates loads from its part.
 */
export function areaFilesOf(generated: Generated, groups: Groups, parts: Iterable<readonly [string, string, string]>): AreaFiles {
  const files: AreaFiles = {};
  for (const [lead, locale, href] of parts) {
    const own = generated.entries.get(locale) ?? [];
    for (const area of membersOf(groups, lead)) if (inAreas(own, [area]).length > 0) (files[area] ??= {})[locale] = href;
  }
  return files;
}

/** A locale's module holding only the keys `kept`, as JavaScript, for a bundler to load in its place. */
export function prunedModule(entries: Entry[], kept: (key: string) => boolean): string {
  return localeModule(compileLocale(entries, kept), '// Pruned by prosebook: only the messages the code names.', false);
}

/**
 * Appended to a locale module in dev. Accepts its own update and hands the new messages to every
 * copy (`HotHook`); a page loaded before the hooks existed reloads instead.
 */
export const hotLocale = (locale: string) => `
if (import.meta.hot) {
  import.meta.hot.accept((next) => {
    const hot = globalThis.__PROSEBOOK_HOT__;
    if (next === undefined || hot === undefined) return import.meta.hot.invalidate();
    for (const update of hot) update(${JSON.stringify(locale)}, next.default);
  });
}
`;

/** Appended to the index in dev: its doc comments change with every edit; only a new locale reloads. */
export const HOT_INDEX = `
if (import.meta.hot) {
  import.meta.hot.accept((next) => {
    if (next === undefined || next.catalog.locales.join() !== catalog.locales.join()) import.meta.hot.invalidate();
  });
}
`;

/**
 * A locale module in dev under a bundler that runs it again when it changes, as Turbopack's Fast
 * Refresh does, but has no `import.meta.hot`: each run hands its messages to every copy. The first
 * run finds no copy holding the locale yet, so it changes nothing.
 */
export const notifyingLocale = (code: string, locale: string) =>
  `${code.replace(/^export default /m, 'const messages = ')}
export default messages;
globalThis.__PROSEBOOK_HOT__?.forEach((update) => update(${JSON.stringify(locale)}, messages));
`;

/** Prepended to the index in dev, so the set every copy adds itself to exists before any copy does. */
export const HOT_SET = 'globalThis.__PROSEBOOK_HOT__ ??= new Set();\n';

/**
 * A module of prosebook's own beside the one at `url`, which passes its `import.meta.url`: the source
 * when run from source, the built file in dist.
 */
export const beside = (url: string, name: string) =>
  fileURLToPath(new URL(`./${name}${url.endsWith('.ts') ? '.ts' : '.js'}`, url)).replaceAll('\\', '/');
