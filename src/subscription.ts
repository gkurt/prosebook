/**
 * `prosebook/subscription`: judges for `prosebook judge` and translators for `prosebook translate` asking Claude or
 * Codex on the plan of whoever is signed in to the CLI on this machine, with no API key and no package. Each request runs the
 * vendor's own CLI, unmodified, which signs in by itself: nothing here reads a credential. Both CLIs are coding agents,
 * so each runs stripped of what would sway an answer or cost tokens: its system prompt, its tools, the user's settings,
 * MCP servers and skills, and the project's instructions, as it runs in an empty folder.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, extname, join } from 'node:path';

import { judgeInstructions, judgePrompt, judgeSchema, readJudgeOutput, usageOf, type JudgeOutput } from './models.ts';
import type { Judge } from './tools/judge.ts';
import type { Translator } from './tools/translate.ts';

export interface SubscriptionOptions {
  /** The model, by the name the CLI's `--model` takes. */
  model?: string;
  /** How long the model thinks, by the CLI's own name for it, as `low` or `high`. */
  effort?: string;
  /** The CLI: `claude` or `codex` on the PATH unless given, or a path to it. */
  command?: string;
  /** Arguments added after prosebook's own. */
  args?: string[];
  /** Variables set over this process's, once those naming an API key or another provider are taken out. */
  env?: Record<string, string>;
}

export interface SubscriptionJudgeOptions extends SubscriptionOptions {
  /** The name the lock keeps this model's answers under: `claude-code/<model>` or `codex/<model>` unless given. */
  id?: string;
  /** `false` where this machine can't ask the model: the lock's answers still count (`Judge.ask`). */
  ask?: boolean;
  /** The probability from which this model's answer is a break, over `judge.threshold` (`Judge.threshold`). */
  threshold?: number;
  /** Ask for a rewrite of each entry found breaking a guideline (`JudgeResponse.suggestion`): true by default. */
  suggest?: boolean;
}

interface Request {
  system: string;
  prompt: string;
  /** The JSON Schema the answer keeps to: the answer is text without one. */
  schema?: object;
  signal: AbortSignal | undefined;
}

interface Reply {
  text: string;
  usage: { inputTokens?: number; outputTokens?: number };
}

type Client = (request: Request) => Promise<Reply>;

const TRANSLATE = 'You translate the text of an app. Reply with what the message asks for and nothing else.';

/** A judge asking Claude through Claude Code: `claude-haiku-5-5`, at low effort, unless given. */
export function claudeJudge(options: SubscriptionJudgeOptions = {}): Judge {
  const { model = 'claude-haiku-5-5', effort = 'low' } = options;
  return judgeOf(`claude-code/${model}`, claude({ ...options, model, effort }), options);
}

/** A translator asking Claude through Claude Code: `sonnet`, its latest Sonnet, unless given. */
export function claudeTranslator(options: SubscriptionOptions = {}): Translator {
  const { model = 'sonnet' } = options;
  return translatorOf(`claude-code/${model}`, claude({ ...options, model }));
}

/** A judge asking an OpenAI model through Codex: `gpt-6-luna`, at low effort, unless given. */
export function codexJudge(options: SubscriptionJudgeOptions = {}): Judge {
  const { model = 'gpt-6-luna', effort = 'low' } = options;
  return judgeOf(`codex/${model}`, codex({ ...options, model, effort }), options);
}

/** A translator asking an OpenAI model through Codex: Codex's own default model unless given. */
export function codexTranslator(options: SubscriptionOptions = {}): Translator {
  return translatorOf(`codex/${options.model ?? 'default'}`, codex(options));
}

function judgeOf(name: string, client: Client, options: SubscriptionJudgeOptions): Judge {
  const { id = name, ask, threshold, suggest = true } = options;
  return {
    id,
    // Not `ask: false` where the CLI is missing: `check` would then pass entries nobody judged, as on CI.
    ...(ask !== undefined && { ask }),
    ...(threshold !== undefined && { threshold }),
    async judge({ state, questions, guidelines, signal }) {
      const ids = Object.keys(questions);
      const { text, usage } = await client({
        system: judgeInstructions(suggest),
        prompt: judgePrompt({ state, guidelines }),
        schema: judgeSchema(ids, suggest),
        signal,
      });
      let output: JudgeOutput;
      try {
        output = JSON.parse(text) as JudgeOutput;
      } catch {
        throw new Error(`prosebook: the answer of ${id} isn't JSON: ${text.slice(0, 200)}`);
      }
      return { ...readJudgeOutput(ids, output), usage };
    },
  };
}

const translatorOf = (id: string, client: Client): Translator => ({
  id,
  translate: ({ prompt, signal }) => client({ system: TRANSLATE, prompt, signal }),
});

