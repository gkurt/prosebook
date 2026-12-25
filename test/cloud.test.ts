import { afterAll, beforeEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { cloudJudge, cloudTranslator } from 'prosebook/cloud';

import { fixture } from './fixture.ts';

const question = { instructions: 'Is it plain?', criteria: { true: 'It is.', false: 'It is not.' } };
const CLI = join(import.meta.dir, '..', 'src', 'cli.ts');
const home = join(import.meta.dir, '.tmp', `cloud-${process.pid}`);
const credentials = join(home, 'prosebook', 'credentials.json');

/** A cloud on this machine: what it was asked, and what it answers next, by path. */
const asked: { path: string; authorization: string | null; body: unknown }[] = [];
let answers: Record<string, { status?: number; body: unknown; headers?: Record<string, string> }[]> = {};
const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    asked.push({
      path,
      authorization: request.headers.get('authorization'),
      body: request.method === 'POST' ? await request.json() : undefined,
    });
    const next = answers[path]?.shift();
    if (next === undefined)
      return Response.json({ error: { code: 'not_found', message: "There's nothing at this address" } }, { status: 404 });
    return Response.json(next.body, { status: next.status ?? 200, headers: next.headers ?? {} });
  },
});
const base = server.url.origin;

const ENV = { XDG_CONFIG_HOME: home, PROSEBOOK_CLOUD_URL: base, PROSEBOOK_TOKEN: '' };
const before = Object.fromEntries(Object.keys(ENV).map((name) => [name, process.env[name]]));
Object.assign(process.env, ENV);

