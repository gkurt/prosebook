#!/usr/bin/env node
/**
 * The `prosebook` command. Each subcommand is a function of the resolved config; `check` runs the
 * ones CI needs in one go.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';

import { moreKeys } from './runtime/formats.ts';
import { cloudUrl, signIn, signOut, tokenFromEnv, whoIsSignedIn, type Me } from './session.ts';
import { scanSources, watchCatalog } from './tools/bundle.ts';
import {
  CatalogError,
  entryLocator,
  loadCatalog,
  previewOf,
  SCHEMA_LINE,
  whereOf,
  type Catalog,
  type Message,
  type Problem,
} from './tools/catalog.ts';
import { CONFIG_FILES, loadConfig, pathsFrom, type Paths, type ResolvedConfig } from './tools/config.ts';
import { docFiles, docsOf, fixDocs, PathsError } from './tools/docs.ts';
import { applyFixes, importTranslations } from './tools/entry.ts';
import { exportOf, type ExchangeFormat } from './tools/exchange.ts';
import { applyExtract, planExtract } from './tools/extract.ts';
import { findEntries } from './tools/find.ts';
import { generate, render } from './tools/generate.ts';
import {
  approve,
  askedOf,
  brokenKeys,
  judgeCatalog,
  modelsAsked,
  unanswered,
  verdictsOf,
  type JudgeStats,
  type Suggestions,
  type Verdicts,
} from './tools/judge.ts';
import { isGuideline, lint, type Finding } from './tools/lint.ts';
import { changeOf, readLock, serializeLock, type Lock, type StaleTranslation } from './tools/lock.ts';
import { applyMigrate, planMigrate } from './tools/migrate.ts';
import { applyRename, planMerge, planRename, type MergePlan } from './tools/rename.ts';
import { reviewMarkdown, reviewOf, reviewText } from './tools/review.ts';
import { SarifReport, type SarifResult } from './tools/sarif.ts';
import {
  inPaths,
  isReferenced,
  isText,
  scan,
  sourceFiles,
  unscanned,
  whereOf as hardcodedWhere,
  type Formatted,
  type ScanResult,
} from './tools/scan.ts';
import { lintScanned, scannedMessages, type PlacedFinding } from './tools/scanned.ts';
import { bundlerOf, setUp } from './tools/setup.ts';
import { SYNTAX_NAME } from './tools/syntax.ts';
import { fixTestText, testTextIn } from './tools/tests.ts';
import { todoOf } from './tools/todo.ts';
import { translateLocale } from './tools/translate.ts';

const HELP = `prosebook: every string your app shows, in one typed catalog

Usage: prosebook <command> [options]

Commands:
  init                    Create a config and a first catalog file, install deictic for the copy
                          inspector, and add prosebook to the bundler's config  (--no-install)
  generate                Compile the catalog into typed modules  (--check: fail if out of date, --watch)
  lint [paths]            Check the messages and their translations against the writing rules, those
                          in the files and folders named where paths are given
                          (--fix: write the fixes the rules know, such as spellings and …;
                          --fix --unsafe: also merge each group of duplicate entries into one,
                          and write the rewrites a judge suggested);
                          with catalog: false in the config, the text scan finds in code instead;
                          with --docs, the prose of the Markdown files named, or of the config's docs
                          (--strict: fail on a warning too)
  status                  Translation coverage and stale translations per locale  (--strict, --verbose)
  accept <locale> [keys]  Mark stale translations as still right  (--all for every stale one)
  todo <locale>           Print the missing and stale entries of a locale, ready to translate
                          (--prompt: as a prompt for a model, saying how to reply)
  export <locale> [file]  Write the entries todo lists as XLIFF 2.0 or JSON, for a translation tool
                          (--all: every entry; the format from the file's extension, or --format)
  import <locale> [file]  Write translations from todo's YAML filled in, a model's reply to --prompt,
                          or a tool's XLIFF or JSON (stdin without a file); each is checked first,
                          and one that fails is left out
  translate [locales]     Translate the missing and stale entries of each locale named, or of every
                          locale, through the config's translate.model: the model gets what todo
                          --prompt says, and its reply is checked as import checks one
  scan                    Find hardcoded text in JSX, numbers, dates and lists formatted in code, catalog
                          keys no code reads, reads whose key a pruned build can't see, and tests
                          saying the copy's words where they could read it by key
                          (--strict: fail on any of them; --lint: hold the hardcoded text to the
                          writing rules too; --fix: rewrite those tests to read prosebook/test)
  extract [paths]         Move hardcoded JSX text into the catalog and rewrite the code to read it
                          (dry run unless --write; --area <name> puts every entry in one area)
  migrate <1|2>           Rewrite the catalog and translations in ICU MessageFormat (1) or MessageFormat 2
                          (dry run unless --write)
  diff [base]             The copy changed since a git revision (HEAD by default): each entry's words
                          as a word diff, the translations it left stale, and the lint's findings on
                          them  (--format markdown: for a pull request's comment)
  find <words>            The entries saying those words, to read one before adding another
                          (--kind, --surface: only entries in that role)
  rename <from> <to>      Rename a key and the keys under it, or a whole area, in the catalog, every
                          translation, the lock and the code that names it  (dry run unless --write)
  judge [paths]           Hold each entry to the guidelines no rule can check, through the config's
                          judge models, asking only of entries the lock has no verdict on as they are
                          now, and of those in the files named where paths are given; says the
                          time, tokens and cost  (--check: ask nothing, and fail on any entry not
                          judged; --docs: the docs' prose, as lint reads it)
  approve [keys]          Pass entries as written against the rules they break and their guidelines,
                          whatever the rules or the models say, until they change  (--all: every
                          entry breaking one; --locale, and --rule for one rule). With catalog:
                          false, name text in code by its words or as file:line; with --docs,
                          the docs' prose the same way
  login                   Sign in to Prosebook's cloud in the browser, for cloudJudge and cloudTranslator
                          from prosebook/cloud  (--no-browser: only print the address)
  logout                  Sign out, and forget the token login saved
  whoami                  Who is signed in, and what's left of this month's allowance
  check                   generate --check, lint and status --strict together, for CI: fails on
                          entries not judged as written (judge.unjudged: 'warn' to warn instead),
                          and warns of reads whose key a pruned build can't see and of tests
                          saying the copy's words

Options:
  --root <dir>            Project root (default: the current directory)
  --docs                  With lint, judge and approve: the prose of Markdown files instead of the copy,
                          those the paths name or else the config's docs
  --format <text|sarif>   With lint, scan, status, judge and check: sarif writes a SARIF 2.1.0 log to stdout
                          for code scanning, and the usual text to stderr
  --format <xliff|json>   With export: the file's format (XLIFF by default on stdout)
  --format <markdown>     With diff: Markdown, for a pull request's comment
  -h, --help              Show this help
  -v, --version           Show the version
`;

const SARIF_COMMANDS = ['lint', 'scan', 'status', 'judge', 'check'];
/** The commands that read a project not set up yet, as its text in code: what `npx prosebook lint` runs in any codebase. */
const UNSET_COMMANDS = ['lint', 'scan'];

/**
 * The config at `root`. A project with no config file and no catalog has nothing for `lint` and `scan` to
 * read but the text in its code, so they read that, under the strict rules, and say so: one command
 * says what prosebook makes of a codebase before anything is installed or written.
 */
async function configAt(root: string, command: string, docs: boolean): Promise<ResolvedConfig> {
  const loaded = await loadConfig(root);
  const setUp = loaded.inCode || existsSync(loaded.catalog) || CONFIG_FILES.some((f) => existsSync(join(root, f)));
  if (setUp || !UNSET_COMMANDS.includes(command)) return loaded;
  unset = true;
  err(
    docs
      ? 'prosebook: no config and no catalog here, so the docs are read under the strict rules. A config with `catalog: false` and `docs` keeps them read so, and lets `prosebook approve` pass text as written.\n'
      : 'prosebook: no config and no catalog here, so the text in the code is read, under the strict rules. `prosebook init` starts a catalog, and a config with `catalog: false` keeps the text in the code.\n',
  );
  // A project with no `src` keeps its code somewhere under its root.
  const dirs = [existsSync(join(root, 'src')) ? 'src' : '.'];
  return loadConfig(root, { catalog: false, lint: { extends: 'strict' }, scan: { dirs } });
}
/** Whether `configAt` read a project with no config and no catalog, where `approve` has no lock to write to. */
let unset = false;

/** The commands with nothing to do under `catalog: false`: `lint`, `judge`, `approve`, `scan` and `check` read the text in code. */
const CATALOG_COMMANDS = [
  'generate',
  'gen',
  'status',
  'accept',
  'todo',
  'export',
  'import',
  'translate',
  'extract',
  'migrate',
  'diff',
  'rename',
  'find',
];
const EXCHANGE_FORMATS: Record<string, ExchangeFormat> = { xliff: 'xliff', xlf: 'xliff', json: 'json' };

/** What the checks that aren't lint rules hold the project to, for the rules in a SARIF log. */
const RULES = {
  catalog: 'The catalog and its translations parse, and each translation keeps the placeholders of its source.',
  'out-of-date': 'The generated modules match the catalog: run `prosebook generate`.',
  'missing-translation': 'Every locale translates every entry.',
  'stale-translation': 'A translation was made from the source text as it is now.',
  'hardcoded-text': 'Text a person reads comes from the catalog, not from a literal in JSX.',
  'unused-key': 'Code reads every catalog key.',
  'formatted-in-code': "Numbers, dates and lists are formatted by the copy, in its locale and the config's named formats.",
  'unseen-read': 'Every read names its key where a build can see it, so pruning keeps its message.',
  'test-text': 'A test finds the copy by key, through prosebook/test, not by the words the catalog says now.',
  allow: "An entry's exemption names a rule the entry breaks, and says why in a sentence.",
};

/** The commands `--docs` turns to the docs. */
const DOCS_COMMANDS = ['lint', 'judge', 'approve'];

/**
 * The config `--docs` reads: the docs the command names, as `docs` takes them, or else the config's.
 * `approve` names entries, so its docs are the files its `file:line`s name, beside the config's.
 * Nothing, said why, where it has none to read.
 */
