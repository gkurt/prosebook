/**
 * What `prosebook/ai`, `prosebook/prose` and `prosebook/cloud` share: how a language model is asked to judge, the
 * answer it gives back, a request's cost from its tokens, and the wait before asking again. None imports the
 * tools, so nothing here may.
 */
import type { JudgeResponse } from './tools/judge.ts';

/** What a language model is asked to judge by: the questions, and the rewrite where it finds one broken. */
const INSTRUCTIONS = `You judge one piece of an app's text, or of its docs, against writing guidelines.

The entry is JSON: \`message\` is the text, in a message syntax where \`{...}\` is a placeholder, plural or select and \`<tag>...</tag>\` a tag; \`language\` is the language it is written in; the rest says where it stands, what each placeholder holds, and the guidelines it is held to.

Each question has instructions, and what \`true\` and \`false\` mean. Answer each with the probability, from 0 to 1, that the answer is true: near 1 or 0 where it plainly is one, near 0.5 only where it could go either way.`;

const SUGGEST = `

Where you find a guideline broken, a \`breaks\` question you answer above 0.5 whose \`concerns\` question you also answer above 0.5, give \`suggestion\`: \`message\` rewritten to keep to every guideline the entry is held to, changing no more than it must. Write it in the same language and syntax, saying what the message says, with every placeholder, plural, select and tag kept exactly as written. Otherwise give null.`;

export const judgeInstructions = (suggest: boolean): string => (suggest ? INSTRUCTIONS + SUGGEST : INSTRUCTIONS);

export interface JudgeOutput {
  answers: Record<string, number>;
  suggestion?: string | null;
}

/** The JSON Schema of a judge's answer: a probability per question ID, and with `suggest`, the rewrite or null. */
export function judgeSchema(ids: string[], suggest: boolean) {
  const answers = {
    type: 'object' as const,
    properties: Object.fromEntries(
      ids.map((id) => [id, { type: 'number' as const, description: 'The probability, from 0 to 1, that the answer is true.' }]),
    ),
    required: ids,
    additionalProperties: false,
  };
  const suggestion = { anyOf: [{ type: 'string' as const }, { type: 'null' as const }] };
  const properties: Record<string, typeof answers | typeof suggestion> = suggest ? { answers, suggestion } : { answers };
  return {
    type: 'object' as const,
    properties,
    required: suggest ? ['answers', 'suggestion'] : ['answers'],
    additionalProperties: false,
  };
}

/** A judge's answer read: each question's probability, and the rewrite where it gave one. */
export function readJudgeOutput(ids: string[], output: JudgeOutput): Pick<JudgeResponse, 'probabilities' | 'suggestion'> {
  const probabilities: Record<string, number> = {};
  // A model writes a number, not a probability: one past either end is read as that end.
  for (const id of ids) {
    const p = output.answers?.[id];
    if (typeof p === 'number' && !Number.isNaN(p)) probabilities[id] = Math.min(1, Math.max(0, p));
  }
  const rewrite = output.suggestion;
  return { probabilities, ...(typeof rewrite === 'string' && rewrite.trim() !== '' && { suggestion: rewrite }) };
}

/** A model's prices in US dollars per million tokens, a price not given being free. */
export interface Price {
  input?: number;
  output?: number;
}

export function priced(price: Price | undefined, input: number | undefined, output: number | undefined): number | undefined {
  if (price === undefined) return undefined;
  // A price not given is free, as Jev's output is.
  return ((input ?? 0) * (price.input ?? 0) + (output ?? 0) * (price.output ?? 0)) / 1e6;
}

/** Token counts, each left out where the provider didn't say it. */
export const usageOf = (inputTokens: number | undefined, outputTokens: number | undefined) => ({
  ...(inputTokens !== undefined && { inputTokens }),
  ...(outputTokens !== undefined && { outputTokens }),
});

/** Milliseconds before asking again: what `Retry-After` says, else 1, 2, 4… seconds. */
export function retryAfter(response: Response, attempt: number): number {
  const seconds = Number(response.headers.get('retry-after'));
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000 * 2 ** attempt;
}

export function wait(ms: number, signal: AbortSignal | undefined): Promise<void> {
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
