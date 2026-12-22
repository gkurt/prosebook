/**
 * What kind of value an expression in JSX holds, so `extract` can write `{n, number}` for a number and
 * `{d, date, medium}` for a date instead of a bare `{x}`, which is text and prints a number unformatted.
 *
 * The project's own TypeScript answers where it can: 7 or later through its `async` API (`unstable/async` in 7.0),
 * 5 and 6 through the compiler API they share, a program per project. The syntax of the expression answers where it can't: a
 * JavaScript project, a file outside any tsconfig, or no TypeScript installed. Not 7's `sync` API: on Linux
 * and macOS it reads the compiler's pipes through a Node internal (`stdout._handle.fd`) that Bun doesn't have, so
 * under Bun it throws.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import type * as TsClassic from 'typescript-5';
import type * as TsAsync from 'typescript/unstable/async';
import type { Checker, Type } from 'typescript/unstable/async';

import { exported, packageDir } from './setup.ts';

// oxlint-disable-next-line typescript/no-explicit-any -- a loose ESTree node: the walk reads whichever fields each node type has
type Node = { type: string; start: number; end: number; [field: string]: any };

type TsNode = { pos: number; end: number; forEachChild(visit: (child: TsNode) => unknown): unknown };

/**
 * `node` is markup or an object, which a message can't hold as text; `mixed` strings and numbers both, which React
 * shows as written, and a message as text once made a string.
 */
export type ValueKind = 'string' | 'number' | 'date' | 'mixed' | 'node' | 'unknown';

export interface Span {
  start: number;
  end: number;
}

/** What an expression holds, and whether it may be null or undefined too. */
export interface ValueInfo {
  kind: ValueKind;
  nullable: boolean;
}

export interface TypeOracle {
  /** Where the answers come from, for the report. */
  readonly source: string;
  /** The kind of each span's expression in `file`, or nothing where the oracle can't say. */
  kinds(file: string, spans: readonly Span[]): Promise<(ValueInfo | undefined)[]>;
  /**
   * What each component, by the span of its name in `file`, takes as `children`: `string` where it
   * takes only text, which a `<Text>` can't be.
   */
  children(file: string, spans: readonly Span[]): Promise<(ValueKind | undefined)[]>;
  /** Whether a project holds the file: where none does, the oracle says nothing of it. */
  holds(file: string): Promise<boolean>;
  close(): Promise<void>;
}

/**
 * The projects that may hold a file: the nearest `tsconfig.json` at or above its folder, or where that one is a
 * solution, as `npm create vite` writes it (`files: []` and `references`), the projects it references.
 */
function tsconfigsFor(file: string): string[] {
  for (let dir = dirname(resolve(file)); ; dir = dirname(dir)) {
    const candidate = join(dir, 'tsconfig.json');
    if (existsSync(candidate)) return projectsOf(candidate, new Set());
    if (dirname(dir) === dir) return [];
  }
}

function projectsOf(config: string, seen: Set<string>): string[] {
  if (seen.has(config)) return [];
  seen.add(config);
  const read = readJsonc(config);
  const references = Array.isArray(read?.references) ? (read.references as { path?: unknown }[]) : [];
  const solution = Array.isArray(read?.files) && read.files.length === 0 && read.include === undefined;
  if (!solution || references.length === 0) return [config];
  return references.flatMap(({ path }) => {
    if (typeof path !== 'string') return [];
    const target = resolve(dirname(config), path);
    const file = path.endsWith('.json') ? target : join(target, 'tsconfig.json');
    return existsSync(file) ? projectsOf(file, seen) : [];
  });
}

/** A tsconfig, which may hold comments and trailing commas: nothing where it still isn't JSON. */
export function readJsonc(path: string): Record<string, unknown> | undefined {
  const text = readFileSync(path, 'utf8')
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string?: string) => string ?? '')
    .replace(/,(\s*[}\]])/g, '$1');
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

// TypeFlags, as the TypeScript 7 API numbers them.
const ANY_OR_UNKNOWN = 3;
const NUMBER_LIKE = 67648 | 4224;
const STRING_LIKE = 12583968;
const UNION = 134217728;
const OBJECT = 1048576;

/** The TypeScript the project has, else the one prosebook resolves, with its version. */
function installedTypescript(root: string): { dir: string; version: string; exports: unknown } | undefined {
  let dir = packageDir(root, 'typescript');
  if (dir === undefined) {
    try {
      dir = dirname(createRequire(import.meta.url).resolve('typescript/package.json'));
    } catch {
      return undefined;
    }
  }
  const manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version?: string; exports?: unknown };
  return typeof manifest.version === 'string' ? { dir, version: manifest.version, exports: manifest.exports } : undefined;
}

/**
 * An oracle over the projects the files belong to, or nothing where no TypeScript is installed or none of the files has
 * a tsconfig. TypeScript 7's one compiler process serves every project and is closed by `close`.
 */