function docsConfig(config: ResolvedConfig, command: string, rest: string[]): ResolvedConfig | undefined {
  if (!DOCS_COMMANDS.includes(command)) {
    err(`prosebook: --docs works with ${DOCS_COMMANDS.join(', ')}`);
    return undefined;
  }
  const named = command === 'approve' ? rest.flatMap((r) => /^(.+\.mdx?):\d+(?::\d+)?$/.exec(r)?.[1] ?? []) : rest;
  const given = pathsFrom(config.root, named);
  const docs =
    command === 'approve'
      ? { include: [...new Set([...config.docs.include, ...given.include])], exclude: config.docs.exclude }
      : named.length > 0
        ? given
        : config.docs;
  if (docs.include.length === 0) {
    err(`prosebook: --docs reads Markdown files: name them, prosebook ${command} --docs README.md docs, or set docs in the config`);
    return undefined;
  }
  return { ...config, docs };
}

/** Text for people. Under `--format sarif` stdout holds only the log, so this goes to stderr. */
let out = (s = '') => process.stdout.write(`${s}\n`);
const err = (s = '') => process.stderr.write(`${s}\n`);

/** The options only some commands read, each refused elsewhere rather than passed by unread. */
const OPTION_COMMANDS = {
  rule: ['approve'],
  locale: ['approve'],
  kind: ['find'],
  surface: ['find'],
  area: ['extract'],
  'no-browser': ['login'],
};

/** The arguments, or undefined once a line says what's wrong with them: Node's own error is a stack trace. */
function argsOf(argv: string[]) {
  try {
    return parseArgs({
      args: argv,
      allowPositionals: true,
      options: OPTIONS,
    });
  } catch (e) {
    if (!(e instanceof TypeError) || !String((e as { code?: unknown }).code).startsWith('ERR_PARSE_ARGS')) throw e;
    err(`prosebook: ${e.message.split('. ')[0]}: prosebook --help lists the options`);
    return undefined;
  }
}

async function main(argv: string[]): Promise<number> {
  const args = argsOf(argv);
  if (args === undefined) return 1;
  const { values, positionals } = args;
  if (values.version === true) {
    out(tool().version);
    return 0;
  }
  const [command, ...rest] = positionals;
  if (values.help || command === undefined) {
    out(HELP);
    return 0;
  }
  for (const [option, commands] of Object.entries(OPTION_COMMANDS)) {
    if (values[option as keyof typeof OPTION_COMMANDS] === undefined || commands.includes(command)) continue;
    err(`prosebook: ${command} takes no --${option}, which only ${commands.join(', ')} reads`);
    return 1;
  }
  return run(command, rest, values);
}