beforeEach(() => {
  rmSync(home, { recursive: true, force: true });
  process.env['PROSEBOOK_TOKEN'] = '';
  asked.length = 0;
  answers = {};
});
afterAll(async () => {
  rmSync(home, { recursive: true, force: true });
  for (const [name, value] of Object.entries(before)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  await server.stop(true);
});

function signedIn(token = 'saved') {
  mkdirSync(join(home, 'prosebook'), { recursive: true });
  writeFileSync(credentials, JSON.stringify({ [base]: token, 'https://elsewhere.test': 'other' }));
}

/** The CLI, awaited, as the cloud it asks is served by this process. */
async function run(args: string[], env: Record<string, string> = {}) {
  const proc = Bun.spawn(['bun', '--conditions=prosebook@dev', CLI, ...args], {
    env: { ...process.env, ...env },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited]);
  return { stdout, stderr, code };
}

const device = {
  body: {
    device_code: 'device',
    user_code: 'ABCDEFGH',
    verification_uri_complete: `${base}/device?user_code=ABCDEFGH`,
    expires_in: 60,
    interval: 0.01,
  },
};
const me = {
  body: {
    user: { name: 'Ada', email: 'ada@example.test' },
    allowance: { usedMicros: 123_456, limitMicros: 1_000_000, resetsAt: '2027-01-01T00:00:00.000Z' },
  },
};
const pending = { status: 400, body: { error: 'authorization_pending', error_description: 'Not yet' } };

describe('prosebook login', () => {
  test('shows the code, waits for its approval, saves the token and ends the one before', async () => {
    signedIn('old');
    answers = {
      '/api/auth/device/code': [device],
      '/api/auth/device/token': [pending, { status: 503, body: {} }, { body: { access_token: 'new' } }],
      '/api/auth/sign-out': [{ body: { success: true } }],
      '/v1/me': [me],
    };
    const { root } = fixture({});
    const login = await run(['login', '--no-browser', '--root', root]);
    expect(login.stderr).toBe('');
    expect(login.code).toBe(0);
    expect(login.stdout).toContain(`${base}/device?user_code=ABCDEFGH`);
    expect(login.stdout).toContain('ABCD-EFGH');
    expect(login.stdout).toContain('as Ada (ada@example.test)');
    expect(login.stdout).toContain("$0.87 left of this month's $1.00, renewed on 2027-01-01");
    expect(login.stdout).toContain('cloudJudge()');
    expect(login.stdout).not.toContain('new\n');
    expect(JSON.parse(readFileSync(credentials, 'utf8'))).toEqual({ [base]: 'new', 'https://elsewhere.test': 'other' });
    if (process.platform !== 'win32') expect(statSync(credentials).mode & 0o777).toBe(0o600);
    expect(asked.find((a) => a.path === '/api/auth/sign-out')?.authorization).toBe('Bearer old');
    expect(asked.at(-1)).toMatchObject({ path: '/v1/me', authorization: 'Bearer new' });
  });

  test("says nothing of the config where it names the cloud's models", async () => {
    answers = { '/api/auth/device/code': [device], '/api/auth/device/token': [{ body: { access_token: 'new' } }], '/v1/me': [me] };
    const { root } = fixture({ 'prosebook.config.ts': "import { cloudJudge } from 'prosebook/cloud';\nthrow new Error('not run');\n" });
    const login = await run(['login', '--no-browser', '--root', root]);
    expect(login.code).toBe(0);
    expect(login.stdout).not.toContain('cloudJudge');
  });

  test('says a denial, a code that expired and a page elsewhere, and saves nothing', async () => {
    const denied = { status: 400, body: { error: 'access_denied', error_description: 'Denied' } };
    answers = { '/api/auth/device/code': [device], '/api/auth/device/token': [denied] };
    expect((await run(['login', '--no-browser'])).stderr).toBe(
      'prosebook: sign-in was denied in the browser: run `prosebook login` to try again\n',
    );
    answers = {
      '/api/auth/device/code': [device],
      '/api/auth/device/token': [{ status: 400, body: { error: 'expired_token', error_description: 'Expired' } }],
    };
    expect((await run(['login', '--no-browser'])).stderr).toContain('the code expired before it was approved');
    answers = { '/api/auth/device/code': [{ body: { ...device.body, verification_uri_complete: 'https://evil.example/device' } }] };
    const elsewhere = await run(['login']);
    expect(elsewhere.code).toBe(1);
    expect(elsewhere.stderr).toContain('sent sign-in to another address, https://evil.example');
    expect(existsSync(credentials)).toBe(false);
  });

  test('is refused under PROSEBOOK_TOKEN, which would hide it', async () => {
    const login = await run(['login', '--no-browser'], { PROSEBOOK_TOKEN: 'ci' });
    expect(login.code).toBe(1);
    expect(login.stderr).toContain('PROSEBOOK_TOKEN is set');
    expect(asked).toEqual([]);
  });
});

describe('prosebook logout and whoami', () => {
  test('logout ends the session, and forgets its token alone', async () => {
    signedIn();
    answers = { '/api/auth/sign-out': [{ body: { success: true } }] };
    expect((await run(['logout'])).stdout).toBe('prosebook: signed out\n');
    expect(asked[0]!.authorization).toBe('Bearer saved');
    expect(JSON.parse(readFileSync(credentials, 'utf8'))).toEqual({ 'https://elsewhere.test': 'other' });
    expect((await run(['logout'])).stdout).toBe('prosebook: nobody was signed in\n');
  });

  test('logout forgets the token where the cloud does not answer, and says so', async () => {
    signedIn();
    const logout = await run(['logout']);
    expect(logout.stderr).toContain('signed out on this machine, but the cloud still holds the session');
    expect(readFileSync(credentials, 'utf8')).not.toContain('saved');
  });

  test('whoami reads PROSEBOOK_TOKEN over the login, and says how to sign in without either', async () => {
    const out = await run(['whoami']);
    expect(out.code).toBe(1);
    expect(out.stderr).toBe("prosebook: You're signed out: run `prosebook login`, or set PROSEBOOK_TOKEN\n");
    signedIn();
    answers = {
      '/v1/me': [me, { status: 401, body: { error: { code: 'signed_out', message: "You're signed out: run `prosebook login`" } } }],
    };
    expect((await run(['whoami'], { PROSEBOOK_TOKEN: 'ci' })).stdout).toContain('Ada');
    expect(asked[0]!.authorization).toBe('Bearer ci');
    expect((await run(['whoami'], { PROSEBOOK_TOKEN: 'ci' })).stderr).toContain('PROSEBOOK_TOKEN has expired');
  });
});

describe('prosebook/cloud', () => {
  test('cloudJudge asks the cloud as whoever is signed in, and gives back its answer', async () => {
    signedIn();
    const answer = { probabilities: { q: 0.9 }, usage: { inputTokens: 100, outputTokens: 0 }, cost: 0.000005 };
    answers = { '/v1/judge': [{ body: answer }] };
    const judge = cloudJudge({ threshold: 0.6 });
    expect(judge).toMatchObject({ id: 'prosebook/judge-1', threshold: 0.6 });
    expect(await judge.judge({ state: { message: 'Hi' }, questions: { q: question }, guidelines: [] })).toEqual(answer);
    expect(asked).toEqual([
      {
        path: '/v1/judge',
        authorization: 'Bearer saved',
        body: { model: 'judge-1', state: { message: 'Hi' }, questions: { q: question } },
      },
    ]);
  });

  test('cloudJudge is waited on signed out, so check never passes what nobody judged', async () => {
    const judge = cloudJudge();
    expect(judge.ask).toBeUndefined();
    expect(judge.judge({ state: {}, questions: { q: question }, guidelines: [] })).rejects.toThrow('run `prosebook login`');
  });

  test('cloudTranslator asks again where the cloud is busy', async () => {
    process.env['PROSEBOOK_TOKEN'] = 'ci';
    const busy = { status: 503, body: { error: { code: 'busy', message: 'The model is busy' } }, headers: { 'retry-after': '0.01' } };
    answers = { '/v1/translate': [busy, busy, { body: { text: 'app.title: Laden' } }] };
    expect(await cloudTranslator().translate({ prompt: 'Translate', locale: 'de' })).toEqual({ text: 'app.title: Laden' });
    expect(asked).toHaveLength(3);
    expect(asked[0]).toMatchObject({ authorization: 'Bearer ci', body: { model: 'translate-1', prompt: 'Translate' } });
  });

  test("says the cloud's own words for what asking again won't mend, and names it where it can't be reached", async () => {
    signedIn();
    answers = { '/v1/translate': [{ status: 402, body: { error: { code: 'allowance_spent', message: 'It renews on 2027-01-01' } } }] };
    expect(cloudTranslator().translate({ prompt: 'x', locale: 'de' })).rejects.toThrow('It renews on 2027-01-01');
    const offline = (() => Promise.reject(new TypeError('fetch failed'))) as unknown as typeof fetch;
    expect(cloudTranslator({ fetch: offline }).translate({ prompt: 'x', locale: 'de' })).rejects.toThrow(`couldn't reach ${base}`);
  });

  test('prosebook judge asks through it, and the lock keeps the answers under its name', async () => {
    signedIn();
    const { root } = fixture({
      'prosebook.config.ts': "import { cloudJudge } from 'prosebook/cloud';\nexport default { judge: { models: [cloudJudge()] } };\n",
      'copy/catalog/app.yaml': 'app.title:\n  kind: name\n  context: The name in the header.\n  en: My app\n',
    });
    const signedOut = await run(['judge', '--root', root], { XDG_CONFIG_HOME: join(home, 'nobody') });
    expect(signedOut.code).toBe(1);
    expect(signedOut.stderr).toContain("prosebook/judge-1 failed: You're signed out: run `prosebook login`");
    const ids = Array.from({ length: 100 }, (_, i) => [`concerns${i}`, `breaks${i}`]).flat();
    answers = { '/v1/judge': [{ body: { probabilities: Object.fromEntries(ids.map((id) => [id, 0.1])), cost: 0.0001 } }] };
    const judged = await run(['judge', '--root', root]);
    expect(judged.stderr).toBe('');
    expect(judged.code).toBe(0);
    expect(readFileSync(join(root, 'copy/lock.json'), 'utf8')).toContain('prosebook/judge-1');
  });
});
