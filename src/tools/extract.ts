/**
 * `prosebook extract`: moves hardcoded JSX text into the catalog and rewrites the code to read it.
 *
 * It works on runs, not fragments. The children of an element that together make one sentence, text,
 * simple expressions and inline elements holding only text, become one message: `Hi {user.name}, <a
 * href="/x">go</a>!` is `Hi {name}, <a>go</a>!`, so a translator can reorder the whole sentence. A run
 * becomes `<Text id=… />`, which needs no hook; a readable attribute becomes `t('…')`, with `useCopy()`
 * added to its component. Keys, kinds, surfaces and contexts are suggestions, marked for review.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative } from 'node:path';

import { parseSync } from 'oxc-parser';
import { stringify } from 'yaml';

import { CatalogError, KEY_PATTERN, loadCatalog, SCHEMA_LINE } from './catalog.ts';
import type { ResolvedConfig } from './config.ts';
import { parseMessage, TYPE, type MessageFormatElement } from './icu.ts';
import { singularOf } from './lint.ts';
import {
  endingPick,
  isInline,
  isNonProse,
  isSlot,
  jsxText,
  langOf,
  looksLikeCode,
  shownLiterals,
  sourceFiles,
  startsBlock,
} from './scan.ts';
import { writeMessage } from './syntax.ts';
import { syntaxKind, typescriptOracle, type Span, type ValueInfo, type ValueKind } from './types.ts';

// oxlint-disable-next-line typescript/no-explicit-any -- a loose ESTree node: the walk reads whichever fields each node type has
type Node = { type: string; start: number; end: number; [field: string]: any };

export interface Extraction {
  file: string;
  line: number;
  column: number;
  key: string;
  /** The ICU message. */
  message: string;
  /** Whether an entry with this key and message already exists, so none is added. */
  reused: boolean;
  where: string;
  /** The code that replaces the hardcoded text. */
  replacement: string;
}

export interface NewEntry {
  key: string;
  area: string;
  message: string;
  kind?: string;
  surface?: string;
  context: string;
  args: Record<string, string>;
}

interface Edit {
  start: number;
  end: number;
  text: string;
}

export interface FilePlan {
  path: string;
  file: string;
  code: string;
  edits: Edit[];
  extractions: Extraction[];
  warnings: string[];
}

export interface ExtractPlan {
  files: FilePlan[];
  entries: NewEntry[];
  /** About the plan as a whole: the same text made an entry in several areas. */
  warnings: string[];
  /** What said which placeholders are numbers and dates: `TypeScript`, or `syntax` alone. */
  types: string;
  /** The files TypeScript had no project for, from the root, whose placeholders the syntax alone typed. */
  untyped: string[];
}

const MODULE = 'prosebook/react';
const LETTER = /\p{L}/u;
/**
 * Whitespace as JSX collapses it: spaces, tabs and line breaks, not a no-break space (`&nbsp;`), which renders as
 * written, so it stays in the message.
 */
const trimJsx = (s: string) => s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');

/** Elements whose text has an obvious kind and surface. */
const ROLES: Record<string, [kind: string, surface: string]> = {
  button: ['action', 'action'],
  h1: ['name', 'heading'],
  h2: ['name', 'heading'],
  h3: ['name', 'heading'],
  h4: ['name', 'heading'],
  h5: ['name', 'heading'],
  h6: ['name', 'heading'],
  th: ['name', 'heading'],
  legend: ['name', 'heading'],
  caption: ['name', 'heading'],
  label: ['name', 'label'],
  option: ['name', 'choice'],
  title: ['name', 'title'],
};

/** Readable attributes: the kind and surface their value has, and the key suffix that says which it is. */
const ATTRIBUTE_ROLES: Record<string, [kind: string | undefined, surface: string, suffix: string]> = {
  placeholder: [undefined, 'placeholder', 'placeholder'],
  title: ['name', 'tooltip', 'tooltip'],
  'aria-label': ['name', 'aria', 'aria'],
  'aria-description': ['description', 'aria', 'aria-description'],
  'aria-placeholder': [undefined, 'aria', 'aria-placeholder'],
  alt: [undefined, 'aria', 'alt'],
  label: ['name', 'label', 'label'],
};

/** A component's `title` is its heading, which it shows, where an element's is a tooltip. */
const COMPONENT_TITLE: [kind: string, surface: string, suffix: string] = ['name', 'heading', 'title'];

/** Words past a name's budget, or a stop at the end: a sentence, which describes rather than names. */
const isSentence = (text: string) => /[.!?…]$/.test(text.trim()) || text.trim().split(/\s+/).length > 4;

/** Names whose capitals sit inside one word, which kebab case would split: `GitHub` is not `git-hub`. */
const ONE_WORD = ['GitHub', 'GitLab', 'JavaScript', 'TypeScript', 'OAuth', 'PagerDuty', 'YouTube', 'LinkedIn', 'WordPress', 'iOS', 'macOS'];

/**
 * The area a file's strings go in: its name in kebab case, or its folder's for an `index`. A name in
 * `nouns` (the config's `properNouns`) or one of a few such brands stays one word.
 */
export function areaOf(file: string, nouns: readonly string[] = []): string {
  const name = basename(file, extname(file));
  return kebabOf(['index', 'page', 'layout', 'route', 'main'].includes(name) ? basename(dirname(file)) : name, nouns);
}

function kebabOf(name: string, nouns: readonly string[]): string {
  for (const noun of [...ONE_WORD, ...nouns].filter((n) => /^[A-Za-z]+$/.test(n) && /.[A-Z]/.test(n)))
    name = name.replaceAll(noun, `-${noun.toLowerCase()}-`);
  const kebab = name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return kebab === '' ? 'app' : kebab;
}

