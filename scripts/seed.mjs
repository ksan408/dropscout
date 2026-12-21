import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd();
const compiledSeed = path.join(root, 'dist-server', 'server', 'db', 'seed.js');
const reset = process.argv.includes('--reset');

if (fs.existsSync(compiledSeed)) {
  const mod = await import(pathToFileURL(compiledSeed).href);
  await mod.runCliSeed({ reset });
} else {
  const isWin = process.platform === 'win32';
  const npxCmd = isWin ? 'npx.cmd' : 'npx';
  const args = ['tsx', path.join('server', 'db', 'seed.ts')];
  if (reset) args.push('--reset');
  const result = spawnSync(npxCmd, args, {
    cwd: root,
    stdio: 'inherit',
    shell: isWin,
  });
  if (result.error) {
    console.error('[seed] Failed:', result.error.message);
    process.exit(1);
  }
  process.exit(result.status ?? 0);
}
