/**
 * Prosebook's cloud as this machine reaches it: its address, the token `prosebook login` saved, and a
 * request carrying it. What the CLI and `prosebook/cloud` share, so nothing of the tools' is imported here.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { retryAfter, wait } from './models.ts';

const CLIENT_ID = 'prosebook-cli';
const GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
/** What the cloud answers when it can't now but may in a moment: too many requests, or a model busy or failing. */
const RETRY_STATUS = new Set([429, 502, 503]);

/** An answer the cloud refused with, its message saying the fix. */
export class CloudError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, status: number, code: string | undefined) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Where the cloud is: `PROSEBOOK_CLOUD_URL` for one run elsewhere, as in developing it. */
export const cloudUrl = (): string => new URL(process.env['PROSEBOOK_CLOUD_URL'] || 'https://cloud.prosebook.dev').origin;

/** The same folder on every OS: Windows gives a packaged app, as an agent may run in, an `%APPDATA%` no other program reads. */
const folder = () => join(process.env['XDG_CONFIG_HOME'] || join(homedir(), '.config'), 'prosebook');
const file = () => join(folder(), 'credentials.json');

/** Each address's token, so one from a cloud on localhost is never sent to another. */
function savedTokens(): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(readFileSync(file(), 'utf8'));
    if (typeof saved !== 'object' || saved === null) return {};
    return Object.fromEntries(Object.entries(saved).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  } catch {
    // Missing or unreadable is signed out, which `login` mends.
    return {};
  }
}

/** Keeps `token` for the cloud's address, or forgets the one kept, in a file only this user reads. */
function saveToken(token: string | undefined): void {
  const { [cloudUrl()]: _, ...tokens } = savedTokens();
  if (token !== undefined) tokens[cloudUrl()] = token;
  if (Object.keys(tokens).length === 0) return rmSync(file(), { force: true });
  mkdirSync(folder(), { recursive: true, mode: 0o700 });
  // A new file moved over the old: a mode is given only to a file as it's made.
  const next = `${file()}.${process.pid}`;
  writeFileSync(next, `${JSON.stringify(tokens, null, 2)}\n`, { mode: 0o600 });
  renameSync(next, file());
}

/** Whether `PROSEBOOK_TOKEN` gives the token, over any `login` saved. */
export const tokenFromEnv = (): boolean => Boolean(process.env['PROSEBOOK_TOKEN']);

const currentToken = (): string | undefined => process.env['PROSEBOOK_TOKEN'] || savedTokens()[cloudUrl()];

interface CloudRequest {
  /** Posted as JSON; a GET without one. */
  body?: unknown;
  token?: string | undefined;
  signal?: AbortSignal | undefined;
  maxRetries?: number | undefined;
  fetch?: typeof fetch | undefined;
}

