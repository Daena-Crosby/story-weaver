import { useQuery } from '@tanstack/react-query';
import type { Tables } from '../types/database';
import { supabase } from './supabase';
import { AppError, friendlyError, unwrap } from './errors';

export type Bucket = 'project-covers' | 'character-portraits' | 'world-art' | 'map-assets';
export type Asset = Tables<'assets'>;
export type CopyInstruction = { bucket: Bucket; object_path: string; target: 'cover' | 'character' | 'world_entry' | 'map'; target_id: string };

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const EXTENSIONS: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const SIGNED_URL_TTL = 600;

async function functionError(error: unknown): Promise<AppError> {
  const response = (error as { context?: Response }).context;
  const body = response ? await response.clone().json().catch(() => null) : null;
  return body?.error?.message ? new AppError(body.error.message, body.error.code) : friendlyError(error);
}

export async function invokeFunction<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) throw await functionError(error);
  return data as T;
}

async function finalize(bucket: Bucket, path: string, projectId: string): Promise<Asset> {
  const { asset } = await invokeFunction<{ asset: Asset }>('asset-finalize', { bucket, path, projectId });
  return asset;
}

/** Uploads to the caller's private folder; the server verifies the bytes before recording it. */
export async function uploadImage(userId: string, projectId: string, bucket: Bucket, file: File): Promise<Asset> {
  const extension = EXTENSIONS[file.type];
  if (!extension) throw new AppError('Choose a PNG, JPEG or WebP image.');
  if (file.size > MAX_UPLOAD_BYTES) throw new AppError('Images must be 10 MB or smaller.');
  const path = `${userId}/${projectId}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, { contentType: file.type, cacheControl: '31536000' });
  if (error) throw friendlyError(error);
  return finalize(bucket, path, projectId);
}

export async function copyAsset(userId: string, projectId: string, source: CopyInstruction): Promise<Asset> {
  const path = `${userId}/${projectId}/${crypto.randomUUID()}.${source.object_path.split('.').pop()}`;
  const { error } = await supabase.storage.from(source.bucket).copy(source.object_path, path);
  if (error) throw friendlyError(error);
  return finalize(source.bucket, path, projectId);
}

export async function attachAsset(target: CopyInstruction['target'], id: string, assetId: string | null) {
  const request = target === 'cover' ? supabase.from('projects').update({ cover_asset_id: assetId }).eq('id', id)
    : target === 'character' ? supabase.from('characters').update({ portrait_asset_id: assetId }).eq('id', id)
      : target === 'world_entry' ? supabase.from('world_entries').update({ asset_id: assetId }).eq('id', id)
        : supabase.from('maps').update({ background_asset_id: assetId }).eq('id', id);
  unwrap(await request);
}

export async function deleteAsset(assetId: string) {
  const asset = unwrap(await supabase.from('assets').select('*').eq('id', assetId).maybeSingle()) as Asset | null;
  if (!asset) return;
  const { error } = await supabase.storage.from(asset.bucket).remove([asset.object_path]);
  if (error) throw friendlyError(error);
  unwrap(await supabase.from('assets').delete().eq('id', assetId));
}

export async function removeProjectFiles(userId: string, projectId: string) {
  for (const bucket of ['project-covers', 'character-portraits', 'world-art', 'map-assets']) {
    const prefix = `${userId}/${projectId}`;
    for (;;) {
      const { data, error } = await supabase.storage.from(bucket).list(prefix, { limit: 100 });
      if (error) throw friendlyError(error);
      if (!data.length) break;
      const removed = await supabase.storage.from(bucket).remove(data.map((file) => `${prefix}/${file.name}`));
      if (removed.error) throw friendlyError(removed.error);
      if (!removed.data.length) break;
    }
  }
}

/** Short-lived signed URL for a private asset. Only the asset id is ever stored. */
export function useAssetUrl(assetId: string | null | undefined) {
  return useQuery({
    queryKey: ['asset-url', assetId],
    enabled: Boolean(assetId),
    staleTime: (SIGNED_URL_TTL - 60) * 1000,
    refetchInterval: (SIGNED_URL_TTL - 60) * 1000,
    queryFn: async () => {
      const asset = unwrap(await supabase.from('assets').select('bucket, object_path').eq('id', assetId!).maybeSingle()) as Pick<Asset, 'bucket' | 'object_path'> | null;
      if (!asset) return null;
      const { data, error } = await supabase.storage.from(asset.bucket).createSignedUrl(asset.object_path, SIGNED_URL_TTL);
      if (error) throw friendlyError(error);
      return data.signedUrl;
    },
  });
}
