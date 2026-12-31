import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import Placeholder from '@tiptap/extension-placeholder';
import {
  ALargeSmall, Bold, ChevronDown, ChevronUp, Download, Eye, Focus, Italic, Link2, List, ListOrdered, ListTree, Minimize2, Minus, PanelRight, Quote, Redo2,
  Replace, Search, Strikethrough, Underline, Undo2, X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { SaveState } from '../../lib/autosave';
import { editorExtensions } from '../../lib/editorSchema';
import { docToText, type Doc } from '../../lib/doc';
import { deleteDraft, draftKey, readDraft, type Draft } from '../../lib/drafts';
import { formatAgo, formatNumber } from '../../lib/format';
import { Menu, Modal, SaveStatus } from '../../components/ui';
import { supabase } from '../../services/supabase';
import { friendlyError, unwrap } from '../../services/errors';
import { preferencesOf, useProfile, useTextSize } from '../../services/profile';
import { TextSizeControl } from '../../components/TextSizeControl';
import { useUser } from '../auth/AuthProvider';
import { chapterSaver, liveWordCount, patchChapterCache, preserveAsVersion, type Chapter } from './chapterSavers';
import { Find, findState, replaceAll, replaceCurrent, setFind } from './findPlugin';

const cursorKey = (chapterId: string) => `story-weavers.cursor.${chapterId}`;

function ToolButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="btn btn-quiet btn-sm btn-icon" aria-label={label} title={label} aria-pressed={active} disabled={disabled}
      onMouseDown={(e) => e.preventDefault()} onClick={onClick}>{children}</button>
  );
}

function Toolbar({ editor, onFind, onLink }: { editor: Editor; onFind: () => void; onLink: () => void }) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'), italic: e.isActive('italic'), underline: e.isActive('underline'), strike: e.isActive('strike'),
      quote: e.isActive('blockquote'), bullets: e.isActive('bulletList'), ordered: e.isActive('orderedList'), link: e.isActive('link'),
      level: [1, 2, 3].find((level) => e.isActive('heading', { level })) ?? 0, undo: e.can().undo(), redo: e.can().redo(),
    }),
  });
  const chain = () => editor.chain().focus();
  return (
    <div role="toolbar" aria-label="Formatting" className="flex max-w-full items-center gap-0.5 overflow-x-auto [&>*]:shrink-0 sm:flex-wrap sm:overflow-visible">
      <select aria-label="Paragraph style" className="field !min-h-8 !w-auto !py-1 text-xs" value={state.level}
        onChange={(e) => { const level = Number(e.target.value); if (level) chain().setHeading({ level: level as 1 | 2 | 3 }).run(); else chain().setParagraph().run(); }}>
        <option value={0}>Body</option><option value={1}>Heading 1</option><option value={2}>Heading 2</option><option value={3}>Heading 3</option>
      </select>
      <ToolButton label="Bold" active={state.bold} onClick={() => chain().toggleBold().run()}><Bold size={14} /></ToolButton>
      <ToolButton label="Italic" active={state.italic} onClick={() => chain().toggleItalic().run()}><Italic size={14} /></ToolButton>
      <ToolButton label="Underline" active={state.underline} onClick={() => chain().toggleUnderline().run()}><Underline size={14} /></ToolButton>
      <ToolButton label="Strikethrough" active={state.strike} onClick={() => chain().toggleStrike().run()}><Strikethrough size={14} /></ToolButton>
      <ToolButton label="Block quotation" active={state.quote} onClick={() => chain().toggleBlockquote().run()}><Quote size={14} /></ToolButton>
      <ToolButton label="Bulleted list" active={state.bullets} onClick={() => chain().toggleBulletList().run()}><List size={14} /></ToolButton>
      <ToolButton label="Numbered list" active={state.ordered} onClick={() => chain().toggleOrderedList().run()}><ListOrdered size={14} /></ToolButton>
      <ToolButton label="Scene break" onClick={() => chain().setHorizontalRule().run()}><Minus size={14} /></ToolButton>
      <ToolButton label="Link" active={state.link} onClick={onLink}><Link2 size={14} /></ToolButton>
      <ToolButton label="Undo" disabled={!state.undo} onClick={() => chain().undo().run()}><Undo2 size={14} /></ToolButton>
      <ToolButton label="Redo" disabled={!state.redo} onClick={() => chain().redo().run()}><Redo2 size={14} /></ToolButton>
      <ToolButton label="Find and replace" onClick={onFind}><Search size={14} /></ToolButton>
    </div>
  );
}

