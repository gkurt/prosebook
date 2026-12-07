/**
 * Which areas of a split catalog a bundler puts in one chunk, so a lazy locale's messages for them
 * can be one file: a route reading three areas loads German in one request, not three. And which
 * keys of an area load with the same chunks, each such set a part of the area, so a shell naming one
 * key of an area carries that key, not the area.
 *
 * Read from the source's imports ahead of the build, as Bun and Next give a plugin no say in chunks
 * and Vite loads an area before it has seen every module naming it. Bundlers place a module by the
 * entries that load it: the app's own, and each dynamic import, less those that only ever load once
 * it is already in memory, as a route its shell imports. This reads the same from the files under
 * `scan.dirs`, with relative imports and the app's own aliases resolved (`aliasesOf`). It is a guess:
 * an import it can't resolve (a package, a bundler's own alias) leaves apart areas and keys that may
 * share a chunk, which then load as more parts and requests than needed. Two areas grouped in
 * different chunks load each other's messages, which the copy leaves unread.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { parseSync } from 'oxc-parser';

import {
  areaFile,
  areaModule,
  areaOf,
  areasNamed,
  areasOf,
  eagerAreas,
  fileSpecifiers,
  type Groups,
  inAreas,
  keysNamed,
  lazyAreas,
  matches,
  membersOf,
  type Parts,
  PARTS_FILE,
  prunedModule,
} from './bundle.ts';
import { compileLocale, localeExpression, type Entry } from './compile.ts';
import type { ResolvedConfig } from './config.ts';
import { writeFiles, type Generated } from './generate.ts';
import { scriptBlocks, SFC, sourceFiles } from './scan.ts';
import { readJsonc } from './types.ts';

/** Tests and stories import components but load in no page, and as entries of their own they would part the areas they reach. */
const NOT_IN_APP = /\.(?:test|spec|stories)\.[^./\\]+$|[\\/]__tests__[\\/]/;

interface Imports {
  static: string[];
  dynamic: string[];
}

