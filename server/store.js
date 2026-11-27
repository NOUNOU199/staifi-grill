import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { capabilities, inService, lineProgress, servingStatus, unitPrice } from '../shared/order.js';

export { capabilities } from '../shared/order.js';

export const demoAccounts = [
  { email: 'gerant@staifi.test', name: 'Gérant', role: 'manager' },
  { email: 'caisse1@staifi.test', name: 'Caisse 1', role: 'cashier' },
  { email: 'caisse2@staifi.test', name: 'Caisse 2', role: 'cashier' },
  { email: 'caisse3@staifi.test', name: 'Caisse 3', role: 'cashier' },
  { email: 'salle@staifi.test', name: 'Équipe de salle', role: 'floor' },
  { email: 'cuisine@staifi.test', name: 'Cuisine', role: 'kitchen' }
];
export const demoPassword = 'StaifiDemo30';
export const catalog = JSON.parse(readFileSync(new URL('./catalog.json', import.meta.url), 'utf8'));
const products = new Map(catalog.products.map(item => [item.id, item]));
const roles = ['manager', 'cashier', 'floor', 'both', 'kitchen'];
const random = (bytes = 24) => randomBytes(bytes).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
const parse = value => JSON.parse(value);
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' });
const orderNumber = id => 'SG-' + String(id).padStart(4, '0');

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function fail(status, message) {
  throw new AppError(status, message);
}

function clean(value, length, label) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > length) fail(400, label);
  return value.trim();
}

function passwordHash(password, salt = random(16)) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

function checkPassword(password, encoded) {
  const [salt, expected] = encoded.split(':');
  const derived = scryptSync(password, salt, 64);
  return timingSafeEqual(derived, Buffer.from(expected, 'hex'));
}