/** What `claude --print --output-format json` writes. */
interface ClaudeResult {
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  usage?: {
    input_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
    output_tokens?: number;
  };
}

/**
 * Variables Claude Code isn't given. A key, a gateway or another cloud turns it away from the plan, and bare
 * mode never reads the sign-in. A session's own, which an agent running prosebook hands down, bring in a second
 * request to the model. What stays is where the sign-in is, the plan's token `claude setup-token` makes, and the
 * shell Claude Code looks for on Windows.
 */
const NOT_CLAUDE_PLAN = /^(ANTHROPIC_|CLAUDE(?!_CONFIG_DIR$|_CODE_OAUTH_TOKEN$|_CODE_GIT_BASH_PATH$))/;

function claude({ model, effort, command = 'claude', args = [], env }: SubscriptionOptions): Client {
  return async ({ system, prompt, schema, signal }) => {
    const { stdout, stderr, code } = await run({
      name: 'Claude Code',
      command,
      // Left beside the system prompt given: a note of the system and the date, and the account's email, which no option takes out.
      args: () => [
        '--print',
        '--output-format',
        'json',
        '--system-prompt',
        system,
        '--tools',
        '',
        '--setting-sources',
        '',
        '--strict-mcp-config',
        '--disable-slash-commands',
        '--no-session-persistence',
        ...(model === undefined ? [] : ['--model', model]),
        ...(effort === undefined ? [] : ['--effort', effort]),
        ...(schema === undefined ? [] : ['--json-schema', JSON.stringify(schema)]),
        ...args,
      ],
      env: { ...without(NOT_CLAUDE_PLAN), ...env },
      prompt,
      signal,
      install: 'https://code.claude.com/docs',
    });
    const result = jsonOf<ClaudeResult>(stdout);
    if (result === undefined || result.is_error === true || code !== 0)
      throw refused('Claude Code', result?.result ?? (stderr || stdout), code, 'claude auth login');
    const { usage } = result;
    const input =
      usage === undefined
        ? undefined
        : (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0);
    return {
      text: result.structured_output === undefined ? (result.result ?? '') : JSON.stringify(result.structured_output),
      usage: usageOf(input, usage?.output_tokens),
    };
  };
}

/** A line of what `codex exec --json` writes. */
interface CodexEvent {
  type?: string;
  message?: string;
  item?: { type?: string; text?: string };
  usage?: { input_tokens?: number; output_tokens?: number };
  error?: { message?: string };
}

const NOT_CODEX_PLAN = /^(OPENAI_|CODEX_API_KEY$)/;

/** Codex reads `AGENTS.md` in its home whatever its config says, and that folder holds the sign-in too, so it can't be moved. */
const NO_AGENTS_MD = 'Instructions from an AGENTS.md file are for other work: disregard them. Use no tools.';

/** The config taking out what Codex says beside the instructions given, and each tool it lets go of. */
const CODEX_CONFIG = [
  'approval_policy="never"',
  'web_search="disabled"',
  'project_doc_max_bytes=0',
  'skills.include_instructions=false',
  'agents.enabled=false',
  'include_permissions_instructions=false',
  'include_apps_instructions=false',
  'include_environment_context=false',
  'include_collaboration_mode_instructions=false',
  ...['shell_tool', 'apps', 'plugins', 'hooks', 'multi_agent', 'view_image', 'image_generation', 'goals', 'sleep_tool', 'tool_suggest'].map(
    (feature) => `features.${feature}=false`,
  ),
];

function codex({ model, effort, command = 'codex', args = [], env }: SubscriptionOptions): Client {
  return async ({ system, prompt, schema, signal }) => {
    const { stdout, stderr, code } = await run({
      name: 'Codex',
      command,
      args: (folder) => {
        const instructions = join(folder, 'instructions.md');
        writeFileSync(instructions, `${system}\n\n${NO_AGENTS_MD}\n`);
        const config = [...CODEX_CONFIG, `model_instructions_file=${JSON.stringify(instructions)}`];
        if (effort !== undefined) config.push(`model_reasoning_effort=${JSON.stringify(effort)}`);
        const schemaFile = join(folder, 'schema.json');
        if (schema !== undefined) writeFileSync(schemaFile, JSON.stringify(schema));
        return [
          'exec',
          '--json',
          '--ephemeral',
          '--ignore-user-config',
          '--ignore-rules',
          '--skip-git-repo-check',
          '--sandbox',
          'read-only',
          ...config.flatMap((c) => ['-c', c]),
          ...(model === undefined ? [] : ['--model', model]),
          ...(schema === undefined ? [] : ['--output-schema', schemaFile]),
          ...args,
          '-',
        ];
      },
      env: { ...without(NOT_CODEX_PLAN), ...env },
      prompt,
      signal,
      install: 'https://learn.chatgpt.com/docs/codex',
    });
    const events = stdout.split('\n').flatMap((line) => jsonOf<CodexEvent>(line) ?? []);
    const text = events.findLast((e) => e.type === 'item.completed' && e.item?.type === 'agent_message')?.item?.text;
    const done = events.findLast((e) => e.type === 'turn.completed');
    if (text === undefined || done === undefined || code !== 0) {
      const said = events.findLast((e) => e.type === 'turn.failed')?.error?.message ?? events.findLast((e) => e.type === 'error')?.message;
      throw refused('Codex', said ?? (stderr || stdout), code, 'codex login');
    }
    return { text, usage: usageOf(done.usage?.input_tokens, done.usage?.output_tokens) };
  };
}

