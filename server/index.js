import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build, context } from 'esbuild';
import QRCode from 'qrcode';
import { buildOptions } from '../scripts/build.js';
import { createStore, capabilities, AppError, demoAccounts, demoPassword } from './store.js';

const demo = process.argv.includes('--demo');
const previewId = demo ? createHash('sha256').update(import.meta.url).digest('hex') : undefined;
const host = process.env.STAIFI_HOST ?? '127.0.0.1';
const port = Number(process.env.STAIFI_PORT ?? 4173);
const publicOrigin = new URL(process.env.STAIFI_PUBLIC_URL ?? 'http://localhost:' + port).origin;
if (demo && !['127.0.0.1', 'localhost', '::1'].includes(host)) throw new Error('Demo accounts are available on loopback only.');

const store = createStore({
  filename: resolve(process.env.STAIFI_DB ?? (demo ? 'data/demo.sqlite' : 'data/staifi.sqlite')),
  demo, managerEmail: process.env.STAIFI_MANAGER_EMAIL, managerPassword: process.env.STAIFI_MANAGER_PASSWORD
});
const cookieName = 'staifi_session';
const cookies = 'Path=/; HttpOnly; SameSite=Strict' + (publicOrigin.startsWith('https:') ? '; Secure' : '');
const rate = new Map();

