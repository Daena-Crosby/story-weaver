import type { JSONContent } from '@tiptap/core';

export type Doc = JSONContent & { type: 'doc' };

export const emptyDoc = (): Doc => ({ type: 'doc', content: [{ type: 'paragraph' }] });

const BLOCKS = new Set(['paragraph', 'heading', 'codeBlock', 'horizontalRule']);

/** Mirrors private.doc_to_text so client and server count the same words. */
export function docToText(node: JSONContent | null | undefined): string {
  if (!node) return '';
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content ?? []).map(docToText).join('');
  return node.type && BLOCKS.has(node.type) ? `${inner}\n` : inner;
}

export function textToDoc(text: string): Doc {
  const paragraphs = text.split(/\r?\n/).map((line): JSONContent =>
    line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' });
  return { type: 'doc', content: paragraphs.length ? paragraphs : [{ type: 'paragraph' }] };
}

export function isDoc(value: unknown): value is Doc {
  return typeof value === 'object' && value !== null && (value as { type?: unknown }).type === 'doc';
}
