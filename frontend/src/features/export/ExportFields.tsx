import { useState } from 'react';
import { Field } from '../../components/ui';
import { DEFAULT_EXPORT_OPTIONS, FONT_SIZES, MARGINS, PAGE_SIZES, type ExportFormat, type ExportOptions } from '../../lib/export/model';
import { useProfile } from '../../services/profile';
import { useUser } from '../auth/AuthProvider';

const FORMATS: [ExportFormat, string][] = [['docx', 'Word (.docx)'], ['pdf', 'PDF'], ['markdown', 'Markdown']];

/** The choices shared by every document export. */
export function useExportSettings(defaultTitle: string) {
  const user = useUser();
  const profile = useProfile(user.id);
  const [format, setFormat] = useState<ExportFormat>('docx');
  const [title, setTitle] = useState(defaultTitle);
  const [authorEdit, setAuthor] = useState<string>();
  const [options, setOptions] = useState<ExportOptions>(DEFAULT_EXPORT_OPTIONS);
  const author = authorEdit ?? profile.data?.display_name ?? '';
  return {
    format, setFormat, title, setTitle, author, setAuthor, options,
    change: (patch: Partial<ExportOptions>) => setOptions((current) => ({ ...current, ...patch })),
    documentTitle: title.trim() || defaultTitle,
  };
}

export function ExportFields({ settings }: { settings: ReturnType<typeof useExportSettings> }) {
  const { format, options, change } = settings;
  return (
    <div className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Document title"><input className="field" value={settings.title} maxLength={200} onChange={(e) => settings.setTitle(e.target.value)} /></Field>
        <Field label="Author name"><input className="field" value={settings.author} maxLength={100} onChange={(e) => settings.setAuthor(e.target.value)} /></Field>
      </div>
      <fieldset className="flex flex-wrap items-center gap-4 border-0 p-0">
        <legend className="label">Format</legend>
        {FORMATS.map(([value, label]) => (
          <label key={value} className="flex items-center gap-1.5 text-sm"><input type="radio" name="format" value={value} checked={format === value} onChange={() => settings.setFormat(value)} />{label}</label>
        ))}
      </fieldset>
      {format === 'markdown' ? <p className="hint">Markdown is plain text, so it has no page layout.</p> : (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Page size"><select className="field" value={options.pageSize} onChange={(e) => change({ pageSize: e.target.value as ExportOptions['pageSize'] })}>{Object.entries(PAGE_SIZES).map(([id, size]) => <option key={id} value={id}>{size.label}</option>)}</select></Field>
            <Field label="Margins"><select className="field" value={options.margins} onChange={(e) => change({ margins: e.target.value as ExportOptions['margins'] })}>{Object.entries(MARGINS).map(([id, margin]) => <option key={id} value={id}>{margin.label}</option>)}</select></Field>
            <Field label="Font size"><select className="field" value={options.fontSize} onChange={(e) => change({ fontSize: Number(e.target.value) })}>{FONT_SIZES.map((size) => <option key={size} value={size}>{size} pt</option>)}</select></Field>
          </div>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={options.titlePage} onChange={(e) => change({ titlePage: e.target.checked })} />Title page</label>
            <label className="flex items-center gap-1.5"><input type="checkbox" checked={options.pageNumbers} onChange={(e) => change({ pageNumbers: e.target.checked })} />Page numbers</label>
          </div>
        </div>
      )}
    </div>
  );
}

export const PdfCharacterWarning = () => (
  <p role="alert" className="border border-oxblood p-2 text-xs text-danger">Some characters in this text, such as emoji or non-Latin, non-Greek, non-Cyrillic scripts, are missing from the PDF font and would not appear. Choose Word or Markdown to keep them.</p>
);