const OPTIONS = {
  root: { type: 'string' },
  check: { type: 'boolean' },
  watch: { type: 'boolean' },
  strict: { type: 'boolean' },
  verbose: { type: 'boolean' },
  all: { type: 'boolean' },
  write: { type: 'boolean' },
  fix: { type: 'boolean' },
  unsafe: { type: 'boolean' },
  lint: { type: 'boolean' },
  prompt: { type: 'boolean' },
  area: { type: 'string' },
  locale: { type: 'string' },
  rule: { type: 'string' },
  kind: { type: 'string' },
  surface: { type: 'string' },
  format: { type: 'string' },
  docs: { type: 'boolean' },
  'no-install': { type: 'boolean' },
  'no-browser': { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

async function run(command: string, rest: string[], values: NonNullable<ReturnType<typeof argsOf>>['values']): Promise<number> {
  if (command === 'export') {
    if (values.format !== undefined && EXCHANGE_FORMATS[values.format] === undefined) {
      err(`prosebook: export writes xliff or json, not "${values.format}"`);
      return 1;
    }
  } else if (command === 'diff') {
    if (values.format !== undefined && values.format !== 'text' && values.format !== 'markdown') {
      err(`prosebook: diff writes text or markdown, not "${values.format}"`);
      return 1;
    }
  } else if (values.format !== undefined && values.format !== 'text' && values.format !== 'sarif') {
    err(`prosebook: --format is text or sarif, not "${values.format}"`);
    return 1;
  }
  const report = values.format === 'sarif' ? new SarifReport() : undefined;
  if (report !== undefined) {
    if (!SARIF_COMMANDS.includes(command)) {
      err(`prosebook: --format sarif works with ${SARIF_COMMANDS.join(', ')}`);
      return 1;
    }
    out = err;
  }
  const root = values.root ?? process.cwd();
  if (command === 'init') return init(root, values['no-install'] !== true);
  if (command === 'login') return runLogin(root, values['no-browser'] !== true);
  if (command === 'logout') return runLogout();
  if (command === 'whoami') return runWhoami();
  const loaded = await configAt(root, command, values.docs === true);
  if (loaded.inCode && CATALOG_COMMANDS.includes(command)) {
    err(`prosebook: ${command} reads the catalog, and catalog is false in the config: set catalog to a folder to use it`);
    return 1;
  }
  const docs = values.docs === true;
  const config = docs ? docsConfig(loaded, command, rest) : loaded;
  if (config === undefined) return 1;
  // Without --docs, the paths lint and judge take scope them to the entries in those files.
  const scope = !docs && (command === 'lint' || command === 'judge') && rest.length > 0 ? pathsFrom(config.root, rest) : undefined;
  let code: number;
  try {
    switch (command) {
      case 'generate':
      case 'gen':
        if (values.watch) return watchMode(config);
        return runGenerate(config, values.check === true);
      case 'lint':
        code = runLint(config, report, values.fix === true, values.unsafe === true, docs, scope, values.strict === true);
        break;
      case 'status':
        code = runStatus(config, values.strict === true, values.verbose === true, report);
        break;
      case 'accept':
        return runAccept(config, rest, values.all === true);
      case 'todo':
        return runTodo(config, rest[0], values.prompt === true);
      case 'export':
        return runExport(config, rest[0], rest[1], values.format, values.all === true);
      case 'import':
        return runImport(config, rest[0], rest[1]);
      case 'translate':
        return await runTranslate(config, rest);
      case 'scan':
        code = runScan(config, values.strict === true, values.lint === true, values.fix === true, report);
        break;
      case 'extract':
        return runExtract(config, rest, values.write === true, values.area);
      case 'migrate':
        return runMigrate(config, rest[0], values.write === true);
      case 'diff':
        return runDiff(config, rest[0] ?? 'HEAD', values.format === 'markdown');
      case 'rename':
        return runRename(config, rest[0], rest[1], values.write === true);
      case 'find':
        return runFind(config, rest.join(' '), values.kind, values.surface);
      case 'judge':
        code = await runJudge(config, values.check === true, docs, report, scope);
        break;
      case 'approve':
        return runApprove(config, rest, values.all === true, values.locale, values.rule, docs);
      case 'check': {
        if (config.inCode) {
          code = failedSteps({ lint: runLint(config, report) !== 0, judge: checkUnjudged(config) });
          break;
        }
        const steps = {
          'generate --check': runGenerate(config, true, report) !== 0,
          lint: runLint(config, report) !== 0,
          'status --strict': runStatus(config, true, false, report) !== 0,
        };
        runUnseen(config, 'warning', report);
        runTestText(config, loadCatalog(config, undefined, { partial: true }), 'warning', false, report);
        code = failedSteps({ ...steps, judge: checkUnjudged(config) });
        break;
      }
      default:
        err(`prosebook: no command "${command}"\n`);
        out(HELP);
        return 1;
    }
  } catch (e) {
    if (e instanceof PathsError) {
      for (const problem of e.problems) err(`error ${problem}`);
      return 1;
    }
    if (!(e instanceof CatalogError)) throw e;
    reportProblems(config, e.problems, report);
    err(`\n${e.problems.filter((p) => p.severity === 'error').length} error(s) in the catalog.`);
    code = 1;
  }
  if (report !== undefined) process.stdout.write(`${JSON.stringify(report.toJSON(config.root, tool()), null, 2)}\n`);
  return code;
}

/** `check`'s exit code, its last line naming the steps that failed, as their own output can scroll far above. */
function failedSteps(steps: Record<string, boolean>): number {
  const failed = Object.keys(steps).filter((step) => steps[step]);
  if (failed.length === 0) return 0;
  err(`\ncheck failed on ${failed.join(', ')}: each says why above`);
  return 1;
}

function tool() {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string; homepage: string };
  return { name: 'prosebook', version: pkg.version, informationUri: pkg.homepage };
}

function reportProblems(config: ResolvedConfig, problems: Problem[], report?: SarifReport) {
  for (const p of problems) err(`${p.severity === 'error' ? 'error' : 'warn '} ${whereOf(p)}: ${p.message}`);
  if (report === undefined) return;
  const locate = entryLocator(config.root);
  report.rule('catalog', RULES.catalog);
  for (const p of problems) {
    report.add({
      rule: 'catalog',
      level: p.severity === 'error' ? 'error' : 'warning',
      message: p.message,
      file: p.file,
      ...(p.file !== undefined && p.key !== undefined ? locate(p.file, p.key) : {}),
    });
  }
}

const errorsIn = (catalog: Catalog) => catalog.problems.filter((p) => p.severity === 'error');

/** Said once per run, as `check` renders the catalog for each of its parts. */
let saidErrors = false;

/**
 * The catalog rendered with each broken entry left out, so one entry being edited doesn't stop the
 * rest from being generated and checked. Its errors are reported, once, and fail the command.
 */
function rendered(config: ResolvedConfig, report?: SarifReport) {
  const generated = render(config, undefined, { partial: true });
  sayErrors(config, generated.catalog, report);
  return generated;
}

function sayErrors(config: ResolvedConfig, catalog: Catalog, report?: SarifReport) {
  const problems = errorsIn(catalog);
  if (saidErrors || problems.length === 0) return;
  saidErrors = true;
  reportProblems(config, problems, report);
  err(`${problems.length} error(s) in the catalog: those entries are left out until they're fixed.\n`);
}

/**
 * What a command's last line adds where errors left something out, named, since the errors themselves go to stderr,
 * which a pipe or a tail of the output drops: without it the line reads as a pass.
 */
function leftOut(catalog: Catalog): string {
  const broken = [...new Set(errorsIn(catalog).map(whereOf))];
  if (broken.length === 0) return '';
  const more = broken.length > NAMED_LEFT_OUT ? ` and ${broken.length - NAMED_LEFT_OUT} more` : '';
  return `, with ${broken.length} left out for errors: ${broken.slice(0, NAMED_LEFT_OUT).join(', ')}${more}`;
}
const NAMED_LEFT_OUT = 3;

function rel(config: ResolvedConfig, path: string) {
  return relative(config.root, path).replaceAll('\\', '/');
}

function runGenerate(config: ResolvedConfig, check: boolean, report?: SarifReport): number {
  const { changed, catalog, stale } = generate(config, { check, partial: true });
  const broken = errorsIn(catalog).length > 0 ? 1 : 0;
  // Warnings first, then the errors with what they mean.
  reportProblems(
    config,
    catalog.problems.filter((p) => p.severity !== 'error'),
    report,
  );
  sayErrors(config, catalog, report);
  const staleCount = [...stale.values()].reduce((n, s) => n + s.size, 0);
  const summary = `${catalog.messages.length} messages, ${catalog.locales.length + 1} locale(s)${staleCount > 0 ? `, ${staleCount} stale translation(s)` : ''}`;
  if (check) {
    if (changed.length === 0) {
      out(`prosebook: generated files are up to date (${summary})${leftOut(catalog)}`);
      return broken;
    }
    // A catalog file is listed for its schema line, which generate adds.
    const why = (p: string) =>
      dirname(p) === config.catalog && p.endsWith('.yaml')
        ? `its first line isn't \`${SCHEMA_LINE}\`, so editors can't find the schema`
        : 'out of date';
    err(
      `prosebook: out of date, run \`prosebook generate\`:\n  ${changed.map((p) => `${rel(config, p)}${why(p) === 'out of date' ? '' : `: ${why(p)}`}`).join('\n  ')}`,
    );
    report?.rule('out-of-date', RULES['out-of-date']);
    for (const p of changed)
      report?.add({ rule: 'out-of-date', level: 'error', message: `${why(p)}: run \`prosebook generate\``, file: rel(config, p) });
    return 1;
  }
  // A dev server may have written them a moment before, so "nothing changed" would mislead.
  out(
    `prosebook: ${changed.length === 0 ? 'the generated files are current' : `wrote ${changed.length} file(s)`} (${summary})${leftOut(catalog)}`,
  );
  return broken;
}

function watchMode(config: ResolvedConfig): Promise<number> {
  const failed = (e: unknown) => {
    if (e instanceof CatalogError) reportProblems(config, e.problems);
    else err(String(e));
  };
  const regenerate = () => {
    saidErrors = false;
    try {
      runGenerate(config, false);
    } catch (e) {
      failed(e);
    }
  };
  regenerate();
  // An edit to the config regenerates with the edit.
  watchCatalog(
    config,
    undefined,
    (next) => {
      config = next;
      regenerate();
    },
    failed,
  );
  out('prosebook: watching the catalog for changes');
  return new Promise(() => {});
}

function runLint(
  config: ResolvedConfig,
  report?: SarifReport,
  fix = false,
  unsafe = false,
  docs = false,
  scope?: Paths,
  strict = false,
): number {
  if (unsafe && !fix) {
    err('prosebook: --unsafe goes with --fix: prosebook lint --fix --unsafe');
    return 1;
  }
  if (config.inCode || docs) {
    if (fix && !docs) {
      err('prosebook: --fix writes to the catalog, and catalog is false: edit the text in the code');
      return 1;
    }
    if (fix && unsafe) {
      err("prosebook: --unsafe writes a judge's rewrites into the catalog: in the docs, write them yourself");
      return 1;
    }
    let messages = entriesOf(config, docs);
    if (fix) {
      const { fixed, skipped, files } = fixDocs(config, scoped(config, messages, scope));
      if (fixed > 0) out(`prosebook: fixed ${fixed} finding(s) in ${plural(files.length, 'file')}`);
      if (skipped > 0)
        err(`${skipped} fix(es) couldn't be placed in the Markdown by their words, as one across emphasis: make them by hand`);
      messages = entriesOf(config, docs);
    }
    const read = scoped(config, messages, scope);
    const findings = lintEntries(config, messages, docs, report, (f) => inScope(f.file, scope));
    const errors = findings.filter((f) => f.severity === 'error').length;
    const passes = read.length === 1 ? 'passes' : 'pass';
    if (findings.length === 0)
      out(`prosebook: ${plural(read.length, 'string')} in the ${docs ? 'docs' : 'code'} ${passes} the writing rules`);
    else sayTotals(findings, messages, unset ? UNSET_HINT : SCANNED_HINT, docs ? ' in the docs' : '', strict);
    return errors > 0 || (strict && findings.length > 0) ? 1 : 0;
  }
  let { catalog } = rendered(config, report);
  const read = scoped(config, catalog.messages, scope);
  // The whole catalog is linted, as `duplicate` compares entries, and only the findings in scope kept.
  const linted = () =>
    lint(catalog.messages, config, catalog.messages, verdictsOf(config, catalog.messages, readLock(config.lock))).filter((f) =>
      inScope(f.file, scope),
    );
  let findings = linted();
  if (fix) {
    // A judge's rewrite is a guess, written only with --unsafe; the rules' fixes are mechanical.
    const { fixed, problems } = applyFixes(config, catalog, unsafe ? findings : findings.filter((f) => f.unsafe !== true));
    if (problems.length > 0) {
      reportProblems(config, problems, report);
      err('The fixes would break the catalog, so nothing was written.');
      return 1;
    }
    if (fixed > 0) {
      out(`prosebook: fixed ${fixed} finding(s); run prosebook generate to compile them`);
      ({ catalog } = rendered(config, report));
      findings = linted();
    }
  }
  if (unsafe) {
    const plan = planMerge(config, (m) => filesOf(m).some((file) => inScope(file, scope)));
    if (plan.problems.length > 0) {
      reportProblems(config, plan.problems, report);
      err('The merges would break the catalog, so nothing was merged.');
      return 1;
    }
    printMerges(plan);
    if (plan.merged.length > 0) {
      applyRename(plan);
      ({ catalog } = rendered(config, report));
      findings = linted();
    }
  }
  reportFindings(config, findings, report);
  const errors = findings.filter((f) => f.severity === 'error').length;
  const fixable = findings.filter((f) => f.fix !== undefined && f.unsafe !== true).length;
  const rewritable = new Set(findings.filter((f) => f.suggestion !== undefined).map((f) => `${f.locale}\u0000${f.key}`)).size;
  const unneeded = findings.filter((f) => f.unallow !== undefined).length;
  const broken = errorsIn(catalog).length;
  if (findings.length === 0) {
    out(`prosebook: ${read.length} messages pass the writing rules${leftOut(catalog)}`);
  } else {
    sayTotals(
      findings,
      catalog.messages,
      'Fix the string, or add `allow: { <rule>: <why> }` where the rule is wrong about it.',
      '',
      strict || broken > 0,
    );
    if (fixable > 0) err(`${fixable} of them can be fixed with prosebook lint --fix.`);
    const rewrites = `${rewritable} entr${rewritable === 1 ? 'y has' : 'ies have'} a judge's rewrite`;
    if (rewritable > 0) err(`${rewrites}: read it, then write it with prosebook lint --fix --unsafe.`);
    const exemptions = `${unneeded} exemption${unneeded === 1 ? ' is' : 's are'} no longer needed`;
    if (unneeded > 0) err(`${exemptions}: prosebook lint --fix --unsafe removes them.`);
    if (broken > 0) err(`This still fails${leftOut(catalog)}`);
  }
  return errors + broken > 0 || (strict && findings.length > 0) ? 1 : 0;
}

function printMerges(plan: MergePlan): void {
  for (const { into, removed } of plan.merged) out(`prosebook: merged ${removed.join(', ')} into ${into}`);
  for (const { keys, why } of plan.skipped) err(`warn  left ${keys.join(', ')} apart: ${why}`);
  const named = plan.code.reduce((n, c) => n + c.count, 0);
  if (named > 0) out(`prosebook: rewrote ${named} reference(s) in ${plan.code.length} code file(s)`);
  for (const { file, line, prefix } of plan.prefixed)
    err(`warn  ${file}:${line} reads a key through \`${prefix}\`, which may reach a merged one: read the one kept there by hand`);
}

/** The findings, each on its line, and in the SARIF log. */
function reportFindings(config: ResolvedConfig, findings: Finding[], report?: SarifReport): void {
  sarifFindings(config, printFindings(config, findings), report);
}

/** Findings placed on their lines, in the SARIF log, each said with its entry's key or, in code, its words. */
function sarifFindings(
  config: ResolvedConfig,
  placed: (Finding & { line: number; column: number })[],
  report?: SarifReport,
  inCode = false,
): void {
  if (report === undefined) return;
  for (const [name, { rule }] of Object.entries(config.lint.rules)) report.rule(name, rule.description);
  report.rule('allow', RULES.allow);
  for (const f of placed) {
    report.add({
      rule: f.rule,
      level: f.severity === 'error' ? 'error' : 'warning',
      message: `${inCode ? `"${f.key}"` : f.key}: ${f.message}`,
      file: f.file,
      line: f.line,
      column: f.column,
    });
  }
}

const SCANNED_HINT =
  'Fix the string, mark it `prosebook-allow <rule>: <why>` where the rule is wrong about it, or run `prosebook approve <file>:<line>` to pass it as written until it changes.';
/** With no config, `approve` has no lock to write: the config comes first. */
const UNSET_HINT =
  'Fix the string, or mark it `prosebook-allow <rule>: <why>` where the rule is wrong about it. To pass strings as written with `prosebook approve <file>:<line>`, add a prosebook.config.ts with `catalog: false` first.';

/** Words `sentence-case` finds capitalized this many times or more are likely names. */
const NAME_AT = 3;

/**
 * The count of errors and warnings, then each rule's, most first, so a first run reads as what to
 * fix or turn off; that warnings alone pass, which a CI job adding the lint would miss; and the words
 * capitalized often enough to be names, for `lint.properNouns`. A word `messages` also write in
 * lowercase is a Title Case label's, not a name: "Pipeline Name" beside "the pipeline".
 */
function sayTotals(findings: readonly Finding[], messages: readonly Message[], hint: string, what = '', fails = false): void {
  const errors = findings.filter((f) => f.severity === 'error').length;
  err(`\n${errors} error(s), ${findings.length - errors} warning(s)${what}. ${hint}`);
  const byRule = new Map<string, number>();
  for (const f of findings) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + 1);
  if (byRule.size > 1) {
    const counts = [...byRule].sort(([a, m], [b, n]) => (n === m ? (a < b ? -1 : 1) : n - m));
    err(`By rule: ${counts.map(([rule, n]) => `${rule} ${n}`).join(', ')}.`);
  }
  if (errors === 0 && !fails)
    err("Warnings alone exit 0: to fail CI on a rule, set it to 'error' under lint.rules, or run lint --strict to fail on any.");
  // Counted by string: text in code is found at every place it stands.
  const named = new Map<string, Set<string>>();
  for (const f of findings) {
    const word = f.rule === 'sentence-case' ? /^"([^"]+)" is capitalized/.exec(f.message)?.[1] : undefined;
    if (word !== undefined) named.set(word, (named.get(word) ?? new Set()).add(f.key));
  }
  const lower = new Set(messages.flatMap((m) => m.text.match(/(?<![\p{L}\p{N}])\p{Ll}[\p{L}\p{N}]*/gu) ?? []));
  const names = [...named]
    .map(([w, keys]) => [w, keys.size] as const)
    .filter(([w, n]) => n >= NAME_AT && !lower.has(w.toLowerCase()))
    .sort(([a, m], [b, n]) => (n === m ? (a < b ? -1 : 1) : n - m));
  if (names.length > 0) {
    err(
      `Capitalized in ${NAME_AT} or more strings, so likely names: lint: { properNouns: [${names.map(([w]) => JSON.stringify(w)).join(', ')}] } stops these findings.`,
    );
  }
}

