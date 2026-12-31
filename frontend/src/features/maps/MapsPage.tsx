import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Plus } from 'lucide-react';
import { blankMap } from '@shared/mapSchema';
import { useCurrentProject } from '../../app/projectContext';
import { EmptyState, ErrorState, Loading, Menu, Modal, PageHeader } from '../../components/ui';
import { useConfirm } from '../../components/ui/confirm';
import { deleteAsset } from '../../services/assets';
import { deleteRows, insertRow, updateRow, useProjectMutation, useRows } from '../../services/rows';
import type { Tables } from '../../types/database';
import { MapEditor } from './MapEditor';
import { parseMapDocument } from './mapModel';

const SIZES = { landscape: [1600, 1000], portrait: [1000, 1400], square: [1400, 1400], wide: [2200, 1100] } as const;

export function MapsPage() {
  const project = useCurrentProject();
  const { mapId } = useParams();
  const navigate = useNavigate();
  const confirm = useConfirm();
  const query = useRows('maps', project.id);
  const [dialog, setDialog] = useState<'new' | Tables<'maps'> | null>(null);
  const base = `/projects/${project.id}/maps`;
  const maps = query.data ?? [];
  const map = mapId ? maps.find((m) => m.id === mapId) : maps[0];
  const document = map ? parseMapDocument(map.document) : null;

  const create = useProjectMutation(project.id, ({ title, shape }: { title: string; shape: keyof typeof SIZES }) =>
    insertRow('maps', { project_id: project.id, title, document: blankMap(...SIZES[shape]) as never }));
  const rename = useProjectMutation(project.id, ({ id, title }: { id: string; title: string }) => updateRow('maps', id, { title }));
  const remove = useProjectMutation(project.id, async (target: Tables<'maps'>) => {
    await deleteRows('maps', { id: target.id });
    if (target.background_asset_id) await deleteAsset(target.background_asset_id).catch(() => undefined);
  }, 'Map deleted.');

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const title = String(data.get('title') ?? '').trim() || 'Untitled map';
    if (dialog === 'new') create.mutate({ title, shape: String(data.get('shape')) as keyof typeof SIZES }, { onSuccess: (row) => navigate(`${base}/${row.id}`) });
    else if (dialog) rename.mutate({ id: dialog.id, title });
    setDialog(null);
  };

  if (query.isPending) return <Loading label="Unrolling the charts" />;
  if (query.error) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;

  return (
    <div className="page-enter">
      <PageHeader eyebrow="Cartographer’s chamber" title={map?.title ?? 'Map Room'} description="Layered, editable charts of your country."
        actions={<>
          {maps.length > 1 ? <select className="field !w-52" aria-label="Choose map" value={map?.id ?? ''} onChange={(e) => navigate(`${base}/${e.target.value}`)}>{maps.map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}</select> : null}
          {map ? <Menu label="Map actions" items={[
            { label: 'Rename', onSelect: () => setDialog(map) },
            { label: 'Delete map', danger: true, onSelect: () => void confirm({ title: `Delete “${map.title}”?`, message: 'The map and its background are removed permanently.', danger: true, confirmLabel: 'Delete map' }).then((ok) => { if (ok) remove.mutate(map, { onSuccess: () => navigate(base, { replace: true }) }); }) },
          ]} /> : null}
          <button type="button" className="btn btn-primary" onClick={() => setDialog('new')}><Plus size={14} />New map</button>
        </>} />

      {map && document ? <MapEditor key={map.id} map={map} initial={document} />
        : map ? <ErrorState error={new Error('invalid map')} />
          : <EmptyState title={mapId ? 'That map is not here' : 'No charts yet'} action={<button type="button" className="btn btn-primary" onClick={() => setDialog('new')}>Unroll a blank map</button>}>Begin with blank parchment. You can draw everything yourself, or ask for a draft once you have a map open.</EmptyState>}

      <Modal open={Boolean(dialog)} onOpenChange={(open) => { if (!open) setDialog(null); }} title={dialog === 'new' ? 'New map' : 'Rename map'}>
        <form className="space-y-3" onSubmit={submit}>
          <label className="block"><span className="label">Map name</span><input autoFocus name="title" className="field" maxLength={200} defaultValue={dialog && dialog !== 'new' ? dialog.title : ''} placeholder="e.g. The Saltmarsh Reach" /></label>
          {dialog === 'new' ? <label className="block"><span className="label">Shape</span><select name="shape" className="field"><option value="landscape">Landscape</option><option value="portrait">Portrait</option><option value="square">Square</option><option value="wide">Wide atlas spread</option></select></label> : null}
          <button type="submit" className="btn btn-primary">{dialog === 'new' ? 'Create map' : 'Save name'}</button>
        </form>
      </Modal>
    </div>
  );
}