export async function typescriptOracle(root: string, files: readonly string[]): Promise<TypeOracle | undefined> {
  const configs = [...new Set(files.flatMap(tsconfigsFor))];
  if (configs.length === 0) return undefined;
  const installed = installedTypescript(root);
  if (installed === undefined) return undefined;
  const source = `TypeScript ${installed.version}`;
  if (Number.parseInt(installed.version, 10) < 7) return classicOracle(installed.dir, source);
  // 7.1 took the API out of `unstable/`.
  const entry = exported(installed.exports, './async') ?? exported(installed.exports, './unstable/async');
  if (entry === undefined) return undefined;
  let ts: typeof TsAsync;
  try {
    ts = (await import(pathToFileURL(join(installed.dir, entry)).href)) as typeof TsAsync;
  } catch {
    return undefined;
  }
  let api: InstanceType<typeof ts.API>;
  let snapshot: Awaited<ReturnType<InstanceType<typeof ts.API>['updateSnapshot']>>;
  try {
    api = new ts.API({ cwd: root });
    // `updateSnapshot` in 7.0, whose types these are; private since 7.1, which has `createSnapshot`.
    const opener = api as typeof api & { createSnapshot?: typeof api.updateSnapshot };
    snapshot = await (opener.createSnapshot === undefined
      ? api.updateSnapshot({ openProjects: configs })
      : opener.createSnapshot({ openProjects: configs }));
  } catch {
    return undefined;
  }

  const classify = async (checker: Checker, type: Type | undefined): Promise<ValueKind | undefined> => {
    if (type === undefined) return undefined;
    const t = (await checker.getNonNullableType(type)) ?? type;
    if ((t.flags & ANY_OR_UNKNOWN) !== 0) return 'unknown';
    if ((t.flags & UNION) !== 0) {
      const members = (await (t as Type & { getTypes(): Promise<readonly Type[] | undefined> }).getTypes()) ?? [];
      const kinds = new Set(await Promise.all(members.map((m) => classify(checker, m))));
      return kindOfUnion(kinds);
    }
    if ((t.flags & NUMBER_LIKE) !== 0) return 'number';
    if ((t.flags & STRING_LIKE) !== 0) return 'string';
    if ((await checker.typeToString(t)) === 'Date') return 'date';
    if ((t.flags & OBJECT) !== 0) return 'node';
    return 'unknown';
  };

  const nullable = async (type: Type): Promise<boolean> => {
    if ((type.flags & ts.TypeFlags.Nullable) !== 0) return true;
    if ((type.flags & UNION) === 0) return false;
    const members = (await (type as Type & { getTypes(): Promise<readonly Type[] | undefined> }).getTypes()) ?? [];
    return members.some((m) => (m.flags & ts.TypeFlags.Nullable) !== 0);
  };

  /** Each span's node in `file`, with the checker of its project; nothing where the file is in none. */
  const located = async (file: string, spans: readonly Span[]) => {
    const project = await snapshot.getDefaultProjectForFile(resolve(file));
    const sourceFile = await project?.program.getSourceFile(resolve(file));
    if (project === undefined || sourceFile === undefined) return undefined;
    // The smallest node covering each span is the expression itself.
    const nodes = spans.map(({ start, end }) => {
      let node: TsNode = sourceFile;
      for (;;) {
        let next: TsNode | undefined;
        node.forEachChild((child) => {
          if (next === undefined && child.pos <= start && child.end >= end) next = child;
        });
        if (next === undefined) return node;
        node = next;
      }
    });
    return { checker: project.checker, types: await project.checker.getTypeAtLocation(nodes as never[]) };
  };

  return {
    source,
    async kinds(file, spans) {
      const found = await located(file, spans);
      if (found === undefined) return spans.map(() => undefined);
      return Promise.all(
        found.types.map(async (type) => {
          const kind = await classify(found.checker, type);
          return kind === undefined || type === undefined ? undefined : { kind, nullable: await nullable(type) };
        }),
      );
    },
    async children(file, spans) {
      const found = await located(file, spans);
      if (found === undefined) return spans.map(() => undefined);
      const { checker } = found;
      return Promise.all(
        found.types.map(async (type) => {
          if (type === undefined) return undefined;
          const [signature] = await checker.getSignaturesOfType(type, ts.SignatureKind.Call);
          const props = signature === undefined ? undefined : await checker.getParameterType(signature, 0);
          const children = props === undefined ? undefined : await checker.getPropertyOfType(props, 'children');
          return children === undefined ? undefined : classify(checker, await checker.getTypeOfSymbol(children));
        }),
      );
    },
    async holds(file) {
      const project = await snapshot.getDefaultProjectForFile(resolve(file));
      return (await project?.program.getSourceFile(resolve(file))) !== undefined;
    },
    close() {
      return api.close();
    },
  };
}

/**
 * TypeScript 5 and 6, through the compiler API: a program per project a file asks of, built once, each file read from
 * the first of its projects that holds it. Synchronous, so the oracle's promises are only its interface's.
 */
