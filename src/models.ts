/**
 * What `prosebook/ai`, `prosebook/prose`, `prosebook/subscription` and `prosebook/cloud` share: how a language model is asked to judge, the
 * answer it gives back, a request's cost from its tokens, and the wait before asking again. None imports the
 * tools, so nothing here may.
 */
import type { JudgeRequest, JudgeResponse } from './tools/judge.ts';

/**
 * What a language model is asked to judge by. It says once what each question of a request says for a decision model,
 * which answers each question alone: a language model reads the whole request together, so the guidelines come once,
 * by number, and not in each of their questions.
 */
const INSTRUCTIONS = `You judge one piece of an app's text, or of its docs, against writing guidelines.

\`entry\` is the text and its place. \`message\` is the text, in a message syntax where \`{...}\` is a placeholder, plural or select and \`<tag>...</tag>\` is a tag. \`language\` is the language of the text. The other fields say where the text appears and what each placeholder holds. \`notes\`, where given, is what the app's writers say about its copy, so read every guideline in the light of the notes.

\`guidelines\` holds the guidelines to judge, by number. \`otherGuidelines\`, where given, holds guidelines that the text also has to follow, but that you give no answer for. Weigh all of the guidelines together, because one can give way to another where they conflict.

For each guideline number N, answer two questions:

- \`concernsN\`: Is the guideline about messages in the role that \`kind\`, \`surface\` and \`context\` give this message? The answer is no when the guideline is about messages in another role.
- \`breaksN\`: Suppose that the guideline is about this message. Does the message do what the guideline warns against, so that rewriting the message would serve the guidelines taken together? The answer is no when the message follows the guideline, or does what another guideline asks for where the two conflict.

Give each answer as the probability, from 0 to 1, that the answer is yes. Use a value near 1 or 0 when the answer is clear, and near 0.5 only when the answer could go either way.`;

const SUGGEST = `

Also give \`suggestion\`. When you find a guideline broken, with both \`concernsN\` and \`breaksN\` above 0.5, rewrite \`message\` to follow all of the guidelines, and change no more than necessary. Keep the language, the syntax and the meaning, and keep every placeholder, plural, select and tag exactly as written. Otherwise give null.`;

export const judgeInstructions = (suggest: boolean): string => (suggest ? INSTRUCTIONS + SUGGEST : INSTRUCTIONS);

/** What a language model is asked, beside `judgeInstructions`. The guidelines go first, as many entries share them and a provider caches what requests open with. */
export function judgePrompt({ state, guidelines }: Pick<JudgeRequest, 'state' | 'guidelines'>): string {
  const { guidelines: held, ...entry } = state;
  const others = Array.isArray(held) ? held.filter((g) => typeof g === 'string' && !guidelines.includes(g)) : [];
  return JSON.stringify({
    guidelines: Object.fromEntries(guidelines.entries()),
    ...(others.length > 0 && { otherGuidelines: others }),
    entry,
  });
}

export interface JudgeOutput {
  answers: Record<string, number>;
  suggestion?: string | null;
}

/** The JSON Schema of a judge's answer: a probability per question ID, and with `suggest`, the rewrite or null. */
export function judgeSchema(ids: string[], suggest: boolean) {
  const answers = {
    type: 'object' as const,
    properties: Object.fromEntries(ids.map((id) => [id, { type: 'number' as const }])),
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
