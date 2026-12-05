/**
 * `prosebook/prose`: a judge for `prosebook judge` and a translator for `prosebook translate` asking
 * Prose, Slashy's writing model, over its own API with `fetch`, so it needs no `ai` and no provider package.
 * Prose's API is OpenAI's chat completions, plus `references`: writing whose voice Prose matches, not its words.
 * It gives no logprobs, so a judge's probabilities are what the model writes, as `languageJudge`'s are.
 */
import { judgeInstructions, judgeSchema, priced, readJudgeOutput, usageOf, type JudgeOutput, type Price } from './models.ts';
import type { Judge } from './tools/judge.ts';
import type { Translator } from './tools/translate.ts';

/** A piece of writing in the voice to match: a public link Prose reads, the text itself, or either with its author. */
export type ProseReference = string | { url: string; author?: string } | { text: string; author?: string };

export interface ProseOptions {
  /** A key from labs.slashy.com/keys: `SLASHY_API_KEY` unless given. */
  apiKey?: string;
  /** `echo`, the one model Prose has, unless given. */
  model?: string;
  baseURL?: string;
  /**
   * Up to 5 samples of the voice the copy keeps, which Prose matches in what it writes: the judge's
   * rewrites and the translations. 600 words of each are read, as input tokens.
   */
  references?: ProseReference[];
  temperature?: number;
  /** In US dollars per million tokens, to say what a run cost: Prose's own, `{ input: 1, output: 2.5 }`, unless given. */
  price?: Price;
  /** Retries of a request Prose refused for now (429, 502, 503): 2 by default. */
  maxRetries?: number;
  headers?: Record<string, string>;
  /** The `fetch` the requests go through: the global one unless given. */
  fetch?: typeof fetch;
}

export interface ProseJudgeOptions extends ProseOptions {
  /** The name the lock keeps this model's answers under: `prose/echo` unless given. */
  id?: string;
  /**
   * `false` where this machine can't ask Prose: the lock's answers still count (`Judge.ask`). Unless
   * given, whether there's a key, so a machine without one reads the answers and asks nothing.
   */
  ask?: boolean;
  /** The probability from which this model's answer is a break, over `judge.threshold` (`Judge.threshold`). */
  threshold?: number;
  /** Ask for a rewrite of each entry found breaking a guideline (`JudgeResponse.suggestion`): true by default. */
  suggest?: boolean;
}

const BASE_URL = 'https://api.slashy.com/v1';
const PRICE: Price = { input: 1, output: 2.5 };
/** What Prose answers when it can't now but may in a moment, by status and by the code of an error sent late in a 200. */
const RETRY_STATUS = new Set([429, 502, 503]);
const RETRY_CODE = new Set([
  'rate_limited',
  'too_many_concurrent_requests',
  'upstream_error',
  'model_unavailable',
  'credit_unavailable',
  'references_unavailable',
]);
/** The fix for what a request can't get past by asking again. */
const FIXES: Record<string, string> = {
  invalid_api_key: 'set SLASHY_API_KEY to a key from labs.slashy.com/keys',
  api_key_revoked: 'make a new key at labs.slashy.com/keys',
  api_key_expired: 'make a new key at labs.slashy.com/keys',
  insufficient_credits: 'add credit at labs.slashy.com/keys',
  reference_unreadable: 'paste the reference as text: Prose reads only public pages',
};

/** A judge asking Prose, through its JSON Schema output: each question a probability, and a rewrite where it finds one broken. */
export function proseJudge(options: ProseJudgeOptions = {}): Judge {
  const { id, ask, threshold, suggest = true } = options;
  const client = clientOf(options);
  return {
    id: id ?? `prose/${client.model}`,
    ask: ask ?? client.apiKey !== undefined,
    ...(threshold !== undefined && { threshold }),
    async judge({ state, questions, signal }) {
      const ids = Object.keys(questions);
      const reply = await client.complete(
        {
          messages: [
            { role: 'system', content: judgeInstructions(suggest) },
            { role: 'user', content: JSON.stringify({ entry: state, questions }, null, 2) },
          ],
          response_format: { type: 'json_schema', json_schema: { name: 'judgment', strict: true, schema: judgeSchema(ids, suggest) } },
        },
        signal,
      );
      let output: JudgeOutput;
      try {
        output = JSON.parse(reply.text) as JudgeOutput;
      } catch {
        throw new Error(`prosebook: Prose's answer isn't JSON: ${reply.text.slice(0, 200)}`);
      }
      return { ...readJudgeOutput(ids, output), usage: reply.usage, ...(reply.cost !== undefined && { cost: reply.cost }) };
    },
  };
}

