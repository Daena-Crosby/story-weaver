# AI model configuration

## Status: blocked on billing

On 2026-12-30, live calls with the configured token returned **HTTP 402** for both text and image generation:

> Add a card and verify it with 3D Secure to get $0.10 in monthly Inference Providers credits […] or purchase pre-paid credits.

**To unblock:** add a payment method or credits at <https://huggingface.co/settings/billing>. No code or configuration change is needed. The app shows "The AI provider account has no credit" until then.

Live output quality and JSON reliability are therefore **unverified**.

## Configured models

Checked against Hugging Face's public model metadata on 2026-12-30.

| Use | Variable | Model | Licence | Live providers |
| --- | --- | --- | --- | --- |
| Text ideation and map plans | `HF_TEXT_MODEL` | `Qwen/Qwen3.5-27B` | Apache-2.0 | DeepInfra |
| Map artwork | `HF_IMAGE_MODEL` | `black-forest-labs/FLUX.1-schnell` | Apache-2.0 (page is gated) | fal-ai, Wavespeed, Replicate |
| Embeddings (not yet used) | `HF_EMBEDDING_MODEL` | `BAAI/bge-m3` | MIT | HF Inference, DeepInfra, Parasail |

Recheck the licence and each provider's data-retention terms before commercial use.

## Variables

Set as Supabase function secrets. Names in parentheses are also accepted.

| Variable | Default | Purpose |
| --- | --- | --- |
| `HF_TOKEN` | none | Token with "Make calls to Inference Providers" |
| `AI_ENABLED` | on if a token is set | `false` switches AI off |
| `HF_TEXT_MODEL` (`…_ID`) | none | Chat model |
| `HF_IMAGE_MODEL` (`…_ID`) | none | Text-to-image model |
| `HF_EMBEDDING_MODEL` (`…_ID`) | none | Embedding model |
| `HF_CHAT_BASE_URL` (`HF_INFERENCE_ENDPOINT`) | `https://router.huggingface.co/v1` | Router or dedicated endpoint |
| `HF_IMAGE_PROVIDER` | automatic | Pin `fal-ai`, `replicate` or `wavespeed` |
| `HF_IMAGE_ENDPOINT`, `HF_EMBEDDING_ENDPOINT` | none | Dedicated endpoints |
| `AI_DEFAULT_TEMPERATURE` (`AI_TEMPERATURE`) | 0.8 | |
| `AI_MAX_OUTPUT_TOKENS` (`AI_MAX_TOKENS`) | 1500 | |
| `AI_REQUEST_TIMEOUT_MS` (`AI_TIMEOUT_MS`) | 60000 | Per attempt, at most 140000 |
| `AI_MAX_RETRIES` | 1 | Only for 429, 5xx and network errors |
| `AI_JSON_MODE` | false | Send `response_format: json_object` if your provider supports it |
| `AI_MAX_REQUESTS_PER_USER`, `AI_RATE_WINDOW_SECONDS` | 20, 3600 | Quota |

## Inference method and formats

- **Text:** OpenAI-compatible `POST {base}/chat/completions` with `model`, `messages`, `temperature`, `max_tokens`. The reply must contain one JSON object; `<think>` blocks and code fences are removed.
- **Image:** `@huggingface/inference` `textToImage`, 1024×768, returning PNG, JPEG or WebP bytes. The SDK is used because each provider has its own request format.
- **Embeddings:** `POST {base}/embeddings`. The adapter is implemented and tested, but no feature calls it yet.

Request to `ai-generate`:

```json
{ "feature": "names", "projectId": "uuid", "idempotencyKey": "uuid", "prompt": "…",
  "context": [{ "type": "character", "id": "uuid" }], "consent": true }
```

Features are `worldbuilding`, `names`, `character`, `plot`, `map_plan` and `map_image`. Output shapes are the Zod schemas in `backend/supabase/functions/_shared/aiSchemas.ts`. The response adds `jobId` and `provenance` (provider, model, prompt version, time, records shared).

## Known limitations

- `Qwen3.5-27B` is a reasoning model. Hidden reasoning counts against the token limit; if replies arrive empty or truncated, raise `AI_MAX_OUTPUT_TOKENS`.
- No streaming, and a running request cannot be cancelled from the browser.
- Image generation is synchronous inside the function's time limit.

## Local development

`npm run dev:local` uses a labelled **development fixture**, never a model. `npm run dev:local:live-ai` reads `HF_*` and `AI_*` from `backend/.env` and calls the real provider.