/** The text in code held to the rules, each finding said at every place its words stand. */
function reportScanned(config: ResolvedConfig, findings: PlacedFinding[], report?: SarifReport): void {
  const broken = brokenGuidelines(config, findings);
  for (const f of findings) {
    const said = broken.has(f) ? broken.get(f) : `[${f.rule}] ${f.message}`;
    if (said !== undefined)
      err(`${f.severity === 'error' ? 'error' : 'warn '} ${f.file}:${f.line}:${f.column} ${f.where}"${f.key}": ${said}`);
  }
  sayGuidelines(config, findings);
  sarifFindings(config, findings, report, true);
}

/**
 * The lint's findings on the entries, the catalog's or under `catalog: false` the code's, held to the
 * lock's approvals and verdicts and reported; `only` keeps some of them.
 */
function lintEntries(
  config: ResolvedConfig,
  messages: Message[],
  docs: boolean,
  report?: SarifReport,
  only: (f: Finding) => boolean = () => true,
): Finding[] {
  const verdict = verdictsOf(config, messages, lockFor(config, docs));
  // Text in code and the docs' prose stand where they're written, each entry linted apart.
  const placed = messages.filter((m) => m.places !== undefined);
  const entries = messages.filter((m) => m.places === undefined);
  const found: Finding[] = [];
  if (entries.length > 0) {
    found.push(...lint(entries, config, entries, verdict).filter(only));
    reportFindings(config, found, report);
  }
  if (placed.length > 0) {
    const scanned = lintScanned(placed, config, verdict).filter(only);
    reportScanned(config, scanned, report);
    found.push(...scanned);
  }
  return found;
}

const JUDGE_OFF =
  'prosebook: judge is off: set judge.models in the config, as cloudJudge from prosebook/cloud or decisionJudge from prosebook/ai makes one';

/** Whether a file is in the scope paths give `lint` and `judge`: every file is without any. */
const inScope = (file: string, scope: Paths | undefined) => scope === undefined || inPaths(file, scope);

/** The files an entry is in: the catalog's, its translations', and where text in code or the docs stands. */
const filesOf = (m: Message) => [m.file, ...[...m.translations.values()].map((t) => t.file), ...(m.places ?? []).map((p) => p.file)];

/**
 * The entries in the scope's files: the catalog's, a translation's, or where text in code or the docs
 * stands. A path holding none fails, with what the command reads there instead.
 */
function scoped(config: ResolvedConfig, messages: Message[], scope: Paths | undefined): Message[] {
  if (scope === undefined) return messages;
  const files = [...new Set(messages.flatMap(filesOf))];
  const problems = scope.include
    .filter((path) => !files.some((file) => inPaths(file, { include: [path], exclude: scope.exclude })))
    .map((path) => {
      const dirs = config.scan.dirs.map((d) => relative(config.root, d).replaceAll('\\', '/')).join(', ');
      const instead = holdsDocs(config, path, scope.exclude)
        ? 'it holds docs, which lint reads with --docs'
        : config.inCode
          ? `name files or folders under scan.dirs (${dirs})`
          : 'name catalog or translation files, or a folder of them';
      return `${path} holds no entry the lint reads: ${instead}`;
    });
  if (problems.length > 0) throw new PathsError(problems);
  return messages.filter((m) => filesOf(m).some((file) => inPaths(file, scope)));
}

/** Whether a path names Markdown files, which a command reads only with `--docs`. */
function holdsDocs(config: ResolvedConfig, path: string, exclude: string[]): boolean {
  try {
    return docFiles({ root: config.root, docs: { include: [path], exclude } }).length > 0;
  } catch (e) {
    if (e instanceof PathsError) return false;
    throw e;
  }
}

/** The entries, each in a locale, the lock has no verdict on as they are now. */
function unjudged(config: ResolvedConfig, messages: readonly Message[], docs: boolean) {
  const { judge } = config;
  return judge === undefined ? [] : unanswered(askedOf(config, judge, messages), lockFor(config, docs).judged, modelsAsked(judge));
}

/**
 * The entries the lint reads: the catalog's, or under `catalog: false` the text in code; with `--docs`,
 * the docs' prose instead.
 */
function entriesOf(config: ResolvedConfig, docs: boolean, report?: SarifReport): Message[] {
  if (docs) return docsOf(config);
  if (!config.inCode) return rendered(config, report).catalog.messages;
  const result = scan(config.scan, config.root, unscanned(config));
  sayUnparsed(result);
  return scannedMessages(config, result.hardcoded);
}

/** The files the parser stopped in, whose text past that isn't read. */
function sayUnparsed({ unparsed }: ScanResult): void {
  for (const { file, error } of unparsed)
    err(`${file}: couldn't parse it (${error}): the text past that isn't read; fix the syntax, or name the folder under scan.ignore`);
}

/**
 * The lock as the entries read see it: with `--docs`, the docs' verdicts as its `judged`, kept apart
 * from the copy's, as each run keeps only those of what it read.
 */
function lockFor(config: ResolvedConfig, docs: boolean): Lock {
  const lock = readLock(config.lock);
  return docs ? { ...lock, judged: lock.docs, suggested: lock.docsSuggested } : lock;
}

/** The verdicts, and a run's suggestions, written to the lock: in the docs' sections with `--docs`. */
function writeVerdicts(config: ResolvedConfig, docs: boolean, verdicts: Verdicts, suggestions?: Suggestions): void {
  const lock = readLock(config.lock);
  const kept = suggestions === undefined ? {} : docs ? { docsSuggested: suggestions } : { suggested: suggestions };
  mkdirSync(dirname(config.lock), { recursive: true });
  const text = serializeLock({ ...lock, ...(docs ? { docs: verdicts } : { judged: verdicts }), ...kept });
  // Written beside the lock, then moved over it: a judge run saves as it goes, and one killed mid-write
  // would leave half a lock, which no later run could read.
  const beside = `${config.lock}.tmp`;
  writeFileSync(beside, text);
  try {
    renameSync(beside, config.lock);
  } catch {
    // Windows refuses the move while an editor or a scanner holds the lock open.
    writeFileSync(config.lock, text);
    rmSync(beside, { force: true });
  }
}

/**
 * A signal the first Ctrl+C, or a `kill`, aborts, so a run of requests ends by writing what it has;
 * the listeners are gone once it fires, so a second ends the process as it always did.
 */
function interruptible(): { signal: AbortSignal; release: () => void } {
  const stop = new AbortController();
  const abort = () => stop.abort();
  const release = () => {
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
  };
  process.once('SIGINT', abort);
  process.once('SIGTERM', abort);
  stop.signal.addEventListener('abort', release, { once: true });
  return { signal: stop.signal, release };
}

/** The exit code of a run Ctrl+C ended, as shells have it. */
const INTERRUPTED = 130;

/** An entry as said to people: its key, or text in code and the docs by its words, which a key never has a space in. */
const named = (config: ResolvedConfig, key: string) => (config.inCode || /\s/.test(key) ? `"${key}"` : key);

/**
 * Text in code named as `file:line`, as its words: the key it is approved under. A key, or words,
 * pass as they are.
 */
