/**
 * The prose of the config's `docs`, Markdown files, as entries the lint reads as it does text in code
 * (`scanned.ts`): each heading, paragraph, list item, table cell and quote one place, keyed by its
 * words. Code blocks, HTML blocks and front matter aren't prose, so they're passed by; in the prose,
 * code spans and bare URLs are placeholders (`docMessageOf`), and links, emphasis and tags leave their
 * words. Not a full CommonMark reader: enough of its blocks to find where each piece of prose starts.
 */
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, matchesGlob, relative } from 'node:path';

import type { Message } from './catalog.ts';
import type { ResolvedConfig } from './config.ts';
import { applyEdits, lint, type Edit } from './lint.ts';
import { ALLOW_COMMENT, decodeEntities, isUnder, looksLikeCode, sourceFiles, type Hardcoded } from './scan.ts';
import { scannedMessages, wordsOfDoc } from './scanned.ts';

const EXTENSIONS = ['.md', '.mdx'];

/** Paths a command or the config named that aren't there, each with why. */
export class PathsError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(problems.join('\n'));
    this.problems = problems;
  }
}

/** The Markdown files `docs` names, from the root with `/`. */
export function docFiles(config: Pick<ResolvedConfig, 'root' | 'docs'>): string[] {
  const { root, docs } = config;
  const files = new Set<string>();
  const problems: string[] = [];
  const add = (path: string) => files.add(relative(root, path).replaceAll('\\', '/'));
  for (const pattern of docs.include) {
    if (/[*?[{]/.test(pattern)) {
      // A glob is matched against the files under the folders before its first wildcard.
      const base = pattern.slice(0, pattern.search(/[*?[{]/)).replace(/[^/]*$/, '');
      for (const path of sourceFiles([join(root, base)], EXTENSIONS)) {
        const file = relative(root, path).replaceAll('\\', '/');
        if (matchesGlob(file, pattern)) files.add(file);
      }
      continue;
    }
    const path = join(root, pattern);
    let isDir: boolean;
    try {
      isDir = statSync(path).isDirectory();
    } catch {
      problems.push(`${pattern} isn't there: name a Markdown file or a folder from the config's folder`);
      continue;
    }
    if (isDir) sourceFiles([path], EXTENSIONS).forEach(add);
    else add(path);
  }
  if (problems.length > 0) throw new PathsError(problems);
  return [...files].filter((file) => !isUnder(file, docs.exclude)).sort();
}

/** The docs' prose as entries, each piece at every place its words stand. */
export function docsOf(config: ResolvedConfig): Message[] {
  const places = docFiles(config).flatMap((file) => proseIn(file, readFileSync(join(config.root, file), 'utf8')));
  return scannedMessages(config, places);
}

/** What `fixDocs` wrote, and the fixes it couldn't place in the Markdown, each left for a person. */
export interface DocsFixed {
  fixed: number;
  skipped: number;
  files: string[];
}

/**
 * The mechanical fixes of the docs' findings, written into their Markdown. A doc's text is its prose, not its
 * Markdown, so a fix is placed by its words: the prose it replaces is found in the block, past code spans, link
 * targets, tags and escapes, where it stands once, with as much of the words around it as it takes to be one. A fix
 * that can't be placed so, as one across emphasis or an entity, is skipped, never guessed at.
 */
export function fixDocs(config: ResolvedConfig, messages: readonly Message[]): DocsFixed {
  const sources = new Map<string, string>();
  const changed = new Set<string>();
  let fixed = 0;
  let skipped = 0;
  // Every place with the edits its message's fixes make there, from the end of each file back, so an edit never moves
  // a place still to come (a cell after it on the row).
  const work: { place: Hardcoded; pairs: (ProseEdit | undefined)[] }[] = [];
  for (const message of messages) {
    const findings = lint([message], config, []).filter((f) => f.fix !== undefined && f.unsafe !== true);
    const pairs = proseEdits(
      message.text,
      findings.flatMap((f) => f.fix!),
    );
    if (pairs.length === 0) continue;
    for (const place of message.places ?? []) if (place.via === 'doc') work.push({ place, pairs });
  }
  work.sort((a, b) => (a.place.line !== b.place.line ? b.place.line - a.place.line : b.place.column - a.place.column));
  for (const { place, pairs } of work) {
    for (const pair of pairs) {
      const source = sources.get(place.file) ?? readFileSync(join(config.root, place.file), 'utf8');
      const next = pair === undefined ? undefined : placed(source, place, pair);
      if (next === undefined) {
        skipped++;
        continue;
      }
      sources.set(place.file, next);
      changed.add(place.file);
      fixed++;
    }
  }
  for (const file of changed) writeFileSync(join(config.root, file), sources.get(file)!);
  return { fixed, skipped, files: [...changed].sort() };
}

/**
 * A text's edits as prose, each apart: a fix of every `does not` in a text is one edit per place, with code between
 * them. In the order they stand, each read in the text with the ones before it made, as the Markdown has them by then,
 * so the words around it are the words there. Of two fixes of the same words the first is made, the other found by the
 * next run.
 */
function proseEdits(text: string, edits: Edit[]): (ProseEdit | undefined)[] {
  const pairs: (ProseEdit | undefined)[] = [];
  let current = text;
  let shift = 0;
  let end = 0;
  for (const edit of [...edits].sort((a, b) => a.start - b.start)) {
    if (edit.start < end) continue;
    end = edit.end;
    const moved = { ...edit, start: edit.start + shift, end: edit.end + shift };
    pairs.push(proseEdit(current, moved));
    current = applyEdits(current, [moved]);
    shift += edit.text.length - (edit.end - edit.start);
  }
  return pairs;
}

/** A fix as prose: the text it changes, with words around it to widen by, or nothing where it changes a placeholder. */
interface ProseEdit {
  before: string;
  after: string;
  left: string;
  right: string;
  /** Which of the text's `before` it is, and how many the text holds, for words the words around can't tell apart. */
  nth: number;
  count: number;
}

function proseEdit(text: string, edit: Edit): ProseEdit | undefined {
  const fixed = applyEdits(text, [edit]);
  let start = 0;
  while (start < text.length && text[start] === fixed[start]) start++;
  let end = 0;
  while (end < text.length - start && end < fixed.length - start && text.at(-1 - end) === fixed.at(-1 - end)) end++;
  // Whole words, so the words around it widen a word at a time: `does not` to `doesn't`, not ` no` to `n'`.
  while (start > 0 && WORD.test(text[start - 1]!)) start--;
  while (end > 0 && WORD.test(text.at(-end)!)) end--;
  const before = text.slice(start, text.length - end);
  const after = fixed.slice(start, fixed.length - end);
  if (holdsSyntax(before) || holdsSyntax(after)) return undefined;
  // The words around it, up to a placeholder on either side.
  const left = text.slice(0, start).replace(/^[\s\S]*[{}]/, '');
  const right = text.slice(text.length - end).replace(/[{}][\s\S]*$/, '');
  const times = (icu: string) => unescaped(icu).split(unescaped(before)).length - 1;
  return {
    before: unescaped(before),
    after: unescaped(after),
    left: unescaped(left),
    right: unescaped(right),
    nth: times(text.slice(0, start)),
    count: times(text),
  };
}

const WORD = /[\p{L}\p{N}'’]/u;

/**
 * ICU syntax a fix can't be placed through: a placeholder's brace, or a quote cut in half. An apostrophe quotes only
 * before syntax, so `doesn't` holds none.
 */
const holdsSyntax = (icu: string) => {
  const plain = icu.replace(/''/g, '').replace(/'[{}<#|][^']*'/g, '');
  return /[{}]/.test(plain) || /'[{}<#|]/.test(plain);
};
const unescaped = (icu: string) => icu.replace(/'([{}<#|][^']*)'/g, '$1').replace(/''/g, "'");

/** What isn't prose in a block, which a fix is never placed in: code spans, link targets, tags, escapes, comments. */
const NOT_PROSE =
  /(`+)[\s\S]+?\1(?!`)|\]\((?:[^()\s]|\([^)]*\))*(?:\s+"[^"]*")?\)|<[^>\n]+>|\\[!-/:-@[-`{-~]|&\w+;|&#\w+;|\{\/\*[\s\S]*?\*\/\}/g;

/** Emphasis marks, a link's brackets, and what `NOT_PROSE` masks, which the words around a fix pass by. */
const MARKS = '[*_~\\[\\]\u0000]*';

/** The source with the fix made in the place's block, or nothing where its words aren't there once. */
function placed(source: string, place: Hardcoded, edit: ProseEdit): string | undefined {
  const lines = source.split(/(?<=\r\n|\n|\r)/);
  let from = 0;
  for (let i = 0; i < place.line - 1; i++) from += lines[i]?.length ?? 0;
  // The block runs to a blank line or a fence, or to where the next list item, heading, rule or table row starts.
  let to = from;
  for (let i = place.line - 1; i < lines.length; i++) {
    const line = lines[i]!;
    const starts = ITEM.test(line) || HEADING.test(line) || BREAK.test(line) || /^ {0,3}\|/.test(line);
    if (i > place.line - 1 && (blank(line) || FENCE.test(line) || starts)) break;
    to += lines[i]!.length;
  }
  // A table's cell is its own block: from where it starts to the bar ending it, past code and escapes (masked).
  if (place.where === 'cell' || place.where === 'header') {
    from += place.column - 1;
    const bar = source
      .slice(from, to)
      .replace(NOT_PROSE, (m) => '\u0000'.repeat(m.length))
      .indexOf('|');
    if (bar !== -1) to = from + bar;
  }
  const block = source.slice(from, to);
  const masked = block.replace(NOT_PROSE, (m) => '\u0000'.repeat(m.length));
  const pattern = (s: string, space = '\\s+') => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, space);
  // The words around, past emphasis and what's masked where words meet, as `*do not* do not` reads `do not do not`, and
  // each mark as written or escaped (`\*`, masked), as the prose reads both alike.
  const around = (s: string) =>
    Array.from(s)
      .map((c) => (c === ' ' ? `${MARKS}\\s+${MARKS}` : /[!-/:-@[-`{-~]/.test(c) ? `(?:\\u0000\\u0000|${pattern(c)})` : pattern(c)))
      .join('');
  const once = (left: string, right: string) => {
    const leftSide = left === '' ? '' : `${around(left)}${MARKS}`;
    const rightSide = right === '' ? '' : `${MARKS}${around(right)}`;
    const found = [...masked.matchAll(new RegExp(`(${leftSide})(${pattern(edit.before)})${rightSide}`, 'gu'))];
    return found.length === 1 ? found[0]! : found.length;
  };
  // The words alone, then widened by the words around them. A side may be written otherwise in the Markdown (a
  // footnote's mark after a word), so each width tries both sides, then each alone.
  const all = [...masked.matchAll(new RegExp(`()(${pattern(edit.before)})`, 'gu'))];
  if (all.length === 0) return undefined;
  let found: RegExpExecArray | number = all.length === 1 ? all[0]! : all.length;
  for (const width of [1, 2, 4]) {
    if (typeof found !== 'number') break;
    const left = edit.left
      .split(/(?<=\s)/)
      .slice(-width)
      .join('');
    const right = edit.right
      .split(/(?=\s)/)
      .slice(0, width)
      .join('');
    if (left === '' && right === '') break;
    for (const [l, r] of [
      [left, right],
      ['', right],
      [left, ''],
    ] as const) {
      if (l === '' && r === '') continue;
      found = once(l, r);
      if (typeof found !== 'number') break;
    }
  }
  // Words standing alike where the words around them do too: as many in the block as in the prose, the nth is the nth.
  if (typeof found === 'number' && all.length === edit.count) found = all[edit.nth]!;
  if (typeof found === 'number') return undefined;
  const at = found.index + found[1]!.length;
  return source.slice(0, from + at) + edit.after + source.slice(from + at + found[2]!.length);
}

/** A line of a block, where its text starts in the file. */
interface Line {
  text: string;
  line: number;
  column: number;
}

/** What comments just above a block ask of it. */
interface Asked {
  ignore: boolean;
  allow: Record<string, string>;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+|$)/;
const BREAK = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)/;
/**
 * The start of an HTML block, which isn't prose: a block-level element, a component (MDX), a comment
 * or a declaration, or a line of tags alone. An inline tag starting a line of prose, `<kbd>`, is prose.
 */
const HTML_BLOCK =
  /^ {0,3}(?:<\/?(?:address|article|aside|blockquote|center|details|dialog|div|dl|fieldset|figure|footer|form|h[1-6]|header|hr|iframe|img|li|main|nav|ol|p|picture|pre|script|section|source|style|summary|table|tbody|td|tfoot|th|thead|tr|ul|video)(?:[\s>/]|$)|<\/?[A-Z]|<!|<\?|(?:<[^>]+>\s*)+$)/i;
/** An MDX file's imports and exports, which are code. */
const MDX_CODE = /^(?:import|export)\s/;
// An MDX comment, `{/* … */}`, which MDX takes in place of HTML's.
const MDX_COMMENT = /^ {0,3}\{\/\*/;
/** HTML whose content is no Markdown, which runs to its closing tag (CommonMark's first kind of HTML block). */
const RAW_BLOCK = /^ {0,3}<(script|pre|style|textarea)(?:[\s>]|$)/i;
/** A container's fence, as VitePress and Docusaurus write them: `:::warning Title`, `::: tip`, `:::`. */
const CONTAINER = /^ {0,3}:{3,}[ \t]*(?:[\w-]+)?[ \t]*(.*?)[ \t]*$/;

/** Brackets opened less those closed on a line, past strings and comments: well enough for an import or export. */
function bracketsIn(line: string): number {
  let depth = 0;
  for (const c of line.replace(/(["'`])(?:\\.|(?!\1).)*\1|\/\/.*$/g, '')) {
    if ('{[('.includes(c)) depth++;
    else if ('}])'.includes(c)) depth--;
  }
  return depth;
}
const REFERENCE = /^ {0,3}\[[^\]^][^\]]*\]:/;
const SETEXT = /^ {0,3}(?:=+|-+)[ \t]*$/;
const DELIMITER_ROW = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const blank = (text: string) => text.trim() === '';
const indentOf = (text: string) => /^[ \t]*/.exec(text)![0].replaceAll('\t', '    ').length;