function FindBar({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [term, setTerm] = useState('');
  const [replacement, setReplacement] = useState('');
  const state = useEditorState({ editor, selector: ({ editor: e }) => ({ count: findState(e).matches.length, index: findState(e).index }) });
  useEffect(() => () => { if (!editor.isDestroyed) setFind(editor, ''); }, [editor]);
  const step = (delta: number) => setFind(editor, term, state.index + delta);
  return (
    <div role="search" aria-label="Find and replace" className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2">
      <input autoFocus className="field !min-h-8 !w-44 text-xs" placeholder="Find" aria-label="Find" value={term}
        onChange={(e) => { setTerm(e.target.value); setFind(editor, e.target.value); }}
        onKeyDown={(e) => { if (e.key === 'Enter') step(e.shiftKey ? -1 : 1); if (e.key === 'Escape') onClose(); }} />
      <span className="meta text-[10px]" role="status">{state.count ? `${state.index + 1} of ${state.count}` : term ? 'No matches' : ''}</span>
      <ToolButton label="Previous match" disabled={!state.count} onClick={() => step(-1)}><ChevronUp size={14} /></ToolButton>
      <ToolButton label="Next match" disabled={!state.count} onClick={() => step(1)}><ChevronDown size={14} /></ToolButton>
      <input className="field !min-h-8 !w-44 text-xs" placeholder="Replace with" aria-label="Replace with" value={replacement} onChange={(e) => setReplacement(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }} />
      <button type="button" className="btn btn-sm" disabled={!state.count} onClick={() => replaceCurrent(editor, replacement)}><Replace size={12} />Replace</button>
      <button type="button" className="btn btn-sm" disabled={!state.count} onClick={() => { const n = replaceAll(editor, replacement); toast.success(`Replaced ${n} occurrence${n === 1 ? '' : 's'}.`); }}>All</button>
      <ToolButton label="Close find" onClick={onClose}><X size={14} /></ToolButton>
    </div>
  );
}

function SessionInfo({ chapterId }: { chapterId: string }) {
  const session = useQuery({
    queryKey: ['session', chapterId],
    queryFn: async () => unwrap(await supabase.from('writing_sessions').select('words_added, started_at, ended_at')
      .eq('chapter_id', chapterId).gte('ended_at', new Date(Date.now() - 30 * 60_000).toISOString()).order('ended_at', { ascending: false }).limit(1))[0] ?? null,
  });
  if (!session.data) return <span className="meta text-[10px]">No session yet</span>;
  const minutes = Math.max(1, Math.round((new Date(session.data.ended_at).getTime() - new Date(session.data.started_at).getTime()) / 60_000));
  const words = session.data.words_added;
  return <span className="meta text-[10px]">Session {words >= 0 ? '+' : ''}{formatNumber(words)} words · {minutes} min</span>;
}

export type EditorChrome = {
  focus: boolean;
  onToggleFocus: () => void;
  onOpenNavigator: () => void;
  onToggleInspector: () => void;
  inspectorOpen: boolean;
  onExport: () => void;
  onTitle: (title: string) => void;
};

/** Mount with a key of chapter id and generation: every chapter gets its own editor and undo history. */
export function ChapterEditor({ chapter, chrome, onReplaced }: { chapter: Chapter; chrome: EditorChrome; onReplaced: () => void }) {
  const user = useUser();
  const client = useQueryClient();
  const profile = useProfile(user.id);
  const prefs = preferencesOf(profile.data);
  const [saver] = useState(() => chapterSaver(client, user.id, chapter));
  const [save, setSave] = useState<SaveState<Doc>>(saver.state);
  const [words, setWords] = useState(chapter.word_count);
  const [preview, setPreview] = useState(false);
  const [finding, setFinding] = useState(false);
  const [sizing, setSizing] = useState(false);
  const [textSize, setTextSize] = useTextSize(user.id);
  const [linking, setLinking] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>();
  const [resolving, setResolving] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [initial] = useState<Doc>(() => saver.pending ?? chapter.content_doc);

  const editor = useEditor({
    extensions: [...editorExtensions(), Placeholder.configure({ placeholder: 'Begin the chapter…' }), Find],
    content: initial,
    editorProps: { attributes: { class: 'prose-manuscript min-h-[50vh]', 'aria-label': 'Manuscript text', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' } },
    onUpdate: ({ editor: instance }) => {
      const doc = instance.getJSON() as Doc;
      saver.change(doc);
      setWords(liveWordCount(doc));
    },
    onSelectionUpdate: ({ editor: instance }) => {
      try { localStorage.setItem(cursorKey(chapter.id), String(instance.state.selection.from)); } catch { /* storage unavailable */ }
    },
  });

  useEffect(() => saver.subscribe(setSave), [saver]);
  useEffect(() => { setWords(liveWordCount(initial)); }, [initial]);
  useEffect(() => () => { void saver.flush(); }, [saver]);

  // Another device saved a newer revision and nothing is waiting here: show it.
  useEffect(() => {
    if (!saver.hasUnsavedChanges && chapter.revision > saver.revision) {
      saver.revision = chapter.revision;
      onReplaced();
    }
  }, [chapter.revision, saver, onReplaced]);

  useEffect(() => {
    let cancelled = false;
    if (saver.hasUnsavedChanges) return;
    void readDraft(draftKey(user.id, chapter.id)).then((found) => {
      if (!cancelled && found && docToText(found.doc) + JSON.stringify(found.doc) !== docToText(chapter.content_doc) + JSON.stringify(chapter.content_doc)) setDraft(found);
    }).catch(() => undefined);
    return () => { cancelled = true; };
    // Only checked when the chapter is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saver, user.id, chapter.id]);

  // Return to where the author was last time.
  useEffect(() => {
    if (!editor) return;
    const position = Number(localStorage.getItem(cursorKey(chapter.id)));
    if (!position) return;
    const timer = setTimeout(() => {
      if (editor.isDestroyed) return;
      editor.chain().setTextSelection(Math.min(position, editor.state.doc.content.size - 1)).focus(undefined, { scrollIntoView: true }).run();
    }, 50);
    return () => clearTimeout(timer);
  }, [editor, chapter.id]);

  useEffect(() => { editor?.setEditable(!preview, false); }, [editor, preview]);

  useEffect(() => {
    const keys = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const letter = event.key.toLowerCase();
      if (letter === 's') { event.preventDefault(); void saver.flush(); }
      if (letter === 'f' && !event.shiftKey) { event.preventDefault(); setFinding(true); }
    };
    window.addEventListener('keydown', keys);
    return () => window.removeEventListener('keydown', keys);
  }, [saver]);

  if (!editor) return null;

  const openLink = () => setLinking(String(editor.getAttributes('link').href ?? ''));
  const applyLink = (event: React.FormEvent) => {
    event.preventDefault();
    const url = linking!.trim();
    if (!url) editor.chain().focus().extendMarkRange('link').unsetLink().run();
    else if (!/^(https?:\/\/|mailto:)/i.test(url)) { toast.error('Links must begin with http://, https:// or mailto:'); return; }
    else if (editor.state.selection.empty && !editor.isActive('link')) editor.chain().focus().insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
    else editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run();
    setLinking(null);
  };

  const restoreDraft = () => {
    // Keeping the draft's revision means a newer server copy is reported as a conflict, not overwritten.
    saver.revision = draft!.revision;
    editor.commands.setContent(draft!.doc, { emitUpdate: true });
    setDraft(undefined);
  };
  const discardDraft = () => { void deleteDraft(draftKey(user.id, chapter.id)); setDraft(undefined); };

  const resolve = async (choice: 'mine' | 'theirs') => {
    setResolving(true);
    try {
      if (choice === 'mine') {
        await preserveAsVersion(chapter, save.remote!, 'Other copy, kept during a conflict');
        await saver.keepMine();
        toast.success('Your text was saved. The other copy is in version history.');
      } else {
        await preserveAsVersion(chapter, editor.getJSON() as Doc, 'Your copy, kept during a conflict');
        const remote = saver.adoptRemote()!;
        patchChapterCache(client, chapter.project_id, chapter.id, { content_doc: remote, revision: saver.revision, content_text: docToText(remote), word_count: liveWordCount(remote) });
        toast.success('Loaded the other copy. Yours is in version history.');
        onReplaced();
      }
      await client.invalidateQueries({ queryKey: ['versions', chapter.id] });
    } catch (error) {
      toast.error(friendlyError(error).message);
    } finally {
      setResolving(false);
    }
  };

  // One list, shown as buttons on wide screens and as a single menu on phones.
  const actions = [
    { label: 'Text size', icon: <ALargeSmall size={14} />, expanded: sizing, onSelect: () => setSizing((v) => !v) },
    { label: preview ? 'Stop preview' : 'Preview', icon: <Eye size={13} />, pressed: preview, onSelect: () => setPreview((v) => !v) },
    { label: 'Export', icon: <Download size={13} />, onSelect: () => { void saver.flush().then(chrome.onExport); } },
    { label: chrome.focus ? 'Leave focus' : 'Focus', icon: chrome.focus ? <Minimize2 size={13} /> : <Focus size={13} />, pressed: chrome.focus, onSelect: chrome.onToggleFocus },
    ...(chrome.focus ? [] : [{ label: 'Notes', icon: <PanelRight size={13} />, pressed: chrome.inspectorOpen, onSelect: chrome.onToggleInspector }]),
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-line bg-surface">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 max-sm:gap-y-0 max-sm:py-1">
          <button type="button" className="btn btn-quiet btn-sm btn-icon lg:hidden" aria-label="Chapters" onClick={chrome.onOpenNavigator}><ListTree size={15} /></button>
          <span className="eyebrow shrink-0 max-sm:sr-only">Chapter {chapter.number}</span>
          <input key={chapter.title} aria-label="Chapter title" className="min-w-0 flex-1 basis-0 border-0 border-b border-transparent bg-transparent font-display !text-xl text-fg focus:border-brass focus:outline-none sm:min-w-32 sm:!text-2xl"
            defaultValue={chapter.title} placeholder="Untitled chapter" maxLength={300}
            onBlur={(e) => { if (e.target.value !== chapter.title) chrome.onTitle(e.target.value); }}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
          <div className="sm:hidden"><Menu label="Editor actions" items={actions} /></div>
          <div className="flex items-center gap-2 max-sm:basis-full max-sm:justify-between">
            <SaveStatus phase={save.phase} savedAt={save.savedAt ?? chapter.last_modified_at} onRetry={() => saver.retry()} />
            <span className="meta text-[10px]" data-testid="word-count">{formatNumber(words)} words{chapter.goal_words ? ` / ${formatNumber(chapter.goal_words)}` : ''}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 max-sm:pb-1">
          {preview ? <p className="meta text-[10px]">Preview · read only</p> : <Toolbar editor={editor} onFind={() => setFinding((v) => !v)} onLink={openLink} />}
          <div className="ml-auto flex items-center gap-1 max-sm:hidden">
            {actions.map((action) => (
              <button key={action.label} type="button" className="btn btn-sm btn-quiet" aria-expanded={action.expanded} aria-pressed={action.pressed} onClick={action.onSelect}>{action.icon}{action.label}</button>
            ))}
          </div>
        </div>
        {sizing ? <div className="max-w-sm border-t border-line px-3 py-2"><TextSizeControl value={textSize} onChange={setTextSize} preview={false} /></div> : null}
        {finding ? <FindBar editor={editor} onClose={() => { setFinding(false); editor.commands.focus(); }} /> : null}
      </div>

      {draft ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 border-b border-line-strong bg-raised px-4 py-2 text-sm">
          <span className="flex-1">Changes from {formatAgo(draft.updatedAt)} were not saved to the server but are still on this device.</span>
          <button type="button" className="btn btn-sm btn-primary" onClick={restoreDraft}>Restore them</button>
          <button type="button" className="btn btn-sm" onClick={discardDraft}>Discard</button>
        </div>
      ) : null}
      {save.phase === 'error' && save.message ? <p role="alert" className="border-b border-oxblood px-4 py-1.5 text-xs text-danger">{save.message} Your text is safe on this device.</p> : null}

      <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto px-2 py-4 sm:px-6 sm:py-8">
        <div className="paper mx-auto min-h-full max-w-[820px] border border-line-paper px-6 py-10 shadow-2xl sm:px-14 sm:py-16"
          style={{ '--editor-size': `${prefs.editorSize}px`, '--editor-leading': prefs.editorLeading } as React.CSSProperties}>
          <p className="mb-8 text-center font-display text-3xl">{chapter.title || `Chapter ${chapter.number}`}</p>
          <EditorContent editor={editor} />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-line bg-surface px-4 py-1.5">
        <SessionInfo chapterId={chapter.id} />
        <span className="meta text-[10px] max-md:hidden pointer-coarse:!hidden">Ctrl S saves now</span>
      </div>

      <Modal open={linking !== null} onOpenChange={(open) => { if (!open) setLinking(null); }} title="Link">
        <form onSubmit={applyLink} className="space-y-3">
          <input autoFocus className="field" aria-label="Link address" placeholder="https://…" value={linking ?? ''} onChange={(e) => setLinking(e.target.value)} />
          <p className="hint">Leave empty to remove a link.</p>
          <button type="submit" className="btn btn-primary">Apply</button>
        </form>
      </Modal>

      <Modal open={save.phase === 'conflict'} onOpenChange={() => undefined} wide title="This chapter changed elsewhere"
        description="It was saved from another window or device after you opened it. Nothing has been overwritten. Choose which text to keep; the other is stored in version history.">
        <div className="grid gap-3 sm:grid-cols-2">
          {([['Your text', editor.getJSON() as Doc], ['The other copy', save.remote]] as const).map(([label, doc]) => (
            <div key={label}>
              <p className="meta mb-1 text-[10px]">{label} · {formatNumber(doc ? liveWordCount(doc) : 0)} words</p>
              <pre className="paper m-0 max-h-60 overflow-auto whitespace-pre-wrap p-3 font-reading text-[13px]">{docToText(doc)}</pre>
            </div>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn" disabled={resolving} onClick={() => void navigator.clipboard.writeText(docToText(editor.getJSON())).then(() => toast.success('Your text was copied.'))}>Copy my text</button>
          <button type="button" className="btn" disabled={resolving} onClick={() => void resolve('theirs')}>Use the other copy</button>
          <button type="button" className="btn btn-primary" disabled={resolving} onClick={() => void resolve('mine')}>Keep my text</button>
        </div>
      </Modal>
    </div>
  );
}