/** A key segment from the words of a message: its first four, plain ASCII, lowercase, whole. */
export function slugOf(message: string): string {
  const words = wordsOf(message)
    // `couldn't` is one word, `couldnt`, not `couldn` and a stray `t`.
    .replace(/(?<=\p{L})['’](?=\p{L})/gu, '')
    .replace(/ı/g, 'i')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .slice(0, 4);
  return words.length === 0 ? 'text' : words.join('-');
}

/** A message's words, as its `other` arms read, without placeholders or tags: `{n, plural, …}` is its words, not `other`. */
function wordsOf(message: string): string {
  let ast: MessageFormatElement[];
  try {
    ast = parseMessage(message);
  } catch {
    // MF2, which keeps its structure out of the words a slug starts from.
    return message.replace(/<\/?[\w-]+>|\{[^{}]*\}/g, ' ');
  }
  const read = (elements: MessageFormatElement[]): string =>
    elements
      .map((el) => {
        if (el.type === TYPE.literal) return el.value;
        // An empty tag is a slot, `<br></br>`, between words.
        if (el.type === TYPE.tag) return el.children.length === 0 ? ' ' : read(el.children);
        if (el.type === TYPE.plural || el.type === TYPE.select) return read(el.options.other?.value ?? []);
        return ' ';
      })
      .join('');
  return read(ast);
}

/**
 * A count followed by a plural noun, `{n, number} files`, as the plural it needs: `{n, plural, one {#
 * file} other {# files}}`. English only, and a draft: the TODO above the entry asks for a look.
 */
export function draftPlurals(message: string): string {
  return message.replace(/\{(\w+), number\} (\p{L}+)(?![\p{L}'])/gu, (whole, name: string, word: string) => {
    const one = singularOf(word);
    return one === undefined ? whole : `{${name}, plural, one {# ${one}} other {# ${word}}}`;
  });
}

/** A message built as MF1, as the catalog writes messages: an MF2 catalog gets it in MF2. */
function inSyntax(config: ResolvedConfig, mf1: string): string {
  return config.messageFormat === 2 ? writeMessage(2, parseMessage(mf1), config.source) : mf1;
}

/** Text written literally inside an ICU message. */
function escapeIcu(text: string): string {
  return text.replace(/[{}<]/g, (c) => `'${c}'`);
}

const SIMPLE_EXPRESSIONS = new Set([
  'Identifier',
  'MemberExpression',
  'CallExpression',
  'TemplateLiteral',
  'Literal',
  'BinaryExpression',
  'TSNonNullExpression',
  'ChainExpression',
]);

/** A value that reads as a placeholder: no JSX and no functions inside it, which would be markup or logic. */
function simple(expr: Node): boolean {
  if (!SIMPLE_EXPRESSIONS.has(expr.type)) return false;
  let found = false;
  const walk = (node: Node) => {
    if (found) return;
    if (/^JSX|FunctionExpression$/.test(node.type)) found = true;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach((v) => isNode(v) && walk(v));
      else if (isNode(value)) walk(value);
    }
  };
  walk(expr);
  return !found;
}

/** Every name bound inside a node: declarations, parameters, catch clauses, imports. With `deep` false, only its own scope's. */
function bindingsIn(root: Node, deep = true): Set<string> {
  const names = new Set<string>();
  const pattern = (p: Node | null | undefined) => {
    if (!p) return;
    if (p.type === 'Identifier') names.add(p.name as string);
    else if (p.type === 'ObjectPattern')
      for (const prop of p.properties as Node[]) pattern(prop.type === 'RestElement' ? prop : prop.value);
    else if (p.type === 'ArrayPattern') for (const el of p.elements as (Node | null)[]) pattern(el);
    else if (p.type === 'AssignmentPattern') pattern(p.left);
    else if (p.type === 'RestElement') pattern(p.argument);
  };
  const walk = (node: Node, top: boolean) => {
    if (node.type === 'VariableDeclarator') pattern(node.id);
    if (node.type === 'ImportSpecifier' || node.type === 'ImportDefaultSpecifier' || node.type === 'ImportNamespaceSpecifier')
      pattern(node.local);
    if ((node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') && node.id) pattern(node.id);
    if (node.type === 'CatchClause') pattern(node.param);
    const isFunction = /Function(?:Declaration|Expression)$|^ArrowFunctionExpression$/.test(node.type);
    if (isFunction && (deep || top)) for (const param of node.params as Node[]) pattern(param);
    if (isFunction && !deep && !top) return;
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (isNode(child)) walk(child, false);
      } else if (isNode(value)) {
        walk(value, false);
      }
    }
  };
  walk(root, true);
  return names;
}

/**
 * `n.toLocaleString()` and `n.toFixed(2)`: a number made text in code, which the message can format
 * itself, as `{n, number}` and `{n, number, ::.00}`, so a plural can count it. The number, and its style.
 */
function formattedNumber(expr: Node): { value: Node; style: string } | undefined {
  if (expr.type !== 'CallExpression' || expr.callee?.type !== 'MemberExpression' || expr.callee.computed) return undefined;
  const method = expr.callee.property?.name as string | undefined;
  const value = expr.callee.object as Node;
  if (method === 'toLocaleString' && expr.arguments.length === 0) return { value, style: '' };
  const digits = expr.arguments[0] as Node | undefined;
  if (method !== 'toFixed' || digits?.type !== 'Literal' || typeof digits.value !== 'number') return undefined;
  return { value, style: digits.value === 0 ? ', integer' : `, ::.${'0'.repeat(digits.value)}` };
}

/**
 * `n === 1 ? 'file' : 'files'`: a plural written in code, which the message can hold as a plural. Its
 * count, and what it says for one and for the rest.
 */
function pluralTernary(expr: Node): { count: Node; one: string; other: string } | undefined {
  if (expr.type !== 'ConditionalExpression' || expr.test?.type !== 'BinaryExpression') return undefined;
  const { operator, left, right } = expr.test as Node;
  const isOne = (n: Node) => n.type === 'Literal' && n.value === 1;
  const count = isOne(right) ? left : isOne(left) ? right : undefined;
  if (count === undefined || !['===', '==', '!==', '!='].includes(operator as string)) return undefined;
  const yes = literalText(expr.consequent as Node);
  const no = literalText(expr.alternate as Node);
  if (yes === undefined || no === undefined) return undefined;
  return operator.startsWith('!') ? { count, one: no, other: yes } : { count, one: yes, other: no };
}

const CASE_CHANGES = new Set(['toLowerCase', 'toUpperCase', 'toLocaleLowerCase', 'toLocaleUpperCase']);

/**
 * Why a placeholder can't hold this value, where its text is words the catalog should hold: another
 * message, a word looked up in a map, a list joined in English, or words whose case code changes.
 */
function splicedText(expr: Node): string | undefined {
  let inner = expr;
  while (inner.type === 'TSNonNullExpression' || inner.type === 'ChainExpression') inner = inner.expression as Node;
  if (inner.type === 'CallExpression') {
    const callee = inner.callee as Node;
    const name =
      callee.type === 'Identifier'
        ? callee.name
        : callee.type === 'MemberExpression' && !callee.computed
          ? callee.property?.name
          : undefined;
    if (name === 't' || name === 'rich')
      return 'is a message read into another, which a translator sees in pieces: make the sentence one entry';
    if (name === 'join') return 'joins a list in code, which reads as English only: give it to copy.list(), or make the sentence a plural';
    if (CASE_CHANGES.has(name as string))
      return "changes the case of words in code, which other languages don't share: write them as the sentence needs";
  }
  if (
    inner.type === 'MemberExpression' &&
    inner.computed &&
    !(inner.property?.type === 'Literal' && typeof inner.property.value === 'number')
  )
    return 'looks words up in a map, which a translator never sees: make the sentence a select over the key, or an entry per case';
  return undefined;
}

/** The text of a string literal, or of a template with no placeholders. */
function literalText(expr: Node): string | undefined {
  if (expr.type === 'Literal' && typeof expr.value === 'string') return expr.value;
  if (expr.type === 'TemplateLiteral' && expr.expressions.length === 0) return expr.quasis[0].value.cooked as string;
  return undefined;
}

/**
 * A placeholder's name from what its expression holds: the variable in camel case (`PREVIEW_EVENTS` is
 * `previewEvents`), the property it reads, a count of what it measures (`files.length` is `filesCount`),
 * or what a call is given (`formatBytes(size)` is `size`) or gets (`user.getName()` is `name`).
 */
function nameOf(expr: Node): string {
  let inner = expr;
  while (inner.type === 'TSNonNullExpression' || inner.type === 'ChainExpression') inner = inner.expression as Node;
  if (inner.type === 'Identifier') return camel(inner.name as string);
  if (inner.type === 'MemberExpression' && !inner.computed && inner.property?.type === 'Identifier') {
    const property = inner.property.name as string;
    if (!['length', 'size', 'count'].includes(property)) return camel(property);
    const of = nameOf(inner.object as Node);
    return of === 'value' ? 'count' : `${of}Count`;
  }
  if (inner.type === 'CallExpression') {
    const args = inner.arguments as Node[];
    if (args.length === 1 && (args[0]!.type === 'Identifier' || args[0]!.type === 'MemberExpression')) return nameOf(args[0]!);
    const callee = inner.callee as Node;
    const name =
      callee.type === 'Identifier'
        ? callee.name
        : callee.type === 'MemberExpression' && !callee.computed
          ? callee.property?.name
          : undefined;
    // `when.toLocaleString()` holds `when`; `user.getName()` holds a name.
    if (callee.type === 'MemberExpression' && args.length === 0 && !/^get[A-Z]/.test(name as string)) return nameOf(callee.object as Node);
    const stripped = typeof name === 'string' ? name.replace(/^(?:get|format)(?=[A-Z])/, '') : '';
    return stripped === '' ? 'value' : camel(stripped);
  }
  return 'value';
}

/** `PREVIEW_EVENTS` and `Total` as an argument is named: `previewEvents`, `total`. */
function camel(name: string): string {
  const words = name.split('_').filter(Boolean);
  if (words.length > 1 || /^[A-Z0-9]+$/.test(name))
    return words.map((w, i) => (i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join('');
  return name.charAt(0).toLowerCase() + name.slice(1);
}

function elementName(el: Node): string | undefined {
  const name = el.openingElement?.name as Node | undefined;
  return name?.type === 'JSXIdentifier' ? (name.name as string) : undefined;
}

function isNode(value: unknown): value is Node {
  return typeof value === 'object' && value !== null && typeof (value as Node).type === 'string';
}

/** An entry extract can reuse: the same words in the same role. */
interface Known {
  text: string;
  kind?: string;
  surface?: string;
}

interface Context {
  config: ResolvedConfig;
  area: string;
  /** Every key's source message and role, the catalog's and those added in this run. */
  known: Map<string, Known>;
  entries: NewEntry[];
  /** The kind of value each JSX expression holds, by `start:end`. */
  kinds: Map<string, ValueKind>;
  /** The JSX expressions, by `start:end`, that may be null or undefined too. */
  nullable: Set<string>;
  /** The components, by where their element starts, whose `children` take only text. */
  textChildren: Set<number>;
  server: ServerSide;
}

/**
 * Server components, which read no context: they read the app's own `createServerCopy` reader. A component is one where
 * it is `async`, or in a Next App Router folder in a file with no `"use client"`.
 */
interface ServerSide {
  /** The App Router folders, `app` or `src/app`, of a Next project. */
  appDirs: string[];
  /** The module exporting the reader `createServerCopy` made, and its name, looked for once a server component asks. */
  reader: () => { path: string; name: string } | undefined;
}

/** Plans the extraction from one file: the edits and the entries, without writing anything. */
function planFile(path: string, ctx: Context): FilePlan {
  const code = readFileSync(path, 'utf8');
  const file = relative(ctx.config.root, path).replaceAll('\\', '/');
  const plan: FilePlan = { path, file, code, edits: [], extractions: [], warnings: [] };
  const { program } = parseSync(file, code, langOf(file));
  const topLevel = bindingsIn(program, false);
  const lines = code.split('\n');
  const lineStarts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    lineStarts.push(offset);
    offset += line.length + 1;
  }
  const position = (at: number) => {
    let line = lineStarts.findIndex((s) => s > at);
    line = line === -1 ? lineStarts.length : line;
    return { line, column: at - lineStarts[line - 1]! + 1 };
  };
  const ignored = (at: number) => {
    const { line } = position(at);
    return (lines[line - 1] ?? '').includes('prosebook-ignore') || (lines[line - 2] ?? '').includes('prosebook-ignore');
  };

  let needText = false;
  let needUseCopy = false;
  const clientFile = (program.body as Node[]).some((st) => st.type === 'ExpressionStatement' && st.directive === 'use client');
  const inApp = ctx.server.appDirs.some((dir) => path.startsWith(`${dir}/`) || path.startsWith(`${dir}\\`));
  /** Per server component, by where it starts: how it reads the server copy, and which reads it takes. */
  const served = new Map<number, { fn: Node; whole: boolean; names: Set<string> }>();
  let serverReader: { path: string; name: string } | undefined;
  let saidNoReader = false;
  /** Per component, by where it starts: the call that reads the catalog there. */
  const hooked = new Map<number, string>();
  /** Children now inside a `<Text>`, which the walk does not enter. */
  const consumed = new Set<Node>();
  /** Enclosing functions, innermost last: the component each belongs to, and whether it is one. */
  const components: { fn: Node; name: string | undefined; isComponent: boolean }[] = [];

  const componentName = (fn: Node, parent: Node | undefined): string | undefined => {
    if (fn.id?.name) return fn.id.name as string;
    if (parent?.type === 'VariableDeclarator' && parent.id?.type === 'Identifier') return parent.id.name as string;
    return undefined;
  };

  const entryFor = (
    message: string,
    args: Record<string, string>,
    role: [string | undefined, string | undefined],
    context: string,
    suffix?: string,
  ) => {
    const named = role[0] === 'name' && isSentence(message) ? 'description' : role[0];
    const kind = named !== undefined && named in ctx.config.kinds ? named : undefined;
    const surface = role[1] !== undefined && role[1] in ctx.config.surfaces ? role[1] : undefined;
    // The same words in another role are another string: an aria-label, a placeholder and a button
    // that say "Search" each translate on their own. An entry that names no role claims none.
    const unclassified = (k: Known) => k.kind === undefined && k.surface === undefined;
    const same = (k: Known) => k.text === message && ((k.kind === kind && k.surface === surface) || unclassified(k));
    const shared = ctx.config.extract.shared;
    const sameIn = (area: string) => [...ctx.known].find(([key, k]) => same(k) && key.startsWith(`${area}.`))?.[0];
    const found = sameIn(ctx.area) ?? (shared === undefined ? undefined : sameIn(shared));
    if (found !== undefined) return { key: found, reused: true };
    // Words another area says already are shared ones, which go in the shared area, once.
    const elsewhere = shared !== undefined && [...ctx.known].some(([, k]) => same(k));
    const area = elsewhere ? shared : ctx.area;

    const base = `${area}.${slugOf(message)}${suffix ? `-${suffix}` : ''}`;
    let key = base;
    for (let n = 2; ctx.known.has(key); n++) key = `${base}-${n}`;
    ctx.known.set(key, { text: message, kind, surface });
    ctx.entries.push({ key, area, message, ...(kind ? { kind } : {}), ...(surface ? { surface } : {}), context, args });
    return { key, reused: false };
  };

  // A draft, marked so: a component's name tells a translator nothing, and `generate` lists each
  // draft until someone says where the string appears and what it does.
  const draft = (found: string) => {
    const component = components.at(-1)?.name;
    return `TODO: say where this appears and what it does (found in ${component ?? file}, ${found}).`;
  };
  const where = (element: string | undefined) => draft(element ? `the text of a <${element}>` : 'as text');

  /** The children of one element, split into runs at anything that cannot sit inside a sentence. */
  const extractChildren = (parent: Node, children: Node[]) => {
    const parentName = parent.type === 'JSXElement' ? elementName(parent) : undefined;
    let run: Node[] = [];
    const flush = () => {
      if (run.length > 0) extractRun(run, parentName, ctx.textChildren.has(parent.start));
      run = [];
    };
    // Words code picks, `{ok ? 'fine' : 'broken'}`: beside other words they would leave fragments, so
    // the sentence stays as it is; standing alone, each word it can pick is an entry.
    const pickers = children.filter(picksWords);
    const endings = pickers.filter((p) => endingPick(p.expression as Node));
    if (endings.length > 0 || (pickers.length > 0 && children.some((c) => !pickers.includes(c) && inlineable(c) && hasWords(c)))) {
      for (const p of pickers) {
        const at = position(p.start);
        const what = endings.includes(p)
          ? "picks a word's ending in code, which no other language makes so: make the sentence a plural"
          : "picks words in code, which a translator can't see: make the sentence a select, or an entry per case";
        plan.warnings.push(`${file}:${at.line}:${at.column} ${code.slice(p.start, p.end)} ${what}; left as it is`);
      }
      for (const c of children) if (inlineable(c)) consumed.add(c);
      return;
    }
    for (const p of pickers) extractPicked(p.expression as Node, parentName);
    for (const child of children) {
      if (!inlineable(child)) {
        flush();
        continue;
      }
      if (startsBlock(run, child)) flush();
      run.push(child);
    }
    flush();
  };

  const picksWords = (child: Node) =>
    child.type === 'JSXExpressionContainer' &&
    !inlineable(child) &&
    shownLiterals(child.expression as Node).some((l) => LETTER.test(literalText(l) ?? ''));

  const hasWords = (node: Node): boolean =>
    node.type === 'JSXText'
      ? LETTER.test(node.value as string)
      : node.type === 'JSXElement'
        ? (node.children as Node[]).some(hasWords)
        : node.type === 'JSXExpressionContainer' && LETTER.test(literalText(node.expression as Node) ?? '');

  /** Each word an expression standing alone can pick, `pending ? 'Saving…' : 'Save'`, as an entry of its own. */
  const extractPicked = (expr: Node, parentName: string | undefined) => {
    const role = (parentName !== undefined ? ROLES[parentName] : undefined) ?? [undefined, undefined];
    for (const literal of shownLiterals(expr)) {
      const text = literalText(literal);
      if (text === undefined || !LETTER.test(text) || looksLikeCode(text) || ignored(literal.start)) continue;
      const message = inSyntax(ctx.config, escapeIcu(text.trim()));
      const { fn, server } = component();
      const call = server ? serverCall(fn!, 't', literal.start) : undefined;
      if (server && call === undefined) continue;
      const { key, reused } = entryFor(message, {}, role, where(parentName));
      // The literal's spaces at either end render beside the message, as they did around its words.
      const lead = /^\s*/.exec(text)![0];
      const trail = /\s*$/.exec(text)![0];
      const space = (s: string) => (s === '' ? '' : `{${JSON.stringify(s)}}`);
      const read = call === undefined ? `<Text id=${JSON.stringify(key)} />` : `${call}(${JSON.stringify(key)})`;
      const replacement =
        lead === '' && trail === ''
          ? read
          : call === undefined
            ? `<>${space(lead)}${read}${space(trail)}</>`
            : `(${JSON.stringify(lead)} + ${read} + ${JSON.stringify(trail)})`;
      plan.edits.push({ start: literal.start, end: literal.end, text: replacement });
      plan.extractions.push({ file, ...position(literal.start), key, message, reused, where: 'text', replacement });
      if (call === undefined) needText = true;
    }
  };

  const inlineable = (child: Node): boolean => {
    if (child.type === 'JSXText') return true;
    if (child.type === 'JSXExpressionContainer')
      return simple(child.expression as Node) || pluralTernary(child.expression as Node) !== undefined;
    if (child.type === 'JSXElement') {
      if (isSlot(child)) return true;
      const name = elementName(child);
      if (name === undefined || child.openingElement.selfClosing || !isInline(name)) return false;
      return (child.children as Node[]).every(inlineable);
    }
    return false;
  };

  const extractRun = (run: Node[], parentName: string | undefined, textOnly = false) => {
    // Whitespace at either end stays where it is, so the layout around the run is unchanged: text,
    // and `{' '}`, which is how a space is written before a line break.
    // A slot at either end is layout too, an icon before a label: only one between words is the sentence's.
    const blank = (n: Node) =>
      (n.type === 'JSXText' && trimJsx(jsxText(n.value as string)) === '') ||
      (n.type === 'JSXExpressionContainer' && trimJsx(literalText(n.expression as Node) ?? '.') === '') ||
      isSlot(n);
    const from = run.findIndex((n) => !blank(n));
    if (from === -1) return;
    const nodes = run.slice(from, run.findLastIndex((n) => !blank(n)) + 1);
    // Elements with nothing but whitespace between them are layout, not a sentence: each one's text is
    // its own, as `<li><a href>Home</a></li>` is "Home".
    if (nodes.every((n) => n.type === 'JSXElement' || blank(n))) return;
    const first = nodes[0]!;
    const last = nodes.at(-1)!;
    const values = new Map<string, string>();
    const argDocs: Record<string, string> = {};
    const names = new Map<string, string>();
    const tags = new Set<string>();

    const argName = (expr: Node): string => {
      const source = code.slice(expr.start, expr.end);
      const known = names.get(source);
      if (known !== undefined) return known;
      let name = nameOf(expr);
      const base = name;
      for (let n = 2; values.has(name) || tags.has(name); n++) name = `${base}${n}`;
      names.set(source, name);
      values.set(name, source);
      argDocs[name] = `TODO: what \`${source}\` holds`;
      return name;
    };

    const piece = (node: Node): string => {
      if (node.type === 'JSXText') return escapeIcu(jsxText(node.value as string));
      if (node.type === 'JSXElement') {
        let tag = elementName(node)!.toLowerCase();
        const base = tag;
        for (let n = 2; tags.has(tag) || values.has(tag); n++) tag = `${base}${n}`;
        tags.add(tag);
        // A slot, `<br />` or `<Days />`, is an empty tag: the element where the message puts it.
        if (node.openingElement.selfClosing === true) {
          values.set(tag, `() => ${code.slice(node.start, node.end)}`);
          return `<${tag}></${tag}>`;
        }
        const open = code.slice(node.openingElement.start, node.openingElement.end);
        const close = code.slice(node.closingElement.start, node.closingElement.end);
        values.set(tag, `(chunks) => ${open}{chunks}${close}`);
        return `<${tag}>${(node.children as Node[]).map(piece).join('')}</${tag}>`;
      }
      const expr = node.expression as Node;
      const literal = literalText(expr);
      if (literal !== undefined) return escapeIcu(literal);
      const plural = pluralTernary(expr);
      if (plural !== undefined) {
        const arm = (s: string) => escapeIcu(s).replaceAll('#', "'#'");
        return `{${argName(plural.count)}, plural, one {${arm(plural.one)}} other {${arm(plural.other)}}}`;
      }
      const spliced = splicedText(expr);
      if (spliced !== undefined) refused.push(`{${code.slice(expr.start, expr.end)}} ${spliced}`);
      // A number formatted into a string by hand is the number, formatted by the message instead.
      const counted = formattedNumber(expr);
      if (counted !== undefined) {
        const kind = ctx.kinds.get(`${counted.value.start}:${counted.value.end}`) ?? syntaxKind(counted.value);
        if (kind === undefined || kind === 'number' || kind === 'unknown') return `{${argName(counted.value)}, number${counted.style}}`;
      }
      // What a plural in the sentence counts is a number wherever the sentence shows it.
      const kind = counts.has(code.slice(expr.start, expr.end))
        ? 'number'
        : (ctx.kinds.get(`${expr.start}:${expr.end}`) ?? syntaxKind(expr));
      if (kind === 'node') markup.push(code.slice(expr.start, expr.end));
      const name = argName(expr);
      // React renders null as nothing, as a message does an empty string; a string argument takes no null.
      // Set from the source, as a value the sentence shows twice comes here twice.
      const source = `${code.slice(expr.start, expr.end)}${ctx.nullable.has(`${expr.start}:${expr.end}`) ? ` ?? ''` : ''}`;
      if (kind === 'string') values.set(name, source);
      // Strings and numbers both, as a page number or '…' is: the text React shows, a number written as it is.
      if (kind === 'mixed') values.set(name, `String(${source})`);
      return `{${name}${kind === 'number' ? ', number' : kind === 'date' ? ', date, medium' : ''}}`;
    };

    const markup: string[] = [];
    const refused: string[] = [];
    const counts = new Set<string>();
    const countsIn = (n: Node) => {
      const plural = n.type === 'JSXExpressionContainer' ? pluralTernary(n.expression as Node) : undefined;
      if (plural !== undefined) counts.add(code.slice(plural.count.start, plural.count.end));
      if (n.type === 'JSXElement') (n.children as Node[]).forEach(countsIn);
    };
    nodes.forEach(countsIn);
    const joined = nodes
      .map(piece)
      .join('')
      // `{n} {n === 1 ? 'file' : 'files'}` counts in one plural: `# file`, `# files`.
      .replace(/\{(\w+), number\} \{\1, plural, one \{([^{}]*)\} other \{([^{}]*)\}\}/g, '{$1, plural, one {# $2} other {# $3}}');
    // JSX text's own spaces at the ends stay in the code (below); a literal's go beside the <Text>.
    const lead = first.type === 'JSXText' ? '' : /^[ \t\r\n]*/.exec(joined)![0];
    const trail = last.type === 'JSXText' ? '' : /[ \t\r\n]*$/.exec(joined)![0];
    let message = trimJsx(joined);
    // A run of spaces, placeholders and punctuation is layout, not words: `{children}` beside an icon.
    const words = message.replace(/\{[^}]*\}|<\/?[\w-]+>|'[{}<]'/g, '');
    if (!LETTER.test(words)) return;
    if (refused.length > 0) {
      const at = position(first.start);
      plan.warnings.push(`${file}:${at.line}:${at.column} ${refused.join('; ')}; this sentence was left as it is`);
      return;
    }
    if (markup.length > 0) {
      const at = position(first.start);
      plan.warnings.push(
        `${file}:${at.line}:${at.column} {${markup.join('}, {')}} holds markup, not text, so this sentence was left as it is: make it a tag, or give the text around it entries of its own`,
      );
      return;
    }
    if (/^en\b/.test(ctx.config.source)) message = draftPlurals(message);
    if (values.size === 0 && looksLikeCode(message)) return;
    // The whitespace at either end stays in the code as it was: a space still renders as one, and a
    // line break still renders as nothing.
    const start = first.type === 'JSXText' ? first.start + (/^\s*/.exec(first.value as string)?.[0].length ?? 0) : first.start;
    const end = last.type === 'JSXText' ? last.end - (/\s*$/.exec(last.value as string)?.[0].length ?? 0) : last.end;
    if (ignored(start)) return;

    message = inSyntax(ctx.config, message);
    const role = parentName !== undefined ? ROLES[parentName] : undefined;
    const { key, reused } = entryFor(message, argDocs, role ?? [undefined, undefined], where(parentName));
    const props = [...values].map(([name, source]) => `${/^[A-Za-z_$][\w$]*$/.test(name) ? name : JSON.stringify(name)}: ${source}`);
    const space = (s: string) => (s === '' ? '' : `{${JSON.stringify(s)}}`);
    let read = `<Text id=${JSON.stringify(key)}${props.length > 0 ? ` values={{ ${props.join(', ')} }}` : ''} />`;
    const { fn: owner, server } = component();
    // A server component reads its own copy: `t`, or `rich` for a sentence with tags.
    if (server) {
      const call = serverCall(owner!, tags.size > 0 ? 'rich' : 't', start);
      if (call === undefined) return;
      read = `{${call}(${JSON.stringify(key)}${props.length > 0 ? `, { ${props.join(', ')} }` : ''})}`;
    }
    // A component whose children are typed `string` takes no element: there the text is `t()`'s.
    else if (textOnly) {
      const fn = components.findLast((c) => c.isComponent)?.fn;
      const call = tags.size === 0 && fn?.body?.type === 'BlockStatement' ? hookFor(fn) : undefined;
      if (call === undefined) {
        const at = position(start);
        plan.warnings.push(
          `${file}:${at.line}:${at.column} <${parentName}> takes only text as children, and ${tags.size > 0 ? 'this sentence holds tags, which t() renders as text' : 'no t() can be added here'}; left as it is`,
        );
        return;
      }
      read = `{${call}(${JSON.stringify(key)}${props.length > 0 ? `, { ${props.join(', ')} }` : ''})}`;
    }
    const replacement = `${space(lead)}${read}${space(trail)}`;
    plan.edits.push({ start, end, text: replacement });
    for (const n of nodes) consumed.add(n);
    plan.extractions.push({ file, ...position(start), key, message, reused, where: 'text', replacement });
    if (!textOnly && !server) needText = true;
  };

  const extractAttribute = (attr: Node, element: Node) => {
    const name = attr.name?.type === 'JSXIdentifier' ? (attr.name.name as string) : '';
    if (!ctx.config.scan.attributes.includes(name) || attr.value === null) return;
    const value = attr.value as Node;
    const expr = value.type === 'JSXExpressionContainer' ? (value.expression as Node) : value;
    // What the attribute says: its text, a template's words around its placeholders, or each text a
    // ternary or a fallback picks. Each is the node it replaces, and the message with its values.
    const said: { node: Node; text: string; message: string; values: [string, string][]; args: Record<string, string> }[] = [];
    const whole = literalText(expr);
    if (whole !== undefined) {
      said.push({ node: value, text: whole, message: escapeIcu(whole), values: [], args: {} });
    } else if (expr.type === 'TemplateLiteral') {
      const template = templateMessage(expr);
      if (template !== undefined) said.push({ node: expr, ...template });
    } else {
      for (const literal of shownLiterals(expr)) {
        const text = literalText(literal);
        if (text !== undefined) said.push({ node: literal, text, message: escapeIcu(text), values: [], args: {} });
      }
    }
    for (const one of said) {
      if (!LETTER.test(one.text) || looksLikeCode(one.text) || ignored(one.node.start)) continue;
      extractSaid(attr, element, name, one);
    }
  };

  /** A template's words with a placeholder for each value, as `t()` takes them; nothing where a value isn't simple. */
  const templateMessage = (template: Node) => {
    const quasis = template.quasis as { value: { cooked: string } }[];
    const exprs = template.expressions as Node[];
    if (!exprs.every(simple)) return undefined;
    const values: [string, string][] = [];
    const args: Record<string, string> = {};
    let message = escapeIcu(quasis[0]!.value.cooked);
    exprs.forEach((e, i) => {
      const source = code.slice(e.start, e.end);
      let name = nameOf(e);
      for (let n = 2; values.some(([v]) => v === name); n++) name = `${nameOf(e)}${n}`;
      const kind = ctx.kinds.get(`${e.start}:${e.end}`) ?? syntaxKind(e);
      values.push([name, kind === 'mixed' ? `String(${source})` : source]);
      args[name] = `TODO: what \`${source}\` holds`;
      message += `{${name}${kind === 'number' ? ', number' : kind === 'date' ? ', date, medium' : ''}}${escapeIcu(quasis[i + 1]!.value.cooked)}`;
    });
    return { text: code.slice(template.start + 1, template.end - 1), message, values, args };
  };

  const extractSaid = (
    attr: Node,
    element: Node,
    name: string,
    {
      node,
      text,
      message: said,
      values,
      args,
    }: { node: Node; text: string; message: string; values: [string, string][]; args: Record<string, string> },
  ) => {
    const value = attr.value as Node;
    const at = position(node.start);
    const fn = components.findLast((c) => c.isComponent)?.fn;
    if (fn === undefined || fn.body?.type !== 'BlockStatement') {
      plan.warnings.push(
        `${file}:${at.line}:${at.column} ${name}="${text}" is not inside a component with a body, so it has no t() to read; left as it is`,
      );
      return;
    }
    const server = component().server;
    const call = server ? serverCall(fn, 't', node.start) : hookFor(fn);
    if (call === undefined) {
      if (!server) {
        plan.warnings.push(
          `${file}:${at.line}:${at.column} ${name}="${text}": its component binds both \`t\` and \`copy\` already; left as it is`,
        );
      }
      return;
    }
    const tag = elementName(element) ?? 'element';
    const isComponent = !/^[a-z]/.test(tag);
    const [kind, surface, suffix] = (name === 'title' && isComponent ? COMPONENT_TITLE : ATTRIBUTE_ROLES[name]) ?? [
      undefined,
      undefined,
      name,
    ];
    const context = draft(`the ${name} of a <${tag}>`);
    const message = inSyntax(ctx.config, said);
    const { key, reused } = entryFor(message, args, [kind, surface], context, suffix);
    const props = values.map(([n, source]) => `${n}: ${source}`);
    const read = `${call}(${JSON.stringify(key)}${props.length > 0 ? `, { ${props.join(', ')} }` : ''})`;
    // The attribute's whole value is `{t(…)}`; a part of its expression is the call alone.
    const replacement = node === value ? `{${read}}` : read;
    plan.edits.push({ start: node.start, end: node.end, text: replacement });
    plan.extractions.push({ file, ...at, key, message, reused, where: name, replacement });
  };

  /**
   * Makes sure the component can read the catalog, and returns the call that does: `t` from
   * `useCopy()`, or `copy.t` where the component or the module already binds a `t` of its own.
   */
  const hookFor = (fn: Node): string | undefined => {
    const chosen = hooked.get(fn.start);
    if (chosen !== undefined) return chosen;
    const taken = new Set([...topLevel, ...bindingsIn(fn)]);
    const body = code.slice(fn.body.start, fn.body.end);
    const insert = (text: string) => plan.edits.push({ start: fn.body.start + 1, end: fn.body.start + 1, text });
    const firstStatement = fn.body.body[0] as Node | undefined;
    const indent = firstStatement ? ' '.repeat(position(firstStatement.start).column - 1) : '  ';
    let call: string | undefined;
    const destructured = /\{([^{}]*)\}\s*=\s*useCopy\(\)/.exec(body);
    const whole = /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*useCopy\(\)/.exec(body);
    if (destructured !== null && /(^|[\s,])t(\s*[,}]|\s*$)/.test(destructured[1]!)) {
      call = 't';
    } else if (whole !== null) {
      call = `${whole[1]}.t`;
    } else if (destructured !== null && !taken.has('t')) {
      const at = fn.body.start + destructured.index + 1;
      plan.edits.push({ start: at, end: at, text: ' t,' });
      call = 't';
    } else if (!taken.has('t')) {
      insert(`
${indent}const { t } = useCopy();`);
      call = 't';
    } else if (!taken.has('copy')) {
      insert(`
${indent}const copy = useCopy();`);
      call = 'copy.t';
    }
    if (call !== undefined && destructured === null && whole === null) needUseCopy = true;
    if (call !== undefined) hooked.set(fn.start, call);
    return call;
  };

  /** The innermost component, and whether it renders on the server. */
  const component = () => {
    const fn = components.findLast((c) => c.isComponent)?.fn;
    return { fn, server: fn !== undefined && !clientFile && (fn.async === true || inApp) };
  };

  /**
   * In a server component, the call that reads the catalog, `t` or `rich`, from `await serverCopy()`, which the
   * component is made `async` for; or nothing, said once, where the app has no reader or the component no body.
   */
  const serverCall = (fn: Node, read: 't' | 'rich', at: number): string | undefined => {
    const where = position(at);
    const name = componentName(fn, undefined) ?? 'this component';
    if (fn.body?.type !== 'BlockStatement') {
      plan.warnings.push(
        `${file}:${where.line}:${where.column} ${name} renders on the server and returns its JSX with no body to read the server copy in; left as it is`,
      );
      return undefined;
    }
    serverReader ??= ctx.server.reader();
    if (serverReader === undefined) {
      if (!saidNoReader) {
        plan.warnings.push(
          `${file}:${where.line}:${where.column} ${name} renders on the server, where useCopy() and <Text> fail: export a reader made by createServerCopy, as API.md's "On a server" shows, then extract again; left as it is`,
        );
      }
      saidNoReader = true;
      return undefined;
    }
    let use = served.get(fn.start);
    if (use === undefined) {
      const taken = new Set([...topLevel, ...bindingsIn(fn)]);
      const whole = taken.has('t') || taken.has('rich');
      if (whole && taken.has('copy')) {
        plan.warnings.push(
          `${file}:${where.line}:${where.column} ${name} already binds t, rich and copy, so the server copy has no name here; left as it is`,
        );
        return undefined;
      }
      use = { fn, whole, names: new Set() };
      served.set(fn.start, use);
    }
    use.names.add(read);
    return use.whole ? `copy.${read}` : read;
  };

  const visit = (node: Node, parent: Node | undefined) => {
    const isFunction = node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression';
    if (isFunction) {
      const own = componentName(node, parent);
      const isComponent = own !== undefined && /^(?:[A-Z]|use[A-Z])/.test(own);
      components.push({ fn: node, name: isComponent ? own : components.at(-1)?.name, isComponent });
    }
    if (node.type === 'JSXElement' || node.type === 'JSXFragment') {
      const name = node.type === 'JSXElement' ? elementName(node) : undefined;
      if (node.type === 'JSXElement') {
        for (const attr of node.openingElement.attributes as Node[]) {
          if (attr.type !== 'JSXAttribute') continue;
          extractAttribute(attr, node);
          // `render={() => <p>Hi</p>}` holds JSX of its own.
          if (attr.value?.type === 'JSXExpressionContainer') visit(attr.value as Node, attr);
        }
      }
      if (name === undefined || (name !== 'Text' && !isNonProse(name))) {
        extractChildren(node, node.children as Node[]);
        for (const child of node.children as Node[]) if (!consumed.has(child)) visit(child, node);
      }
      return;
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (isNode(child)) visit(child, node);
      } else if (isNode(value)) {
        visit(value, node);
      }
    }
    if (isFunction) components.pop();
  };

  visit(program, undefined);
  plan.extractions.sort((a, b) => (a.line !== b.line ? a.line - b.line : a.column - b.column));
  if (needText || needUseCopy)
    importEdit(program, code, plan, [...(needText ? ['Text'] : []), ...(needUseCopy ? ['useCopy'] : [])], MODULE);
  for (const { fn, whole, names } of served.values()) {
    const first = fn.body.body[0] as Node | undefined;
    const indent = first ? ' '.repeat(position(first.start).column - 1) : '  ';
    const binding = whole ? 'copy' : `{ ${[...names].sort().reverse().join(', ')} }`;
    plan.edits.push({
      start: fn.body.start + 1,
      end: fn.body.start + 1,
      text: `\n${indent}const ${binding} = await ${serverReader!.name}();`,
    });
    if (fn.async !== true) plan.edits.push({ start: fn.start, end: fn.start, text: 'async ' });
  }
  if (served.size > 0) importEdit(program, code, plan, [serverReader!.name], specifierTo(path, serverReader!.path));
  return plan;
}

