/**
 * `prosebook/bun`: the catalog as part of a Bun build, or of Bun's dev server.
 *
 * Generates when the plugin is set up. Given to `Bun.build`, it ships only the messages the code
 * names: Bun loads a locale module before it has seen the code that reads it, so the keys come from
 * the source under `scan.dirs` (`tools/bundle.ts`) and each locale loads already pruned. The index
 * loads without the pseudo-locale, which is for dev, as it does under a server run in production. The
 * `bun build` command reads no plugins, so a build that prunes is a script that calls `Bun.build`.
 *
 * Named in bunfig.toml's `[serve.static] plugins`, it serves `Bun.serve`'s bundler instead, which
 * names no entry points: it regenerates whenever a catalog or translation file changes, and each
 * locale module accepts its own update and hands the new messages to every copy, as under Vite. The
 * index starts the record of reads on the page too (`deictic/reads.ts`), and where deictic is installed the
 * plugin sets up deictic's Bun plugin with the copy inspector, which merges into an app's own deictic; its
 * endpoints are `inspector()`'s routes, spread into `Bun.serve`'s, or the app's deictic's.
 *
 * With `split`, the page's catalog is split by key out of dev, as the Vite plugin's is (`tools/bundle.ts`): each
 * source file under `scan.dirs` naming an area's keys imports the area, a module of the plugin's own
 * namespace. Bun has no transform hook, so those files are read here and handed back. A build knows
 * the keys it keeps before it loads anything, so each area loads already pruned, and which areas
 * share a chunk (`tools/chunks.ts`), so a lazy locale's part is a file per group of them. Bun's
 * metafile names the file each part went to, which the server's catalog lists (`areaFiles`), so a
 * server render can link what it read.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

import type { BunPlugin, PluginBuilder } from 'bun';

import { added, copyInspector, NO_DEICTIC, recordReads, type Inspect } from './deictic/register.ts';

import {
  AREA,
  areaFilesOf,
  areaFilesPath,
  areaModule,
  browserKept,
  beside,
  brokenIn,
  buildIndex,
  type Groups,
  HOT_INDEX,
  HOT_SET,
  hotLocale,
  importingAreas,
  inAreas,
  keeper,
  lazyAreas,
  partsNamed,
  membersOf,
  type Prune,
  prunedModule,
  scanSources,
  buildGenerated,
  generatedModule,
  splitIndex,
  unseenMessage,
  watchCatalog,
  withAreaFiles,
} from './tools/bundle.ts';
import { CatalogError } from './tools/catalog.ts';
import { splitPlan } from './tools/chunks.ts';
import { compileLocale, localeExpression, type Entry } from './tools/compile.ts';
import { loadConfig, type ProsebookConfig, type ResolvedConfig } from './tools/config.ts';
import { generate, writeFiles, type Generated } from './tools/generate.ts';

export interface ProsebookBunOptions {
  /** The config, inline. Without it, `prosebook.config.*` at `root` is read. */
  config?: ProsebookConfig;
  /** The folder the config's paths resolve from, and where its file is found: the working directory when unset. */
  root?: string;
  /**
   * In `Bun.build`, ship only the messages the code names. `strict`, the default, also fails the
   * build on a read whose key it can't see, such as `t(item.key)`. `loose` prunes without that
   * check; `false` ships every message.
   */
  prune?: Prune;
  /**
   * Keys a build always keeps, exactly or as `prefix.*`: for keys built at runtime from data. With
   * `split`, their areas load with the catalog.
   */
  keep?: string[];
  /**
   * Keys only a server reads, exactly or as `prefix.*`, as the Vite plugin's `serverOnly`: the page
   * ships none of them, whatever code names them, and a server's own code keeps those it names.
   */
  serverOnly?: string[];
  /**
   * Split each locale by key in the page, as the Vite plugin's `split` does, so a lazy route loads
   * only the messages it reads. `Bun.build` needs `splitting: true`. The dev server and a server's own code load whole
   * locales, and its catalog lists each area's files, which a copy's `preload` hands on as the render
   * reads them.
   */
  split?: boolean;
  /**
   * Under the dev server, the copy inspector: deictic's shortcut on a string edits its entry, where deictic is
   * installed. On by default; `{ shortcut }` is deictic's shortcut that opens the Copy tab directly.
   */
  inspect?: Inspect;
}

const readsPath = beside(import.meta.url, 'deictic/reads');
const NAMESPACE = 'prosebook-area';

