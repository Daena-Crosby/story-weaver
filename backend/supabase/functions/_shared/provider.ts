export type Env = (name: string) => string | undefined;
export type ChatMessage = { role: 'system' | 'user'; content: string };
export type TextResult = { text: string; usage: Record<string, number> };
export type ImageRequest = { model: string; prompt: string; token: string; endpoint?: string; provider?: string; signal: AbortSignal };
/** Supplied by the runtime because image routing differs per provider and is handled by the official SDK. */
export type ImageGenerator = (request: ImageRequest) => Promise<Uint8Array>;

export class ProviderError extends Error {
  readonly code: 'provider_error' | 'provider_timeout' | 'provider_rejected' | 'provider_billing';
  readonly retryable: boolean;
  constructor(code: ProviderError['code'], retryable: boolean, message: string) {
    super(message);
    this.code = code;
    this.retryable = retryable;
  }
}

function failureFor(status: number): ProviderError {
  if (status === 402) return new ProviderError('provider_billing', false, 'The AI provider account has no credit. Its owner needs to add a payment method or credits.');
  const retryable = status === 429 || status >= 500;
  return new ProviderError(retryable ? 'provider_error' : 'provider_rejected', retryable, `Provider responded with status ${status}.`);
}

export type AiConfig = {
  enabled: boolean;
  provider: 'huggingface' | 'fixture';
  token?: string;
  textModel?: string;
  imageModel?: string;
  embeddingModel?: string;
  textEndpoint?: string;
  imageEndpoint?: string;
  embeddingEndpoint?: string;
  imageProvider?: string;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  maxRetries: number;
  jsonMode: boolean;
  requestsPerWindow: number;
  windowSeconds: number;
};

const number = (value: string | undefined, fallback: number, min: number, max: number) => {
  const parsed = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(parsed) ? Math.min(max, Math.max(min, parsed)) : fallback;
};

export function readAiConfig(env: Env): AiConfig {
  const text = (...names: string[]) => names.map((name) => env(name)?.trim()).find(Boolean);
  const token = text('HF_TOKEN');
  return {
    // Explicit AI_ENABLED wins; otherwise supplying a token is taken as the decision to use AI.
    enabled: env('AI_ENABLED') ? env('AI_ENABLED') === 'true' : Boolean(token),
    provider: env('AI_PROVIDER') === 'fixture' ? 'fixture' : 'huggingface',
    token,
    textModel: text('HF_TEXT_MODEL_ID', 'HF_TEXT_MODEL'),
    imageModel: text('HF_IMAGE_MODEL_ID', 'HF_IMAGE_MODEL'),
    embeddingModel: text('HF_EMBEDDING_MODEL_ID', 'HF_EMBEDDING_MODEL'),
    textEndpoint: text('HF_INFERENCE_ENDPOINT', 'HF_CHAT_BASE_URL'),
    imageEndpoint: text('HF_IMAGE_ENDPOINT'),
    embeddingEndpoint: text('HF_EMBEDDING_ENDPOINT'),
    imageProvider: text('HF_IMAGE_PROVIDER'),
    temperature: number(text('AI_TEMPERATURE', 'AI_DEFAULT_TEMPERATURE'), 0.8, 0, 2),
    maxTokens: number(text('AI_MAX_TOKENS', 'AI_MAX_OUTPUT_TOKENS'), 1500, 64, 16_000),
    timeoutMs: number(text('AI_TIMEOUT_MS', 'AI_REQUEST_TIMEOUT_MS'), 60_000, 100, 140_000),
    maxRetries: number(env('AI_MAX_RETRIES'), 1, 0, 3),
    jsonMode: env('AI_JSON_MODE') === 'true',
    requestsPerWindow: number(env('AI_MAX_REQUESTS_PER_USER'), 20, 1, 100_000),
    windowSeconds: number(env('AI_RATE_WINDOW_SECONDS'), 3600, 1, 86_400),
  };
}

