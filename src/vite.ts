/**
 * `prosebook/vite`: the catalog as part of the build.
 *
 * Generates on start and again whenever a catalog or translation file changes, so dev never runs on
 * stale modules and a broken entry shows in the error overlay. A build ships only the messages the
 * code names: each locale module is swapped for its messages less the keys no module references
 * (see `tools/scan.ts` for how a reference is found, and why it errs towards keeping). It loads the
 * index without the pseudo-locale, which is for dev, so production neither lists nor ships it.
 *
 * With `split`, a client's catalog has no messages of its own: each module naming an area's keys
 * imports a module for each part of the area holding them, which the bundler places beside it, and
 * which registers the part (`addArea`) and waits until every copy holds it in its locale. A part is
 * the keys of an area the same chunks read, so a shell reading one key of an area carries that key
 * alone. In dev the catalog isn't split. Parts are found by the same references pruning reads, so a
 * read pruning can't see is one splitting can't place either. A lazy locale's part is a file per
 * group of areas the bundler will put in one chunk. Both are read from the source when the build
 * starts (`tools/chunks.ts`), as a part loads before every module naming its keys has.
 * The client build writes down the file each area loads from per lazy locale, and the server build
 * after it gives its catalog that list (`areaFiles`), so a server render can link what it read.
 *
 * In dev an edit doesn't reload the page: each generated locale module accepts its own update and
 * hands the new messages to every copy (`HotHook`), which re-renders in the locale and state it was in.
 * The index accepts its own too, since its doc comments change with the source text, and reloads the
 * page only when a locale was added or removed. In the browser the index imports the dev module first,
 * which sets up the hooks and the record of reads (`deictic/reads.ts`) before any copy exists, so frameworks
 * that render their own HTML (TanStack Start, React Router) get them too.
 *
 * Where deictic is installed it comes with the copy inspector, deictic's own Vite plugin with the prosebook
 * plugin (`deictic/register.ts`), which merges into an app's own deictic.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Plugin, PluginOption } from 'vite';

import { copyInspector, added, NO_DEICTIC, recordReads, type Inspect } from './deictic/register.ts';

import {
  AREA,
  ASTRO_PLUGIN,
  areaFilesOf,
  areaFilesPath,
  areaModule,
  beside,
  browserKept,
  brokenIn,
  DEV,
  buildIndex,
  HOT_INDEX,
  HOT_SET,
  hotLocale,
  importingAreas,
  inAreas,
  keeper,
  lazyAreas,
  membersOf,
  partsNamed,
  type Prune,
  buildGenerated,
  generatedModule,
  splitIndex,
  unseenMessage,
  unseenOf,
  withAreaFiles,
} from './tools/bundle.ts';
import { CatalogError } from './tools/catalog.ts';
import { splitPlan, type SplitPlan } from './tools/chunks.ts';
import { compileLocale, localeExpression, type Entry } from './tools/compile.ts';
import { CONFIG_FILES, loadConfig, type ProsebookConfig, type ResolvedConfig } from './tools/config.ts';
import { generate, writeFiles, type Generated } from './tools/generate.ts';
import { keyRefs, SFC, unseenReads, type KeyRefs, type Reads } from './tools/scan.ts';

export interface ProsebookPluginOptions {
  /** The config, inline. Without it, `prosebook.config.*` at `root` is read. */
  config?: ProsebookConfig;
  /**
   * The folder the config's paths resolve from, and where its file is found: the Vite root when
   * unset. Apps that share one catalog name its folder, so each build generates the same files.
   */
  root?: string;
  /**
   * Ship only the messages the code names. `strict`, the default, also fails the build on a read
   * whose key it can't see, such as `t(item.key)`, which would show the key where its message was
   * pruned. `loose` prunes without that check; `false` ships every message.
   */
  prune?: Prune;
  /**
   * Keys a build always keeps, exactly or as `prefix.*`: for keys built at runtime from data. With
   * `split`, their areas load with the catalog.
   */
  keep?: string[];
  /**
   * Keys only a server reads, exactly or as `prefix.*`, as an API's error messages: a build for the
   * browser ships none of them, whatever code names them, and a read of one there shows its key. A
   * server's build keeps those its code names.
   */
  serverOnly?: string[];
  /**
   * Split each locale by key, so a lazy route loads only the messages it reads: a module that names
   * keys imports the part of each key's area holding the keys its chunk reads, which the bundler
   * places beside it, and a lazy locale loads each area as it is needed. In a build for the browser only: dev serves
   * whole locales, and a server render loads whole locales, its catalog listing each area's files, which a copy's
   * `preload` hands on as the render reads them.
   */
  split?: boolean;
  /**
   * In dev, the copy inspector: deictic's shortcut on a string edits its entry, where deictic is installed. On
   * by default; `{ shortcut }` is deictic's shortcut that opens the Copy tab directly.
   */
  inspect?: Inspect;
}

