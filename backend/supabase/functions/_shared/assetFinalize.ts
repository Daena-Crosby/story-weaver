import { z } from 'zod';
import { createHandler, enforceRateLimit, HttpError, readJson, type FunctionDeps } from './http.ts';
import { inspectImage, sha256 } from './images.ts';

export const IMAGE_BUCKETS = ['project-covers', 'character-portraits', 'world-art', 'map-assets'] as const;
export const ALL_BUCKETS = [...IMAGE_BUCKETS, 'manuscript-attachments', 'exports'] as const;

const MAX_DIMENSION = 8192;

const schema = z.object({
  bucket: z.enum(IMAGE_BUCKETS),
  path: z.string().max(300),
  projectId: z.string().uuid(),
});

/** Inspects an uploaded object and, only if it is a genuine image, records it as an asset. */
export function createAssetFinalizeHandler(deps: FunctionDeps) {
  return createHandler('asset-finalize', deps, async (request, caller) => {
    const parsed = schema.safeParse(await readJson(request));
    if (!parsed.success) throw new HttpError(400, 'invalid_request', 'Invalid upload description.');
    const { bucket, path, projectId } = parsed.data;

    if (!new RegExp(`^${caller.userId}/${projectId}/[A-Za-z0-9-]+\\.(png|jpg|webp)$`).test(path)) {
      throw new HttpError(403, 'forbidden', 'That file does not belong to this project.');
    }
    const { data: project } = await caller.db.from('projects').select('id').eq('id', projectId).maybeSingle();
    if (!project) throw new HttpError(404, 'not_found', 'Project not found.');
    await enforceRateLimit(deps, `upload:${caller.userId}`, Number(deps.env('UPLOAD_MAX_PER_HOUR')) || 120, 3600);

    const storage = caller.db.storage.from(bucket);
    const { data: blob, error } = await storage.download(path);
    if (error || !blob) throw new HttpError(404, 'not_found', 'The uploaded file could not be found.');

    const reject = async (message: string): Promise<never> => {
      await storage.remove([path]);
      throw new HttpError(415, 'unsupported_file', message);
    };
    const maxBytes = (Number(deps.env('MAX_UPLOAD_MB') || deps.env('UPLOAD_MAX_SIZE_MB')) || 10) * 1024 * 1024;
    if (blob.size > maxBytes) await reject('That image is too large.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const info = inspectImage(bytes);
    if (!info) return reject('Only PNG, JPEG and WebP images are accepted.');
    if (!path.endsWith(`.${info.extension}`)) return reject('The file extension does not match its contents.');
    if (info.width < 1 || info.height < 1 || info.width > MAX_DIMENSION || info.height > MAX_DIMENSION) {
      return reject(`Images may be at most ${MAX_DIMENSION} pixels on each side.`);
    }

    const { data: asset, error: insertError } = await deps.serviceClient().from('assets').insert({
      owner_id: caller.userId, project_id: projectId, bucket, object_path: path, mime_type: info.mime,
      size_bytes: bytes.length, width: info.width, height: info.height, checksum: await sha256(bytes), source: 'upload',
    }).select('*').single();
    if (insertError) {
      if (insertError.code === '23505') throw new HttpError(409, 'duplicate_request', 'That file is already registered.');
      await storage.remove([path]);
      throw new Error('asset insert failed');
    }
    return { asset };
  });
}
