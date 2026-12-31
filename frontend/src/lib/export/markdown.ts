import type { JSONContent } from '@tiptap/core';
import { safeHref, type ExportDocument } from './model';

const escapeMarkdown = (text: string) => text.replace(/([\\`*_[\]<>])/g, '\\$1');

function inlineMarkdown(node: JSONContent): string {
  if (node.type === 'hardBreak') return '\\\n';
  if (node.type !== 'text') return (node.content ?? []).map(inlineMarkdown).join('');
  const raw = node.text ?? '';
  const [, lead = '', body = '', trail = ''] = /^(\s*)([\s\S]*?)(\s*)$/.exec(raw) ?? [];
  if (!body) return raw;
  let text = escapeMarkdown(body);
  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') text = `**${text}**`;
    if (mark.type === 'italic') text = `*${text}*`;
    if (mark.type === 'strike') text = `~~${text}~~`;
    if (mark.type === 'code') text = `\`${body}\``;
    if (mark.type === 'underline') text = `<u>${text}</u>`;
    if (mark.type === 'link' && safeHref(mark.attrs?.href)) text = `[${text}](${String(mark.attrs?.href).replace(/\)/g, '%29')})`;
  }
  return lead + text + trail;
}

function blockMarkdown(node: JSONContent, indent = ''): string {
  const children = node.content ?? [];
  switch (node.type) {
    case 'paragraph': return indent + children.map(inlineMarkdown).join('').replace(/^([#>+-]|\d+\.)(\s)/, '\\$1$2');
    case 'heading': return `${'#'.repeat(Math.min(6, Number(node.attrs?.level ?? 1) + 1))} ${children.map(inlineMarkdown).join('')}`;
    case 'horizontalRule': return '* * *';
    case 'codeBlock': return `\`\`\`\n${children.map((c) => c.text ?? '').join('')}\n\`\`\``;
    case 'blockquote': return children.map((c) => blockMarkdown(c)).join('\n\n').split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
    case 'bulletList':
    case 'orderedList':
      return children.map((item, index) => {
        const marker = node.type === 'bulletList' ? '- ' : `${index + Number(node.attrs?.start ?? 1)}. `;
        const body = (item.content ?? []).map((c) => blockMarkdown(c)).join('\n');
        return indent + marker + body.split('\n').join(`\n${indent}${' '.repeat(marker.length)}`);
      }).join('\n');
    default: return children.map((c) => blockMarkdown(c, indent)).join('\n\n');
  }
}

/** Markdown has no pages, so only the text and its structure are written. */
export function toMarkdown(document: ExportDocument): string {
  const sections = document.sections.map((section) => {
    const body = (section.doc.content ?? []).map((node) => blockMarkdown(node)).filter((block) => block !== '').join('\n\n');
    return `# ${escapeMarkdown(section.title)}\n\n${body}`.trim();
  });
  return `${sections.join('\n\n')}\n`;
}
