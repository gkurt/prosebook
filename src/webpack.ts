/**
 * `prosebook/webpack`: the catalog in a webpack or Rspack build.
 *
 * Generates before each build, and when watching, again whenever a catalog or translation file
 * changes, so the dev server picks up the new modules and a broken entry shows in the terminal. In
 * production mode the build ships only the messages the code names: a loader (`loader.ts`) hands each
 * locale module over pruned and the index without the pseudo-locale. webpack loads a module before it
 * has seen the code reading it, so the keys come from the source under `scan.dirs`, read once, as
 * under Next. In other modes each locale module accepts its own hot update and hands its messages to
 * the copies holding it, which re-render in the locale and state they were in.
 *
 * With `split`, a build for the browser gets the catalog split by area, as under Next: webpack has no
 * virtual modules, so the areas are files under `node_modules/.prosebook` (`writeAreas`), and a rule
 * over the app's source under `scan.dirs` appends the imports of the areas each file names. A build
 * for Node reads whole locales.
 *
 * Where deictic is installed, a build in development mode for the browser applies deictic's own webpack plugin
 * with the copy inspector, which merges into an app's own deictic, and the index starts the record of
 * reads. Both are required, not imported: `apply` is synchronous, and deictic's plugin sets up the dev
 * server's middleware there, before the dev server starts.
 *
 * The rules are added as the plugin is applied, before the config is read, so they name the plugin and
 * the loader finds each module's options in a registry the plugin fills (`pluginModules`): Rspack
 * fixes a rule's options when it reads the config.
 */
import { createRequire } from 'node:module';
import { join, relative, resolve } from 'node:path';

import type { prosebook } from './deictic/index.ts';
import { NO_DEICTIC, pluginOptions, recordReads, type Inspect } from './deictic/register.ts';
import { modulePath, pluginModules, SOURCES, type LoaderOptions } from './loader.ts';
import {
  beside,
  browserKept,
  brokenIn,
  buildIndex,
  fileSpecifiers,
  HOT_SET,
  keeper,
  lazyAreas,
  type Prune,
  prunedModule,
  relativeImport,
  scanSources,
  splitIndex,
  unseenMessage,
  watchCatalog,
  buildGenerated,
  generatedModule,
} from './tools/bundle.ts';
import { CatalogError } from './tools/catalog.ts';
import { areasDir, writeAreas } from './tools/chunks.ts';
import { loadConfig, type ProsebookConfig, type ResolvedConfig } from './tools/config.ts';
import { generate, type Generated } from './tools/generate.ts';

export interface ProsebookWebpackOptions {
  /** The config, inline. Without it, `prosebook.config.*` at `root` is read. */
  config?: ProsebookConfig;
  /** The folder the config's paths resolve from, and where its file is found: webpack's `context` when unset. */
  root?: string;
  /**
   * In production mode, ship only the messages the code names. `strict`, the default, also fails the
   * build on a read whose key it can't see, such as `t(item.key)`. `loose` prunes without that check;
   * `false` ships every message.
   */
  prune?: Prune;
  /**
   * Keys a build always keeps, exactly or as `prefix.*`: for keys built at runtime from data. With
   * `split`, their areas load with the catalog.
   */
  keep?: string[];
  /**
   * Keys only a server reads, exactly or as `prefix.*`, as the Vite plugin's `serverOnly`: a build for
   * the browser ships none of them, whatever code names them. A build for Node keeps those its code names.
   */
  serverOnly?: string[];
  /**
   * Split each locale by key in a build for the browser, as the Vite plugin's `split` does, so a
   * chunk brings only the messages it reads. A build for Node reads whole locales.
   */
  split?: boolean;
  /**
   * In development mode, the copy inspector: deictic's shortcut on a string edits its entry, where deictic
   * is installed. On by default; `{ shortcut }` is deictic's shortcut that opens the Copy tab directly.
   */
  inspect?: Inspect;
}

/** What the plugin reads of a webpack or Rspack compiler. */
interface Compiler {
  context: string;
  options: {
    mode?: string;
    target?: string | string[] | false;
    module: { rules: unknown[] };
    resolve: { extensionAlias?: { [ext: string]: string | string[] } };
  };
  hooks: {
    beforeRun: { tapPromise(name: string, run: (compiler: Compiler) => Promise<void>): void };
    watchRun: { tapPromise(name: string, run: (compiler: Compiler) => Promise<void>): void };
    watchClose: { tap(name: string, run: () => void): void };
  };
}

/** What the plugin needs of deictic's webpack plugin. */
type DeicticWebpack = { DeicticPlugin: new (options: object) => { apply(compiler: Compiler): void } };

const NAME = 'prosebook';
const loaderPath = beside(import.meta.url, 'loader');
const readsPath = beside(import.meta.url, 'deictic/reads');
const required = createRequire(import.meta.url);
let plugins = 0;

