/**
 * The loader `prosebook/next` sets on the generated modules for Turbopack, and `prosebook/webpack` for
 * webpack and Rspack. In a build it hands over a locale module the integration has already pruned,
 * since that reads the source once for every locale. In dev, in the browser, it puts what the
 * integration hands it before the index (the hot hooks, and under Next the inspector), and makes each
 * locale module update the copies holding it whenever it runs again. With `split`, under Next and
 * webpack, it also runs over the app's own source in the browser, and appends to each file an import of every part
 * of an area holding keys it names, from the folder of area files the integration writes (`writeAreas`).
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

import { areaFile, importingAreas, notifyingLocale, PARTS_FILE, partsNamed, relativeImport, type Parts } from './tools/bundle.ts';

export type LoaderOptions =
  | { code: string }
  | { prepend: string; append?: string }
  | { locale: string; append?: string }
  | { areas: string[]; dir: string }
  | { plugin: string; path?: string };

type Context = { getOptions(): LoaderOptions; resourcePath?: string; rootContext?: string };

/**
 * Each webpack plugin's options for each module, by its path, filled before each compile. Rspack hands
 * a loader the options its rule held when the config was read, so a rule names its plugin, and the
 * loader finds the rest here. On `globalThis`, as a bundler may load this file apart from the plugin.
 */
export const pluginModules: Map<string, Map<string, LoaderOptions>> = ((globalThis as { [k: symbol]: unknown })[
  Symbol.for('prosebook.loader')
] ??= new Map()) as never;

/**
 * Where a webpack plugin's registry holds the options of the rule over the app's source, which are the same
 * for every file: what a rule names as its `path`, in place of the module's own.
 */
export const SOURCES = '#sources';

/** The path webpack's rules and this registry compare: forward slashes, as on any OS. */
export const modulePath = (path: string) => path.replaceAll('\\', '/');

export default function loader(this: Context, source: string): string {
  const { resourcePath = '', rootContext = process.cwd() } = this;
  const given = this.getOptions();
  const options = 'plugin' in given ? pluginModules.get(given.plugin)?.get(given.path ?? modulePath(resourcePath)) : given;
  if (options === undefined || 'plugin' in options) return source;
  if ('code' in options) return options.code;
  if ('prepend' in options) return options.prepend + source + (options.append ?? '');
  if ('locale' in options) return notifyingLocale(source, options.locale) + (options.append ?? '');
  const parts = partsNamed(source, new Set(options.areas), partsIn(options.dir));
  if (parts.length === 0) return source;
  const file = isAbsolute(resourcePath) ? resourcePath : resolve(rootContext, resourcePath);
  return importingAreas(source, file, parts, (part) => relativeImport(dirname(file), join(options.dir, areaFile(part))));
}

// Each folder's parts, read again once `writeAreas` writes the file anew, as it does before each compile.
const readParts = new Map<string, { at: number; parts: Parts }>();

/** The parts `writeAreas` wrote beside the area files in `dir`: none in dev, or before any are written. */
function partsIn(dir: string): Parts {
  const path = join(dir, PARTS_FILE);
  if (!existsSync(path)) return new Map();
  const at = statSync(path).mtimeMs;
  const known = readParts.get(path);
  if (known?.at === at) return known.parts;
  const parts: Parts = new Map(Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, string>));
  readParts.set(path, { at, parts });
  return parts;
}
