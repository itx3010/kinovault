import { spawn } from 'node:child_process';

const VITE_URL = process.env.ELECTRON_START_URL || 'http://127.0.0.1:5173';
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const useShell = process.platform === 'win32';

const api = spawn(process.execPath, ['server/index.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '3001' }
});

const web = spawn(NPX, ['vite', '--host', '127.0.0.1', '--port', '5173'], {
  stdio: 'inherit',
  shell: useShell
});

let desktop = null;
let exiting = false;

function shutdown(code = 0) {
  if (exiting) return;
  exiting = true;
  if (desktop && !desktop.killed) desktop.kill();
  if (!web.killed) web.kill();
  if (!api.killed) api.kill();
  process.exit(code);
}

async function waitForUrl(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 400));
      continue;
    }
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
api.on('exit', (code) => {
  if (code && code !== 0) shutdown(code);
});
web.on('exit', (code) => {
  if (!exiting) shutdown(code || 0);
});

waitForUrl(VITE_URL)
  .then(() => {
    desktop = spawn(NPX, ['electron', '.'], {
      stdio: 'inherit',
      shell: useShell,
      env: { ...process.env, ELECTRON_START_URL: VITE_URL }
    });
    desktop.on('exit', (code) => shutdown(code || 0));
  })
  .catch((err) => {
    console.error(err.message);
    shutdown(1);
  });
