import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const rawDbPath = process.env.DB_PATH?.trim();
const dbPath = rawDbPath
  ? path.resolve(root, rawDbPath)
  : path.join(root, 'data', 'dropscout.db');

for (const suffix of ['', '-wal', '-shm']) {
  const target = `${dbPath}${suffix}`;
  fs.rmSync(target, { force: true });
}
console.log(`[reset-db] Cleared SQLite files for ${dbPath}`);

const seedScript = path.join(root, 'scripts', 'seed.mjs');
const result = spawnSync(process.execPath, [seedScript], {
  cwd: root,
  stdio: 'inherit',
});
if (result.error) {
  console.error('[reset-db] Failed to re-seed:', result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 0);
