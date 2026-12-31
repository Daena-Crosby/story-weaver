import type { Extensions } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';

/** The document schema shared by the editor, preview and import. Unsupported content is dropped. */
export function editorExtensions(): Extensions {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: {
        openOnClick: false,
        autolink: true,
        protocols: ['http', 'https', 'mailto'],
        isAllowedUri: (url) => /^(https?:|mailto:)/i.test(url),
        HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      },
      trailingNode: false,
    }),
  ];
}
