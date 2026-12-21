import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const isWin = process.platform === 'win32';
const npxCmd = isWin ? 'npx.cmd' : 'npx';

function runStep(label, command, args) {
  console.log(`\n[build] ${label}`);
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: 'inherit',
    shell: isWin,
  });
  if (result.error) {
    console.error(`[build] Failed to start ${label}:`, result.error.message);
    process.exit(1);
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

runStep('Building client (Vite)...', npxCmd, ['vite', 'build']);
runStep('Compiling server (TypeScript)...', npxCmd, ['tsc', '-p', 'tsconfig.server.json']);

const srcSchema = path.join(root, 'server', 'db', 'schema.sql');
const destDir = path.join(root, 'dist-server', 'server', 'db');
const destSchema = path.join(destDir, 'schema.sql');
fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(srcSchema, destSchema);
console.log(`[build] Copied schema.sql -> ${path.relative(root, destSchema)}`);
