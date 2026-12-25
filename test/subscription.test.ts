import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';

import { claudeJudge, claudeTranslator, codexJudge, codexTranslator } from 'prosebook/subscription';

const question = { instructions: 'Is it plain?', criteria: { true: 'It is.', false: 'It is not.' } };
const bin = join(import.meta.dir, '.tmp', `subscription-${process.pid}`);
const record = join(bin, 'ran.json');
const reply = join(bin, 'reply.json');

/** A CLI standing in for `claude` or `codex`: it writes down how it was run, and says what the test left for it. */
const FAKE = `#!/usr/bin/env bun
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const files = Object.fromEntries(readdirSync('.').map((name) => [name, readFileSync(name, 'utf8')]));
const stdin = readFileSync(0, 'utf8');
writeFileSync(${JSON.stringify(record)}, JSON.stringify({ args: process.argv.slice(2), env: process.env, cwd: process.cwd(), files, stdin }));
const { out, err = '', code = 0 } = JSON.parse(readFileSync(${JSON.stringify(reply)}, 'utf8'));
process.stderr.write(err);
process.stdout.write(out);
process.exitCode = code;
`;

interface Ran {
  args: string[];
  env: Record<string, string>;
  cwd: string;
  files: Record<string, string>;
  stdin: string;
}

const ENV = {
  PATH: `${bin}${delimiter}${process.env['PATH']}`,
  ANTHROPIC_API_KEY: 'sk-ant',
  CLAUDE_CODE_SIMPLE: '1',
  CLAUDE_CODE_USER_EMAIL: 'someone@example.com',
  CLAUDE_CODE_OAUTH_TOKEN: 'plan',
  OPENAI_API_KEY: 'sk-openai',
  CODEX_API_KEY: 'sk-codex',
};
const before = Object.fromEntries(Object.keys(ENV).map((name) => [name, process.env[name]]));
Object.assign(process.env, ENV);

mkdirSync(bin, { recursive: true });
for (const name of ['claude', 'codex']) {
  // As npm installs one: a script on Unix, and on Windows a shim naming the script.
  writeFileSync(join(bin, name), FAKE);
  chmodSync(join(bin, name), 0o755);
  writeFileSync(join(bin, `${name}.js`), FAKE);
  writeFileSync(
    join(bin, `${name}.cmd`),
    `@ECHO off\r\nIF EXIST "%dp0%\\node.exe" (\r\n  SET "_prog=%dp0%\\node.exe"\r\n)\r\n"%_prog%"  "%dp0%\\${name}.js" %*\r\n`,
  );
}

beforeEach(() => rmSync(record, { force: true }));
afterAll(() => {
  rmSync(bin, { recursive: true, force: true });
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
});

const says = (out: unknown, rest: { err?: string; code?: number } = {}) =>
  writeFileSync(
    reply,
    JSON.stringify({ out: Array.isArray(out) ? out.map((e) => JSON.stringify(e)).join('\n') : JSON.stringify(out), ...rest }),
  );
const ran = () => JSON.parse(readFileSync(record, 'utf8')) as Ran;
/** What a request failed with. */
const failure = (request: Promise<unknown>) =>
  request.then(
    () => 'no failure',
    (error: Error) => error.message,
  );
/** What follows an option in the arguments. */
const after = (args: string[], option: string) => args[args.indexOf(option) + 1];

const codexSaid = (text: string) => [
  { type: 'thread.started', thread_id: 't' },
  { type: 'item.completed', item: { type: 'reasoning', text: 'Hm.' } },
  { type: 'item.completed', item: { type: 'agent_message', text } },
  { type: 'turn.completed', usage: { input_tokens: 20, output_tokens: 6 } },
];

