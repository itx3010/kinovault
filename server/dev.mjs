import { spawn } from 'node:child_process';

const api = spawn(process.execPath, ['server/index.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '3001' }
});

const viteCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const web = spawn(viteCmd, ['vite'], {
  stdio: 'inherit',
  shell: process.platform === 'win32'
});

function shutdown() {
  api.kill();
  web.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
api.on('exit', (code) => {
  if (code && code !== 0) {
    web.kill();
    process.exit(code);
  }
});
web.on('exit', (code) => {
  api.kill();
  process.exit(code || 0);
});
