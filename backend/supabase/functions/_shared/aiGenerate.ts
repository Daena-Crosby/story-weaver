import { aiRequestSchema, outputSchemas, type AiRequest, type AiResponse, type ContextType } from './aiSchemas.ts';
import { FIXTURE_IMAGE, FIXTURE_REPLIES } from './fixtures.ts';
import { createHandler, enforceRateLimit, HttpError, readJson, type Caller, type FunctionDeps } from './http.ts';
import { inspectImage, sha256 } from './images.ts';
import { buildImagePrompt, buildMessages, PROMPT_VERSION } from './prompts.ts';
import { generateImage, generateText, missingSettings, parseJsonReply, ProviderError, readAiConfig, type AiConfig } from './provider.ts';

const SOURCES: Record<ContextType, { table: string; columns: string }> = {
  character: { table: 'characters', columns: 'id, name, role, species, age, summary, profile, tags' },
  world_entry: { table: 'world_entries', columns: 'id, name, summary, description, attributes, tags' },
  scene: { table: 'scenes', columns: 'id, title, summary, purpose, conflict, outcome, status' },
  chapter: { table: 'chapters', columns: 'id, title, content_text' },
  plot_point: { table: 'plot_points', columns: 'id, title, description, type' },
};

const PER_RECORD_CHARS = 6000;
const TOTAL_CONTEXT_CHARS = 24_000;

/** Reads only the records the author selected, as the author, and only from this project. */
async function loadContext(request: AiRequest, caller: Caller) {
  const summary: { type: ContextType; name: string }[] = [];
  const blocks: string[] = [];
  let remaining = TOTAL_CONTEXT_CHARS;
  for (const item of request.context) {
    const source = SOURCES[item.type];
    const { data, error } = await caller.db.from(source.table).select(source.columns).eq('id', item.id).eq('project_id', request.projectId).maybeSingle();
    if (error || !data) throw new HttpError(400, 'context_unavailable', 'A selected record is no longer available in this project.');
    const { id: _id, ...fields } = data as unknown as Record<string, unknown>;
    const block = `${item.type}: ${JSON.stringify(fields)}`.slice(0, Math.min(PER_RECORD_CHARS, remaining));
    remaining -= block.length;
    blocks.push(block);
    summary.push({ type: item.type, name: String(fields.name ?? fields.title ?? 'Untitled') });
  }
  return { summary, blocks };
}

function requireConfigured(config: AiConfig, capability: 'text' | 'image', deps: FunctionDeps) {
  const missing = missingSettings(config, capability);
  if (capability === 'image' && config.provider !== 'fixture' && !deps.generateImage) missing.push('image generator');
  if (missing.length) throw new HttpError(503, 'ai_not_configured', 'This AI feature has not been configured yet.', { missing });
}

