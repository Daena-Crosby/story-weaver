import { describe, expect, it } from 'vitest';
import { FIXTURE_IMAGE } from '../../../backend/supabase/functions/_shared/fixtures';
import { inspectImage } from '../../../backend/supabase/functions/_shared/images';
import { embed, generateImage, generateText, parseJsonReply, readAiConfig } from '../../../backend/supabase/functions/_shared/provider';

const config = (extra: Record<string, string> = {}) => readAiConfig((name) => ({
  AI_ENABLED: 'true', HF_TOKEN: 't', HF_TEXT_MODEL_ID: 'owner/model', AI_MAX_RETRIES: '0', ...extra,
})[name]);

describe('image inspection', () => {
  const bytes = (values: number[], length = 32) => { const out = new Uint8Array(length); out.set(values); return out; };

  it('reads the real type and size from the bytes', () => {
    expect(inspectImage(FIXTURE_IMAGE)).toMatchObject({ mime: 'image/png', width: 1, height: 1 });
    expect(inspectImage(bytes([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 20, 0, 30]))).toMatchObject({ mime: 'image/jpeg', width: 30, height: 20 });
    const webp = bytes([...'RIFF'].map((c) => c.charCodeAt(0)));
    webp.set([...'WEBPVP8X'].map((c) => c.charCodeAt(0)), 8);
    webp.set([99, 0, 0, 49, 0, 0], 24);
    expect(inspectImage(webp)).toMatchObject({ mime: 'image/webp', width: 100, height: 50 });
  });

  it('rejects anything else', () => {
    expect(inspectImage(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(inspectImage(bytes([0xff, 0xd8, 0xff, 0x00]))).toBeNull();
  });
});

describe('provider adapter', () => {
  it('targets a dedicated endpoint and sends the configured model', async () => {
    let seen: { url: string; body: Record<string, unknown>; auth: string | null } | undefined;
    const fetcher = (async (url: string, init: RequestInit) => {
      seen = { url, body: JSON.parse(String(init.body)), auth: new Headers(init.headers).get('authorization') };
      return Response.json({ choices: [{ message: { content: 'ok' } }] });
    }) as unknown as typeof fetch;
    await generateText(config({ HF_INFERENCE_ENDPOINT: 'https://example.endpoints.huggingface.cloud/v1/', AI_JSON_MODE: 'true' }), fetcher, [{ role: 'user', content: 'q' }]);
    expect(seen).toMatchObject({ url: 'https://example.endpoints.huggingface.cloud/v1/chat/completions', auth: 'Bearer t', body: { model: 'owner/model', response_format: { type: 'json_object' } } });
  });

  it('gives up after the time limit', async () => {
    const hang = ((_: string, init: RequestInit) => new Promise((_resolve, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))))) as unknown as typeof fetch;
    await expect(generateText(config({ AI_TIMEOUT_MS: '100' }), hang, [])).rejects.toMatchObject({ code: 'provider_timeout' });
  });

  it('does not retry a rejected request and validates embeddings', async () => {
    let calls = 0;
    const reject = (async () => { calls += 1; return new Response('no', { status: 401 }); }) as unknown as typeof fetch;
    await expect(generateText(config({ AI_MAX_RETRIES: '2' }), reject, [])).rejects.toMatchObject({ code: 'provider_rejected' });
    expect(calls).toBe(1);
    const short = (async () => Response.json({ data: [{ embedding: [1, 2] }] })) as unknown as typeof fetch;
    await expect(embed(config({ HF_EMBEDDING_MODEL_ID: 'e' }), short, ['a'])).resolves.toEqual([[1, 2]]);
    await expect(embed(config(), short, ['a', 'b'])).rejects.toThrow(/malformed/);
  });

  it('reports an unfunded provider account once, for text and images', async () => {
    let calls = 0;
    const unpaid = (async () => { calls += 1; return new Response('pay', { status: 402 }); }) as unknown as typeof fetch;
    await expect(generateText(config({ AI_MAX_RETRIES: '2' }), unpaid, [])).rejects.toMatchObject({ code: 'provider_billing' });
    const sdk = async () => { calls += 1; throw Object.assign(new Error('pay'), { httpResponse: { status: 402 } }); };
    await expect(generateImage(config({ AI_MAX_RETRIES: '2' }), sdk, 'x')).rejects.toMatchObject({ code: 'provider_billing' });
    expect(calls).toBe(2);
  });

  it('extracts JSON wrapped in reasoning and prose, and rejects replies without it', () => {
    expect(parseJsonReply('<think>maybe {not this}</think>\nHere you are:\n```json\n{"a":1}\n```')).toEqual({ a: 1 });
    expect(() => parseJsonReply('I cannot help.')).toThrow();
  });

  it('accepts either naming of the settings', () => {
    const read = (values: Record<string, string>) => readAiConfig((name) => values[name]);
    expect(read({ HF_TOKEN: 't', HF_TEXT_MODEL: 'a/b', HF_CHAT_BASE_URL: 'https://router.huggingface.co/v1', AI_MAX_OUTPUT_TOKENS: '900' }))
      .toMatchObject({ enabled: true, textModel: 'a/b', textEndpoint: 'https://router.huggingface.co/v1', maxTokens: 900 });
    expect(read({ HF_TOKEN: 't', AI_ENABLED: 'false' }).enabled).toBe(false);
    expect(read({}).enabled).toBe(false);
  });
});