function keyAt(messages: readonly Message[], name: string): string {
  const at = /^(.+?):(\d+)(?::\d+)?$/.exec(name);
  if (at === null || messages.some((m) => m.key === name)) return name;
  const file = at[1]!.replaceAll('\\', '/').replace(/^\.\//, '');
  const line = Number(at[2]);
  return messages.find((m) => m.places?.some((p) => p.file === file && p.line === line))?.key ?? name;
}

/** `prosebook approve`: the author passes entries as written against the rules they break, until they change. */
function runApprove(
  config: ResolvedConfig,
  keys: string[],
  all: boolean,
  locale: string | undefined,
  rule: string | undefined,
  docs: boolean,
): number {
  const messages = entriesOf(config, docs);
  const lock = lockFor(config, docs);
  const chosen = all ? brokenKeys(config, messages, lock, locale) : keys.map((k) => keyAt(messages, k));
  if (chosen.length === 0) {
    err(
      all
        ? 'prosebook: no entry breaks a rule, as the lint and the lock find it, so none needs approving'
        : `prosebook: name the ${config.inCode || docs ? 'text, or its file:line,' : 'keys'} to approve, or --all`,
    );
    return all ? 0 : 1;
  }
  const options = { ...(locale !== undefined && { locale }), ...(rule !== undefined && { rules: [rule] }) };
  const result = approve(config, messages, lock.judged, chosen, options);
  for (const problem of result.problems) err(`error ${problem}`);
  if (result.approved.length > 0) writeVerdicts(config, docs, result.verdicts);
  for (const { key, rules } of result.approved)
    out(`approved ${named(config, key)} (${locale ?? config.source}) against ${rules.join(', ')}`);
  return result.problems.length > 0 ? 1 : 0;
}

/**
 * The entries `check` finds not judged as written: errors by default (`judge.unjudged`), each named
 * with the guidelines it waits on, since an agent that never runs `prosebook judge` leaves a feature's
 * copy unread by any model. Gives back whether `check` fails on them.
 */
function checkUnjudged(config: ResolvedConfig): boolean {
  const open = unjudged(config, entriesOf(config, false), false);
  if (open.length === 0) return false;
  const one = open.length === 1;
  const fix = 'run prosebook judge, then rewrite or approve what it finds';
  if (config.judge?.unjudged === 'warn') {
    err(`warn  ${open.length} entr${one ? 'y is' : 'ies are'} not judged against the guidelines as written: ${fix}`);
    return false;
  }
  for (const a of open) err(`error ${named(config, a.message.key)} (${a.locale}): not judged on ${[...a.questions.keys()].join(', ')}`);
  err(`${open.length} entr${one ? 'y is' : 'ies are'} not judged against the guidelines as written: ${fix}`);
  return true;
}

async function runJudge(config: ResolvedConfig, check: boolean, docs: boolean, report?: SarifReport, scope?: Paths): Promise<number> {
  if (config.judge === undefined) {
    err(JUDGE_OFF);
    return 1;
  }
  const messages = entriesOf(config, docs, report);
  const read = new Set(scoped(config, messages, scope));
  let failed = false;
  if (check) {
    const open = unjudged(config, messages, docs).filter((a) => read.has(a.message));
    for (const a of open) err(`error ${named(config, a.message.key)} (${a.locale}): not judged on ${[...a.questions.keys()].join(', ')}`);
    if (open.length > 0) {
      err(`${open.length} entr${open.length === 1 ? 'y' : 'ies'} not judged as they are now: run prosebook judge
`);
    }
    failed = open.length > 0;
  } else {
    const lock = lockFor(config, docs);
    const tty = process.stderr.isTTY;
    const progress = judgeProgress(tty);
    const problems = config.inCode || docs ? [] : rendered(config).catalog.problems;
    // In scope, the models are asked of its entries alone; the lock keeps what it said of the rest.
    const only = scope === undefined ? {} : { only: (m: Message) => read.has(m) };
    // Saved as it goes, so a run killed or crashing midway keeps its answers, and the next asks the rest.
    const save = (verdicts: Verdicts, suggestions: Suggestions) => writeVerdicts(config, docs, verdicts, suggestions);
    const interrupt = interruptible();
    const run = await judgeCatalog(config, { messages, problems }, lock, { ...only, progress, save, signal: interrupt.signal });
    interrupt.release();
    if (tty && run.stats.requests + run.failures.length > 0) process.stderr.write('\n');
    save(run.verdicts, run.suggestions);
    for (const { key, locale, model, error } of run.failures) {
      const why = error instanceof Error ? error.message : String(error);
      err(`error ${named(config, key)} (${locale}): ${model} failed: ${why}`);
    }
    const again = 'the answers so far are in the lock, so `prosebook judge` asks only the rest';
    for (const model of run.stopped) err(`prosebook: ${model} failed several requests in a row, so the run asked it no more: ${again}`);
    // A run failing before any answer asked nothing that came back, which the stats would say as the lock having it all.
    if (run.failures.length === 0 || run.stats.requests > 0) sayStats(run.stats);
    if (interrupt.signal.aborted) {
      err(`prosebook: interrupted: ${again}`);
      return INTERRUPTED;
    }
    failed = run.failures.length > 0;
  }
  const findings = lintEntries(config, messages, docs, report, (f) => {
    const rule = config.lint.rules[f.rule]?.rule;
    return rule !== undefined && isGuideline(rule) && inScope(f.file, scope);
  });
  const errors = findings.filter((f) => f.severity === 'error').length;
  if (findings.length > 0) {
    const where =
      config.inCode || docs
        ? 'Rewrite the string, or where the models are wrong about it, run `prosebook approve <file>:<line>` to pass it as written, or mark it `prosebook-allow <rule>: <why>` to pass it for good.'
        : 'Rewrite the string, or where the models are wrong about it, run `prosebook approve <key>` to pass it as written, or add `allow: { <rule>: <why> }` to pass it for good.';
    err(`\n${errors} error(s), ${findings.length - errors} warning(s). ${where}`);
  }
  return failed || errors > 0 ? 1 : 0;
}

const count = (n: number) => n.toLocaleString('en');

/** A span of time as a person reads it in a progress line: `40s`, `3m 05s`, `1h 12m`. */
function span(ms: number): string {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(s / 3600)}h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}m`;
}

/**
 * How a judge run says how far it got: in a terminal, one line rewritten as each request ends, with the time
 * left and the cost so far; elsewhere, as an agent or CI reads the output, a line at each tenth of the run, so
 * a run of thousands of requests isn't silent until it ends.
 */
function judgeProgress(tty: boolean, write = (s: string) => process.stderr.write(s), now = () => performance.now()) {
  const started = now();
  let said = 0;
  return (done: number, total: number, stats: Readonly<JudgeStats>) => {
    const elapsed = now() - started;
    const left = done < total ? `, about ${span((elapsed / done) * (total - done))} left` : '';
    // To a tenth of a cent under ten cents, as a cheap model's run costs a few.
    const cost = stats.requests > stats.unpriced ? `, $${stats.cost.toFixed(stats.cost < 0.1 ? 3 : 2)} so far` : '';
    const line = `prosebook: judged ${count(done)} of ${count(total)} requests (${Math.floor((done / total) * 100)}%)${left}${cost}`;
    if (tty) {
      write(`\r${line}\u001b[K`);
      return;
    }
    const tenth = Math.floor((done / total) * 10);
    if (tenth <= said || done === total) return;
    said = tenth;
    write(`${line}\n`);
  };
}

/** What a run took: the time, the requests and their tokens, and what they cost where it's known. */
function sayStats(stats: JudgeStats): void {
  const seconds = (ms: number) => (ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(1)}s`);
  if (stats.requests === 0) {
    out(`prosebook: the lock judged all ${count(stats.entries)} entries as they are now, so nothing was asked`);
    return;
  }
  const sorted = [...stats.latencies].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)]!;
  out(
    `prosebook: judged ${count(stats.entries - stats.cached)} of ${count(stats.entries)} entries (${count(stats.requests)} requests, ${count(stats.questions)} questions) in ${seconds(stats.ms)}; the lock had the other ${count(stats.cached)}`,
  );
  const cost =
    stats.unpriced === stats.requests
      ? 'cost unknown: give decisionJudge a price'
      : `$${stats.cost.toFixed(stats.cost < 0.01 ? 6 : 4)}${stats.unpriced > 0 ? ` (${count(stats.unpriced)} requests unpriced)` : ''}`;
  out(
    `  ${seconds(median)} a request (median), ${seconds(sorted.at(-1)!)} at most; ${count(stats.inputTokens)} input tokens, ${count(stats.outputTokens)} output; ${cost}`,
  );
  if (stats.suggestions > 0) out(`  ${count(stats.suggestions)} rewrite(s) suggested, which prosebook lint shows`);
}

/** Each finding on its line, placed at its entry's words. */
function printFindings(config: ResolvedConfig, findings: Finding[]) {
  const locate = entryLocator(config.root);
  const placed = findings.map((f) => ({ ...f, ...locate(f.file, f.key, f.at?.start, config.source) }));
  // A problem across entries is said once, at the entry it names; SARIF still has a result per entry.
  const said = new Set<string>();
  const broken = brokenGuidelines(config, placed);
  for (const f of placed) {
    const severity = f.severity === 'error' ? 'error' : 'warn ';
    if (broken.has(f)) {
      const line = broken.get(f);
      if (line !== undefined)
        err(`${severity} ${f.file}:${f.line}:${f.column} ${f.key}${f.locale === config.source ? '' : ` (${f.locale})`}: ${line}`);
      continue;
    }
    if (f.group === undefined) {
      err(`${severity} ${f.file}:${f.line}:${f.column} ${f.key}: [${f.rule}] ${f.message}${f.fix === undefined ? '' : ' (fixable)'}`);
      continue;
    }
    const { key, file, message } = f.group;
    if (said.has(`${f.rule}\u0000${key}`)) continue;
    said.add(`${f.rule}\u0000${key}`);
    const { line, column } = locate(file, key, undefined, config.source);
    err(`${severity} ${file}:${line}:${column} ${key}: [${f.rule}] ${message}`);
  }
  sayGuidelines(config, placed);
  return placed;
}

const isGuidelineFinding = (config: ResolvedConfig, f: Finding) => {
  const rule = config.lint.rules[f.rule]?.rule;
  return rule !== undefined && isGuideline(rule);
};

/**
 * The guidelines the models judged an entry to break, said on one line per entry and severity, which
 * the first of them carries: `[voice/phrases, voice/own-words]`. Each guideline's words, which run
 * long, are said once, after all of them (`sayGuidelines`).
 */
function brokenGuidelines<F extends Finding>(config: ResolvedConfig, findings: readonly F[]): Map<F, string | undefined> {
  const byEntry = new Map<string, F[]>();
  for (const f of findings) {
    if (!isGuidelineFinding(config, f)) continue;
    const id = JSON.stringify([f.file, f.key, f.locale, f.severity, 'line' in f ? f.line : 0]);
    byEntry.set(id, [...(byEntry.get(id) ?? []), f]);
  }
  const lines = new Map<F, string | undefined>();
  for (const [first, ...rest] of byEntry.values()) {
    const suggestion = [first!, ...rest].find((f) => f.suggestion !== undefined)?.suggestion;
    lines.set(
      first!,
      `[${[first!, ...rest].map((f) => f.rule).join(', ')}] breaks ${rest.length === 0 ? 'this guideline' : 'these guidelines'}, the models judge` +
        (suggestion === undefined ? '' : `\n      suggested: ${JSON.stringify(suggestion)}`),
    );
    for (const f of rest) lines.set(f, undefined);
  }
  return lines;
}

/** Each guideline the findings name, with its words, once. */
function sayGuidelines(config: ResolvedConfig, findings: readonly Finding[]): void {
  const named = [...new Set(findings.filter((f) => isGuidelineFinding(config, f)).map((f) => f.rule))].sort();
  if (named.length === 0) return;
  err('\nGuidelines:');
  for (const name of named) err(`  ${name}: ${config.lint.rules[name]!.rule.description}`);
}

function missingKeys(catalog: Catalog, locale: string): string[] {
  return catalog.messages.filter((m) => !m.translations.has(locale)).map((m) => m.key);
}