/** A module's imports that load code: `import type` and `export type … from` load none. */
function importsOf(file: string, code: string): Imports {
  const pieces = SFC.test(file) ? scriptBlocks(code) : [{ code, at: 0 }];
  const found: Imports = { static: [], dynamic: [] };
  for (const piece of pieces) {
    const { module } = parseSync(SFC.test(file) ? 'component.ts' : file, piece.code);
    for (const i of module.staticImports)
      if (i.entries.length === 0 || i.entries.some((e) => !e.isType)) found.static.push(i.moduleRequest.value);
    for (const e of module.staticExports.flatMap((s) => s.entries))
      if (e.moduleRequest !== null && !e.isType) found.static.push(e.moduleRequest.value);
    for (const d of module.dynamicImports) {
      // Only a literal names a module; `import(\`./pages/${name}.tsx\`)` could be any.
      const literal = /^(['"`])([^'"`$]*)\1$/.exec(piece.code.slice(d.moduleRequest.start, d.moduleRequest.end).trim());
      if (literal !== null) found.dynamic.push(literal[2]!);
    }
  }
  return found;
}

/** An import alias of the app's own: a specifier matching `pattern`, at most one `*`, names each of `targets`, paths from the root. */
interface Alias {
  pattern: string;
  targets: string[];
}

/** The first path a `package.json` import's target names, through any conditions it is under but `types`, which loads no code. */
function targetOf(value: unknown): string | undefined {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(targetOf).find((t) => t !== undefined);
  if (typeof value !== 'object' || value === null) return undefined;
  return Object.entries(value)
    .filter(([condition]) => condition !== 'types')
    .map(([, target]) => targetOf(target))
    .find((t) => t !== undefined);
}

/**
 * The app's own import aliases, as a bundler reads them at the root: `imports` in `package.json`, Node's subpath
 * imports such as `#/*`, and `paths` in `tsconfig.json`, from its `baseUrl`. A package's own name, or a tsconfig
 * the root's extends, names none here.
 */
function aliasesOf(root: string): Alias[] {
  const aliases: Alias[] = [];
  const manifest = join(root, 'package.json');
  const imports = existsSync(manifest) ? (readJsonc(manifest)?.imports as Record<string, unknown> | undefined) : undefined;
  for (const [pattern, value] of Object.entries(imports ?? {})) {
    const target = targetOf(value);
    if (target !== undefined) aliases.push({ pattern, targets: [resolve(root, target)] });
  }
  const tsconfig = join(root, 'tsconfig.json');
  const options = existsSync(tsconfig) ? (readJsonc(tsconfig)?.compilerOptions as Record<string, unknown> | undefined) : undefined;
  const base = resolve(root, typeof options?.baseUrl === 'string' ? options.baseUrl : '.');
  for (const [pattern, targets] of Object.entries((options?.paths as Record<string, unknown> | undefined) ?? {})) {
    if (!Array.isArray(targets)) continue;
    aliases.push({ pattern, targets: targets.filter((t) => typeof t === 'string').map((t) => resolve(base, t)) });
  }
  return aliases;
}

/** What `specifier` names through `alias`: each target with the part `*` matched, or nothing where it doesn't match. */
function throughAlias(alias: Alias, specifier: string): string[] {
  const star = alias.pattern.indexOf('*');
  if (star === -1) return alias.pattern === specifier ? alias.targets : [];
  const [before, after] = [alias.pattern.slice(0, star), alias.pattern.slice(star + 1)];
  if (!specifier.startsWith(before) || !specifier.endsWith(after) || specifier.length < before.length + after.length) return [];
  const matched = specifier.slice(before.length, specifier.length - after.length);
  return alias.targets.map((t) => t.replace('*', matched));
}

/**
 * The file a specifier names, as a bundler finds it: relative, or through an alias of the app's own (`aliasesOf`);
 * as written, with an extension, as `./x.js` for `x.ts`, or as a folder's index.
 */
function resolver(
  files: ReadonlySet<string>,
  extensions: string[],
  aliases: Alias[],
): (from: string, specifier: string) => string | undefined {
  const fileAt = (base: string) => {
    const stem = base.replace(/\.[cm]?jsx?$/, '');
    const candidates = [
      base,
      ...extensions.map((e) => base + e),
      ...extensions.map((e) => stem + e),
      ...extensions.map((e) => join(base, `index${e}`)),
    ];
    return candidates.find((c) => files.has(c));
  };
  return (from, specifier) => {
    if (specifier.startsWith('.')) return fileAt(resolve(dirname(from), specifier));
    for (const alias of aliases) {
      const found = throughAlias(alias, specifier)
        .map(fileAt)
        .find((f) => f !== undefined);
      if (found !== undefined) return found;
    }
    return undefined;
  };
}

/** How a build splits a catalog: which areas share a lazy locale's file, and the part of its area each key is in. */
export interface SplitPlan {
  groups: Groups;
  parts: Parts;
}

/**
 * How a build splits a catalog. Areas `keep` names load with the index, together; one no file under
 * `scan.dirs` names is a group of its own. Each key of the other areas goes in the part of its area
 * that holds the keys loading with the same chunks, so the shell carries only the keys its own code
 * names; keys no file names are a part of their own.
 */
export function splitPlan(config: ResolvedConfig, generated: Generated, keep?: string[], serverOnly: readonly string[] = []): SplitPlan {
  const eager = eagerAreas(generated, keep);
  const lazy = lazyAreas(generated, keep, serverOnly);
  const lazyKeys = [...new Set(generated.catalog.messages.map((m) => m.key))].filter(
    (key) => lazy.has(areaOf(key)) && !matches(serverOnly, key),
  );
  const files = sourceFiles(config.scan.dirs, config.scan.extensions, [config.out])
    .filter((f) => !NOT_IN_APP.test(f))
    .map((f) => resolve(f));
  const find = resolver(new Set(files), config.scan.extensions, aliasesOf(config.root));

  // The module graph, an area and a key each a node of its own that each file naming the key imports.
  const node = (area: string) => `\0${area}`;
  const keyNode = (key: string) => `\0key:${key}`;
  const statics = new Map<string, string[]>();
  const dynamics = new Map<string, Set<string>>();
  const imported = new Set<string>();
  for (const file of files) {
    const code = readFileSync(file, 'utf8');
    const { static: s, dynamic: d } = importsOf(file, code);
    const to = (specifiers: string[]) => specifiers.map((spec) => find(file, spec)).filter((f) => f !== undefined);
    statics.set(file, [...to(s), ...areasNamed(code, lazy).map(node), ...keysNamed(code, lazyKeys).map(keyNode)]);
    for (const target of to(d)) {
      if (!dynamics.has(target)) dynamics.set(target, new Set());
      dynamics.get(target)!.add(file);
    }
    for (const f of [...to(s), ...to(d)]) imported.add(f);
  }

  // Entries: each dynamic import, and each file nothing imports, as a page or the app's own entry.
  const entries = [...new Set([...files.filter((f) => !imported.has(f)), ...dynamics.keys()])];
  const closure = new Map<string, Set<string>>();
  const loadedBy = new Map<string, Set<string>>();
  for (const entry of entries) {
    const seen = new Set<string>();
    const visit = (n: string) => {
      if (seen.has(n)) return;
      seen.add(n);
      if (!loadedBy.has(n)) loadedBy.set(n, new Set());
      loadedBy.get(n)!.add(entry);
      for (const next of statics.get(n) ?? []) visit(next);
    };
    visit(entry);
    closure.set(entry, seen);
  }

  // What is in memory whenever a dynamic entry loads: what every module importing it brought, by
  // every entry that loads that module. It only grows, so it settles.
  const inMemory = new Map<string, Set<string>>([...dynamics.keys()].map((d) => [d, new Set()]));
  const nodes = [...loadedBy.keys()];
  for (let changed = true; changed;) {
    changed = false;
    for (const [entry, importers] of dynamics) {
      const by = [...importers].map((i) => [...(loadedBy.get(i) ?? [])]);
      if (by.some((e) => e.length === 0)) continue;
      const held = (n: string) => by.every((e) => e.every((root) => closure.get(root)!.has(n) || inMemory.get(root)?.has(n) === true));
      const next = new Set(nodes.filter(held));
      if (next.size > inMemory.get(entry)!.size) {
        inMemory.set(entry, next);
        changed = true;
      }
    }
  }

  // The entries that load a node in a chunk of their own: those that load it, less those that find it in memory.
  const loading = (n: string) => [...(loadedBy.get(n) ?? [])].filter((e) => inMemory.get(e)?.has(n) !== true).toSorted();

  const groups = new Map<string, string>();
  const byChunk = new Map<string, string[]>();
  for (const area of [...lazy].toSorted()) {
    const by = loading(node(area));
    // Named by no file read here, so where it lands is unknown: a group of its own.
    const chunk = by.length === 0 ? node(area) : by.join('\n');
    if (!byChunk.has(chunk)) byChunk.set(chunk, []);
    byChunk.get(chunk)!.push(area);
  }
  for (const members of [...byChunk.values(), [...eager].toSorted()]) for (const area of members) groups.set(area, members[0]!);

  // Each area's keys by the chunks that load them, in key order; keys no file names load apart, as one part.
  const byArea = new Map<string, Map<string, string[]>>();
  for (const key of lazyKeys.toSorted()) {
    const area = areaOf(key);
    const chunk = loading(keyNode(key)).join('\n');
    if (!byArea.has(area)) byArea.set(area, new Map());
    const chunks = byArea.get(area)!;
    if (!chunks.has(chunk)) chunks.set(chunk, []);
    chunks.get(chunk)!.push(key);
  }
  const parts = new Map<string, string>();
  for (const [area, chunks] of byArea) {
    const sets = [...chunks.values()];
    sets.forEach((keys, at) => {
      for (const key of keys) parts.set(key, sets.length === 1 ? area : `${area}~${at}`);
    });
  }
  return { groups, parts };
}

/**
 * Where a split catalog's area files go, for a bundler without virtual modules (Next's Turbopack, webpack and
 * Rspack): out of the app's source, where the bundler takes them for a dependency's code.
 */
export const areasDir = (config: ResolvedConfig) => join(config.root, 'node_modules', '.prosebook', 'areas');

/**
 * Writes each area's file, and in a build, with `kept`, each part's, and each lazy locale's part of
 * each group of areas that share a chunk, pruned; in dev an area holds its locales' generated
 * modules whole, so their own updates reach the copies.
 *
 * Beside them a `package.json` says they have side effects: a module imports an area for its `addArea` alone,
 * which a bundler drops where the nearest `package.json` above, the app's own, says `"sideEffects": false`.
 */
export function writeAreas(
  config: ResolvedConfig,
  generated: Generated,
  kept?: (key: string) => boolean,
  keep?: string[],
  serverOnly?: readonly string[],
): void {
  const dir = areasDir(config);
  const where = fileSpecifiers(dir, dir);
  const inline = kept === undefined ? undefined : (_locale: string, entries: Entry[]) => localeExpression(compileLocale(entries, kept));
  const { groups, parts }: SplitPlan =
    kept === undefined ? { groups: new Map(), parts: new Map() } : splitPlan(config, generated, keep, serverOnly);
  const files = new Map<string, string>([
    [join(dir, 'package.json'), '{ "sideEffects": true }\n'],
    // The loader reads each key's part from here; in dev there is none, and each area is one part.
    [join(dir, PARTS_FILE), `${JSON.stringify(Object.fromEntries(parts))}\n`],
  ]);
  for (const part of new Set([...areasOf(generated), ...parts.values()]))
    files.set(join(dir, areaFile(part)), areaModule(config, generated, part, inline, where, groups, parts));
  if (kept !== undefined) {
    for (const lead of new Set(groups.values())) {
      for (const [locale, entries] of generated.entries) {
        const parts = inAreas(entries, membersOf(groups, lead));
        if (parts.length > 0 && locale !== config.source && !config.bundled.includes(locale))
          files.set(join(dir, areaFile(lead, locale)), prunedModule(parts, kept));
      }
    }
  }
  writeFiles(files);
}