export function createStore({ filename, demo, managerEmail, managerPassword }) {
  if (filename !== ':memory:') mkdirSync(dirname(filename), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS dining_tables (
      id INTEGER PRIMARY KEY, room_id INTEGER NOT NULL REFERENCES rooms(id),
      label TEXT NOT NULL, token TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(room_id, label)
    );
    CREATE TABLE IF NOT EXISTS accounts (
      id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      password TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS stock (item_id TEXT PRIMARY KEY, available INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS tickets (
      token TEXT PRIMARY KEY, short_code TEXT NOT NULL UNIQUE, request_id TEXT NOT NULL UNIQUE,
      table_id INTEGER NOT NULL REFERENCES dining_tables(id), lines TEXT NOT NULL, total INTEGER NOT NULL,
      expires_at INTEGER NOT NULL, replaced INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY, ticket_token TEXT NOT NULL UNIQUE REFERENCES tickets(token),
      table_id INTEGER NOT NULL REFERENCES dining_tables(id), lines TEXT NOT NULL, total INTEGER NOT NULL,
      status TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL,
      paid_by INTEGER NOT NULL REFERENCES accounts(id), paid_at INTEGER NOT NULL, paid_day TEXT NOT NULL,
      reversed_at INTEGER, reversed_by INTEGER REFERENCES accounts(id), reason TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS payment_once ON payments(order_id) WHERE reversed_at IS NULL;
    CREATE INDEX IF NOT EXISTS payments_by_day ON payments(paid_day);
    CREATE INDEX IF NOT EXISTS orders_by_table ON orders(table_id);
    CREATE TABLE IF NOT EXISTS order_events (
      id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), actor_id INTEGER NOT NULL REFERENCES accounts(id),
      action TEXT NOT NULL, data TEXT NOT NULL, happened_at INTEGER NOT NULL
    );
  `);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  function transaction(action) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = action();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  transaction(() => {
    if (!get('SELECT id FROM rooms LIMIT 1')) {
      const { lastInsertRowid: room } = run('INSERT INTO rooms(name) VALUES (?)', 'Salle 1');
      for (let n = 1; n <= 30; n++) {
        run('INSERT INTO dining_tables(room_id, label, token) VALUES (?,?,?)', room, String(n).padStart(2, '0'), random(12));
      }
    }
    run('INSERT OR IGNORE INTO settings(id,data) VALUES (1,?)', JSON.stringify({ phone: '', directions: '', hours: '', instagram: 'https://www.instagram.com/staifi_grill/' }));
    if (demo) {
      for (const account of demoAccounts) {
        if (!get('SELECT id FROM accounts WHERE email=?', account.email)) {
          run('INSERT INTO accounts(email,name,role,password) VALUES (?,?,?,?)', account.email, account.name, account.role, passwordHash(demoPassword));
        }
      }
    } else if (!get("SELECT id FROM accounts WHERE role='manager' AND active=1 LIMIT 1")) {
      if (!managerEmail || !managerPassword || managerPassword.length < 12) {
        throw new Error('Set STAIFI_MANAGER_EMAIL and a STAIFI_MANAGER_PASSWORD of at least 12 characters.');
      }
      run('INSERT INTO accounts(email,name,role,password) VALUES (?,?,?,?)', managerEmail.trim().toLowerCase(), 'Gérant', 'manager', passwordHash(managerPassword));
    }
  });

  function signIn(email, password) {
    if (typeof email !== 'string' || typeof password !== 'string' || email.length > 180 || password.length > 256) fail(400, 'Identifiants invalides.');
    const account = get('SELECT id,email,name,role,password FROM accounts WHERE active=1 AND email=?', email.trim().toLowerCase());
    if (!account || !checkPassword(password, account.password)) fail(401, 'Adresse ou mot de passe incorrect.');
    const token = random();
    run('INSERT INTO sessions VALUES (?,?,?)', digest(token), account.id, Date.now() + 12 * 60 * 60 * 1000);
    run('DELETE FROM sessions WHERE expires_at <= ?', Date.now());
    return { token };
  }

  function userFor(token) {
    if (!token) return undefined;
    return get(`SELECT a.id,a.email,a.name,a.role FROM sessions s JOIN accounts a ON a.id=s.account_id
      WHERE s.token_hash=? AND s.expires_at>? AND a.active=1`, digest(token), Date.now());
  }

  function settings() {
    return parse(get('SELECT data FROM settings WHERE id=1').data);
  }

  function tableFor(token) {
    if (typeof token !== 'string' || !token) return undefined;
    return get(`SELECT t.id,t.label,t.active,r.name AS room FROM dining_tables t
      JOIN rooms r ON r.id=t.room_id WHERE t.token=?`, token);
  }

  function menu(tableToken) {
    const unavailable = new Set(all('SELECT item_id FROM stock WHERE available=0').map(row => row.item_id));
    return {
      ...catalog,
      products: catalog.products.map(item => ({ ...item, available: !unavailable.has(item.id) })),
      settings: settings(),
      table: tableFor(tableToken) ?? null,
      invalidTable: Boolean(tableToken && !tableFor(tableToken)),
      demoTable: demo && !tableToken ? get('SELECT token FROM dining_tables WHERE active=1 ORDER BY id LIMIT 1')?.token : undefined
    };
  }

  function availability(itemId) {
    if (!products.has(itemId)) fail(404, 'Article inconnu.');
    return get('SELECT available FROM stock WHERE item_id=?', itemId)?.available !== 0;
  }

  function validateLines(items) {
    if (!Array.isArray(items) || items.length < 1 || items.length > 60) fail(400, 'Ajoutez entre 1 et 60 lignes au ticket.');
    return items.map(input => {
      const item = products.get(input?.itemId);
      if (!item) fail(400, 'Un article ne figure plus au menu.');
      if (!availability(item.id)) fail(409, item.fr + ' est momentanément indisponible.');
      if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > 30) fail(400, 'La quantité doit être comprise entre 1 et 30.');
      const selected = input.extras ?? [];
      if (!Array.isArray(selected) || new Set(selected).size !== selected.length || selected.length > item.extras.length) fail(400, 'Suppléments invalides.');
      const extras = selected.map(id => {
        const extra = item.extras.find(value => value.id === id);
        if (!extra) fail(400, 'Ce supplément est indisponible pour ' + item.fr + '.');
        return extra;
      });
      return {
        id: random(9), itemId: item.id, category: item.category, fr: item.fr, ar: item.ar, price: item.price, image: item.image ?? null,
        quantity: input.quantity, extras, total: input.quantity * (item.price + extras.reduce((sum, extra) => sum + extra.price, 0))
      };
    });
  }

  const totalFor = lines => lines.reduce((sum, item) => sum + item.total, 0);
  const displayLines = json => parse(json).map(line => line.image === undefined
    ? { ...line, image: products.get(line.itemId)?.image ?? null }
    : line);
  const orderLines = row => displayLines(row.lines).map(line => ({
    ...line,
    prepared: line.prepared ?? (['prete', 'servie'].includes(row.status) ? line.quantity : 0),
    served: line.served ?? (row.status === 'servie' ? line.quantity : 0),
    deducted: line.deducted ?? 0
  }));
  const orderSql = `SELECT o.*,t.label AS table_label,r.name AS room,r.id AS room_id,
    p.paid_at,p.amount AS paid_amount, p.id AS payment_id FROM orders o
    JOIN dining_tables t ON t.id=o.table_id JOIN rooms r ON r.id=t.room_id
    LEFT JOIN payments p ON p.order_id=o.id AND p.reversed_at IS NULL`;
  const orderFor = id => get(orderSql + ' WHERE o.id=?', id);
  const orderForTicket = token => get(orderSql + ' WHERE o.ticket_token=?', token);
  const orderData = row => row && ({
    id: row.id, number: orderNumber(row.id), tableId: row.table_id, tableLabel: row.table_label, room: row.room, roomId: row.room_id,
    status: row.status, revision: row.revision, lines: orderLines(row), total: row.total,
    createdAt: row.created_at, updatedAt: row.updated_at, paidAt: row.paid_at, paidAmount: row.paid_amount
  });

  function ticketData(ticket) {
    if (!ticket) fail(404, 'Ticket introuvable.');
    const table = get(`SELECT t.label, r.name AS room FROM dining_tables t
      JOIN rooms r ON r.id=t.room_id WHERE t.id=?`, ticket.table_id);
    return {
      token: ticket.token, code: ticket.short_code, tableId: ticket.table_id, tableLabel: table.label, room: table.room,
      lines: displayLines(ticket.lines), total: ticket.total,
      expiresAt: ticket.expires_at, replaced: !!ticket.replaced, order: orderData(orderForTicket(ticket.token)) ?? null
    };
  }

  function createTicket(input) {
    if (typeof input.requestId !== 'string' || !/^[a-f0-9-]{24,64}$/i.test(input.requestId)) fail(400, 'Référence de création invalide.');
    return transaction(() => {
      const table = tableFor(input.table);
      if (!table?.active) fail(400, 'Scannez le QR d’une table active.');
      const old = get('SELECT * FROM tickets WHERE request_id=?', input.requestId);
      if (old && old.table_id !== table.id) fail(409, 'Ce ticket appartient à une autre table.');
      if (old) return ticketData(old);
      const lines = validateLines(input.items);
      const token = random();
      const code = random(5).toUpperCase();
      const expiresAt = Date.now() + 2 * 60 * 60 * 1000;
      if (typeof input.previousToken === 'string') {
        run('UPDATE tickets SET replaced=1 WHERE token=? AND NOT EXISTS(SELECT 1 FROM orders WHERE ticket_token=?)',
          input.previousToken, input.previousToken);
      }
      run('INSERT INTO tickets(token,short_code,request_id,table_id,lines,total,expires_at) VALUES (?,?,?,?,?,?,?)',
        token, code, input.requestId, table.id, JSON.stringify(lines), totalFor(lines), expiresAt);
      return ticketData(get('SELECT * FROM tickets WHERE token=?', token));
    });
  }

  function invalidateTicket(token) {
    run('UPDATE tickets SET replaced=1 WHERE token=? AND NOT EXISTS(SELECT 1 FROM orders WHERE ticket_token=?)', token, token);
    return ticketData(get('SELECT * FROM tickets WHERE token=?', token));
  }

  function record(orderId, actor, action, data = {}) {
    run('INSERT INTO order_events(order_id,actor_id,action,data,happened_at) VALUES (?,?,?,?,?)',
      orderId, actor.id, action, JSON.stringify(data), Date.now());
  }

  function requirePendingTicket(ticket) {
    if (!ticket) fail(404, 'Ticket introuvable. Vérifiez le code.');
    if (ticket.replaced || ticket.expires_at <= Date.now()) fail(409, 'Ce ticket a expiré ou a été remplacé. Demandez un nouveau ticket.');
    if (!get('SELECT active FROM dining_tables WHERE id=?', ticket.table_id)?.active) fail(409, 'Cette table est inactive.');
  }

  function scan(value) {
    const raw = clean(value, 140, 'Scannez le ticket ou saisissez son code.');
    const code = raw.replace(/^STF-T:/i, '').replace(/\s+/g, '');
    if (!/^(?:[a-f0-9]{48}|[a-f0-9]{10})$/i.test(code)) fail(400, 'Scannez le QR du ticket client émis depuis le panier.');
    const ticket = get('SELECT * FROM tickets WHERE token=? OR short_code=?', code.toLowerCase(), code.toUpperCase());
    if (!ticket) fail(404, 'Ticket introuvable. Vérifiez le code.');
    const existing = orderForTicket(ticket.token);
    if (existing) return { order: orderData(existing), existing: true };
    requirePendingTicket(ticket);
    const preview = ticketData(ticket);
    return { ticket: {
      ...preview,
      lines: preview.lines.map(line => ({ ...line, available: availability(line.itemId) }))
    } };
  }

  function modifyLines(lines, input) {
    const remove = input.remove ?? [];
    const add = input.add ?? [];
    if (!Array.isArray(remove) || !Array.isArray(add)) fail(400, 'Modification invalide.');
    const changes = new Map();
    for (const entry of remove) {
      const lineId = typeof entry === 'string' ? entry : entry?.lineId;
      const line = lines.find(item => item.id === lineId);
      if (!line || changes.has(lineId)) fail(400, 'Article à retirer introuvable ou en double.');
      const quantity = typeof entry === 'string' ? line.quantity : entry.quantity;
      if (!Number.isInteger(quantity) || quantity < 1) fail(400, 'Indiquez une quantité valide.');
      if (quantity > lineProgress(line).pending) fail(409, 'Seules les quantités encore en préparation peuvent être retirées.');
      changes.set(lineId, quantity);
    }
    const revised = lines.flatMap(line => {
      const quantity = line.quantity - (changes.get(line.id) ?? 0);
      return quantity ? [{ ...line, quantity, total: (quantity - (line.deducted ?? 0)) * unitPrice(line) }] : [];
    });
    if (add.length) revised.push(...validateLines(add));
    if (!revised.some(line => lineProgress(line).quantity > 0)) fail(400, 'Gardez au moins un article dans la commande.');
    if (revised.length > 60) fail(400, 'La commande peut contenir jusqu’à 60 lignes.');
    return revised;
  }

  function launch(input, actor) {
    if (!capabilities(actor.role).floor) fail(403, 'La salle confirme et lance les commandes.');
    const token = input.token;
    if (typeof token !== 'string' || !/^[a-f0-9]{48}$/.test(token)) fail(400, 'Référence de ticket invalide.');
    return transaction(() => {
      const existing = orderForTicket(token);
      if (existing) return { order: orderData(existing), existing: true };
      const ticket = get('SELECT * FROM tickets WHERE token=?', token);
      requirePendingTicket(ticket);
      const original = parse(ticket.lines);
      const lines = modifyLines(original, input);
      for (const line of lines) {
        if (!availability(line.itemId)) fail(400, line.fr + ' est indisponible. Retirez cet article avant de lancer la commande.');
      }
      const now = Date.now();
      const { lastInsertRowid: id } = run(`INSERT INTO orders(ticket_token,table_id,lines,total,status,created_at,updated_at)
        VALUES (?,?,?,?,'preparation',?,?)`, token, ticket.table_id, JSON.stringify(lines), totalFor(lines), now, now);
      record(id, actor, 'launch', { originalTotal: ticket.total, remove: input.remove ?? [], add: input.add ?? [] });
      return { order: orderData(orderFor(id)), existing: false };
    });
  }

  function findOrder(number, actor) {
    const numberString = String(number || '').trim().toUpperCase();
    if (!/^(SG-?)?\d{1,9}$/.test(numberString)) fail(400, 'Saisissez un numéro de commande, par exemple SG-0001.');
    const order = orderFor(Number(numberString.replace(/^SG-?/, '')));
    if (!order || actor?.role === 'kitchen' && !inService(order.status)) fail(404, 'Commande introuvable.');
    return orderData(order);
  }

  function updateOrder(id, input, actor) {
    const permissions = capabilities(actor.role);
    return transaction(() => {
      const order = orderFor(id);
      if (!order) fail(404, 'Commande introuvable.');
      if (input.action === 'pay' && !permissions.cashier) fail(403, 'L’encaissement est réservé à la caisse.');
      if (input.action === 'pay' && order.paid_at) return orderData(order);
      if (input.revision !== order.revision) fail(409, 'Cette commande a changé. Rouvrez-la avant de réessayer.');
      let status = order.status;
      let lines = orderLines(order);
      const active = inService(status);
      let detail = {};
      switch (input.action) {
        case 'edit': {
          if (!permissions.floor) fail(403, 'La modification des articles est réservée à la salle.');
          if (!active) fail(409, 'Cette commande est clôturée.');
          const before = lines;
          lines = modifyLines(lines, input);
          status = servingStatus(lines);
          detail = { before, after: lines };
          break;
        }
        case 'ready':
        case 'serve':
        case 'deduct': {
          if (!active) fail(409, 'Cette commande est clôturée.');
          const action = input.action;
          if (action === 'ready' && !permissions.kitchen) fail(403, 'La cuisine confirme la préparation.');
          if (action === 'serve' && !permissions.floor) fail(403, 'La salle confirme le service.');
          if (action === 'deduct' && !permissions.cashier) fail(403, 'La caisse enregistre les articles non reçus.');
          const reason = action === 'deduct' ? clean(input.reason, 300, 'Indiquez pourquoi le client n’a pas reçu cet article.') : undefined;
          const line = lines.find(item => item.id === input.lineId);
          if (!line) fail(400, 'Choisissez un article.');
          const progress = lineProgress(line);
          const maximum = action === 'ready' ? progress.pending : action === 'serve' ? progress.ready : progress.quantity - progress.served;
          const quantity = input.quantity;
          if (!Number.isInteger(quantity) || quantity < 1 || quantity > maximum) fail(400, 'La quantité sélectionnée dépasse la quantité disponible.');
          if (action === 'ready') line.prepared += quantity;
          if (action === 'serve') line.served += quantity;
          if (action === 'deduct') {
            line.deducted += quantity;
            line.prepared = Math.min(line.prepared, line.quantity - line.deducted);
            line.total = (line.quantity - line.deducted) * unitPrice(line);
          }
          status = servingStatus(lines);
          detail = { lineId: line.id, quantity, reason, ...(reason && { amount: quantity * unitPrice(line) }) };
          break;
        }
        case 'cancel':
          if (!permissions.floor) fail(403, 'L’annulation est réservée à la salle.');
          if (!active || lines.some(line => line.served > 0)) fail(409, 'Cette commande a déjà été servie en tout ou en partie.');
          detail.reason = clean(input.reason, 300, 'Indiquez le motif de l’annulation.');
          status = 'annulee';
          break;
        case 'pay': {
          if (status !== 'servie') fail(409, 'Servez tous les articles restants avant de confirmer le paiement.');
          const now = Date.now();
          run('INSERT INTO payments(order_id,amount,paid_by,paid_at,paid_day) VALUES (?,?,?,?,?)',
            id, order.total, actor.id, now, dayFormat.format(now));
          detail.amount = order.total;
          break;
        }
        case 'reverse':
          if (!permissions.manage) fail(403, 'Seul le gérant peut corriger un encaissement.');
          if (!order.payment_id) fail(409, 'Aucun encaissement à corriger.');
          detail.reason = clean(input.reason, 300, 'Indiquez le motif de la correction.');
          run('UPDATE payments SET reversed_at=?,reversed_by=?,reason=? WHERE id=?', Date.now(), actor.id, detail.reason, order.payment_id);
          break;
        default:
          fail(400, 'Action inconnue.');
      }
      run('UPDATE orders SET lines=?,total=?,status=?,revision=revision+1,updated_at=? WHERE id=?',
        JSON.stringify(lines), totalFor(lines), status, Date.now(), id);
      record(id, actor, input.action, detail);
      return orderData(orderFor(id));
    });
  }

  function overview(actor) {
    const manage = capabilities(actor.role).manage;
    const rooms = all('SELECT * FROM rooms ORDER BY id');
    const tables = all('SELECT id,room_id,label,active' + (manage ? ',token' : '') + ' FROM dining_tables ORDER BY room_id,id');
    const orders = all(orderSql + `
      WHERE o.status IN ('preparation','partiellement_prete','prete','partiellement_servie') OR (o.status='servie' AND p.id IS NULL)
      OR o.updated_at > ?
      ORDER BY o.id DESC`, Date.now() - 24 * 60 * 60 * 1000)
      .filter(order => actor.role !== 'kitchen' || inService(order.status)).map(orderData);
    return { rooms, tables, orders, ...(manage && {
      catalogue: menu().products, settings: settings(),
      accounts: all('SELECT id,email,name,role,active FROM accounts ORDER BY id')
    }) };
  }

  function stats(query) {
    const today = dayFormat.format(Date.now());
    const from = query.from || today;
    const to = query.to || from;
    if (![from, to].every(day => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day) || from > to) {
      fail(400, 'Vérifiez les dates de la période.');
    }
    const paid = all(`SELECT p.amount,p.paid_day,o.id,o.lines,t.label AS table_label
      FROM payments p JOIN orders o ON o.id=p.order_id JOIN dining_tables t ON t.id=o.table_id
      WHERE p.reversed_at IS NULL AND p.paid_day BETWEEN ? AND ? ORDER BY p.paid_at DESC`, from, to);
    const items = new Map();
    const supplements = new Map();
    for (const order of paid) {
      for (const line of parse(order.lines)) {
        const quantity = lineProgress(line).quantity;
        if (!quantity) continue;
        const item = items.get(line.itemId) ?? { id: line.itemId, category: line.category, name: line.fr, qty: 0, total: 0 };
        item.qty += quantity;
        item.total += line.total;
        items.set(line.itemId, item);
        for (const extra of line.extras) {
          const key = line.itemId + ':' + extra.id;
          const detail = supplements.get(key) ?? { item: line.fr, name: extra.fr, qty: 0, total: 0 };
          detail.qty += quantity;
          detail.total += quantity * extra.price;
          supplements.set(key, detail);
        }
      }
    }
    return {
      today, from, to, total: paid.reduce((sum, item) => sum + item.amount, 0),
      orders: paid.map(row => ({ number: orderNumber(row.id), tableLabel: row.table_label, day: row.paid_day, total: row.amount })),
      items: [...items.values()].sort((a, b) => b.qty - a.qty), supplements: [...supplements.values()]
    };
  }

  function managerAction(input, actor) {
    switch (input.action) {
      case 'stock':
        availability(input.itemId);
        if (typeof input.available !== 'boolean') fail(400, 'Disponibilité invalide.');
        run('INSERT INTO stock VALUES (?,?) ON CONFLICT(item_id) DO UPDATE SET available=excluded.available', input.itemId, Number(input.available));
        break;
      case 'room': {
        const name = clean(input.name, 40, 'Indiquez le nom de la salle.');
        if (get('SELECT id FROM rooms WHERE name=?', name)) fail(409, 'Cette salle existe déjà.');
        run('INSERT INTO rooms(name) VALUES (?)', name);
        break;
      }
      case 'table': {
        if (!Number.isInteger(input.roomId) || !get('SELECT id FROM rooms WHERE id=?', input.roomId)) fail(400, 'Choisissez une salle.');
        const label = clean(input.label, 30, 'Indiquez le numéro de table.');
        if (get('SELECT id FROM dining_tables WHERE room_id=? AND label=?', input.roomId, label)) fail(409, 'Cette table existe déjà dans la salle.');
        run('INSERT INTO dining_tables(room_id,label,token) VALUES (?,?,?)', input.roomId, label, random(12));
        break;
      }
      case 'table-active':
        if (!Number.isInteger(input.id) || typeof input.active !== 'boolean') fail(400, 'Table invalide.');
        run('UPDATE dining_tables SET active=? WHERE id=?', Number(input.active), input.id);
        break;
      case 'account': {
        const email = clean(input.email, 150, 'Indiquez une adresse électronique.').toLowerCase();
        const name = clean(input.name, 90, 'Indiquez un nom.');
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !roles.includes(input.role)) fail(400, 'Adresse ou rôle invalide.');
        if (typeof input.password !== 'string' || input.password.length < 12 || input.password.length > 128) fail(400, 'Utilisez un mot de passe de 12 à 128 caractères.');
        if (get('SELECT id FROM accounts WHERE email=?', email)) fail(409, 'Ce compte existe déjà.');
        run('INSERT INTO accounts(email,name,role,password) VALUES (?,?,?,?)', email, name, input.role, passwordHash(input.password));
        break;
      }
      case 'account-active':
        if (!Number.isInteger(input.id) || input.id === actor.id || typeof input.active !== 'boolean') fail(400, 'Vous ne pouvez pas modifier ce compte.');
        transaction(() => {
          run('UPDATE accounts SET active=? WHERE id=?', Number(input.active), input.id);
          if (!input.active) run('DELETE FROM sessions WHERE account_id=?', input.id);
        });
        break;
      case 'settings': {
        const result = Object.fromEntries(['hours', 'phone', 'directions', 'instagram'].map(key => [key, String(input[key] ?? '').trim().slice(0, 500)]));
        for (const key of ['directions', 'instagram']) {
          if (result[key] && !/^https:\/\/[^\s]+$/i.test(result[key])) fail(400, 'Utilisez une adresse HTTPS valide.');
        }
        if (result.phone && !/^\+?[0-9 ()-]{5,24}$/.test(result.phone)) fail(400, 'Numéro de téléphone invalide.');
        run('UPDATE settings SET data=? WHERE id=1', JSON.stringify(result));
        break;
      }
      default:
        fail(400, 'Action inconnue.');
    }
    return { ok: true };
  }

  return {
    signIn, userFor, signOut: token => token && run('DELETE FROM sessions WHERE token_hash=?', digest(token)),
    menu, createTicket, invalidateTicket, ticket: token => ticketData(get('SELECT * FROM tickets WHERE token=?', token)),
    scan, launch, findOrder, updateOrder, overview, stats, managerAction
  };
}
