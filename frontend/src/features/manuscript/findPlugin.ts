// Find and replace as a ProseMirror decoration plugin. Matches do not span paragraphs.
import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

type FindState = { term: string; index: number; matches: { from: number; to: number }[] };
const key = new PluginKey<FindState>('find');

function findMatches(state: EditorState, term: string) {
  const matches: FindState['matches'] = [];
  if (!term) return matches;
  const needle = term.toLowerCase();
  state.doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    let text = '';
    node.forEach((child) => { text += child.isText ? child.text : '\ufffc'; });
    const haystack = text.toLowerCase();
    for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + needle.length)) {
      matches.push({ from: position + 1 + at, to: position + 1 + at + term.length });
    }
    return false;
  });
  return matches;
}

export const Find = Extension.create({
  name: 'find',
  addProseMirrorPlugins() {
    return [new Plugin<FindState>({
      key,
      state: {
        init: () => ({ term: '', index: 0, matches: [] }),
        apply(transaction, value, _old, state) {
          const meta = transaction.getMeta(key) as Partial<FindState> | undefined;
          if (!meta && !transaction.docChanged) return value;
          const term = meta?.term ?? value.term;
          const matches = findMatches(state, term);
          const index = matches.length ? (((meta?.index ?? value.index) % matches.length) + matches.length) % matches.length : 0;
          return { term, index, matches };
        },
      },
      props: {
        decorations(state) {
          const value = key.getState(state);
          if (!value?.matches.length) return null;
          return DecorationSet.create(state.doc, value.matches.map((m, i) => Decoration.inline(m.from, m.to, { class: i === value.index ? 'find-match-current' : 'find-match' })));
        },
      },
    })];
  },
});

export const findState = (editor: Editor): FindState => key.getState(editor.state) ?? { term: '', index: 0, matches: [] };

function reveal(editor: Editor) {
  const { matches, index } = findState(editor);
  const match = matches[index];
  if (!match) return;
  const { node } = editor.view.domAtPos(match.from);
  (node instanceof Element ? node : node.parentElement)?.scrollIntoView({ block: 'center' });
}

export function setFind(editor: Editor, term: string, index = 0) {
  editor.view.dispatch(editor.state.tr.setMeta(key, { term, index }));
  reveal(editor);
}

export function replaceCurrent(editor: Editor, replacement: string) {
  const { matches, index } = findState(editor);
  const match = matches[index];
  if (match) editor.view.dispatch(editor.state.tr.insertText(replacement, match.from, match.to));
  reveal(editor);
}

export function replaceAll(editor: Editor, replacement: string): number {
  const { matches } = findState(editor);
  if (!matches.length) return 0;
  const transaction = editor.state.tr;
  // Back to front so earlier positions stay valid.
  for (const match of [...matches].reverse()) transaction.insertText(replacement, match.from, match.to);
  editor.view.dispatch(transaction);
  return matches.length;
}
