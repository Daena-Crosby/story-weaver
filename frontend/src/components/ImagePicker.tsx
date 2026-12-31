import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ImagePlus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { attachAsset, deleteAsset, uploadImage, useAssetUrl, type Bucket, type CopyInstruction } from '../services/assets';
import { friendlyError } from '../services/errors';
import { useUser } from '../features/auth/AuthProvider';

/** Upload, replace or remove the single image attached to a record. */
export function ImagePicker({ projectId, bucket, target, targetId, assetId, label, shape = 'portrait' }: {
  projectId: string; bucket: Bucket; target: CopyInstruction['target']; targetId: string; assetId: string | null; label: string; shape?: 'portrait' | 'wide';
}) {
  const user = useUser();
  const url = useAssetUrl(assetId);
  const client = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const refresh = () => Promise.all([
    client.invalidateQueries({ queryKey: ['rows', projectId] }),
    client.invalidateQueries({ queryKey: ['project', projectId] }),
    client.invalidateQueries({ queryKey: ['projects'] }),
  ]);

  const change = async (file: File | null) => {
    setBusy(true);
    try {
      const next = file ? await uploadImage(user.id, projectId, bucket, file) : null;
      await attachAsset(target, targetId, next?.id ?? null);
      // The old file is removed only after the record points elsewhere.
      if (assetId) await deleteAsset(assetId).catch(() => undefined);
      await refresh();
      toast.success(file ? 'Image saved.' : 'Image removed.');
    } catch (error) {
      toast.error(friendlyError(error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="flex flex-col items-start gap-2">
      <div className={`flex items-center justify-center overflow-hidden border border-line-strong bg-[var(--field)] p-1 ${shape === 'portrait' ? 'h-40 w-32' : 'h-36 w-full max-w-sm'}`}>
        {url.data ? <img src={url.data} alt={label} className="h-full w-full object-cover" /> : <span className="meta px-2 text-center text-[10px]">{busy ? 'Uploading…' : 'No image'}</span>}
      </div>
      <div className="flex gap-1">
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" aria-label={`Choose ${label.toLowerCase()}`} onChange={(e) => { const file = e.target.files?.[0]; if (file) void change(file); }} />
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => input.current?.click()}><ImagePlus size={13} />{assetId ? 'Replace' : 'Upload'}</button>
        {assetId ? <button type="button" className="btn btn-sm btn-icon" disabled={busy} aria-label={`Remove ${label.toLowerCase()}`} onClick={() => void change(null)}><Trash2 size={13} /></button> : null}
      </div>
    </div>
  );
}