/** How the file at `from` imports the module at `to`: a relative path, without its extension, as a bundler resolves it. */
function specifierTo(from: string, to: string): string {
  const path = relative(dirname(from), to)
    .replaceAll('\\', '/')
    .replace(/\.[cm]?[jt]sx?$/, '');
  return path.startsWith('.') ? path : `./${path}`;
}

/** Adds the names to an existing import of `module`, or a new import after the last one. */
function importEdit(program: Node, code: string, plan: FilePlan, wanted: string[], module: string) {
  const imports = (program.body as Node[]).filter((s) => s.type === 'ImportDeclaration');
  const existing = imports.find((s) => s.source.value === module && s.importKind !== 'type');
  if (existing) {
    const named = (existing.specifiers as Node[]).filter((s) => s.type === 'ImportSpecifier');
    const have = new Set(named.map((s) => s.local.name as string));
    const missing = wanted.filter((w) => !have.has(w));
    if (missing.length === 0) return;
    if (named.length > 0) {
      plan.edits.push({ start: named.at(-1)!.end, end: named.at(-1)!.end, text: `, ${missing.join(', ')}` });
      return;
    }
  }
  const line = `import { ${wanted.join(', ')} } from '${module}';`;
  const last = imports.at(-1);
  if (last) {
    plan.edits.push({ start: last.end, end: last.end, text: `\n${line}` });
  } else {
    const directive = /^(?:\s*(['"])use \w+\1;?\s*\n)*/.exec(code)?.[0] ?? '';
    plan.edits.push({ start: directive.length, end: directive.length, text: `${line}\n${directive === '' ? '\n' : ''}` });
  }
}

/** Each component's element with children, by where it starts, and the span of its name. */
function componentElements(file: string, code: string): { start: number; name: Span }[] {
  const found: { start: number; name: Span }[] = [];
  const walk = (node: Node) => {
    const name = node.type === 'JSXElement' && !node.openingElement.selfClosing ? (node.openingElement.name as Node) : undefined;
    if (name?.type === 'JSXIdentifier' && /^[A-Z]/.test(name.name as string))
      found.push({ start: node.start, name: { start: name.start, end: name.end } });
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (isNode(child)) walk(child);
      } else if (isNode(value)) {
        walk(value);
      }
    }
  };
  walk(parseSync(file, code, langOf(file)).program);
  return found;
}

/** The spans of every expression inside JSX, which are the ones that may become placeholders. */
function jsxExpressions(file: string, code: string): Span[] {
  const spans: Span[] = [];
  const walk = (node: Node) => {
    if (node.type === 'JSXExpressionContainer' && node.expression.type !== 'JSXEmptyExpression') {
      spans.push({ start: node.expression.start as number, end: node.expression.end as number });
      // `n.toLocaleString()` is a string; whether `n` is a number decides what it becomes.
      const counted = formattedNumber(node.expression as Node);
      if (counted !== undefined) spans.push({ start: counted.value.start, end: counted.value.end });
    }
    // A template's values, which an attribute's message takes as placeholders.
    if (node.type === 'TemplateLiteral') for (const e of node.expressions as Node[]) spans.push({ start: e.start, end: e.end });

    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (isNode(child)) walk(child);
      } else if (isNode(value)) {
        walk(value);
      }
    }
  };
  walk(parseSync(file, code, langOf(file)).program);
  return spans;
}