/**
 * A translator for `prosebook translate` asking Prose: the prompt `prosebook todo --prompt` writes goes
 * in, and the reply comes back as text, which prosebook checks as `import` does.
 */
export function proseTranslator(options: ProseOptions = {}): Translator {
  const client = clientOf(options);
  return {
    id: `prose/${client.model}`,
    async translate({ prompt, signal }) {
      const reply = await client.complete({ messages: [{ role: 'user', content: prompt }] }, signal);
      return { text: reply.text, usage: reply.usage, ...(reply.cost !== undefined && { cost: reply.cost }) };
    },
  };
}

interface Reply {
  text: string;
  usage: { inputTokens?: number; outputTokens?: number };
  cost?: number;
}

interface Completion {
  choices?: { message?: { content?: string | null } }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string; code?: string };
}

function clientOf(options: ProseOptions) {
  const { baseURL = BASE_URL, model = 'echo', references, temperature, price = PRICE, maxRetries = 2, headers } = options;
  const apiKey = options.apiKey ?? (process.env['SLASHY_API_KEY'] || undefined);
  const request = options.fetch ?? fetch;
  const url = `${baseURL.replace(/\/+$/, '')}/chat/completions`;

  async function complete(body: Record<string, unknown>, signal: AbortSignal | undefined): Promise<Reply> {
    if (apiKey === undefined) throw new Error('prosebook: Prose has no key: set SLASHY_API_KEY to a key from labs.slashy.com/keys');
    const payload = JSON.stringify({
      model,
      ...body,
      ...(references !== undefined && references.length > 0 && { references }),
      ...(temperature !== undefined && { temperature }),
    });
    for (let attempt = 0; ; attempt++) {
      const response = await request(url, {
        method: 'POST',
        headers: { ...headers, authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: payload,
        ...(signal !== undefined && { signal }),
      });
      // Past 30 seconds Prose answers 200 and writes spaces until the JSON, an error included, so the body says how it went.
      const text = await response.text();
      let completion: Completion | undefined;
      try {
        completion = JSON.parse(text) as Completion;
      } catch {
        completion = undefined;
      }
      const error = completion?.error ?? (response.ok ? undefined : { message: text.trim().slice(0, 200) });
      if (completion !== undefined && error === undefined) {
        const input = completion.usage?.prompt_tokens;
        const output = completion.usage?.completion_tokens;
        const cost = priced(price, input, output);
        return {
          text: completion.choices?.[0]?.message?.content ?? '',
          usage: usageOf(input, output),
          ...(cost !== undefined && { cost }),
        };
      }
      const code = error?.code;
      if (attempt < maxRetries && (RETRY_STATUS.has(response.status) || (code !== undefined && RETRY_CODE.has(code)))) {
        await wait(retryAfter(response, attempt), signal);
        continue;
      }
      const fix = code === undefined ? undefined : FIXES[code];
      const said = `${response.status}${code === undefined ? '' : ` ${code}`}`;
      throw new Error(
        `prosebook: Prose refused the request (${said}): ${error?.message ?? 'no answer'}${fix === undefined ? '' : `; ${fix}`}`,
      );
    }
  }

  return { model, apiKey, complete };
}

/** Milliseconds before asking again: what `Retry-After` says, else 1, 2, 4… seconds. */
function retryAfter(response: Response, attempt: number): number {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000 * 2 ** attempt;
}

function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}
