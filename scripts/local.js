import { execFileSync, fork, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const entry = join(root, 'server', 'index.js');
const dataDir = join(root, 'data');
const statePath = join(dataDir, 'local-server.json');
const logPath = join(dataDir, 'local-server.log');
const previewId = createHash('sha256').update(new URL('../server/index.js', import.meta.url).href).digest('hex');
const alreadyRunningMessage = 'Staifi Grill is already running.';

function readState() {
  try { return JSON.parse(readFileSync(statePath, 'utf8')); }
  catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function processIdentity(pid) {
  if (!Number.isInteger(pid) || pid < 2) return '';
  try {
    return execFileSync('ps', ['-p', String(pid), '-o', 'lstart=', '-o', 'command='], {
      encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
  } catch {
    return '';
  }
}

function isRunning(state) {
  if (!state?.identity || !state.identity.includes(entry) || !state.identity.includes('--demo')) return false;
  return state.identity === processIdentity(state.pid);
}

function printLinks(state, message) {
  console.log(message);
  console.log('Menu         ' + new URL('/', state.url).href);
  console.log('Back office  ' + new URL('/admin', state.url).href);
}

async function findRunningServer() {
  const state = readState();
  if (isRunning(state)) return state;

  const port = Number(process.env.STAIFI_PORT ?? 4173);
  if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
  const host = process.env.STAIFI_HOST ?? '127.0.0.1';
  const address = host === '::1' ? '[::1]' : host === 'localhost' ? 'localhost' : '127.0.0.1';
  try {
    const response = await fetch(`http://${address}:${port}/api/session`, {
      redirect: 'error', signal: AbortSignal.timeout(1000)
    });
    if (response.ok && (await response.json()).previewId === previewId) {
      return { url: `http://${host === '::1' ? address : 'localhost'}:${port}` };
    }
  } catch {
    // An unavailable server or a different service leaves startup to the normal port check.
  }
  return null;
}

function installDependencies() {
  const dependencies = ['qrcode', 'jsqr', 'react', 'react-dom', 'esbuild'];
  if (dependencies.every(name => existsSync(join(root, 'node_modules', name, 'package.json')))) return;
  const result = spawnSync('npm', ['ci'], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('L’installation des dépendances a échoué.');
}

async function start() {
  const envPath = join(root, '.env');
  if (existsSync(envPath)) process.loadEnvFile(envPath);
  const existing = await findRunningServer();
  if (existing) return printLinks(existing, alreadyRunningMessage);

  installDependencies();
  mkdirSync(dataDir, { recursive: true });
  const log = openSync(logPath, 'a');
  let child;
  let timer;
  try {
    child = fork(entry, ['--demo'], {
      cwd: root, execArgv: ['--env-file-if-exists=.env'], detached: true,
      stdio: ['ignore', log, log, 'ipc']
    });
    const url = await new Promise((resolve, reject) => {
      child.once('message', message => message.url
        ? resolve(message.url)
        : reject(new Error(message.error || 'Le serveur n’a pas démarré.')));
      child.once('error', reject);
      child.once('exit', () => reject(new Error('Le serveur a quitté au démarrage. Journal : ' + logPath)));
      timer = setTimeout(() => reject(new Error('Le démarrage a expiré. Journal : ' + logPath)), 10000);
    });
    const state = { pid: child.pid, identity: processIdentity(child.pid), url };
    if (!isRunning(state)) throw new Error('Le processus du serveur n’a pas pu être identifié.');
    const temp = statePath + '.' + process.pid;
    writeFileSync(temp, JSON.stringify(state) + '\n', { mode: 0o600 });
    renameSync(temp, statePath);
    printLinks(state, 'Staifi Grill is running.');
  } catch (error) {
    child?.kill();
    const running = await findRunningServer();
    if (running) return printLinks(running, alreadyRunningMessage);
    throw error;
  } finally {
    clearTimeout(timer);
    if (child?.connected) child.disconnect();
    child?.unref();
    closeSync(log);
  }
}

async function stop() {
  const state = readState();
  if (!isRunning(state)) {
    console.log('Aucun serveur lancé avec npm run local n’est actif.');
    return;
  }
  try { process.kill(state.pid, 'SIGTERM'); }
  catch (error) { if (error.code !== 'ESRCH') throw error; }
  const deadline = Date.now() + 5000;
  while (isRunning(state) && Date.now() < deadline) await sleep(100);
  if (isRunning(state)) throw new Error('Le serveur n’a pas confirmé son arrêt. Journal : ' + logPath);
  if (readState()?.identity === state.identity) rmSync(statePath, { force: true });
  console.log('Staifi Grill est arrêté.');
}

try {
  const action = process.argv[2] ?? 'start';
  if (action === 'start') await start();
  else if (action === 'stop') await stop();
  else throw new Error('Utilisation : npm run local -- [start|stop]');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