/**
 * Plans an extraction over the files in `paths` against the current catalog. With `types` (the
 * default), the project's TypeScript says which placeholders are numbers and dates.
 */
export async function planExtract(
  config: ResolvedConfig,
  paths: string[],
  options: { area?: string; types?: boolean } = {},
): Promise<ExtractPlan> {
  if (options.area !== undefined && !KEY_PATTERN.test(`${options.area}.x`))
    throw new Error(`prosebook: "${options.area}" is not an area: lowercase words joined by -`);
  const known = new Map<string, Known>();
  if (existsSync(config.catalog)) {
    try {
      for (const m of loadCatalog(config).messages) known.set(m.key, { text: m.text, kind: m.kind, surface: m.surface });
    } catch (e) {
      if (!(e instanceof CatalogError)) throw e;
      throw new Error(`prosebook: fix the catalog before extracting into it:\n${e.message}`, { cause: e });
    }
  }
  const shared = config.extract.shared;
  if (shared !== undefined && !KEY_PATTERN.test(`${shared}.x`))
    throw new Error(`prosebook: extract.shared is "${shared}", which is not an area: lowercase words joined by -`);
  const entries: NewEntry[] = [];
  const { areas, warnings } = areasFor(config, paths, options.area);
  const oracle = options.types === false ? undefined : await typescriptOracle(config.root, paths);
  const server = serverSide(config);
  try {
    // One file at a time: each plan sees the entries the ones before it added.
    const files: FilePlan[] = [];
    const untyped: string[] = [];
    for (const path of paths) {
      const kinds = new Map<string, ValueKind>();
      const nullable = new Set<string>();
      const textChildren = new Set<number>();
      if (oracle && !(await oracle.holds(path))) {
        untyped.push(relative(config.root, path).replaceAll('\\', '/'));
      } else if (oracle) {
        const code = readFileSync(path, 'utf8');
        const spans = jsxExpressions(path, code);
        (await oracle.kinds(path, spans)).forEach((info: ValueInfo | undefined, i) => {
          const id = `${spans[i]!.start}:${spans[i]!.end}`;
          if (info !== undefined && info.kind !== 'unknown') kinds.set(id, info.kind);
          if (info?.nullable === true) nullable.add(id);
        });
        const elements = componentElements(path, code);
        (
          await oracle.children(
            path,
            elements.map((e) => e.name),
          )
        ).forEach((kind, i) => {
          if (kind === 'string') textChildren.add(elements[i]!.start);
        });
      }
      const plan = planFile(path, { config, area: areas.get(path)!, known, entries, kinds, nullable, textChildren, server });
      plan.warnings.unshift(...(warnings.get(path) ?? []));
      files.push(plan);
    }
    return { files, entries, warnings: repeated(known, entries, shared), types: oracle?.source ?? 'syntax', untyped };
  } finally {
    await oracle?.close();
  }
}

