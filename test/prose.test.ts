import { describe, expect, test } from 'bun:test';

import { proseJudge, proseTranslator } from 'prosebook/prose';

const question = { instructions: 'Is it plain?', criteria: { true: 'It is.', false: 'It is not.' } };

interface Sent {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

/** A `fetch` answering each request with the next of `replies`, and the requests it was sent. */
function fake(...replies: { status?: number; body: unknown; headers?: Record<string, string> }[]) {
  const sent: Sent[] = [];
  const request = (async (url: string, init: RequestInit) => {
    sent.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) });
    const reply = replies.shift()!;
    const text = typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body);
    return new Response(text, { status: reply.status ?? 200, headers: reply.headers ?? {} });
  }) as unknown as typeof fetch;
  return { fetch: request, sent };
}

const completion = (content: string, prompt = 1_000_000, output = 1_000_000) => ({
  id: 'chatcmpl-1',
  object: 'chat.completion',
  model: 'echo',
  choices: [{ index: 0, message: { role: 'assistant', content, refusal: null }, finish_reason: 'stop' }],
  usage: { prompt_tokens: prompt, completion_tokens: output, total_tokens: prompt + output },
});

describe('proseJudge', () => {
  test('asks through a JSON Schema and reads each probability, the rewrite and the cost at Prose’s prices', async () => {
    const { fetch, sent } = fake({ body: completion(JSON.stringify({ answers: { q: 1.2, r: 0.1 }, suggestion: 'Welcome, {name}.' })) });
    const judge = proseJudge({ apiKey: 'slsh_live_test', fetch, references: [{ text: 'Thanks for coming by.', author: 'me' }] });
    expect(judge.id).toBe('prose/echo');
    expect(judge.ask).toBe(true);
    const response = await judge.judge({
      state: { message: 'The shop wants to welcome you, {name}.' },
      questions: { q: question, r: question },
      guidelines: ['Copy should be plain.'],
    });
    expect(response).toEqual({
      probabilities: { q: 1, r: 0.1 },
      usage: { inputTokens: 1_000_000, outputTokens: 1_000_000 },
      cost: 3.5,
      suggestion: 'Welcome, {name}.',
    });
    const [{ url, headers, body }] = sent as [Sent];
    expect(url).toBe('https://api.slashy.com/v1/chat/completions');
    expect(headers['authorization']).toBe('Bearer slsh_live_test');
    expect(body).toMatchObject({
      model: 'echo',
      references: [{ text: 'Thanks for coming by.', author: 'me' }],
      response_format: { type: 'json_schema', json_schema: { strict: true, schema: { required: ['answers', 'suggestion'] } } },
    });
    expect(JSON.stringify(body['messages'])).toContain('Copy should be plain.');
  });

  test('without a key, is asked nowhere, and says so if asked', async () => {
    const before = process.env['SLASHY_API_KEY'];
    delete process.env['SLASHY_API_KEY'];
    try {
      const judge = proseJudge({ fetch: fake().fetch });
      expect(judge.ask).toBe(false);
      expect(judge.judge({ state: {}, questions: { q: question }, guidelines: ['Copy should be plain.'] })).rejects.toThrow(
        'set SLASHY_API_KEY',
      );
    } finally {
      if (before !== undefined) process.env['SLASHY_API_KEY'] = before;
    }
  });

  test('asks again where Prose is busy, and reads an error sent late in a 200', async () => {
    const { fetch, sent } = fake(
      { status: 429, body: { error: { message: 'Slow down.', code: 'rate_limited' } }, headers: { 'retry-after': '0.01' } },
      { body: `   ${JSON.stringify({ error: { message: 'Try again.', code: 'upstream_error' } })}` },
      { body: completion(JSON.stringify({ answers: { q: 0.2 } }), 10, 5) },
    );
    const response = await proseJudge({ apiKey: 'k', fetch, suggest: false }).judge({
      state: {},
      questions: { q: question },
      guidelines: ['Copy should be plain.'],
    });
    expect(sent).toHaveLength(3);
    expect(response.probabilities).toEqual({ q: 0.2 });
    expect(sent[0]!.body['response_format']).toMatchObject({ json_schema: { schema: { required: ['answers'] } } });
  });

  test('says the fix for what asking again won’t mend', async () => {
    const { fetch } = fake({ status: 402, body: { error: { message: 'No credit left.', code: 'insufficient_credits' } } });
    expect(
      proseJudge({ apiKey: 'k', fetch }).judge({ state: {}, questions: { q: question }, guidelines: ['Copy should be plain.'] }),
    ).rejects.toThrow('Prose refused the request (402 insufficient_credits): No credit left.; add credit at labs.slashy.com/keys');
  });
});

describe('proseTranslator', () => {
  test('sends the prompt and gives back the reply', async () => {
    const { fetch, sent } = fake({ body: completion('```yaml\ncart.add: In den Warenkorb\n```', 100, 20) });
    const response = await proseTranslator({ apiKey: 'k', fetch, model: 'echo-2', baseURL: 'https://prose.test/v1/' }).translate({
      prompt: 'Translate these.',
      locale: 'de',
    });
    expect(response).toEqual({
      text: '```yaml\ncart.add: In den Warenkorb\n```',
      usage: { inputTokens: 100, outputTokens: 20 },
      cost: 0.00015,
    });
    expect(sent[0]!.url).toBe('https://prose.test/v1/chat/completions');
    expect(sent[0]!.body).toEqual({ model: 'echo-2', messages: [{ role: 'user', content: 'Translate these.' }] });
  });
});
