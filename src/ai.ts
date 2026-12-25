/**
 * `prosebook/ai`: judges for `prosebook judge` and a translator for `prosebook translate`, made from AI
 * SDK models. An entry of its own, so only a project that asks a model needs `ai`, an optional peer. `decisionJudge` takes a decision model, through the
 * SDK's `experimental_decide`: `typeSafeAi.decisionModel('jev-latest')` from `@ai-sdk/typesafe-ai`, or
 * a model ID the AI Gateway resolves (`'typesafe-ai/jev'`). `languageJudge` takes a language model,
 * through structured output, and can suggest a rewrite as well. `languageTranslator` is the model
 * `prosebook translate` asks.
 */
import {
  experimental_decide,
  generateText,
  jsonSchema,
  Output,
  type Experimental_DecisionModel,
  type LanguageModel,
  type ProviderMetadata,
} from 'ai';

import { judgeInstructions, judgePrompt, judgeSchema, priced, readJudgeOutput, usageOf, type JudgeOutput, type Price } from './models.ts';
import type { Judge } from './tools/judge.ts';
import type { Translator } from './tools/translate.ts';

type ProviderOptions = NonNullable<Parameters<typeof experimental_decide>[0]['providerOptions']>;

export interface DecisionJudgeOptions {
  /**
   * The name the lock keeps this model's answers under, in place of the provider's and the model's
   * (`anthropic.messages/claude-haiku-5-5`), which names one model differently through each provider.
   * A name of your own keeps the answers when the provider changes; set it to the name already in
   * the lock to keep those.
   */
  id?: string;
  /**
   * The model's prices in US dollars per million tokens, to say what a run cost where the provider
   * doesn't, a price not given being free: Jev's is `{ input: 0.042 }`. The AI Gateway says each request's cost.
   */
  price?: Price;
  /** Retries of a request the provider refused for now (429, 529): 2 by default. */
  maxRetries?: number;
  providerOptions?: ProviderOptions;
  headers?: Record<string, string>;
  /** `false` where this machine can't ask the model, as without its key: the lock's answers still count (`Judge.ask`). */
  ask?: boolean;
  /** The probability from which this model's answer is a break, over `judge.threshold` (`Judge.threshold`). */
  threshold?: number;
}

/** A model's name where none is given: the gateway's ID as written, else the provider's and the model's. */
const idOf = (model: string | { provider: string; modelId: string }) =>
  typeof model === 'string' ? model : `${model.provider}/${model.modelId}`;

/** A judge asking `model`, which must answer boolean questions. */
export function decisionJudge(model: Experimental_DecisionModel, options: DecisionJudgeOptions = {}): Judge {
  const { id, price, maxRetries, providerOptions, headers, ask, threshold } = options;
  return {
    id: id ?? idOf(model),
    ...(ask !== undefined && { ask }),
    ...(threshold !== undefined && { threshold }),
    async judge({ state, questions, signal }) {
      const result = await experimental_decide({
        model,
        state,
        questions: Object.fromEntries(Object.entries(questions).map(([rule, q]) => [rule, { type: 'boolean' as const, ...q }])),
        ...(maxRetries !== undefined && { maxRetries }),
        ...(providerOptions !== undefined && { providerOptions }),
        ...(headers !== undefined && { headers }),
        ...(signal !== undefined && { abortSignal: signal }),
      });
      const probabilities: Record<string, number> = {};
      for (const [rule, answer] of Object.entries(result.answers)) if (answer.type === 'boolean') probabilities[rule] = answer.probability;
      const { inputTokens, outputTokens } = result.usage;
      const cost = gatewayCost(result.providerMetadata) ?? priced(price, inputTokens, outputTokens);
      return { probabilities, usage: usageOf(inputTokens, outputTokens), ...(cost !== undefined && { cost }) };
    },
  };
}

export interface LanguageJudgeOptions extends DecisionJudgeOptions {
  /** Ask for a rewrite of each entry found breaking a guideline (`JudgeResponse.suggestion`): true by default. */
  suggest?: boolean;
}

/**
 * A judge asking a language model, `anthropic('claude-haiku-5-5')` from `@ai-sdk/anthropic` or any the
 * AI SDK reaches, through structured output: the same questions a decision model answers, each a
 * probability, and with `suggest`, a rewrite of an entry it finds breaking a guideline.
 */
export function languageJudge(model: LanguageModel, options: LanguageJudgeOptions = {}): Judge {
  const { id, price, maxRetries, providerOptions, headers, ask, threshold, suggest = true } = options;
  return {
    id: id ?? idOf(model),
    ...(ask !== undefined && { ask }),
    ...(threshold !== undefined && { threshold }),
    async judge({ state, questions, guidelines, signal }) {
      const ids = Object.keys(questions);
      const schema = jsonSchema<JudgeOutput>(judgeSchema(ids, suggest));
      const result = await generateText({
        model,
        system: judgeInstructions(suggest),
        prompt: judgePrompt({ state, guidelines }),
        output: Output.object({ schema }),
        ...(maxRetries !== undefined && { maxRetries }),
        ...(providerOptions !== undefined && { providerOptions }),
        ...(headers !== undefined && { headers }),
        ...(signal !== undefined && { abortSignal: signal }),
      });
      const { inputTokens, outputTokens } = result.usage;
      const cost = gatewayCost(result.providerMetadata) ?? priced(price, inputTokens, outputTokens);
      return { ...readJudgeOutput(ids, result.output), usage: usageOf(inputTokens, outputTokens), ...(cost !== undefined && { cost }) };
    },
  };
}

export type TranslatorOptions = Pick<DecisionJudgeOptions, 'price' | 'maxRetries' | 'providerOptions' | 'headers'>;

/**
 * A translator for `prosebook translate` asking a language model, `anthropic('claude-sonnet-5-5')` from
 * `@ai-sdk/anthropic` or any the AI SDK reaches: the prompt `prosebook todo --prompt` writes goes in,
 * and the reply comes back as text, which prosebook checks as `import` does.
 */
export function languageTranslator(model: LanguageModel, options: TranslatorOptions = {}): Translator {
  const { price, maxRetries, providerOptions, headers } = options;
  return {
    id: idOf(model),
    async translate({ prompt, signal }) {
      const result = await generateText({
        model,
        prompt,
        ...(maxRetries !== undefined && { maxRetries }),
        ...(providerOptions !== undefined && { providerOptions }),
        ...(headers !== undefined && { headers }),
        ...(signal !== undefined && { abortSignal: signal }),
      });
      const { inputTokens, outputTokens } = result.usage;
      const cost = gatewayCost(result.providerMetadata) ?? priced(price, inputTokens, outputTokens);
      return { text: result.text, usage: usageOf(inputTokens, outputTokens), ...(cost !== undefined && { cost }) };
    },
  };
}

/** The AI Gateway's cost of the request, which it writes in dollars, as a string. */
function gatewayCost(metadata: ProviderMetadata | undefined): number | undefined {
  const cost = Number(metadata?.['gateway']?.['cost']);
  return metadata?.['gateway']?.['cost'] === undefined || Number.isNaN(cost) ? undefined : cost;
}