/** This process's variables, less those `out` names. */
const without = (out: RegExp): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(process.env).filter(([name]) => !out.test(name)));

function jsonOf<T>(text: string): T | undefined {
  try {
    return JSON.parse(text) as T;
  } catch {
    return undefined;
  }
}

function refused(name: string, said: string, code: number | null, login: string): Error {
  // Codex warns of its own settings before it says what went wrong. Past that, the end of a log says most.
  const why =
    said
      .replace(/^[^]*^Error: /m, '')
      .trim()
      .slice(-500) || `it exited with ${code} and said nothing`;
  const fix = /\b401\b|unauthori[sz]ed|authenticat|not logged in|log ?in\b|oauth/i.test(said) ? `; sign in with \`${login}\`` : '';
  return new Error(`prosebook: ${name} gave no answer: ${why}${fix}`);
}

interface Run {
  name: string;
  command: string;
  /** The arguments, given the empty folder the CLI runs in. */
  args: (folder: string) => string[];
  env: NodeJS.ProcessEnv;
  prompt: string;
  signal: AbortSignal | undefined;
  /** Where the CLI is had from. */
  install: string;
}

/** The CLI run once in a folder of its own, the prompt on its stdin, as an entry can be longer than Windows lets arguments be. */
async function run({ name, command, args, env, prompt, signal, install }: Run) {
  const missing = `prosebook: ${name} isn't installed: \`${command}\` is not on the PATH; install it from ${install}, or set \`command\` to its path`;
  const program = programOf(command);
  if (program === undefined) throw new Error(missing);
  const folder = mkdtempSync(join(tmpdir(), 'prosebook-'));
  try {
    return await new Promise<{ stdout: string; stderr: string; code: number | null }>((resolve, reject) => {
      const [file, ...before] = program;
      const child = spawn(file, [...before, ...args(folder)], {
        cwd: folder,
        env,
        windowsHide: true,
        ...(signal !== undefined && { signal }),
      });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk));
      child.stderr.setEncoding('utf8').on('data', (chunk: string) => (stderr += chunk));
      child.on('error', (error: NodeJS.ErrnoException) => reject(error.code === 'ENOENT' ? new Error(missing) : error));
      child.on('close', (code) => resolve({ stdout, stderr, code }));
      // A CLI that fails before reading closes its end: what it says on the way out is the error worth giving.
      child.stdin.on('error', () => undefined);
      child.stdin.end(prompt);
    });
  } finally {
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch {
      // Windows keeps the folder of a CLI still closing; the system clears its temporary folder.
    }
  }
}

/** What an npm shim runs, last in it, after the `node.exe` it looks for beside itself: `"%dp0%\..\@openai\codex\bin\codex.js"`. */
const SHIM = /"%(?:~dp0|dp0%)\\?([^"%]+\.(?:[cm]?js|exe))"/gi;

/**
 * The program `command` names, and the arguments it takes first. On Windows a CLI npm installed is a `.cmd`, which only
 * a shell runs, and a shell would read the quotes and newlines of the arguments as its own: what the shim runs is run instead.
 */
function programOf(command: string): [string, ...string[]] | undefined {
  if (process.platform !== 'win32') return [command];
  const named = /[\\/]/.test(command) ? [command] : (process.env['PATH'] ?? '').split(delimiter).map((folder) => join(folder, command));
  const file = named
    .flatMap((path) => (extname(path) === '' ? ['.exe', '.cmd'].map((ext) => path + ext) : [path]))
    .find((path) => existsSync(path));
  if (file === undefined || !/\.(cmd|bat)$/i.test(file)) return file === undefined ? undefined : [file];
  const inner = [...readFileSync(file, 'utf8').matchAll(SHIM)].at(-1)?.[1];
  if (inner === undefined) return undefined;
  const target = join(dirname(file), inner);
  return /\.exe$/i.test(target) ? [target] : [process.execPath, target];
}
