import { useEffect } from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';

export function RichTextEditor({ content, onChange }: { content: string; onChange: (html: string) => void }) {
  const editor = useEditor({
    extensions: [StarterKit, Placeholder.configure({ placeholder: 'Start writing your chapter...' })],
    content,
    onUpdate: ({ editor: instance }) => onChange(instance.getHTML()),
  });

  useEffect(() => {
    if (editor && editor.getHTML() !== content) editor.commands.setContent(content, { emitUpdate: false });
  }, [content, editor]);

  if (!editor) return null;
  const toggle = (action: () => void, label: string, active = false) => <button type="button" className={active ? 'editor-active' : ''} onClick={action}>{label}</button>;
  return <div className="rich-editor">
    <div className="editor-toolbar" aria-label="Text formatting">
      {toggle(() => editor.chain().focus().toggleBold().run(), 'B', editor.isActive('bold'))}
      {toggle(() => editor.chain().focus().toggleItalic().run(), 'I', editor.isActive('italic'))}
      {toggle(() => editor.chain().focus().toggleHeading({ level: 2 }).run(), 'H2', editor.isActive('heading', { level: 2 }))}
      {toggle(() => editor.chain().focus().toggleBulletList().run(), 'List', editor.isActive('bulletList'))}
      {toggle(() => editor.chain().focus().undo().run(), 'Undo')}
      {toggle(() => editor.chain().focus().redo().run(), 'Redo')}
    </div>
    <EditorContent editor={editor} />
  </div>;
}