const describe = (e: unknown) => (e instanceof CatalogError ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A folder's path as a pattern, by either separator: Bun gives paths with either on Windows. */
const folderPattern = (path: string) => path.split(/[\\/]/).map(escape).join('[\\\\/]');

export function prosebook(options: ProsebookBunOptions = {}): BunPlugin {
  return {
    name: 'prosebook',
    async setup(build) {
      let config = await loadConfig(resolve(options.root ?? process.cwd()), options.config);
      const building = 'entrypoints' in build.config;
      const dev = !building && process.env.NODE_ENV !== 'production';
      // In dev a broken entry is left out and said, so the rest of the catalog is still served. Out
      // of dev, nothing is written and the pseudo-locale is left out.
      let generated: Generated = dev ? generate(config, { partial: true }) : buildGenerated(config);
      if (dev && brokenIn(generated) !== undefined) console.error(brokenIn(generated));
      // The generated modules, by path as Bun gives it.
      const filter = new RegExp(`^${folderPattern(config.out)}[\\\\/][^\\\\/]+\\.[jt]s$`);
      const nameOf = (path: string) => basename(path).replace(/\.[jt]s$/, '');
      // Split out of dev only: the dev server serves whole locales.
      const split = options.split === true && !dev;
      if (building && split && build.config.splitting !== true)
        throw new Error('prosebook: `split` needs `splitting: true` in Bun.build, or every area ships in the entry chunk');
      // Bun names the side it loads a module for (undocumented, and not in Bun's types): both, in a
      // full-stack build, one `Bun.build` of a server and the pages it imports; else its target's.
      const client = (args: object) => ('side' in args ? args.side === 'client' : (build.config.target ?? 'browser') === 'browser');

      const prune = options.prune ?? 'strict';
      let kept: (key: string) => boolean = () => true;
      if (building && prune !== false) {
        const { refs, unseen } = scanSources(config, prune === 'strict');
        if (unseen.length > 0) throw new Error(unseenMessage(unseen, config.root));
        kept = keeper(refs, options.keep, config.formats);
      }
      // What a module loaded for the page keeps: none of the keys only a server reads.
      const keptFor = (args: object) => (client(args) ? browserKept(kept, options.serverOnly) : kept);
      const reads = dev ? recordReads(readsPath) : '';
      if (dev) {
        // An edit to the config regenerates with it; the paths it names stay as they were at start.
        const fail = (e: unknown) => console.error(describe(e));
        watchCatalog(
          config,
          options.config,
          (next) => {
            config = next;
            try {
              generated = generate(config, { partial: true });
              if (brokenIn(generated) !== undefined) console.error(brokenIn(generated));
            } catch (e) {
              fail(e);
            }
          },
          fail,
        );
      }

      const { groups, parts } =
        building && split
          ? splitPlan(config, generated, options.keep, options.serverOnly)
          : { groups: new Map<string, string>(), parts: new Map<string, string>() };
      const serverIndex = building && split ? linkAreaFiles(build, config, () => generated, groups) : (index: string) => index;

      build.onLoad({ filter }, (args) => {
        const name = nameOf(args.path);
        if (name === 'index' && split && client(args)) return { contents: splitIndex(config, generated, options.keep), loader: 'js' };

        if (name === 'index' && !dev) return { contents: serverIndex(buildIndex(config, generated)), loader: 'js' };
        const entries = generated.entries.get(name);
        const loader = args.path.endsWith('.ts') ? 'ts' : 'js';
        if (!dev) {
          if (entries === undefined) return undefined;
          // Unpruned, a locale ships whole, but to the page less the keys only a server reads.
          const page = client(args) && (options.serverOnly ?? []).length > 0;
          if (building && (prune !== false || page)) return { contents: prunedModule(entries, keptFor(args)), loader: 'js' };
          return { contents: generatedModule(config, generated, name) ?? '', loader };
        }
        if (entries !== undefined) return { contents: readFileSync(args.path, 'utf8') + hotLocale(name), loader };
        return name === 'index' ? { contents: HOT_SET + reads + readFileSync(args.path, 'utf8') + HOT_INDEX, loader } : undefined;
      });
      if (split) {
        // A part, `cart` or `cart~1`, or in a build `cart/de`, a lazy locale's part of the group the area `cart` leads.
        build.onResolve({ filter: new RegExp(`^${escape(AREA)}`) }, ({ path }) => ({
          path: path.slice(AREA.length),
          namespace: NAMESPACE,
        }));
        build.onLoad({ filter: /.*/, namespace: NAMESPACE }, ({ path }) => {
          const [part = '', locale] = path.split('/');
          if (locale !== undefined) {
            const entries = inAreas(generated.entries.get(locale) ?? [], membersOf(groups, part));
            return { contents: prunedModule(entries, browserKept(kept, options.serverOnly)), loader: 'js' };
          }
          const inline = building
            ? (_locale: string, entries: Entry[]) => localeExpression(compileLocale(entries, browserKept(kept, options.serverOnly)))
            : undefined;
          return { contents: areaModule(config, generated, part, inline, undefined, groups, parts), loader: 'js' };
        });
        const dirs = config.scan.dirs.map((dir) => folderPattern(resolve(config.root, dir))).join('|');
        const out = new RegExp(`^${folderPattern(config.out)}[\\\\/]`);
        build.onLoad({ filter: new RegExp(`^(?:${dirs})(?:[\\\\/].*\\.[cm]?[jt]sx?)?$`) }, (args) => {
          if (!client(args) || out.test(args.path) || /[\\/]node_modules[\\/]/.test(args.path)) return undefined;
          const code = readFileSync(args.path, 'utf8');
          const named = partsNamed(code, lazyAreas(generated, options.keep, options.serverOnly), parts);
          return named.length === 0 ? undefined : { contents: importingAreas(code, args.path, named), loader: args.loader };
        });
      }
      if (!dev) return;
      // Bun loads a module with the first `onLoad` that answers, so deictic's marking comes after ours.
      const inspector = await copyInspector(options.inspect, { root: options.root, config: options.config });
      if (inspector === undefined && options.inspect === undefined) console.info(NO_DEICTIC);
      if (inspector !== undefined) await (await import('deictic/bun')).deictic({ ...added(inspector), root: config.root }).setup(build);
    },
  };
}

/** Stands for `areaFiles` in a server's index, until the page's files are written. */
const PLACEHOLDER = '"__PROSEBOOK_AREA_FILES__"';
/** The placeholder as the minifier may have quoted it. */
const AREA_FILES = /(["'`])__PROSEBOOK_AREA_FILES__\1/g;
const NO_PAGE = 'prosebook: no split page build to link area files from: build the page before the server, or `preload` is handed nothing';

/**
 * A split build's lazy locales, each area's file, for a server render to link (`Catalog.areaFiles`).
 * Bun's metafile names the modules in each file it writes, known only once the build ends. A server's
 * index holds a placeholder, filled in the written file: in a full-stack build, from the page built
 * beside it; in a server's own build, from the page's build before it, which wrote its files down.
 * Returns what puts the placeholder in a server's index.
 */
function linkAreaFiles(
  build: PluginBuilder,
  config: ResolvedConfig,
  generated: () => Generated,
  groups: Groups,
): (index: string) => string {
  build.config.metafile = true;
  let server = false;
  build.onEnd((result) => {
    if (!result.success || result.metafile === undefined) return;
    // Bun serves a page's files, and imports them, from `publicPath`, or beside the page.
    const base = build.config.publicPath ?? '/';
    const parts: [string, string, string][] = [];
    for (const [file, output] of Object.entries(result.metafile.outputs)) {
      const href = base + file.replaceAll('\\', '/').replace(/^\.\//, '');
      for (const input of Object.keys(output.inputs)) {
        if (!input.startsWith(`${NAMESPACE}:`)) continue;
        const [lead = '', locale] = input.slice(NAMESPACE.length + 1).split('/');
        if (locale !== undefined) parts.push([lead, locale, href]);
      }
    }
    const path = areaFilesPath(config.root);
    let files = JSON.stringify(areaFilesOf(generated(), groups, parts));
    if (parts.length > 0) writeFiles(new Map([[path, `${files}\n`]]));
    if (!server) return;
    if (parts.length === 0 && existsSync(path)) files = readFileSync(path, 'utf8').trim();
    else if (parts.length === 0) console.warn(NO_PAGE);
    // Written only with an `outdir`; without one, the server is handed no files.
    if (build.config.outdir === undefined) return;
    for (const output of result.outputs) {
      if (output.kind !== 'entry-point' && output.kind !== 'chunk') continue;
      const code = readFileSync(output.path, 'utf8');
      const filled = code.replace(AREA_FILES, () => files);
      if (filled !== code) writeFileSync(output.path, filled);
    }
  });
  return (index) => {
    server = true;
    return withAreaFiles(index, PLACEHOLDER);
  };
}

export interface InspectorRoutesOptions {
  /** The config, inline. Without it, `prosebook.config.*` at `root` is read. */
  config?: ProsebookConfig;
  /** The folder the config's paths resolve from, and where its file is found: the working directory when unset. */
  root?: string;
}

/**
 * The copy inspector's endpoints, deictic's, as `Bun.serve` routes: `routes: { ...(await inspector()), '/': index }`.
 * For dev only: they read and write the catalog. An app with deictic of its own spreads its routes instead, which
 * have the prosebook plugin the dev server's plugin added.
 */
export async function inspector(options: InspectorRoutesOptions = {}): Promise<Record<string, (req: Request) => Promise<Response>>> {
  const plugin = await copyInspector(true, options);
  if (plugin === undefined) throw new Error(NO_DEICTIC);
  return (await import('deictic/bun')).deictic({ ...added(plugin), root: resolve(options.root ?? process.cwd()) }).routes;
}

// bunfig.toml names the module, and Bun takes its default export as the plugin.
export default prosebook();