describe('Claude', () => {
  test('judges with the agent stripped: its prompt, tools, settings and servers', async () => {
    says({
      is_error: false,
      result: '',
      structured_output: { answers: { q: 0.8 }, suggestion: 'Say "hi", {name}.' },
      usage: { input_tokens: 3, cache_creation_input_tokens: 4, cache_read_input_tokens: 5, output_tokens: 6 },
    });
    const judge = claudeJudge({ threshold: 0.6 });
    expect(judge).toMatchObject({ id: 'claude-code/claude-haiku-5-5', threshold: 0.6 });
    expect(judge.ask).toBeUndefined();
    const response = await judge.judge({
      state: { message: 'Hi "you"\n%PATH%' },
      questions: { q: question },
      guidelines: ['Copy should be plain.'],
    });
    expect(response).toEqual({
      probabilities: { q: 0.8 },
      suggestion: 'Say "hi", {name}.',
      usage: { inputTokens: 12, outputTokens: 6 },
    });

    const { args, stdin, files, cwd } = ran();
    expect(after(args, '--system-prompt')).toStartWith('You judge one piece of an app');
    expect(after(args, '--tools')).toBe('');
    expect(after(args, '--setting-sources')).toBe('');
    expect(args).toContain('--strict-mcp-config');
    expect(after(args, '--model')).toBe('claude-haiku-5-5');
    expect(after(args, '--effort')).toBe('low');
    expect(JSON.parse(after(args, '--json-schema')!)).toMatchObject({ required: ['answers', 'suggestion'] });
    expect(JSON.parse(stdin)).toMatchObject({ entry: { message: 'Hi "you"\n%PATH%' } });
    // An empty folder, gone afterwards.
    expect(files).toEqual({});
    expect(existsSync(cwd)).toBe(false);
  });

  test('is asked on the plan, not with a key, and without the session prosebook may run in', async () => {
    says({ result: 'ok' });
    await claudeTranslator({ env: { EXTRA: '1' } }).translate({ prompt: 'x', locale: 'de' });
    const { env } = ran();
    expect(env).toMatchObject({ CLAUDE_CODE_OAUTH_TOKEN: 'plan', EXTRA: '1' });
    for (const name of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_SIMPLE', 'CLAUDE_CODE_USER_EMAIL']) expect(env).not.toHaveProperty(name);
  });

  test('translates, the prompt in and the text out', async () => {
    says({ result: '```yaml\ncart.add: In den Warenkorb\n```', usage: { input_tokens: 1, output_tokens: 2 } });
    const translator = claudeTranslator({ args: ['--fallback-model', 'haiku'] });
    expect(translator.id).toBe('claude-code/sonnet');
    expect(await translator.translate({ prompt: 'Translate “these”.', locale: 'de' })).toEqual({
      text: '```yaml\ncart.add: In den Warenkorb\n```',
      usage: { inputTokens: 1, outputTokens: 2 },
    });
    const { args, stdin } = ran();
    expect(stdin).toBe('Translate “these”.');
    expect(args).not.toContain('--json-schema');
    expect(args).not.toContain('--effort');
    expect(args.slice(-2)).toEqual(['--fallback-model', 'haiku']);
  });

  test('says what went wrong, and how to sign in where that is it', async () => {
    says({ is_error: true, result: 'Failed to authenticate: OAuth session expired' }, { code: 1 });
    const request = { state: {}, questions: { q: question }, guidelines: ['Copy should be plain.'] };
    expect(await failure(claudeJudge().judge(request))).toContain(
      'Claude Code gave no answer: Failed to authenticate: OAuth session expired; sign in with `claude auth login`',
    );
    says({ is_error: true, result: "You've hit your limit" }, { code: 1 });
    expect(await failure(claudeJudge().judge(request))).toMatch(/You've hit your limit$/);
  });
});

describe('Codex', () => {
  test('judges with the agent stripped, its instructions and schema in files', async () => {
    says(codexSaid(JSON.stringify({ answers: { q: 0.3 } })), { err: 'WARNING: proceeding' });
    const judge = codexJudge({ suggest: false, id: 'luna' });
    expect(judge.id).toBe('luna');
    expect(await judge.judge({ state: { message: 'Save' }, questions: { q: question }, guidelines: ['Copy should be plain.'] })).toEqual({
      probabilities: { q: 0.3 },
      usage: { inputTokens: 20, outputTokens: 6 },
    });
    const { args, env, files, stdin } = ran();
    expect(files['instructions.md']).toStartWith('You judge one piece of an app');
    expect(files['instructions.md']).toContain('AGENTS.md');
    expect(JSON.parse(files['schema.json']!)).toMatchObject({ required: ['answers'] });
    expect(after(args, '--output-schema')).toEndWith('schema.json');
    expect(after(args, '--model')).toBe('gpt-6-luna');
    for (const option of [
      '--ephemeral',
      '--ignore-user-config',
      'features.shell_tool=false',
      'agents.enabled=false',
      'model_reasoning_effort="low"',
    ])
      expect(args).toContain(option);
    expect(args.at(-1)).toBe('-');
    expect(JSON.parse(stdin)).toMatchObject({ entry: { message: 'Save' } });
    expect(env).not.toHaveProperty('OPENAI_API_KEY');
    expect(env).not.toHaveProperty('CODEX_API_KEY');
  });

  test('translates with Codex’s own default model', async () => {
    says(codexSaid('cart.add: Ajouter'));
    const translator = codexTranslator();
    expect(translator.id).toBe('codex/default');
    expect((await translator.translate({ prompt: 'x', locale: 'fr' })).text).toBe('cart.add: Ajouter');
    expect(ran().args).not.toContain('--model');
    expect(ran().files).not.toHaveProperty('schema.json');
  });

  test('says why a turn failed', async () => {
    says(
      [
        { type: 'error', message: 'Reconnecting' },
        { type: 'turn.failed', error: { message: '401 Unauthorized' } },
      ],
      { code: 1 },
    );
    expect(await failure(codexTranslator().translate({ prompt: 'x', locale: 'fr' }))).toContain(
      'Codex gave no answer: 401 Unauthorized; sign in with `codex login`',
    );
  });
});

test('what a CLI writes before its error is left out', async () => {
  says([], { err: 'WARNING: proceeding\nWarning: -c is deprecated.\nError: Not logged in.\n', code: 1 });
  expect(await failure(codexTranslator().translate({ prompt: 'x', locale: 'fr' }))).toBe(
    'prosebook: Codex gave no answer: Not logged in.; sign in with `codex login`',
  );
});

test('a CLI not installed is said with the fix', async () => {
  expect(await failure(codexTranslator({ command: 'no-such-codex' }).translate({ prompt: 'x', locale: 'fr' }))).toContain(
    "Codex isn't installed: `no-such-codex` is not on the PATH; install it from",
  );
});

test('a request aborted is given up', async () => {
  says({ result: 'ok' });
  expect(await failure(claudeTranslator().translate({ prompt: 'x', locale: 'fr', signal: AbortSignal.abort() }))).toMatch(/abort/i);
});