function runStatus(config: ResolvedConfig, strict: boolean, verbose: boolean, report?: SarifReport): number {
  const { catalog, stale } = rendered(config, report);
  const broken = errorsIn(catalog).length > 0 ? 1 : 0;
  if (report !== undefined) reportStatus(config, catalog, stale, strict ? 'error' : 'warning', report);
  const total = catalog.messages.length;
  if (catalog.locales.length === 0) {
    out(`prosebook: ${total} messages in ${config.source}, no translations yet${leftOut(catalog)}`);
    return broken;
  }
  let incomplete = false;
  out(`${'locale'.padEnd(10)} ${'translated'.padStart(12)} ${'missing'.padStart(8)} ${'stale'.padStart(6)}`);
  for (const locale of catalog.locales) {
    const missing = missingKeys(catalog, locale);
    const staleHere = stale.get(locale) ?? new Map<string, StaleTranslation>();
    const staleKeys = [...staleHere.keys()];
    const done = total - missing.length;
    if (missing.length > 0 || staleKeys.length > 0) incomplete = true;
    const pct = total === 0 ? 100 : Math.floor((done / total) * 100);
    out(
      `${locale.padEnd(10)} ${`${done}/${total} ${String(pct).padStart(3)}%`.padStart(12)} ${String(missing.length).padStart(8)} ${String(staleKeys.length).padStart(6)}`,
    );
    if (verbose) {
      for (const key of missing) out(`  missing ${key}`);
      for (const [key, s] of staleHere) out(`  stale   ${key}: ${changeOf(s)}`);
    }
  }
  if (incomplete && !verbose)
    out('\n`prosebook status --verbose` lists the keys; `prosebook todo <locale>` prints them ready to translate.');
  if (broken > 0) out(`\nprosebook: ${total} messages counted${leftOut(catalog)}`);
  return strict && incomplete ? 1 : broken;
}

function reportStatus(
  config: ResolvedConfig,
  catalog: Catalog,
  stale: Map<string, Map<string, StaleTranslation>>,
  level: 'error' | 'warning',
  report: SarifReport,
) {
  const locate = entryLocator(config.root);
  report.rule('missing-translation', RULES['missing-translation']);
  report.rule('stale-translation', RULES['stale-translation']);
  for (const locale of catalog.locales) {
    for (const m of catalog.messages) {
      if (m.translations.has(locale)) continue;
      const message = `${m.key} has no ${locale} translation: \`prosebook todo ${locale}\` prints it ready to translate`;
      report.add({ rule: 'missing-translation', level, message, file: m.file, ...locate(m.file, m.key) });
    }
    for (const [key, s] of stale.get(locale) ?? []) {
      const file = catalog.messages.find((m) => m.key === key)?.translations.get(locale)?.file;
      if (file === undefined) continue;
      const message = `the ${locale} translation of ${key} was made from an earlier source (${changeOf(s)}): update it, or \`prosebook accept ${locale} ${key}\` if it is still right`;
      report.add({ rule: 'stale-translation', level, message, file, ...locate(file, key) });
    }
  }
}

function runAccept(config: ResolvedConfig, args: string[], all: boolean): number {
  const [locale, ...keys] = args;
  if (locale === undefined || (keys.length === 0 && !all)) {
    err('Usage: prosebook accept <locale> <key>... | prosebook accept <locale> --all');
    return 1;
  }
  const before = rendered(config).stale.get(locale) ?? new Map<string, StaleTranslation>();
  const accepting = all ? new Set(before.keys()) : new Set(keys);
  for (const key of accepting) if (!before.has(key)) err(`warn  ${locale} ${key} is not stale`);
  generate(config, { accept: new Map([[locale, all ? true : new Set(keys)]]), partial: true });
  out(`prosebook: accepted ${[...accepting].filter((k) => before.has(k)).length} translation(s) in ${locale}`);
  return 0;
}

function runTodo(config: ResolvedConfig, locale: string | undefined, prompt: boolean): number {
  if (locale === undefined) {
    err('Usage: prosebook todo <locale> [--prompt]');
    return 1;
  }
  const { catalog, stale } = rendered(config);
  const todo = todoOf(config, catalog, stale.get(locale) ?? new Map(), locale, prompt);
  out(todo.text);
  if (prompt && todo.count > 0) err(`\nHand this to a model, save its reply, and \`prosebook import ${locale} <reply>\`.`);
  return 0;
}

function runExport(
  config: ResolvedConfig,
  locale: string | undefined,
  file: string | undefined,
  named: string | undefined,
  all: boolean,
): number {
  if (locale === undefined) {
    err('Usage: prosebook export <locale> [file] [--all] [--format xliff|json]');
    return 1;
  }
  const format = EXCHANGE_FORMATS[named ?? (file === undefined ? 'xliff' : extname(file).slice(1).toLowerCase())];
  if (format === undefined) {
    err(`prosebook: ${file} is neither .xlf nor .json: name the format with --format xliff or --format json`);
    return 1;
  }
  const { catalog, stale } = rendered(config);
  const exported = exportOf(config, catalog, stale.get(locale) ?? new Map(), locale, format, all);
  if (exported.count === 0) {
    err(`prosebook: ${locale} is complete; --all exports every entry`);
    return 0;
  }
  if (file === undefined) {
    process.stdout.write(exported.text);
    return 0;
  }
  const path = resolve(file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, exported.text);
  out(`prosebook: exported ${exported.count} entr${exported.count === 1 ? 'y' : 'ies'} for ${locale} to ${file}`);
  if (locale !== config.source) out(`Translate them, then \`prosebook import ${locale} ${file}\`.`);
  return 0;
}

function runDiff(config: ResolvedConfig, base: string, markdown: boolean): number {
  const review = reviewOf(config, base);
  if ('problem' in review) {
    err(`prosebook: ${review.problem}`);
    return 1;
  }
  out(markdown ? reviewMarkdown(review) : reviewText(review));
  return 0;
}

function runFind(config: ResolvedConfig, query: string, kind?: string, surface?: string): number {
  if (query.trim() === '') {
    err('Usage: prosebook find <words> [--kind <kind>] [--surface <surface>]');
    return 1;
  }
  const catalog = loadCatalog(config, undefined, { partial: true });
  const found = findEntries(catalog.messages, query, { kind, surface });
  const role = [kind && `kind ${kind}`, surface && `surface ${surface}`].filter(Boolean).join(', ');
  if (found.length === 0) {
    out(`prosebook: no entry says "${query}"${role ? ` as ${role}` : ''}: add one`);
    return 0;
  }
  const locate = entryLocator(config.root);
  const exact = found.filter((f) => f.exact).length;
  out(
    exact > 0
      ? `prosebook: ${exact} entr${exact === 1 ? 'y says' : 'ies say'} "${query}"${role ? ` as ${role}` : ''}: read ${exact === 1 ? 'it' : 'one'} rather than adding another`
      : `prosebook: no entry says "${query}" exactly; the closest:`,
  );
  for (const { message: m } of found) {
    const { line } = locate(m.file, m.key, undefined, config.source);
    const as = [m.kind, m.surface].filter(Boolean).join(', ');
    out(`  ${m.key}${as ? ` (${as})` : ''}: ${previewOf(m)}  ${m.file}:${line}`);
  }
  return 0;
}

function runRename(config: ResolvedConfig, from: string | undefined, to: string | undefined, write: boolean): number {
  if (from === undefined || to === undefined) {
    err('Usage: prosebook rename <from> <to> [--write]: a key and the keys under it, or an area');
    return 1;
  }
  const plan = planRename(config, from, to);
  if (plan.problems.length > 0) {
    reportProblems(config, plan.problems);
    err('\nNothing was renamed.');
    return 1;
  }
  out(`prosebook: ${write ? 'renamed' : 'would rename'} ${plan.keys.size} key(s):`);
  for (const [old, key] of plan.keys) out(`  ${old} → ${key}`);
  const files = [...plan.files].filter(([path]) => !plan.code.some((c) => resolve(config.root, c.file) === path));
  out(`\n${files.length} catalog file(s):`);
  for (const [path, content] of files) out(`  ${rel(config, path)}${content === null ? ' (removed, now empty)' : ''}`);
  const named = plan.code.reduce((n, c) => n + c.count, 0);
  if (named > 0) {
    out(`\n${named} reference(s) in ${plan.code.length} code file(s):`);
    for (const { file, count } of plan.code) out(`  ${file} (${count})`);
  }
  for (const { file, line, prefix } of plan.prefixed)
    err(`warn  ${file}:${line} reads a key through \`${prefix}\`, which may reach a renamed one: rename it there by hand`);
  if (!write) {
    out('\nDry run: run again with --write to rename.');
    return 0;
  }
  applyRename(plan);
  return runGenerate(config, false);
}

function runImport(config: ResolvedConfig, locale: string | undefined, file: string | undefined): number {
  if (locale === undefined || ((file === undefined || file === '-') && process.stdin.isTTY)) {
    err('Usage: prosebook import <locale> <file>, or the reply on stdin');
    return 1;
  }
  const reply = readFileSync(file === undefined || file === '-' ? 0 : resolve(file), 'utf8');
  const { written, unchanged, problems } = importTranslations(config, locale, reply);
  reportProblems(config, problems);
  if (written.length + unchanged.length > 0) {
    // A stale translation given back unchanged was looked at and still holds.
    const stale = rendered(config).stale.get(locale) ?? new Map<string, StaleTranslation>();
    const kept = unchanged.filter((key) => stale.has(key));
    const { catalog } = generate(config, { accept: new Map([[locale, new Set(kept)]]), partial: true });
    out(
      `prosebook: imported ${written.length} translation(s) into ${locale}${kept.length > 0 ? `, and accepted ${kept.length} stale one(s) as still right` : ''}`,
    );
    const imported = new Set(written);
    printFindings(
      config,
      lint(
        catalog.messages.filter((m) => imported.has(m.key)),
        config,
        catalog.messages,
      ).filter((f) => f.locale === locale),
    );
  }
  if (problems.length === 0) return 0;
  err(`\n${problems.length} left out: fix them, or hand these lines back to the model, and import again.`);
  return 1;
}

const TRANSLATE_OFF =
  'prosebook: translate is off: set translate.model in the config, as cloudTranslator from prosebook/cloud or languageTranslator from prosebook/ai makes one; `prosebook todo <locale> --prompt` writes the prompt for a model of your own';