function classicOracle(dir: string, source: string): TypeOracle | undefined {
  let ts: typeof TsClassic;
  try {
    ts = createRequire(join(dir, 'package.json'))(dir) as typeof TsClassic;
  } catch {
    return undefined;
  }
  const programs = new Map<string, TsClassic.Program | undefined>();
  const programOf = (config: string) => {
    if (!programs.has(config)) {
      const host = { ...ts.sys, onUnRecoverableConfigFileDiagnostic: () => {} };
      const parsed = ts.getParsedCommandLineOfConfigFile(config, {}, host);
      programs.set(
        config,
        parsed && ts.createProgram({ rootNames: parsed.fileNames, options: parsed.options, projectReferences: parsed.projectReferences }),
      );
    }
    return programs.get(config);
  };
  const held = (file: string) => {
    const path = resolve(file).replaceAll('\\', '/');
    for (const config of tsconfigsFor(file)) {
      const program = programOf(config);
      const sourceFile = program?.getSourceFile(path);
      if (program !== undefined && sourceFile !== undefined) return { checker: program.getTypeChecker(), sourceFile };
    }
    return undefined;
  };

  const classify = (checker: TsClassic.TypeChecker, type: TsClassic.Type): ValueKind => {
    const t = checker.getNonNullableType(type);
    if ((t.flags & (ts.TypeFlags.Any | ts.TypeFlags.Unknown)) !== 0) return 'unknown';
    if (t.isUnion()) {
      const kinds = new Set(t.types.map((m) => classify(checker, m)));
      return kindOfUnion(kinds);
    }
    if ((t.flags & ts.TypeFlags.NumberLike) !== 0) return 'number';
    if ((t.flags & ts.TypeFlags.StringLike) !== 0) return 'string';
    if (checker.typeToString(t) === 'Date') return 'date';
    if ((t.flags & ts.TypeFlags.Object) !== 0) return 'node';
    return 'unknown';
  };
  const NULLABLE = ts.TypeFlags.Null | ts.TypeFlags.Undefined;
  const nullable = (type: TsClassic.Type) =>
    (type.flags & NULLABLE) !== 0 || (type.isUnion() && type.types.some((m) => (m.flags & NULLABLE) !== 0));

  /** Each span's node, the smallest covering it, which is the expression itself. */
  const located = (file: string, spans: readonly Span[]) => {
    const found = held(file);
    if (found === undefined) return undefined;
    const nodes = spans.map(({ start, end }) => {
      let node: TsClassic.Node = found.sourceFile;
      for (;;) {
        const next: TsClassic.Node | undefined = ts.forEachChild(node, (child) =>
          child.pos <= start && child.end >= end ? child : undefined,
        );
        if (next === undefined) return node;
        node = next;
      }
    });
    return { checker: found.checker, nodes };
  };

  return {
    source,
    async kinds(file, spans) {
      const found = located(file, spans);
      if (found === undefined) return spans.map(() => undefined);
      return found.nodes.map((node) => {
        const type = found.checker.getTypeAtLocation(node);
        return { kind: classify(found.checker, type), nullable: nullable(type) };
      });
    },
    async children(file, spans) {
      const found = located(file, spans);
      if (found === undefined) return spans.map(() => undefined);
      const { checker } = found;
      return found.nodes.map((node) => {
        const [signature] = checker.getSignaturesOfType(checker.getTypeAtLocation(node), ts.SignatureKind.Call);
        const param = signature?.parameters[0];
        if (param === undefined) return undefined;
        const children = checker.getPropertyOfType(checker.getTypeOfSymbolAtLocation(param, node), 'children');
        return children === undefined ? undefined : classify(checker, checker.getTypeOfSymbolAtLocation(children, node));
      });
    },
    async holds(file) {
      return held(file) !== undefined;
    },
    async close() {},
  };
}

/** What a union holds, by its members' kinds: one kind, or strings and numbers, `mixed`. */
function kindOfUnion(kinds: Set<ValueKind | undefined>): ValueKind {
  if (kinds.size === 1) return [...kinds][0] ?? 'unknown';
  if (kinds.has('node')) return 'node';
  return [...kinds].every((k) => k === 'string' || k === 'number' || k === 'mixed') ? 'mixed' : 'unknown';
}

/** The kind an expression's syntax gives away, where it does: `items.length`, `a * b`, `new Date()`. */
export function syntaxKind(expr: Node): ValueKind | undefined {
  switch (expr.type) {
    case 'Literal':
      return typeof expr.value === 'number' ? 'number' : typeof expr.value === 'string' ? 'string' : undefined;
    case 'TemplateLiteral':
      return 'string';
    case 'MemberExpression':
      return !expr.computed && ['length', 'size', 'count'].includes(expr.property?.name as string) ? 'number' : undefined;
    case 'BinaryExpression':
      return ['-', '*', '/', '%', '**'].includes(expr.operator as string) ? 'number' : undefined;
    case 'NewExpression':
      return expr.callee?.type === 'Identifier' && expr.callee.name === 'Date' ? 'date' : undefined;
    case 'CallExpression':
      return expr.callee?.type === 'MemberExpression' && expr.callee.object?.name === 'Math' ? 'number' : undefined;
    default:
      return undefined;
  }
}
