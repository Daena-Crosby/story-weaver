// Fails CI when a migration contains a destructive statement that has not been explicitly reviewed.
// Annotate a deliberate one with `-- destructive: approved <reason>` on the preceding line.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrationFiles, migrationsDir } from './db';

const DESTRUCTIVE = /\b(drop\s+(table|column|schema)|truncate\s|delete\s+from\s+public\.[a-z_]+\s*;|alter\s+column\s+\S+\s+(set\s+data\s+)?type)\b/i;

const problems: string[] = [];
for (const file of migrationFiles()) {
  const lines = readFileSync(join(migrationsDir, file), 'utf8').split(/\r?\n/);
  lines.forEach((line, index) => {
    if (DESTRUCTIVE.test(line.replace(/--.*$/, '')) && !/--\s*destructive:\s*approved/i.test(lines[index - 1] ?? '')) {
      problems.push(`${file}:${index + 1}: ${line.trim()}`);
    }
  });
}

if (problems.length) {
  console.error(`Destructive statements need review:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log('No unreviewed destructive statements.');
