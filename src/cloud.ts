/**
 * `prosebook/cloud`: a judge for `prosebook judge` and a translator for `prosebook translate` asking
 * Prosebook's own cloud, as whoever ran `prosebook login`, so a project needs no model's key and no
 * package. The copy asked about is sent there, so a project turns it on by naming these in its config.
 */
import { ask } from './session.ts';
import type { Judge, JudgeResponse } from './tools/judge.ts';
import type { Translator, TranslateResponse } from './tools/translate.ts';

export interface CloudOptions {
  /**
   * The model, by the cloud's name for it. A name always answers alike, since the lock keeps verdicts
   * under it: a better model comes under a new name, which asks about every entry again.
   */
  model?: string;
  /** Retries of a request the cloud refused for now (429, 502, 503): 2 by default. */
  maxRetries?: number;
  /** The `fetch` the requests go through: the global one unless given. */
  fetch?: typeof fetch;
}

export interface CloudJudgeOptions extends CloudOptions {
  /** The probability from which this model's answer is a break, over `judge.threshold` (`Judge.threshold`). */
  threshold?: number;
}

/**
 * A judge asking the cloud's `judge-1`. Signed out, it isn't `ask: false`, as a judge missing its key
 * is: `check` would then pass entries nobody judged, on CI above all, where nobody is signed in.
 */
export function cloudJudge(options: CloudJudgeOptions = {}): Judge {
  const { model = 'judge-1', threshold, maxRetries = 2, fetch } = options;
  return {
    id: `prosebook/${model}`,
    ...(threshold !== undefined && { threshold }),
    judge: ({ state, questions, signal }) =>
      ask<JudgeResponse>('/v1/judge', { body: { model, state, questions }, signal, maxRetries, fetch }),
  };
}

/** A translator asking the cloud's `translate-1`: the prompt `prosebook todo --prompt` writes goes in, and the reply comes back. */
export function cloudTranslator(options: CloudOptions = {}): Translator {
  const { model = 'translate-1', maxRetries = 2, fetch } = options;
  return {
    id: `prosebook/${model}`,
    translate: ({ prompt, signal }) => ask<TranslateResponse>('/v1/translate', { body: { model, prompt }, signal, maxRetries, fetch }),
  };
}
