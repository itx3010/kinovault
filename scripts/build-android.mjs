import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST_DIR = join(ROOT, 'dist');
const ANDROID_DIR = join(ROOT, 'android');
const ANDROID_PUBLIC_DIR = join(ANDROID_DIR, 'app', 'src', 'main', 'assets', 'public');
const RELEASE_DIR = join(ROOT, 'release');
const IS_WIN = process.platform === 'win32';

function readEnvFile(filePath) {
  if (!existsSync(filePath)) return {};
  const result = {};
  for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    result[key] = value;
  }
  return result;
}

function resolveTmdbKey() {
  const fromEnv = (process.env.VITE_TMDB_API_KEY || process.env.TMDB_API_KEY || '').trim();
  if (fromEnv) return fromEnv;
  const dotEnv = readEnvFile(join(ROOT, '.env'));
  return (dotEnv.VITE_TMDB_API_KEY || dotEnv.TMDB_API_KEY || '').trim();
}

function resolveAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    IS_WIN && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : '',
    join(homedir(), 'Android', 'Sdk'),
    join(homedir(), 'Library', 'Android', 'sdk')
  ].filter(Boolean);
  return candidates.find((dir) => existsSync(dir)) || '';
}

function findJdk17InDir(baseDir) {
  if (!baseDir || !existsSync(baseDir)) return '';
  const entries = readdirSync(baseDir, { withFileTypes: true });
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (/jdk[-_]?17|temurin[-_]?17|zulu[-_]?17|corretto[-_]?17/i.test(entry.name)) {
      const candidate = join(baseDir, entry.name);
      const bin = join(candidate, 'bin', IS_WIN ? 'javac.exe' : 'javac');
      if (existsSync(bin)) return candidate;
    }
  }
  return '';
}

function resolveJavaHome() {
  if (process.env.ANDROID_JAVA_HOME && existsSync(process.env.ANDROID_JAVA_HOME)) {
    return process.env.ANDROID_JAVA_HOME;
  }
  const searchDirs = [
    IS_WIN && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'jdk17') : '',
    IS_WIN && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Programs', 'Eclipse Adoptium') : '',
    IS_WIN ? 'C:\\Program Files\\Eclipse Adoptium' : '',
    IS_WIN ? 'C:\\Program Files\\Java' : '',
    join(homedir(), '.jdks')
  ].filter(Boolean);
  for (const dir of searchDirs) {
    const found = findJdk17InDir(dir);
    if (found) return found;
  }
  return process.env.JAVA_HOME || '';
}

function run(cmd, args, options = {}) {
  const isWinScript = IS_WIN && /\.(cmd|bat)$/i.test(cmd);
  const actualCmd = isWinScript ? (process.env.ComSpec || 'cmd.exe') : cmd;
  const actualArgs = isWinScript ? ['/d', '/s', '/c', cmd, ...args] : args;
  const res = spawnSync(actualCmd, actualArgs, {
    stdio: 'inherit',
    ...options
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${cmd} ${args.join(' ')} exited with code ${res.status}`);
  }
}

function resolveLiveProxyUrl() {
  const fromEnv = (process.env.VITE_LIVE_PROXY_URL || '').trim();
  if (fromEnv) return fromEnv;
  const dotEnv = readEnvFile(join(ROOT, '.env'));
  return (dotEnv.VITE_LIVE_PROXY_URL || '').trim();
}

const tmdbKey = resolveTmdbKey();
if (!tmdbKey) {
  console.error('TMDB API key missing. Set VITE_TMDB_API_KEY or add TMDB_API_KEY to .env.');
  process.exit(1);
}
const liveProxyUrl = resolveLiveProxyUrl();

const androidSdk = resolveAndroidSdk();
if (!androidSdk) {
  console.error('Android SDK not found. Set ANDROID_HOME or install Android SDK.');
  process.exit(1);
}

const javaHome = resolveJavaHome();
const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const version = pkg.version || '1.3.0';
const npmCmd = IS_WIN ? 'npm.cmd' : 'npm';
const gradlewCmd = IS_WIN ? join(ANDROID_DIR, 'gradlew.bat') : join(ANDROID_DIR, 'gradlew');

const liveManifestPath = join(ROOT, 'public', 'live', 'iptv_org_verified.json');
if (!existsSync(liveManifestPath) || process.argv.includes('--refresh-live')) {
  run(process.execPath, [join(ROOT, 'scripts', 'resolve-fast-playlists.mjs')], { cwd: ROOT });
}

run(npmCmd, ['run', 'build'], {
  cwd: ROOT,
  env: {
    ...process.env,
    VITE_STATIC_MODE: 'true',
    VITE_PLATFORM: 'android',
    VITE_TMDB_API_KEY: tmdbKey,
    ...(liveProxyUrl ? { VITE_LIVE_PROXY_URL: liveProxyUrl } : {})
  }
});

rmSync(ANDROID_PUBLIC_DIR, { recursive: true, force: true });
mkdirSync(ANDROID_PUBLIC_DIR, { recursive: true });
cpSync(DIST_DIR, ANDROID_PUBLIC_DIR, { recursive: true });

const gradleEnv = {
  ...process.env,
  ANDROID_HOME: androidSdk,
  ANDROID_SDK_ROOT: androidSdk
};
if (javaHome) {
  gradleEnv.JAVA_HOME = javaHome;
  gradleEnv.PATH = `${join(javaHome, 'bin')}${IS_WIN ? ';' : ':'}${gradleEnv.PATH || ''}`;
}

if (!IS_WIN && existsSync(gradlewCmd)) {
  chmodSync(gradlewCmd, 0o755);
}

run(gradlewCmd, ['assembleDebug', '--no-daemon'], {
  cwd: ANDROID_DIR,
  env: gradleEnv
});

const builtApk = join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'debug', 'app-debug.apk');
if (!existsSync(builtApk)) {
  throw new Error(`Expected APK not found at ${builtApk}`);
}

mkdirSync(RELEASE_DIR, { recursive: true });
const outApk = join(RELEASE_DIR, `101-${version}-android.apk`);
copyFileSync(builtApk, outApk);
const sizeMb = (statSync(outApk).size / (1024 * 1024)).toFixed(2);
console.log(`Built Android APK (${sizeMb} MB): ${outApk}`);