/** The prose of one Markdown file. */
export function proseIn(file: string, source: string): Hardcoded[] {
  const lines = source.split(/\r\n|\n|\r/).map((text, i) => ({ text, line: i + 1, column: 1 }));
  // Front matter is data, not prose.
  if (lines[0]?.text === '---') {
    const end = lines.findIndex((l, i) => i > 0 && (l.text === '---' || l.text === '...'));
    if (end > 0) lines.splice(0, end + 1);
  }
  const found: Hardcoded[] = [];
  blocks(lines, 'paragraph', file, found);
  return found;
}

/**
 * The prose in `lines`, each piece pushed to `found`: a paragraph is said as `where`, so a list item's
 * paragraphs are items. A list item or a quote is read again as lines of its own.
 */
function blocks(lines: Line[], where: string, file: string, found: Hardcoded[]): void {
  let asked: Asked = { ignore: false, allow: {} };
  const say = (first: Line, raw: string, as: string, skip = asked) => {
    if (skip.ignore) return;
    const text = proseOf(raw);
    if (text === undefined) return;
    const column = first.column + indentOf(first.text);
    const allow = Object.keys(skip.allow).length > 0 ? { allow: { ...skip.allow } } : {};
    found.push({ file, line: first.line, column, text, where: as, via: 'doc', ...allow });
  };
  let i = 0;
  while (i < lines.length) {
    const first = lines[i]!;
    const { text } = first;
    if (blank(text)) {
      asked = { ignore: false, allow: {} };
      i++;
      continue;
    }
    const fence = FENCE.exec(text);
    if (fence !== null) {
      const mark = fence[1]!;
      const close = new RegExp(`^ {0,3}${mark[0] === '`' ? '`' : '~'}{${mark.length},}[ \\t]*$`);
      i++;
      while (i < lines.length && !close.test(lines[i]!.text)) i++;
      i++;
      asked = { ignore: false, allow: {} };
      continue;
    }
    const mdx = file.endsWith('.mdx');
    if (/^ {0,3}<!--/.test(text) || (mdx && MDX_COMMENT.test(text))) {
      // A comment asks of the block below it: `prosebook-ignore` passes it by, `prosebook-allow` exempts it. MDX
      // takes no HTML comment, so there it's `{/* … */}`.
      const end = /^ {0,3}<!--/.test(text) ? '-->' : '*/}';
      let comment = text;
      while (!comment.includes(end) && i + 1 < lines.length) comment += `\n${lines[++i]!.text}`;
      i++;
      if (/prosebook-ignore\b/.test(comment)) asked = { ...asked, ignore: true };
      for (const [, rule, why] of comment.matchAll(ALLOW_COMMENT)) asked = { ...asked, allow: { ...asked.allow, [rule!]: why!.trim() } };
      continue;
    }
    const raw = RAW_BLOCK.exec(text);
    if (raw !== null) {
      // `<script>`, `<style>`, `<pre>` and `<textarea>` run to their closing tag, blank lines and all.
      const close = new RegExp(`</${raw[1]}>`, 'i');
      while (i < lines.length && !close.test(lines[i]!.text)) i++;
      i++;
      asked = { ignore: false, allow: {} };
      continue;
    }
    if (mdx && MDX_CODE.test(text)) {
      // An import or export runs to its end: past blank lines while a bracket is open.
      for (let depth = 0; i < lines.length && (depth > 0 || !blank(lines[i]!.text)); i++) depth += bracketsIn(lines[i]!.text);
      asked = { ignore: false, allow: {} };
      continue;
    }
    const container = CONTAINER.exec(text);
    if (container !== null) {
      // A container's fence, `:::warning Title` or `:::`: its title a heading, its body read as blocks.
      const title = container[1]!.replace(/^\[(.*)\]$/, '$1');
      if (!blank(title)) say({ ...first, column: first.column + text.indexOf(container[1]!) }, title, 'heading');
      asked = { ignore: false, allow: {} };
      i++;
      continue;
    }
    if (indentOf(text) >= 4 || HTML_BLOCK.test(text)) {
      // Indented code, an HTML block or MDX's code, which runs to the next blank line.
      while (i < lines.length && !blank(lines[i]!.text)) i++;
      asked = { ignore: false, allow: {} };
      continue;
    }
    const heading = HEADING.exec(text);
    if (heading !== null) {
      const words = text
        .slice(heading[0].length)
        .replace(/(?:^|[ \t]+)#+[ \t]*$/, '')
        .replace(/[ \t]*\{(?:#[\w-]+|\/\*\s*#[\w-]+\s*\*\/)\}[ \t]*$/, '');
      say({ ...first, column: first.column + heading[0].length - indentOf(text) }, words, 'heading');
      asked = { ignore: false, allow: {} };
      i++;
      continue;
    }
    if (BREAK.test(text) || REFERENCE.test(text)) {
      i++;
      continue;
    }
    if (QUOTE.test(text)) {
      const inner: Line[] = [];
      for (; i < lines.length && !blank(lines[i]!.text); i++) {
        const l = lines[i]!;
        const marker = QUOTE.exec(l.text)?.[0] ?? '';
        // A callout's marker, `[!NOTE]`, is no prose.
        const rest = l.text.slice(marker.length).replace(/^\[![A-Za-z]+\][ \t]*$/, '');
        inner.push({ text: rest, line: l.line, column: l.column + marker.length });
      }
      if (!asked.ignore) nested(inner, 'quote', file, found, asked);
      asked = { ignore: false, allow: {} };
      continue;
    }
    if (ITEM.test(text)) {
      i = list(lines, i, file, found, asked);
      asked = { ignore: false, allow: {} };
      continue;
    }
    if (text.includes('|') && DELIMITER_ROW.test(lines[i + 1]?.text ?? '') && lines[i + 1]!.text.includes('-')) {
      const rows = [first];
      for (i += 2; i < lines.length && !blank(lines[i]!.text) && lines[i]!.text.includes('|'); i++) rows.push(lines[i]!);
      rows.forEach((row, r) => {
        for (const cell of cellsOf(row)) say(cell, cell.text, r === 0 ? 'header' : 'cell');
      });
      asked = { ignore: false, allow: {} };
      continue;
    }
    // A paragraph: its lines to a blank one or a block that interrupts it.
    const para = [first];
    for (i++; i < lines.length; i++) {
      const next = lines[i]!.text;
      if (SETEXT.test(next)) {
        say(first, para.map((l) => l.text).join('\n'), 'heading');
        i++;
        para.length = 0;
        break;
      }
      if (blank(next) || interrupts(next)) break;
      para.push(lines[i]!);
    }
    if (para.length > 0) say(first, para.map((l) => l.text).join('\n'), where);
    asked = { ignore: false, allow: {} };
  }
}

/** Lines read as blocks of their own, the comments above them asking of every piece. */
function nested(lines: Line[], where: string, file: string, found: Hardcoded[], asked: Asked): void {
  const from = found.length;
  blocks(lines, where, file, found);
  if (Object.keys(asked.allow).length === 0) return;
  for (const place of found.slice(from)) place.allow = { ...asked.allow, ...place.allow };
}

/** Whether a line starts a block, which ends a paragraph above it. */
function interrupts(text: string): boolean {
  if (FENCE.test(text) || HEADING.test(text) || BREAK.test(text) || QUOTE.test(text) || HTML_BLOCK.test(text) || CONTAINER.test(text))
    return true;
  // An ordered list interrupts a paragraph only from 1, and an empty item none.
  const item = ITEM.exec(text);
  return item !== null && !blank(text.slice(item[0].length)) && (/^[-*+]$/.test(item[2]!) || /^1[.)]$/.test(item[2]!));
}

/**
 * A list from line `i`: each item's lines, its marker taken off and its continuation lines' indent,
 * read as blocks of their own. Gives back the line after it.
 */
function list(lines: Line[], i: number, file: string, found: Hardcoded[], asked: Asked): number {
  while (i < lines.length) {
    const first = lines[i]!;
    const item = ITEM.exec(first.text);
    if (item === null) break;
    const content = item[0].length;
    const task = /^\[[ xX]\][ \t]+/.exec(first.text.slice(content))?.[0].length ?? 0;
    const inner: Line[] = [{ text: first.text.slice(content + task), line: first.line, column: first.column + content + task }];
    let lazy = !blank(inner[0]!.text);
    for (i++; i < lines.length; i++) {
      const l = lines[i]!;
      if (blank(l.text)) {
        inner.push({ ...l, text: '' });
        lazy = false;
        continue;
      }
      if (indentOf(l.text) >= content) {
        const cut = Math.min(content, /^ */.exec(l.text)![0].length);
        inner.push({ text: l.text.slice(cut), line: l.line, column: l.column + cut });
        lazy = true;
        continue;
      }
      // A paragraph's line may run on unindented, until a block starts.
      if (lazy && !interrupts(l.text) && !ITEM.test(l.text)) {
        inner.push(l);
        continue;
      }
      break;
    }
    while (inner.length > 0 && blank(inner.at(-1)!.text)) inner.pop();
    if (!asked.ignore) nested(inner, 'item', file, found, asked);
    // A blank line ends the list unless the next item follows it.
    if (i < lines.length && !ITEM.test(lines[i]!.text)) break;
  }
  return i;
}

/** A table row's cells, each where its text starts. A `|` escaped, or in a code span, is the cell's. */
function cellsOf(row: Line): Line[] {
  const cells: Line[] = [];
  let start = 0;
  let ticks = 0;
  const text = row.text;
  const push = (end: number) => {
    const raw = text.slice(start, end);
    const lead = /^\s*/.exec(raw)![0].length;
    cells.push({ text: raw.trim(), line: row.line, column: row.column + start + lead });
  };
  for (let at = 0; at < text.length; at++) {
    const c = text[at];
    if (c === '\\') {
      at++;
    } else if (c === '`') {
      ticks ^= 1;
    } else if (c === '|' && ticks === 0) {
      if (text.slice(0, at).trim() !== '') push(at);
      start = at + 1;
    }
  }
  if (text.slice(start).trim() !== '') push(text.length);
  return cells.filter((c) => c.text !== '');
}

/**
 * A block's Markdown as the words it shows: code spans and URLs kept as written, for `docMessageOf`;
 * links, emphasis and HTML tags leaving their words, images and footnote marks nothing. Nothing where
 * no word is left, or what is left reads as code.
 */
export function proseOf(markdown: string): string | undefined {
  const kept: string[] = [];
  const keep = (text: string) => `${kept.push(text) - 1}`;
  let text = markdown
    // Code first: nothing in a span is Markdown.
    .replace(/(`+)([\s\S]+?)\1(?!`)/g, (_, ticks: string, code: string) => keep(`${ticks}${code.replace(/\s+/g, ' ')}${ticks}`))
    .replace(/<kbd>([\s\S]*?)<\/kbd>/gi, (_, key: string) => keep(`\`${key}\``))
    .replace(/\\([!-/:-@[-`{-~])/g, (_, c: string) => keep(c))
    .replace(/<((?:https?|mailto):[^\s>]+)>/g, (_, url: string) => keep(url))
    .replace(/!\[[^\]]*\](?:\([^)]*\)|\[[^\]]*\])?/g, '')
    .replace(/\[\^[^\]]+\]/g, '')
    .replace(/\[([^\]]+)\](?:\((?:[^()\s]|\([^)]*\))*(?:\s+"[^"]*")?\)|\[[^\]]*\])/g, '$1')
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?[A-Za-z][\w-]*(?:\s[^>]*)?\/?>/g, '');
  for (const mark of ['\\*\\*', '__', '~~', '\\*']) text = text.replace(new RegExp(`${mark}(?=\\S)([\\s\\S]*?\\S)${mark}`, 'g'), '$1');
  text = text.replace(/(?<![\p{L}\p{N}])_(?=\S)([\s\S]*?\S)_(?![\p{L}\p{N}])/gu, '$1');
  text = decodeEntities(text)
    .replace(/[ \t]*\\?\n[ \t]*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(\d+)/g, (_, n: string) => kept[Number(n)]!);
  return /\p{L}/u.test(wordsOfDoc(text)) && !looksLikeCode(text) ? text : undefined;
}