export function createAiGenerateHandler(deps: FunctionDeps) {
  return createHandler('ai-generate', deps, async (httpRequest, caller): Promise<AiResponse> => {
    const config = readAiConfig(deps.env);
    if (!config.enabled) throw new HttpError(503, 'ai_disabled', 'AI assistance is switched off for this installation.');

    const parsed = aiRequestSchema.safeParse(await readJson(httpRequest));
    if (!parsed.success) throw new HttpError(400, 'invalid_request', parsed.error.issues[0]?.message ?? 'Invalid request.');
    const request = parsed.data;

    const { data: project } = await caller.db.from('projects').select('id, genre').eq('id', request.projectId).maybeSingle();
    if (!project) throw new HttpError(404, 'not_found', 'Project not found.');
    const { data: profile } = await caller.db.from('profiles').select('preferences').eq('id', caller.userId).maybeSingle();
    if ((profile?.preferences as { aiEnabled?: boolean } | undefined)?.aiEnabled === false) {
      throw new HttpError(403, 'ai_disabled_by_user', 'AI assistance is turned off in your account settings.');
    }

    const capability = request.feature === 'map_image' ? 'image' : 'text';
    requireConfigured(config, capability, deps);
    const context = await loadContext(request, caller);
    await enforceRateLimit(deps, `ai:${caller.userId}`, config.requestsPerWindow, config.windowSeconds);

    const provider = config.provider === 'fixture' ? 'development-fixture' : 'huggingface';
    const model = config.provider === 'fixture' ? 'fixture' : (capability === 'image' ? config.imageModel! : config.textModel!);
    const service = deps.serviceClient();
    const { data: job, error: jobError } = await service.from('ai_jobs').insert({
      owner_id: caller.userId, project_id: request.projectId, feature: request.feature, provider, model_id: model,
      prompt_version: PROMPT_VERSION, status: 'running', idempotency_key: request.idempotencyKey,
      request_hash: await sha256(new TextEncoder().encode(JSON.stringify([request.feature, request.prompt, request.context]))),
    }).select('id').single();
    if (jobError?.code === '23505') throw new HttpError(409, 'duplicate_request', 'That request was already submitted.');
    if (jobError || !job) throw new Error('job insert failed');

    const started = Date.now();
    const finish = (values: Record<string, unknown>) =>
      service.from('ai_jobs').update({ ...values, latency_ms: Date.now() - started, completed_at: new Date().toISOString() }).eq('id', job.id);

    try {
      let output: unknown;
      let usage: Record<string, number> = {};

      if (request.feature === 'map_image') {
        const bytes = config.provider === 'fixture' ? FIXTURE_IMAGE : await generateImage(config, deps.generateImage!, buildImagePrompt(request.prompt));
        const info = inspectImage(bytes);
        if (!info || bytes.length > 10 * 1024 * 1024) throw new ProviderError('provider_error', false, 'The provider did not return a usable image.');
        const path = `${caller.userId}/${request.projectId}/${crypto.randomUUID()}.${info.extension}`;
        const upload = await service.storage.from('map-assets').upload(path, bytes, { contentType: info.mime });
        if (upload.error) throw new Error('asset upload failed');
        const { data: asset, error } = await service.from('assets').insert({
          owner_id: caller.userId, project_id: request.projectId, bucket: 'map-assets', object_path: path, mime_type: info.mime,
          size_bytes: bytes.length, width: info.width, height: info.height, checksum: await sha256(bytes), source: 'generated',
          metadata: { provider, model, promptVersion: PROMPT_VERSION },
        }).select('id').single();
        if (error || !asset) {
          await service.storage.from('map-assets').remove([path]);
          throw new Error('asset insert failed');
        }
        output = { assetId: asset.id };
      } else {
        const messages = buildMessages(request.feature, { genre: project.genre as string, prompt: request.prompt, context: context.blocks });
        const reply = config.provider === 'fixture'
          ? { text: JSON.stringify(FIXTURE_REPLIES[request.feature]), usage: {} }
          : await generateText(config, deps.fetch, messages);
        usage = reply.usage;
        let candidate: unknown;
        try {
          candidate = parseJsonReply(reply.text);
        } catch {
          throw new HttpError(502, 'invalid_output', 'The AI reply could not be read. Nothing was changed; please try again.');
        }
        const checked = outputSchemas[request.feature].safeParse(candidate);
        if (!checked.success) throw new HttpError(502, 'invalid_output', 'The AI reply was not in the expected form. Nothing was changed; please try again.');
        output = checked.data;
      }

      await finish({ status: 'succeeded', usage });
      return {
        jobId: job.id as string, feature: request.feature, output: output as AiResponse['output'],
        provenance: { provider, model, promptVersion: PROMPT_VERSION, generatedAt: new Date().toISOString(), context: context.summary },
      };
    } catch (error) {
      const code = error instanceof ProviderError || error instanceof HttpError ? error.code : 'internal_error';
      await finish({ status: 'failed', error_code: code });
      if (error instanceof ProviderError) throw new HttpError(error.code === 'provider_timeout' ? 504 : 502, error.code, `${error.message} Nothing was changed.`);
      throw error;
    }
  });
}
