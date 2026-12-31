// Writes THIRD_PARTY_NOTICES.txt into the build, from the licence files of everything the app ships.
// Fonts under the SIL Open Font License must travel with their licence text.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

const LICENCE_FILE = /^(licen[sc]e|copying|notice)/i;

export function thirdPartyNotices(root: string): Plugin {
  return {
    name: 'third-party-notices',
    apply: 'build',
    generateBundle() {
      const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, { dev?: boolean; version?: string; license?: string }> };
      const entries = Object.entries(lock.packages)
        .filter(([path, info]) => path && !info.dev && existsSync(join(root, path)))
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([path, info]) => {
          const directory = join(root, path);
          const texts = readdirSync(directory).filter((file) => LICENCE_FILE.test(file)).map((file) => readFileSync(join(directory, file), 'utf8').trim());
          const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
          return `${name} ${info.version ?? ''}\nLicence: ${info.license ?? 'see text'}\n\n${texts.join('\n\n')}`.trim();
        });
      this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.txt', source: `Story Weavers includes the following third-party software and fonts.\n\n${entries.join(`\n\n${'-'.repeat(72)}\n\n`)}\n` });
    },
  };
}
