import { useState } from 'react';
import { toast } from 'sonner';
import { MapCanvas } from '../components/MapCanvas';
import { useLibrary } from '../state/LibraryContext';

export function MapsPage() {
  const { books, currentBookId, saveMap } = useLibrary();
  const book = books.find(item => item.id === currentBookId)!;
  const [name, setName] = useState(book.maps?.[0]?.name ?? 'World Map');
  const activeMap = book.maps?.[0];
  return <div className="page"><header><p className="eyebrow">Map Builder</p><h2>{name}</h2><input aria-label="Map name" value={name} onChange={event => setName(event.target.value)} /></header><MapCanvas initial={activeMap?.canvasJson} onSave={canvasJson => { saveMap({ id: activeMap?.id, name, canvasJson, visibleLayers: ['political', 'geographic', 'cultural', 'maritime'] }); toast.success('Map saved to this book.'); }} /><p className="muted-copy">Choose a layer, draw paths, then add landmarks and labels. Use the SVG export control for a portable illustration.</p></div>;
}