async function runTranslate(config: ResolvedConfig, named: string[]): Promise<number> {
  const translate = config.translate;
  if (translate === undefined) {
    err(TRANSLATE_OFF);
    return 1;
  }
  const locales = named.length > 0 ? named : rendered(config).catalog.locales;
  if (locales.length === 0) {
    err('prosebook: no locale to translate into: name one, `prosebook translate de`');
    return 1;
  }
  const refused = locales.find((l) => l === config.source || l === config.pseudo);
  if (refused !== undefined) {
    err(
      `prosebook: ${refused} is ${refused === config.source ? 'the source' : 'the pseudo-locale'}: translate takes the locales translated into`,
    );
    return 1;
  }
  let failed = false;
  const interrupt = interruptible();
  for (const locale of locales) {
    const done = await translateLocale(config, translate, locale, {
      signal: interrupt.signal,
      progress: (settled, total) => err(`prosebook: ${locale} ${count(settled)} of ${count(total)} entries`),
    });
    for (const { keys, error } of done.failures) {
      const why = error instanceof Error ? error.message : String(error);
      err(`error ${locale}: ${translate.model.id} failed on ${count(keys.length)} entr${keys.length === 1 ? 'y' : 'ies'}: ${why}`);
    }
    if (done.stopped && !interrupt.signal.aborted)
      err(`prosebook: ${done.failures.length} requests failed in a row, so ${locale} stopped there: what was translated is written`);

    if (done.requests === 0) {
      if (done.left.length === 0) out(`prosebook: ${locale} is complete`);
      else failed = true;
      if (interrupt.signal.aborted) break;
      continue;
    }
    reportProblems(config, done.problems);
    const accepted = done.accepted.length > 0 ? `, and accepted ${count(done.accepted.length)} stale one(s) as still right` : '';
    out(`prosebook: translated ${count(done.written.length)} entr${done.written.length === 1 ? 'y' : 'ies'} into ${locale}${accepted}`);
    const cost =
      done.unpriced === done.requests
        ? 'cost unknown: give languageTranslator a price'
        : `$${done.cost.toFixed(done.cost < 0.01 ? 6 : 4)}${done.unpriced > 0 ? ` (${count(done.unpriced)} requests unpriced)` : ''}`;
    out(
      `  ${count(done.requests)} request(s) to ${translate.model.id}; ${count(done.inputTokens)} input tokens, ${count(done.outputTokens)} output; ${cost}`,
    );
    if (done.written.length > 0) {
      const { catalog } = rendered(config);
      const written = new Set(done.written);
      printFindings(
        config,
        lint(
          catalog.messages.filter((m) => written.has(m.key)),
          config,
          catalog.messages,
        ).filter((f) => f.locale === locale),
      );
    }
    if (done.left.length > 0) {
      failed = true;
      err(
        `\n${count(done.left.length)} left without a translation in ${locale}: ${done.left.join(', ')}. \`prosebook todo ${locale}\` lists them.`,
      );
    }
    if (interrupt.signal.aborted) break;
  }
  interrupt.release();
  if (interrupt.signal.aborted) {
    err('prosebook: interrupted: what was translated is written, so `prosebook translate` asks only the rest');
    return INTERRUPTED;
  }
  return failed ? 1 : 0;
}

function reportFormatted(formatted: readonly Formatted[], strict: boolean, report: SarifReport | undefined): void {
  if (report === undefined) return;
  report.rule('formatted-in-code', RULES['formatted-in-code']);
  for (const f of formatted) {
    const message = `${f.code} formats in code: read ${f.fix}, or mark the line \`prosebook-ignore\` (a folder no person reads: scan.ignore)`;
    report.add({ rule: 'formatted-in-code', level: strict ? 'error' : 'warning', message, file: f.file, line: f.line, column: f.column });
  }
}

/** `1 string`, `2 strings`. */
const plural = (n: number, noun: string) => `${count(n)} ${noun}${n === 1 ? '' : 's'}`;

function runScan(config: ResolvedConfig, strict: boolean, lintToo: boolean, fix: boolean, report?: SarifReport): number {
  if (config.inCode) {
    // Every string is in the code, by design: what scan finds is what the lint reads.
    const result = scan(config.scan, config.root, unscanned(config), config.formats, config.source);
    const { hardcoded, formatted, files } = result;
    sayUnparsed(result);
    for (const h of hardcoded) out(`${h.file}:${h.line}:${h.column} ${hardcodedWhere(h)}"${h.text}"`);
    for (const f of formatted) err(`${f.file}:${f.line}:${f.column} formatted in code: ${f.code}: read ${f.fix}`);
    reportFormatted(formatted, strict, report);
    out(
      `prosebook: scanned ${files} file(s): ${plural(hardcoded.length, 'string')}, which prosebook lint holds to the writing rules; ${formatted.length} formatted in code` +
        (formatted.length > 0 ? ': a copy formats in its locale, or mark a deliberate line `prosebook-ignore`' : ''),
    );
    const linted = lintToo ? runLint(config, report) : 0;
    return strict && formatted.length > 0 ? 1 : linted;
  }
  const { catalog } = rendered(config, report);
  const result = scan(config.scan, config.root, unscanned(config), config.formats, config.source);
  sayUnparsed(result);
  for (const h of result.hardcoded) err(`${h.file}:${h.line}:${h.column} hardcoded ${isText(h) ? 'text ' : hardcodedWhere(h)}"${h.text}"`);
  for (const f of result.formatted) err(`${f.file}:${f.line}:${f.column} formatted in code: ${f.code}: read ${f.fix}`);
  const more = new Set(moreKeys(config.formats));
  const unused = catalog.messages.filter((m) => !more.has(m.key) && !isReferenced(m.key, result.refs));
  for (const m of unused) err(`${m.file} ${m.key}: no code reads this key`);
  const unseen = runUnseen(config, strict ? 'error' : 'warning', report);
  const tests = runTestText(config, catalog, strict ? 'error' : 'warning', fix, report);
  if (report !== undefined) {
    const level = strict ? 'error' : 'warning';
    const locate = entryLocator(config.root);
    report.rule('hardcoded-text', RULES['hardcoded-text']);
    report.rule('unused-key', RULES['unused-key']);
    reportFormatted(result.formatted, strict, report);
    for (const h of result.hardcoded) {
      const what = `${hardcodedWhere(h)}"${h.text}"`;
      const message = `${what} is hardcoded: move it into the catalog with \`prosebook extract\`, or mark the line \`prosebook-ignore\``;
      report.add({ rule: 'hardcoded-text', level, message, file: h.file, line: h.line, column: h.column });
    }
    for (const m of unused) {
      const unread: SarifResult = { rule: 'unused-key', level, message: `no code reads ${m.key}: remove the entry`, file: m.file };
      report.add({ ...unread, ...locate(m.file, m.key) });
    }
  }
  const hints = [
    result.hardcoded.length > 0 ? '`prosebook extract` moves the text into the catalog' : '',
    result.hardcoded.length + result.formatted.length > 0
      ? 'mark a deliberate line `prosebook-ignore`, and name a folder no person reads under scan.ignore'
      : '',
  ].filter(Boolean);
  out(
    `prosebook: scanned ${result.files} file(s): ${result.hardcoded.length} hardcoded string(s), ${result.formatted.length} formatted in code, ${unused.length} unused key(s), ${unseen} unseen read(s), ${tests} test(s) saying the copy as text${leftOut(catalog)}` +
      (hints.length > 0 ? `. ${hints.join('; ')}.` : ''),
  );
  let lintErrors = 0;
  if (lintToo) {
    const messages = scannedMessages(config, result.hardcoded);
    // No approvals: a catalog's lock keeps its entries' verdicts, and this text belongs in the catalog.
    const findings = lintScanned(messages, config);
    reportScanned(config, findings, report);
    lintErrors = findings.filter((f) => f.severity === 'error').length;
    if (findings.length > 0) {
      const hint =
        'Fix the string, mark it `prosebook-allow <rule>: <why>` where the rule is wrong about it, or move it into the catalog with `prosebook extract`.';
      sayTotals(findings, messages, hint, ' in the hardcoded text');
    }
  }
  return strict && result.hardcoded.length + result.formatted.length + unused.length + unseen + tests > 0
    ? 1
    : errorsIn(catalog).length + lintErrors > 0
      ? 1
      : 0;
}

/**
 * Literals in tests that say a message of the catalog, which break once the catalog changes: each with
 * the read from `prosebook/test` that finds it by key, written in its place under `--fix`.
 */
function runTestText(config: ResolvedConfig, catalog: Catalog, level: 'error' | 'warning', fix: boolean, report?: SarifReport): number {
  const { found } = testTextIn(config, catalog.messages, catalog.locales);
  let left = found;
  if (fix) {
    const files = Map.groupBy(
      found.filter((f) => f.read !== undefined),
      (f) => f.file,
    );
    for (const [file, inFile] of files) {
      const path = join(config.root, file);
      writeFileSync(path, fixTestText(readFileSync(path, 'utf8'), inFile));
    }
    const written = found.length - (left = found.filter((f) => f.read === undefined)).length;
    if (written > 0) out(`prosebook: ${written} test literal(s) in ${files.size} file(s) now read the catalog through prosebook/test`);
  }
  const named = (h: { key: string; locale: string }) => (h.locale === config.source ? h.key : `${h.key} in ${h.locale}`);
  const fixOf = (f: (typeof found)[number]) =>
    f.read !== undefined
      ? `read ${f.read} from prosebook/test, which follows the catalog (prosebook scan --fix writes it)`
      : f.says.length > 1
        ? 'read the one it means with copy.t or copy.match from prosebook/test'
        : `read it with ${f.says[0]!.locale === config.source ? 'copy' : `copy.in('${f.says[0]!.locale}')`}.match('${f.says[0]!.key}') from prosebook/test, in place of the file's own copy`;
  for (const f of left) {
    err(
      `${level === 'error' ? 'error' : 'warn '} ${f.file}:${f.line}:${f.column} test says "${f.text}", the text of ${f.says.map(named).join(', ')}: ${fixOf(f)}`,
    );
  }
  if (report !== undefined) {
    report.rule('test-text', RULES['test-text']);
    for (const f of left) {
      const message = `"${f.text}" is the text of ${f.says.map(named).join(', ')}, and breaks once the catalog changes it: ${fixOf(f)}`;
      report.add({ rule: 'test-text', level, message, file: f.file, line: f.line, column: f.column });
    }
  }
  return left.length;
}

/**
 * Reads whose key a pruned build can't see, which the bundler plugins fail a build on (`prune:
 * 'strict'`, their default): said here too, so a project learns of one before it builds. A warning
 * unless asked otherwise, since an app that doesn't prune reads keys from variables as it likes.
 */
function runUnseen(config: ResolvedConfig, level: 'error' | 'warning', report?: SarifReport): number {
  const { unseen } = scanSources(config, true);
  const fix =
    'write the key at the read (a literal, `area.${id}`, or a `const` map of keys in the module), or mark the line `prosebook-ignore` where every key it reads is written elsewhere';
  for (const u of unseen) {
    err(
      `${level === 'error' ? 'error' : 'warn '} ${rel(config, u.file)}:${u.line}:${u.column} a pruned build can't see the key ${u.code} reads: ${fix}`,
    );
  }
  if (report !== undefined) {
    report.rule('unseen-read', RULES['unseen-read']);
    for (const u of unseen) {
      const message = `a pruned build can't see the key ${u.code} reads, and would show the key: ${fix}`;
      report.add({ rule: 'unseen-read', level, message, file: rel(config, u.file), line: u.line, column: u.column });
    }
  }
  return unseen.length;
}