async function send<T>(path: string, { body, token, signal, maxRetries = 0, fetch: request = fetch }: CloudRequest): Promise<T> {
  const base = cloudUrl();
  for (let attempt = 0; ; attempt++) {
    let response: Response;
    let text: string;
    try {
      response = await request(`${base}${path}`, {
        method: body === undefined ? 'GET' : 'POST',
        // Better Auth checks a POST's origin, which only a browser sets by itself.
        headers: {
          origin: base,
          ...(token !== undefined && { authorization: `Bearer ${token}` }),
          ...(body !== undefined && { 'content-type': 'application/json' }),
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        ...(signal !== undefined && { signal }),
      });
      text = await response.text();
    } catch (cause) {
      if (signal?.aborted) throw cause;
      throw new Error(`couldn't reach ${base}: check the connection, then try again`, { cause });
    }
    let answer: unknown;
    try {
      answer = JSON.parse(text);
    } catch {
      answer = undefined;
    }
    if (response.ok && answer !== undefined) return answer as T;
    if (attempt < maxRetries && RETRY_STATUS.has(response.status)) {
      await wait(retryAfter(response, attempt), signal);
      continue;
    }
    throw refusal(response.status, answer);
  }
}

/** A refusal read: the cloud's own `{ error: { code, message } }`, or sign-in's `{ error, error_description }` as OAuth has it. */
function refusal(status: number, answer: unknown): CloudError {
  const { error, error_description, message } = (answer ?? {}) as Record<string, unknown>;
  const { code, message: said } = (typeof error === 'object' && error !== null ? error : { code: error, message: undefined }) as Record<
    string,
    unknown
  >;
  const why = [said, error_description, message].find((m) => typeof m === 'string' && m !== '') as string | undefined;
  return new CloudError(
    why ?? `${cloudUrl()} answered with status ${status}: try again in a moment`,
    status,
    typeof code === 'string' ? code : undefined,
  );
}

/** A request to `/v1`, as whoever is signed in. */
export async function ask<T>(path: string, options: Omit<CloudRequest, 'token'> = {}): Promise<T> {
  const token = currentToken();
  if (token === undefined) throw new CloudError("You're signed out: run `prosebook login`, or set PROSEBOOK_TOKEN", 401, 'signed_out');
  try {
    return await send<T>(path, { ...options, token });
  } catch (error) {
    // The cloud can't tell where the token came from, and `login` saves one this variable would hide.
    if (error instanceof CloudError && error.status === 401 && tokenFromEnv()) {
      throw new CloudError(
        'PROSEBOOK_TOKEN has expired or was signed out: set a new one, or unset it and run `prosebook login`',
        401,
        error.code,
      );
    }
    throw error;
  }
}

export interface Me {
  user: { name: string; email: string };
  /** This month's spending, in millionths of a US dollar. */
  allowance: { usedMicros: number; limitMicros: number; resetsAt: string };
}

export const whoIsSignedIn = (): Promise<Me> => ask<Me>('/v1/me');

export interface DeviceCode {
  /** As the approval page shows it: `ABCD-EFGH`. */
  code: string;
  /** The page to approve it on, the code filled in. */
  url: string;
}

/**
 * Signs in by a device code: `show` is given the code and its page, and the wait ends once the person
 * approves it there. The token is saved, and the one it replaces ended.
 */
export async function signIn(show: (code: DeviceCode) => void): Promise<void> {
  const device = await send<{
    device_code: string;
    user_code: string;
    verification_uri_complete: string;
    expires_in: number;
    interval?: number;
  }>('/api/auth/device/code', { body: { client_id: CLIENT_ID } });
  const url = new URL(device.verification_uri_complete, cloudUrl());
  // It's opened in a browser, so it must be the cloud's own page.
  if (url.origin !== cloudUrl()) throw new Error(`${cloudUrl()} sent sign-in to another address, ${url.origin}: check PROSEBOOK_CLOUD_URL`);
  show({ code: device.user_code.replace(/^(.{4})(.{4})$/, '$1-$2'), url: url.href });

  const token = await approved(device.device_code, device.interval ?? 5, Date.now() + device.expires_in * 1000);
  const before = savedTokens()[cloudUrl()];
  saveToken(token);
  if (before !== undefined) await endSession(before).catch(() => undefined);
}

/** Polls until the code is approved, denied or expired. */
async function approved(device_code: string, interval: number, expires: number): Promise<string> {
  let seconds = interval;
  while (Date.now() < expires) {
    await wait(seconds * 1000, undefined);
    try {
      const { access_token } = await send<{ access_token: string }>('/api/auth/device/token', {
        body: { grant_type: GRANT, device_code, client_id: CLIENT_ID },
      });
      return access_token;
    } catch (error) {
      // A connection dropped for a moment doesn't undo an approval, so only the cloud's own answer ends the wait.
      if (!(error instanceof CloudError) || error.status >= 500 || error.code === 'authorization_pending') continue;
      if (error.code === 'slow_down' || error.status === 429) {
        seconds += 5;
        continue;
      }
      if (error.code === 'access_denied')
        throw new Error('sign-in was denied in the browser: run `prosebook login` to try again', { cause: error });
      if (error.code === 'expired_token') break;
      throw error;
    }
  }
  throw new Error('the code expired before it was approved: run `prosebook login` for a new one');
}

const endSession = (token: string) => send('/api/auth/sign-out', { body: {}, token });

/** Forgets the saved token and ends it at the cloud. False where none was saved. */
export async function signOut(): Promise<boolean> {
  const token = savedTokens()[cloudUrl()];
  if (token === undefined) return false;
  // Forgotten first, so this machine is signed out whether or not the cloud answers.
  saveToken(undefined);
  await endSession(token);
  return true;
}