/**
 * Appended to the index in dev: it accepts its own update, as only its comments change with an edit,
 * unless the locales did, which the page reloads for.
 */
const HOT_INDEX = `
if (import.meta.webpackHot) {
  const hot = import.meta.webpackHot;
  if (hot.data !== undefined && hot.data.locales !== catalog.locales.join()) hot.invalidate();
  else hot.accept();
  hot.dispose((data) => {
    data.locales = catalog.locales.join();
  });
}
`;

/** Appended to a locale module in dev, which hands its messages to the copies each time it runs. */
const HOT_LOCALE = '\nimport.meta.webpackHot?.accept();\n';

const describe = (e: unknown) => (e instanceof CatalogError ? e.message : e instanceof Error ? (e.stack ?? e.message) : String(e));

/** `plugins: [new ProsebookPlugin()]`, in `webpack.config.js` or `rspack.config.js`. */
export class ProsebookPlugin {
  readonly #options: ProsebookWebpackOptions;
  readonly #id = `webpack-${plugins++}`;

  constructor(options: ProsebookWebpackOptions = {}) {
    this.#options = options;
  }

  apply(compiler: Compiler): void {
    const options = this.#options;
    const modules = new Map<string, LoaderOptions>();
    pluginModules.set(this.#id, modules);
    compiler.options.module.rules.unshift({
      enforce: 'pre',
      test: (path: string) => modules.has(modulePath(path)),
      use: [{ loader: loaderPath, options: { plugin: this.#id } }],
    });

    // webpack builds for production where no mode is set.
    const production = () => (compiler.options.mode ?? 'production') === 'production';
    const server = [compiler.options.target].flat().some((t) => typeof t === 'string' && /node|electron-main/.test(t));
    const split = options.split === true && !server;
    // Set once the config is read: the app's own files, which may name an area.
    let isSource: (path: string) => boolean = () => false;
    if (split) {
      compiler.options.module.rules.unshift({
        enforce: 'pre',
        test: (path: string) => isSource(modulePath(path)),
        use: [{ loader: loaderPath, options: { plugin: this.#id, path: SOURCES } }],
      });
    }
    // deictic's plugin applies in development mode alone.
    const reads = compiler.options.mode === 'development' && !server && inspector(compiler, options);

    let stop: (() => void) | undefined;
    const prepare = async (watching: boolean) => {
      const config = await loadConfig(resolve(options.root ?? compiler.context), options.config);
      if (config.language === 'ts' && config.importExtension === '.js' && compiler.options.resolve.extensionAlias?.['.js'] === undefined) {
        throw new Error(
          "prosebook: webpack doesn't resolve `./en.js` to `en.ts`: set `importExtension: ''` in the prosebook config, or `resolve.extensionAlias: { '.js': ['.ts', '.js'] }`",
        );
      }
      if (split) isSource = sourceTest(config);
      if (production()) return fill(modules, buildModules(config, buildGenerated(config), options, split, server));
      const prepend = HOT_SET + (reads ? recordReads(relativeImport(config.out, readsPath)) : '');
      const dev = (next: ResolvedConfig, generated: Generated) => devModules(next, generated, prepend, split, options.keep);
      const generated = generate(config, { partial: true });
      const broken = brokenIn(generated);
      if (broken !== undefined) console.error(broken);
      fill(modules, dev(config, generated));
      if (watching) stop ??= watch(config, options, modules, dev);
    };

    compiler.hooks.beforeRun.tapPromise(NAME, () => prepare(false));
    // Once: the catalog's own watcher regenerates after that, and webpack sees the modules change.
    let ready: Promise<void> | undefined;
    compiler.hooks.watchRun.tapPromise(NAME, () => (ready ??= prepare(true)));
    compiler.hooks.watchClose.tap(NAME, () => {
      stop?.();
      stop = undefined;
      ready = undefined;
    });
  }
}

/**
 * deictic's webpack plugin applied with the copy inspector, where deictic is installed and `inspect` isn't
 * off; whether it was. Says how to have it where `inspect` is unset and deictic missing.
 */
function inspector(compiler: Compiler, options: ProsebookWebpackOptions): boolean {
  if (options.inspect === false) return false;
  let deictic: DeicticWebpack;
  try {
    deictic = required('deictic/webpack') as DeicticWebpack;
  } catch {
    if (options.inspect === undefined) console.info(NO_DEICTIC);
    return false;
  }
  const { prosebook: plugin } = required(beside(import.meta.url, 'deictic/index')) as { prosebook: typeof prosebook };
  // Absolute: the plugin reads a relative root from deictic's, the compiler's context, not from where `root` resolves.
  const root = resolve(options.root ?? compiler.context);
  const copy = plugin(pluginOptions(options.inspect, { root, config: options.config }));
  new deictic.DeicticPlugin({ defaults: true, plugins: [copy] }).apply(compiler);
  return true;
}

/** The app's own script under `scan.dirs`, which may name an area's keys: not a dependency, nor a generated module. */
function sourceTest(config: ResolvedConfig): (path: string) => boolean {
  const dirs = config.scan.dirs.map((d) => `${modulePath(d).replace(/\/$/, '')}/`);
  const out = `${modulePath(config.out)}/`;
  return (path) =>
    /\.[cm]?[jt]sx?$/.test(path) && !path.includes('/node_modules/') && !path.startsWith(out) && dirs.some((d) => path.startsWith(d));
}

/** `modules` holding `next` alone. */
function fill(modules: Map<string, LoaderOptions>, next: Map<string, LoaderOptions>): void {
  modules.clear();
  for (const [path, options] of next) modules.set(path, options);
}

const generatedPath = (config: ResolvedConfig, name: string) =>
  modulePath(join(config.out, `${name}.${config.language === 'ts' ? 'ts' : 'js'}`));

/**
 * The index first creates the set every copy adds itself to, after `prepend`, and each locale updates the
 * copies holding it. Split, the index has no messages, and each area's file imports the generated locale
 * modules whole, so their own updates reach the copies.
 */
function devModules(config: ResolvedConfig, generated: Generated, prepend: string, split: boolean, keep?: string[]) {
  const index: LoaderOptions = split ? { code: prepend + splitOf(config, generated, keep) + HOT_INDEX } : { prepend, append: HOT_INDEX };
  const modules = new Map<string, LoaderOptions>([[generatedPath(config, 'index'), index]]);
  for (const locale of generated.entries.keys()) modules.set(generatedPath(config, locale), { locale, append: HOT_LOCALE });
  if (split) splitModules(config, generated, modules, { keep });
  return modules;
}

/**
 * Each locale pruned to the keys the source names, and the index without the pseudo-locale, which `generated`
 * no longer holds. Split, the index has no messages, and each area's file and lazy locale's part is pruned too.
 */
function buildModules(config: ResolvedConfig, generated: Generated, options: ProsebookWebpackOptions, split: boolean, server: boolean) {
  const prune = options.prune ?? 'strict';
  let named: (key: string) => boolean = () => true;
  if (prune !== false) {
    const { refs, unseen } = scanSources(config, prune === 'strict');
    if (unseen.length > 0) throw new Error(unseenMessage(unseen, config.root));
    named = keeper(refs, options.keep, config.formats);
  }
  const kept = server ? named : browserKept(named, options.serverOnly);
  // Unpruned, a locale ships whole, but to the browser less the keys only a server reads.
  const whole = prune === false && (server || (options.serverOnly ?? []).length === 0);
  const index = split ? splitOf(config, generated, options.keep) : buildIndex(config, generated);
  const modules = new Map<string, LoaderOptions>([[generatedPath(config, 'index'), { code: index }]]);
  for (const [locale, entries] of generated.entries) {
    const code = whole ? (generatedModule(config, generated, locale) ?? '') : prunedModule(entries, kept);
    modules.set(generatedPath(config, locale), { code });
  }
  if (split) splitModules(config, generated, modules, options, kept);
  return modules;
}

/** A split catalog's index, importing each area's file from where `writeAreas` writes it. */
const splitOf = (config: ResolvedConfig, generated: Generated, keep?: string[]) =>
  splitIndex(config, generated, keep, fileSpecifiers(config.out, areasDir(config)));

/** Writes the area files, and hands the rule over the app's source the areas it imports where it names one. */
function splitModules(
  config: ResolvedConfig,
  generated: Generated,
  modules: Map<string, LoaderOptions>,
  options: ProsebookWebpackOptions,
  kept?: (key: string) => boolean,
): void {
  writeAreas(config, generated, kept, options.keep, options.serverOnly);
  modules.set(SOURCES, { areas: [...lazyAreas(generated, options.keep, options.serverOnly)], dir: areasDir(config) });
}

/** Regenerates on each edit, with the config as it then reads, and names a locale the edit added. */
function watch(
  config: ResolvedConfig,
  options: ProsebookWebpackOptions,
  modules: Map<string, LoaderOptions>,
  dev: (config: ResolvedConfig, generated: Generated) => Map<string, LoaderOptions>,
): () => void {
  const fail = (e: unknown) => console.error(describe(e));
  return watchCatalog(
    config,
    options.config,
    (next) => {
      try {
        const generated = generate(next, { partial: true });
        fill(modules, dev(next, generated));
        const broken = brokenIn(generated);
        if (broken !== undefined) return console.error(broken);
        console.info(`prosebook: regenerated ${relative(next.root, next.out).replaceAll('\\', '/')}`);
      } catch (e) {
        fail(e);
      }
    },
    fail,
  );
}

export default ProsebookPlugin;