const JSX_FILE = /\.[jt]sx$/;

async function runExtract(config: ResolvedConfig, paths: string[], write: boolean, area: string | undefined): Promise<number> {
  const targets = paths.length > 0 ? paths.map((p) => resolve(config.root, p)) : config.scan.dirs;
  for (const target of targets) {
    if (JSX_FILE.test(target) || !existsSync(target) || !statSync(target).isFile()) continue;
    const named = relative(config.root, target).replaceAll('\\', '/');
    err(`warn  ${named}: extract reads JSX, in .tsx and .jsx files, so this one is left as it is: move its text into the catalog by hand`);
  }
  const plan = await planExtract(config, sourceFiles(targets, ['.tsx', '.jsx'], [config.out]), { area });
  const extractions = plan.files.flatMap((f) => f.extractions);
  for (const x of extractions) {
    out(`${x.file}:${x.line}:${x.column}  ${x.where === 'text' ? '' : `${x.where}=`}"${x.message}"`);
    out(`  → ${x.key}${x.reused ? ' (already in the catalog)' : ''}: ${x.replacement.trim()}`);
  }
  for (const w of [...plan.files.flatMap((f) => f.warnings), ...plan.warnings]) err(`warn  ${w}`);
  if (extractions.length === 0) {
    out('prosebook: no hardcoded text to extract');
    return 0;
  }
  const changedFiles = plan.files.filter((f) => f.edits.length > 0).length;
  const areas = [...new Set(plan.entries.map((e) => e.area))].map((a) => `${a}.yaml`);
  const summary = `${extractions.length} string(s) in ${changedFiles} file(s), ${plan.entries.length} new entr${plan.entries.length === 1 ? 'y' : 'ies'}${areas.length > 0 ? ` in ${areas.join(', ')}` : ''}`;
  const untyped =
    plan.untyped.length === 0 ? '' : `, but from the code alone in ${plan.untyped.join(', ')}, which no tsconfig project holds`;
  out(`
Placeholder types: ${plan.types === 'syntax' ? 'read from the code alone (no TypeScript project found)' : `from ${plan.types}${untyped}`}.`);
  if (!write) {
    out(`prosebook: would extract ${summary}. Run again with --write to apply.`);
    return 0;
  }
  applyExtract(config, plan);
  out(`
prosebook: extracted ${summary}.`);
  out('The new entries are marked `TODO(prosebook extract)`: check each key, kind, context and argument, then run `prosebook lint`.');
  return runGenerate(config, false);
}

function runMigrate(config: ResolvedConfig, target: string | undefined, write: boolean): number {
  const to = target === '1' ? 1 : target === '2' ? 2 : undefined;
  if (to === undefined) {
    err('Usage: prosebook migrate <1|2> [--write]');
    return 1;
  }
  if (config.messageFormat === to) {
    out(`prosebook: the catalog is already in ${SYNTAX_NAME[to]}`);
    return 0;
  }
  const plan = planMigrate(config, to);
  const where = (x: { file: string; key: string; locale: string }) =>
    `${x.file} ${x.key}${x.locale === config.source ? '' : ` (${x.locale})`}`;
  for (const r of plan.rewrites) out(`${where(r)}\n  ${r.after.replaceAll('\n', '\n  ')}`);
  for (const c of plan.changed) err(`warn  ${where(c)}: renders differently for ${c.values}: "${c.before}" becomes "${c.after}"`);
  for (const b of plan.blocked) err(`error ${where(b)}: ${b.reason}`);
  if (plan.blocked.length > 0) {
    err(`
prosebook: ${plan.blocked.length} message(s) have no ${SYNTAX_NAME[to]} equivalent. Change them, then migrate again; nothing was written.`);
    return 1;
  }
  const files = new Set(plan.rewrites.map((r) => r.file)).size;
  const summary = `${plan.rewrites.length} message(s) in ${files} file(s) in ${SYNTAX_NAME[to]}`;
  if (!write) {
    out(`
prosebook: would rewrite ${summary}. Run again with --write to apply.`);
    return 0;
  }
  applyMigrate(config, plan);
  out(`
prosebook: rewrote ${summary}.`);
  out(`Now set \`messageFormat: ${to}\` in the config, then run \`prosebook generate\`.`);
  return 0;
}

/**
 * The config `init` writes. A project with no `src` keeps its code under its root, as `configAt` reads it: `scan` reads
 * from there, and the generated modules go beside the catalog, not into a `src` of their own. Next's build refuses the
 * `.js` imports the generated index writes by default, as Turbopack doesn't resolve them to `.ts`.
 */
const sampleConfig = (src: boolean, next: boolean) => `import { defineConfig } from 'prosebook/config';

export default defineConfig({
  catalog: 'copy/catalog',
  locales: 'copy/locales',
  out: '${src ? 'src/copy' : 'copy/generated'}',
  source: 'en',${src ? '' : "\n  // The folders the code is in, which scan and extract read.\n  scan: { dirs: ['.'] },"}${next ? "\n  // Turbopack resolves `./en` to `en.ts`, but not `./en.js`.\n  importExtension: ''," : ''}
  // Write messages in Unicode MessageFormat 2 rather than ICU MessageFormat:
  // messageFormat: 2,
});
`;

// Commented out: entries no code reads yet would be the first thing \`scan\` reported.
const SAMPLE_CATALOG = `${SCHEMA_LINE}
# One entry per string the app shows, keyed <area>.<what it is>. Write yours like these:
#
# app.title:
#   kind: name
#   surface: title
#   context: The app's name, in the window title and the header.
#   en: My app
#
# app.greeting:
#   kind: state
#   surface: status
#   context: Greets the person signed in, at the top of the home page.
#   args:
#     name: the person's first name
#   en: Welcome back, {name}.
`;

async function init(root: string, install: boolean): Promise<number> {
  const configured = CONFIG_FILES.find((f) => existsSync(join(root, f)));
  if (configured === undefined) {
    writeFileSync(join(root, 'prosebook.config.ts'), sampleConfig(existsSync(join(root, 'src')), bundlerOf(root) === 'next'));
    out('created prosebook.config.ts');
  }
  const catalogDir = join(root, 'copy', 'catalog');
  if (!existsSync(catalogDir)) {
    mkdirSync(catalogDir, { recursive: true });
    mkdirSync(join(root, 'copy', 'locales'), { recursive: true });
    writeFileSync(join(catalogDir, 'app.yaml'), SAMPLE_CATALOG);
    out('created copy/catalog/app.yaml');
  }
  await setUp(root, { install, log: out });
  const config = await loadConfig(root);
  // extract reads JSX alone: a Vue, Svelte or Astro app's text moves by hand.
  const jsx = sourceFiles(config.scan.dirs, ['.tsx', '.jsx'], [config.out]).length > 0;
  out('\nNext: write the first entries in copy/catalog/app.yaml (its comments show how)');
  if (jsx) out('or move the text already in your JSX there with `prosebook extract`,');
  out(`then \`prosebook generate\` and \`createCopy(catalog)\` from the generated ${relative(root, config.out).replaceAll('\\', '/')}.`);
  return 0;
}

/** What `login` says to add, where the config doesn't name the cloud's models yet: signing in sends no copy anywhere by itself. */
const CLOUD_CONFIG = `
Next: add the cloud's models to prosebook.config.ts, which then sends them the copy they judge and translate:

  import { cloudJudge, cloudTranslator } from 'prosebook/cloud';

  judge: { models: [cloudJudge()] },
  translate: { model: cloudTranslator() },`;

/** Runs a command that talks to the cloud, a failure said in a line: none of them has a stack worth reading. */
async function withCloud(task: () => Promise<number>): Promise<number> {
  try {
    return await task();
  } catch (error) {
    err(`prosebook: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
}

const sayMe = ({ user, allowance }: Me) => {
  const dollars = (micros: number) => `$${(micros / 1e6).toFixed(2)}`;
  // Rounded down, so what's left is never said as more than it is.
  const left = Math.floor(Math.max(0, allowance.limitMicros - allowance.usedMicros) / 10_000) * 10_000;
  out(`prosebook: signed in to ${new URL(cloudUrl()).host} as ${user.name} (${user.email})`);
  out(`  ${dollars(left)} left of this month's ${dollars(allowance.limitMicros)}, renewed on ${allowance.resetsAt.slice(0, 10)}`);
};

function runLogin(root: string, browser: boolean): Promise<number> {
  return withCloud(async () => {
    if (tokenFromEnv()) {
      err('prosebook: PROSEBOOK_TOKEN is set, and is read over a login: unset it first');
      return 1;
    }
    await signIn(({ code, url }) => {
      out(`Open ${url}\nand check that it shows the code ${code}, then approve it. Waiting…`);
      if (browser) openBrowser(url);
    });
    sayMe(await whoIsSignedIn());
    const config = CONFIG_FILES.map((f) => join(root, f)).find((f) => existsSync(f));
    if (config === undefined || !readFileSync(config, 'utf8').includes('prosebook/cloud')) out(CLOUD_CONFIG);
    return 0;
  });
}

function runLogout(): Promise<number> {
  return withCloud(async () => {
    try {
      out((await signOut()) ? 'prosebook: signed out' : 'prosebook: nobody was signed in');
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      err(`warn  signed out on this machine, but the cloud still holds the session: ${why}`);
    }
    if (tokenFromEnv()) err('warn  PROSEBOOK_TOKEN is still set, and signs in until you unset it');
    return 0;
  });
}

const runWhoami = (): Promise<number> =>
  withCloud(async () => {
    sayMe(await whoIsSignedIn());
    return 0;
  });

/** Opens `url` where there's a browser to see: over SSH and in CI it would open on a screen nobody is at. The address is printed either way. */
function openBrowser(url: string): void {
  if (process.env['SSH_CONNECTION'] || process.env['CI']) return;
  const [command, ...args] =
    process.platform === 'win32'
      ? ['rundll32', 'url.dll,FileProtocolHandler', url]
      : process.platform === 'darwin'
        ? ['open', url]
        : ['xdg-open', url];
  const opener = spawn(command, args, { stdio: 'ignore', detached: true });
  opener.on('error', () => undefined);
  opener.unref();
}

main(process.argv.slice(2)).then(
  (code) => process.exit(code),
  (e: unknown) => {
    err(e instanceof Error ? (e.stack ?? e.message) : String(e));
    process.exit(1);
  },
);