function limit(key, max) {
  const now = Date.now();
  if (rate.size > 1000) for (const [id, value] of rate) if (value.reset <= now) rate.delete(id);
  const entry = rate.get(key);
  if (!entry || entry.reset <= now) {
    rate.set(key, { count: 1, reset: now + 60000 });
  } else if (entry.count >= max) {
    throw new AppError(429, 'Réessayez dans un instant.');
  } else {
    entry.count++;
  }
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

async function body(req) {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new AppError(415, 'Requête JSON attendue.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 65536) throw new AppError(413, 'Requête trop volumineuse.');
    chunks.push(chunk);
  }
  let value;
  try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AppError(400, 'Requête invalide.'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError(400, 'Requête invalide.');
  return value;
}

function session(req) {
  return req.headers.cookie?.match(new RegExp('(?:^|;\\s*)' + cookieName + '=([a-f0-9]{48})(?:;|$)'))?.[1];
}

function requireUser(req, permission) {
  const user = store.userFor(session(req));
  if (!user) throw new AppError(401, 'Connectez-vous pour continuer.');
  if (permission && !capabilities(user.role)[permission]) throw new AppError(403, 'Cette action exige un autre rôle.');
  return user;
}

async function png(res, value) {
  const output = await QRCode.toBuffer(value, { type: 'png', width: 420, margin: 4, errorCorrectionLevel: 'M' });
  res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
  res.end(output);
}

async function api(req, res, url) {
  const path = url.pathname;
  const method = req.method;
  const address = req.socket.remoteAddress;
  if (method === 'POST' && req.headers.origin) {
    const trustedOrigins = new Set([publicOrigin, 'http://localhost:' + port, 'http://127.0.0.1:' + port]);
    if (!trustedOrigins.has(req.headers.origin)) throw new AppError(403, 'Origine de la requête refusée.');
  }
  if (method === 'GET' && path === '/api/menu') return json(res, 200, store.menu(url.searchParams.get('table')));
  if (method === 'POST' && path === '/api/tickets') {
    limit('ticket:' + address, 60);
    return json(res, 201, store.createTicket(await body(req)));
  }
  const ticket = path.match(/^\/api\/tickets\/([a-f0-9]{48})(?:\/(qr|invalidate))?$/);
  if (ticket && method === 'GET') {
    const data = store.ticket(ticket[1]);
    if (ticket[2] === 'qr') return png(res, 'STF-T:' + ticket[1]);
    if (!ticket[2]) return json(res, 200, data);
  }
  if (ticket?.[2] === 'invalidate' && method === 'POST') return json(res, 200, store.invalidateTicket(ticket[1]));

  if (path === '/api/session' && method === 'GET') {
    const user = store.userFor(session(req));
    return json(res, 200, { user: user ?? null, previewId, demo: demo ? { accounts: demoAccounts, password: demoPassword } : undefined });
  }
  if (path === '/api/login' && method === 'POST') {
    limit('login:' + address, 24);
    const input = await body(req);
    const { token } = store.signIn(input.email, input.password);
    res.setHeader('Set-Cookie', cookieName + '=' + token + '; ' + cookies + '; Max-Age=43200');
    return json(res, 200, { user: store.userFor(token) });
  }
  if (path === '/api/logout' && method === 'POST') {
    store.signOut(session(req));
    res.setHeader('Set-Cookie', cookieName + '=; ' + cookies + '; Max-Age=0');
    return json(res, 200, { ok: true });
  }

  if (path === '/api/overview' && method === 'GET') return json(res, 200, store.overview(requireUser(req)));
  if (path === '/api/scan' && method === 'POST') {
    const user = requireUser(req);
    if (user.role === 'kitchen') throw new AppError(403, 'Le scan est réservé à la salle et à la caisse.');
    limit('scan:' + user.id, 50);
    return json(res, 200, store.scan((await body(req)).code));
  }
  if (path === '/api/orders/launch' && method === 'POST') {
    const user = requireUser(req, 'floor');
    return json(res, 200, store.launch(await body(req), user));
  }
  if (path === '/api/orders/find' && method === 'GET') {
    const user = requireUser(req);
    return json(res, 200, { order: store.findOrder(url.searchParams.get('number'), user) });
  }
  const order = path.match(/^\/api\/orders\/(\d{1,9})$/);
  if (order && method === 'POST') {
    const user = requireUser(req);
    return json(res, 200, { order: store.updateOrder(Number(order[1]), await body(req), user) });
  }
  if (path === '/api/stats' && method === 'GET') {
    requireUser(req, 'manage');
    return json(res, 200, store.stats(Object.fromEntries(url.searchParams)));
  }
  if (path === '/api/manage' && method === 'POST') {
    const user = requireUser(req, 'manage');
    return json(res, 200, store.managerAction(await body(req), user));
  }
  const tableQR = path.match(/^\/api\/tables\/([a-f0-9]{24})\/qr$/);
  if (tableQR && method === 'GET') {
    const user = requireUser(req, 'manage');
    const table = store.overview(user).tables.find(t => t.token === tableQR[1]);
    if (!table) throw new AppError(404, 'Table introuvable.');
    const link = new URL('/?table=' + tableQR[1], publicOrigin);
    return png(res, link.href);
  }
  throw new AppError(404, 'Adresse introuvable.');
}

const staticFiles = {
  '/': ['public/index.html', 'text/html; charset=utf-8'],
  '/admin': ['public/admin.html', 'text/html; charset=utf-8'],
  '/styles.css': ['public/styles.css', 'text/css; charset=utf-8'],
  '/menu.js': ['.build/menu.js', 'text/javascript; charset=utf-8'],
  '/admin.js': ['.build/admin.js', 'text/javascript; charset=utf-8']
};

const server = createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'self'; base-uri 'none'; form-action 'self'");
  try {
    const url = new URL(req.url, publicOrigin);
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (!['GET', 'HEAD'].includes(req.method)) throw new AppError(405, 'Méthode non autorisée.');
    const asset = url.pathname.match(/^\/assets\/([a-zA-Z0-9._-]+\.(?:webp|woff2))$/);
    const entry = staticFiles[url.pathname] ?? (asset && ['public/assets/' + asset[1], asset[1].endsWith('.woff2') ? 'font/woff2' : 'image/webp']);
    if (!entry) throw new AppError(404, 'Page introuvable.');
    let data;
    try { data = await readFile(entry[0]); }
    catch (error) {
      if (error.code === 'ENOENT') throw new AppError(404, 'Page introuvable.');
      throw error;
    }
    res.writeHead(200, { 'Content-Type': entry[1], 'Cache-Control': asset ? 'public, max-age=3600' : 'no-cache' });
    res.end(data);
  } catch (error) {
    if (!(error instanceof AppError)) console.error(error);
    if (!res.headersSent) json(res, error.status ?? 500, { error: error.status ? error.message : 'Une erreur est survenue. Réessayez.' });
    else res.end();
  }
});

const frontend = demo ? await context(buildOptions) : null;
try {
  if (frontend) {
    await frontend.rebuild();
    await frontend.watch();
  } else {
    await build(buildOptions);
  }
} catch (error) {
  await frontend?.dispose();
  throw error;
}

server.on('error', async error => {
  const message = error.code === 'EADDRINUSE'
    ? `Le port ${port} est déjà utilisé. Arrêtez le serveur qui l’occupe ou choisissez un autre STAIFI_PORT.`
    : error.message;
  console.error(message);
  process.send?.({ error: message });
  process.exitCode = 1;
  await frontend?.dispose();
});

server.listen(port, host, () => {
  console.log('Staifi Grill · ' + publicOrigin + ' · ' + (demo ? 'V0 démo' : 'serveur'));
  process.send?.({ url: publicOrigin });
});