// A whole name: unminified, Rollup names a binding after it, `__PROSEBOOK_LOCALE_1__$1`.
const PLACEHOLDER = /(?<![\w$])__PROSEBOOK_LOCALE_(\d+)__(?![\w$])/g;
const SCRIPT = /\.(?:[cm]?[jt]sx?|vue|svelte|astro)$/;
const DEV_ID = '\0prosebook/dev';
const AREA_ID = '\0prosebook/area/';

const normalize = (path: string) => resolve(path).replaceAll('\\', '/');

const readsPath = beside(import.meta.url, 'deictic/reads');
// prosebook's own modules, which read keys handed to them: `<Text>` calls `rich(props.id)`.
const ownDir = normalize(fileURLToPath(new URL('.', import.meta.url)));

/** The catalog's plugin, and where deictic is installed, deictic's with the copy inspector. */
export function prosebook(options: ProsebookPluginOptions = {}): PluginOption[] {
  const inspector = copyInspector(options.inspect, { root: options.root, config: options.config });
  const deictic = inspector.then(async (plugin) =>
    plugin === undefined ? undefined : (await import('deictic/vite')).deictic(added(plugin)),
  );
  return [catalogPlugin(options, inspector), deictic];
}

function catalogPlugin(options: ProsebookPluginOptions, inspector: Promise<unknown>): Plugin {
  let config: ResolvedConfig;
  let generated: Generated | undefined;
  let building = false;
  let base = '/';
  let client = '';
  let viteRoot = '';
  let configRoot = '';
  let restarts = true;
  let kept: (key: string) => boolean = () => true;
  let refs: KeyRefs = { exact: new Set(), prefixes: new Set() };
  const reads = new Map<string, Reads>();
  const prune = options.prune ?? 'strict';
  // What each placeholder stands for: a locale's messages, or with `split`, some areas' of them or a part's keys.
  const placeholders: { locale: string; areas?: string[]; keys?: ReadonlySet<string> }[] = [];
  let plan: SplitPlan = { groups: new Map(), parts: new Map() };
  const shipped = { total: 0, kept: 0 };

  const describe = (e: unknown) => (e instanceof CatalogError ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e));

  const localeOf = (id: string): string | undefined => {
    const path = normalize(id.split('?', 1)[0]!);
    const out = normalize(config.out);
    if (!path.startsWith(`${out}/`)) return undefined;
    const name = path.slice(out.length + 1).replace(/\.[jt]s$/, '');
    return generated?.entries.has(name) === true ? name : undefined;
  };

  const isIndex = (id: string) => {
    const path = normalize(id.split('?', 1)[0]!);
    const out = normalize(config.out);
    return path === `${out}/index.ts` || path === `${out}/index.js`;
  };

  // Split in a build for the browser only: dev serves whole locales, as splitting there costs the dev server memory for
  // no check of what a build ships, and a server render's copies, one per request, load whole locales.
  const splitting = (ssr: boolean | undefined) => options.split === true && building && ssr !== true && generated !== undefined;
  const placeholder = (locale: string, areas?: string[], keys?: ReadonlySet<string>) =>
    `__PROSEBOOK_LOCALE_${placeholders.push({ locale, areas, keys }) - 1}__`;

  return {
    name: 'prosebook',

    async configResolved(resolved) {
      building = resolved.command === 'build';
      base = resolved.base;
      viteRoot = resolved.root;
      configRoot = options.root === undefined ? resolved.root : resolve(resolved.root, options.root);
      restarts = !resolved.plugins.some((p) => p.name === ASTRO_PLUGIN);
      config = await loadConfig(configRoot, options.config);
      const inspecting = (await inspector) !== undefined;
      if (resolved.command === 'serve' && options.inspect === undefined && !inspecting) resolved.logger.info(NO_DEICTIC);
      // deictic's plugin imports its client from the JSX modules it marks: a Vue or Svelte page has none, so the dev module,
      // which every page with a copy imports first, brings it, as the Astro integration's page script does.
      client = inspecting ? `import ${JSON.stringify((await import('deictic/vite')).CLIENT)};\n` : '';
    },

    resolveId(id) {
      if (id === DEV) return DEV_ID;
      if (id.startsWith(AREA)) return AREA_ID + id.slice(AREA.length);
      return null;
    },

    buildStart() {
      try {
        // In dev a broken entry is left out and said, so the rest of the catalog is still served.
        generated = building ? buildGenerated(config) : generate(config, { partial: true });
      } catch (e) {
        this.error(describe(e));
      }
      const broken = building ? undefined : brokenIn(generated);
      if (broken !== undefined) this.warn(broken);
      refs = { exact: new Set(), prefixes: new Set() };
      const named = prune === false ? () => true : keeper(refs, options.keep, config.formats);
      kept = this.environment?.config.consumer === 'server' ? named : browserKept(named, options.serverOnly);
      reads.clear();
      plan =
        building && options.split === true && generated !== undefined
          ? splitPlan(config, generated, options.keep, options.serverOnly)
          : { groups: new Map(), parts: new Map() };
      placeholders.length = 0;
      shipped.total = shipped.kept = 0;
    },

    // Another plugin may watch the catalog's files as its own, as Tailwind's scanner does every file it reads classes
    // from, and reload the page as one changes: a watched file is in no module, so nothing else would take it. Taken
    // first, they are prosebook's, which regenerates from them, and the generated modules update in place.
    hotUpdate: {
      order: 'pre',
      handler({ file, modules }) {
        const path = normalize(file);
        const ours =
          [config.catalog, config.locales].some((dir) => path.startsWith(`${normalize(dir)}/`)) ||
          path === normalize(config.lock) ||
          (config.guide !== false && path === normalize(config.guide));
        return ours ? modules.filter((m) => m.id !== null) : undefined;
      },
    },

    configureServer(server) {
      const dirs = [normalize(config.catalog), normalize(config.locales)];
      // The config is loaded by this plugin, not imported by Vite's, so Vite doesn't restart for it itself.
      const configFiles = options.config === undefined && restarts ? CONFIG_FILES.map((name) => normalize(join(configRoot, name))) : [];
      // Vite watches the formatters module, which the index imports, but the names in it are read with the config.
      const formatters = () => (config.formatters === undefined ? undefined : normalize(config.formatters.file));
      server.watcher.add([...dirs, ...configFiles]);
      const onChange = (file: string) => {
        const path = normalize(file);
        if (path === formatters()) {
          loadConfig(configRoot, options.config)
            .then((loaded) => {
              config = loaded;
              regenerate(path);
            })
            .catch((e: unknown) => failed(e));
          return;
        }
        if (configFiles.includes(path)) {
          const logger = server.config.logger;
          logger.info(`prosebook: ${relative(viteRoot, path).replaceAll('\\', '/')} changed, restarting the server`, { timestamp: true });
          // Vite says itself why a restart failed, and keeps the server it had.
          server.restart().catch((e: unknown) => logger.error(describe(e), { timestamp: true }));
          return;
        }
        if (!path.endsWith('.yaml') || !dirs.some((d) => path.startsWith(`${d}/`))) return;
        regenerate(path);
      };
      const failed = (e: unknown) => {
        server.config.logger.error(describe(e), { timestamp: true });
        server.ws.send({ type: 'error', err: { message: describe(e), stack: '', plugin: 'prosebook' } });
      };
      const regenerate = (path: string) => {
        try {
          generated = generate(config, { partial: true });
          // An area's module names the locales, which an edit may have added to.
          for (const [id, mod] of server.moduleGraph.idToModuleMap) if (id.startsWith(AREA_ID)) server.moduleGraph.invalidateModule(mod);
          const broken = brokenIn(generated);
          if (broken !== undefined) throw new Error(broken);
          server.config.logger.info(`prosebook: regenerated from ${relative(config.root, path).replaceAll('\\', '/')}`, {
            timestamp: true,
          });
        } catch (e) {
          failed(e);
        }
      };
      server.watcher.on('change', onChange);
      server.watcher.on('add', onChange);
      server.watcher.on('unlink', onChange);
    },

    load(id, loadOptions) {
      if (id === DEV_ID) return client + HOT_SET + recordReads(readsPath);
      if (id.startsWith(AREA_ID) && generated !== undefined) {
        // A part, or `cart/de`, a lazy locale's part of the group the area `cart` leads.
        const [part = '', locale] = id.slice(AREA_ID.length).split('/');
        if (locale !== undefined) return `export default ${placeholder(locale, membersOf(plan.groups, part))};\n`;
        const inline = (l: string, own: Entry[]) => placeholder(l, undefined, new Set(own.map(([key]) => key)));
        return areaModule(config, generated, part, inline, undefined, plan.groups, plan.parts);
      }
      if (splitting(loadOptions?.ssr) && isIndex(id)) return splitIndex(config, generated!, options.keep);
      if (building && generated !== undefined && isIndex(id)) {
        const index = buildIndex(config, generated);
        if (options.split !== true) return index;
        const path = areaFilesPath(viteRoot);
        if (existsSync(path)) return withAreaFiles(index, readFileSync(path, 'utf8').trim());
        this.warn('no split client build to link area files from: build the client before the server, or `preload` is handed nothing');
        return index;
      }
      if (!building || generated === undefined) return null;
      const locale = localeOf(id);
      if (locale === undefined) return null;
      // Unpruned, a locale ships whole, but for the browser less the keys only a server reads.
      if (prune === false && (loadOptions?.ssr === true || (options.serverOnly ?? []).length === 0))
        return generatedModule(config, generated, locale);
      return `export default ${placeholder(locale)};\n`;
    },

    // Before other plugins, so a read is found in the source as written: `<Text id>` still JSX, and
    // the line it is reported at, and its `prosebook-ignore`, where the author wrote them.
    transform: {
      order: 'pre',
      handler(code, id, transformOptions) {
        const ssr = transformOptions?.ssr;
        if (!building) {
          const locale = localeOf(id);
          if (locale !== undefined) return { code: code + hotLocale(locale), map: null };
          if (isIndex(id)) {
            // A server render has no page to inspect, and its copies are made per request.
            const dev = ssr === true ? '' : `import ${JSON.stringify(DEV)};\n`;
            return { code: dev + code + HOT_INDEX, map: null };
          }
          // The index's `Messages` type names every key, and is read here before its types are stripped.
        } else if (localeOf(id) !== undefined || isIndex(id)) {
          return null;
        }
        if (id.includes('/node_modules/') || id.startsWith('\0')) return null;
        const path = id.split('?', 1)[0]!;
        // A component file is read whole, as written; the parts its compiler splits off (`?vue&type=script`) are not again.
        const part = SFC.test(path) && path !== id;
        const own = normalize(path).startsWith(`${ownDir}/`);
        if (building && prune !== false) {
          keyRefs(code, refs);
          if (prune === 'strict' && SCRIPT.test(path) && !part && !own) reads.set(id, unseenReads(path, code));
        }
        // An Astro component runs on the server alone; its `<script>` is a module the browser loads by itself.
        const astro = path.endsWith('.astro');
        const script = astro ? part && /[?&]type=script\b/.test(id) : SCRIPT.test(path) && !part;
        if (!splitting(ssr) || !script || own) return null;
        const parts = partsNamed(code, lazyAreas(generated!, options.keep, options.serverOnly), plan.parts);
        return parts.length === 0 ? null : { code: importingAreas(code, path, parts), map: null };
      },
    },

    buildEnd(error) {
      if (error !== undefined || prune !== 'strict') return;
      const live = new Set(this.getModuleIds());
      const unseen = unseenOf([...reads].filter(([id]) => live.has(id)).map(([, r]) => r));
      if (unseen.length > 0) this.error(unseenMessage(unseen, viteRoot));
    },

    renderChunk(code) {
      if (!code.includes('__PROSEBOOK_LOCALE_') || generated === undefined) return null;
      const entries = generated.entries;
      const replaced = code.replace(PLACEHOLDER, (_match, index: string) => {
        const { locale, areas, keys } = placeholders[Number(index)]!;
        const all = entries.get(locale) ?? [];
        const list = keys !== undefined ? all.filter(([key]) => keys.has(key)) : areas === undefined ? all : inAreas(all, areas);
        const compiled = compileLocale(list, kept);
        shipped.total += list.length;
        shipped.kept += compiled.rows.length;
        return localeExpression(compiled);
      });
      return { code: replaced, map: null };
    },

    generateBundle(_output, bundle) {
      if (building && options.split === true && this.environment.config.consumer === 'client') {
        // Each lazy locale's part of a group, for the areas in it that locale translates.
        const parts: [string, string, string][] = [];
        for (const chunk of Object.values(bundle)) {
          if (chunk.type !== 'chunk' || chunk.facadeModuleId?.startsWith(AREA_ID) !== true) continue;
          const [lead = '', locale] = chunk.facadeModuleId.slice(AREA_ID.length).split('/');
          if (locale !== undefined) parts.push([lead, locale, base + chunk.fileName]);
        }
        const files = areaFilesOf(generated!, plan.groups, parts);
        writeFiles(new Map([[areaFilesPath(viteRoot), `${JSON.stringify(files, null, 2)}\n`]]));
      }
      if (shipped.total === 0) return;
      const locales = new Set(placeholders.map((p) => p.locale)).size;
      const pruned = prune === false ? '' : `; pruned ${shipped.total - shipped.kept} no code names`;
      this.info(`shipped ${shipped.kept} of ${shipped.total} messages across ${locales} locale(s)${pruned}`);
    },
  };
}

export default prosebook;