/** Where components render on the server: a Next project's App Router folders, and the app's server reader. */
function serverSide(config: ResolvedConfig): ServerSide {
  let manifest: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> } = {};
  try {
    manifest = JSON.parse(readFileSync(join(config.root, 'package.json'), 'utf8')) as typeof manifest;
  } catch {}
  const next = manifest.dependencies?.next !== undefined || manifest.devDependencies?.next !== undefined;
  const appDirs = next ? [join(config.root, 'app'), join(config.root, 'src', 'app')].filter((dir) => existsSync(dir)) : [];
  const reader = () => {
    for (const file of sourceFiles(
      [...new Set([...config.scan.dirs, config.root])],
      ['.ts', '.tsx', '.mts', '.js', '.jsx', '.mjs'],
      [config.out],
    )) {
      const name = SERVER_READER.exec(readFileSync(file, 'utf8'))?.[1];
      if (name !== undefined) return { path: file, name };
    }
    return undefined;
  };
  return { appDirs, reader };
}

/** `export const serverCopy = createServerCopy(…)`: the reader a server component awaits, by whatever name. */
const SERVER_READER = /export\s+const\s+([A-Za-z_$][\w$]*)\s*=\s*createServerCopy\s*[<(]/;

/**
 * Each file's area: `--area`'s, or its own. Two files that would share one, `routes/notifications.tsx`
 * and `components/Notifications.tsx`, would mix two features' keys in one file, so each takes its
 * folder's name too, and says so.
 */
function areasFor(config: ResolvedConfig, paths: string[], given: string | undefined) {
  const nouns = config.lint.properNouns;
  const areas = new Map(paths.map((p) => [p, given ?? areaOf(p, nouns)]));
  const warnings = new Map<string, string[]>();
  if (given !== undefined) return { areas, warnings };
  const byArea = new Map<string, string[]>();
  for (const [path, area] of areas) byArea.set(area, [...(byArea.get(area) ?? []), path]);
  const rel = (p: string) => relative(config.root, p).replaceAll('\\', '/');
  for (const [area, shared] of byArea) {
    if (shared.length < 2) continue;
    const named = shared.map((p) => `${kebabOf(basename(dirname(p)), nouns)}-${area}`);
    if (new Set(named).size < named.length) continue;
    shared.forEach((p, i) => areas.set(p, named[i]!));
    const list = shared.map((p, i) => `${rel(p)} → ${named[i]}`).join(', ');
    for (const p of shared) {
      warnings.set(p, [
        `${shared.map(rel).join(' and ')} would share the area ${area}, so each takes its folder's name: ${list}. Pass --area to choose`,
      ]);
    }
  }
  return { areas, warnings };
}

/** The new entries whose words, in the same role, are entries in other areas too: shared words, kept in several places. */
function repeated(known: Map<string, Known>, entries: NewEntry[], shared: string | undefined): string[] {
  if (shared !== undefined) return [];
  const keysOf = new Map<string, string[]>();
  for (const [key, k] of known) {
    const id = `${k.text}\u0000${k.kind}\u0000${k.surface}`;
    keysOf.set(id, [...(keysOf.get(id) ?? []), key]);
  }
  const said = new Set<string>();
  return entries.flatMap((e) => {
    const keys = keysOf.get(`${e.message}\u0000${e.kind}\u0000${e.surface}`) ?? [];
    const areas = new Set(keys.map((k) => k.slice(0, k.indexOf('.'))));
    if (areas.size < 2 || said.has(e.message)) return [];
    said.add(e.message);
    return [
      `"${e.message}" is an entry in ${areas.size} areas (${keys.join(', ')}): set extract.shared in the config to keep words like it in one`,
    ];
  });
}

/** Applies a plan: rewrites the files and appends the new entries to their area's catalog file. */
export function applyExtract(config: ResolvedConfig, plan: ExtractPlan): string[] {
  const written: string[] = [];
  for (const file of plan.files) {
    if (file.edits.length === 0) continue;
    let code = file.code;
    for (const edit of [...file.edits].sort((a, b) => (a.start !== b.start ? b.start - a.start : b.end - a.end)))
      code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);

    writeFileSync(file.path, code);
    written.push(file.path);
  }
  const byArea = new Map<string, NewEntry[]>();
  for (const entry of plan.entries) byArea.set(entry.area, [...(byArea.get(entry.area) ?? []), entry]);
  for (const [area, entries] of byArea) {
    const path = join(config.catalog, `${area}.yaml`);
    // Written as YAML 1.1, which quotes `n`, `yes` and `on`: they then read the same under 1.1 and 1.2,
    // as the catalog requires.
    const blocks = entries.map((e) => {
      const body: Record<string, unknown> = {};
      if (e.kind) body.kind = e.kind;
      if (e.surface) body.surface = e.surface;
      body.context = e.context;
      if (Object.keys(e.args).length > 0) body.args = e.args;
      body[config.source] = e.message;
      return `# TODO(prosebook extract): check the key, kind and context.\n${stringify({ [e.key]: body }, { lineWidth: 0, version: '1.1' })}`;
    });
    mkdirSync(config.catalog, { recursive: true });
    const current = existsSync(path) ? readFileSync(path, 'utf8') : `${SCHEMA_LINE}\n`;
    writeFileSync(path, `${current.replace(/\n*$/, '\n')}\n${blocks.join('\n')}`);
    written.push(path);
  }
  return written;
}