/** Names of the settings still needed before a capability can run. */
export function missingSettings(config: AiConfig, capability: 'text' | 'image' | 'embedding'): string[] {
  if (config.provider === 'fixture') return [];
  const missing: string[] = [];
  if (!config.token) missing.push('HF_TOKEN');
  if (capability === 'text' && !config.textModel) missing.push('HF_TEXT_MODEL_ID');
  if (capability === 'image' && !config.imageModel) missing.push('HF_IMAGE_MODEL_ID');
  if (capability === 'embedding' && !config.embeddingModel) missing.push('HF_EMBEDDING_MODEL_ID');
  return missing;
}

const ROUTER = 'https://router.huggingface.co/v1';
const endpointUrl = (endpoint: string | undefined, path: string) =>
  endpoint ? `${endpoint.replace(/\/+$/, '').replace(/\/v1$/, '')}/v1/${path}` : `${ROUTER}/${path}`;

async function withRetries<T>(config: AiConfig, attempt: (signal: AbortSignal) => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.timeoutMs);
    try {
      return await attempt(controller.signal);
    } catch (error) {
      const failure = controller.signal.aborted
        ? new ProviderError('provider_timeout', false, 'The AI provider took too long to answer.')
        : error instanceof ProviderError ? error : new ProviderError('provider_error', true, 'The AI provider could not be reached.');
      if (!failure.retryable || tries >= config.maxRetries) throw failure;
      await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** tries));
    } finally {
      clearTimeout(timer);
    }
  }
}

async function postJson(fetcher: typeof fetch, url: string, token: string, body: unknown, signal: AbortSignal): Promise<unknown> {
  const response = await fetcher(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw failureFor(response.status);
  return response.json();
}

export function generateText(config: AiConfig, fetcher: typeof fetch, messages: ChatMessage[]): Promise<TextResult> {
  return withRetries(config, async (signal) => {
    const body = await postJson(fetcher, endpointUrl(config.textEndpoint, 'chat/completions'), config.token!, {
      model: config.textModel,
      messages,
      temperature: config.temperature,
      max_tokens: config.maxTokens,
      ...(config.jsonMode ? { response_format: { type: 'json_object' } } : {}),
    }, signal) as { choices?: { message?: { content?: unknown } }[]; usage?: Record<string, number> };
    const text = body.choices?.[0]?.message?.content;
    if (typeof text !== 'string' || !text.trim()) throw new ProviderError('provider_error', false, 'The provider returned an empty answer.');
    return { text, usage: body.usage ?? {} };
  });
}

export function embed(config: AiConfig, fetcher: typeof fetch, inputs: string[]): Promise<number[][]> {
  return withRetries(config, async (signal) => {
    const body = await postJson(fetcher, endpointUrl(config.embeddingEndpoint, 'embeddings'), config.token!, { model: config.embeddingModel, input: inputs }, signal) as { data?: { embedding?: unknown }[] };
    const vectors = body.data?.map((item) => item.embedding);
    if (!vectors || vectors.length !== inputs.length || !vectors.every((v) => Array.isArray(v) && v.every((n) => typeof n === 'number'))) {
      throw new ProviderError('provider_error', false, 'The provider returned malformed embeddings.');
    }
    return vectors as number[][];
  });
}

export function generateImage(config: AiConfig, generator: ImageGenerator, prompt: string): Promise<Uint8Array> {
  return withRetries(config, async (signal) => {
    try {
      return await generator({ model: config.imageModel!, prompt, token: config.token!, endpoint: config.imageEndpoint, provider: config.imageProvider, signal });
    } catch (error) {
      // The SDK reports the provider's HTTP status on its errors.
      const status = (error as { httpResponse?: { status?: number } }).httpResponse?.status;
      throw status ? failureFor(status) : error;
    }
  });
}

/** Pulls a JSON object out of a reply that may include reasoning, prose or a code fence. */
export function parseJsonReply(reply: string): unknown {
  const text = reply.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) throw new SyntaxError('No JSON object in reply.');
  return JSON.parse(text.slice(start, end + 1));
}
