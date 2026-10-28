import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { createSessionToken, readSessionToken, verifyTelegramInitData } from './server/security.js';

const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT || 3000);
const sessionHours = 12;
const cookieName = 'zingstock_session';
const mimeTypes = { '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.ico': 'image/x-icon', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' };

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const botToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
const sessionSecret = process.env.SESSION_SECRET?.trim();
const supabaseUrl = process.env.SUPABASE_URL?.trim() || process.env.VITE_SUPABASE_URL?.trim();
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim();
let db;
let startupError = '';
try {
  if (!botToken) required('TELEGRAM_BOT_TOKEN');
  if (!sessionSecret || sessionSecret.length < 32) throw new Error('SESSION_SECRET must contain at least 32 characters.');
  if (!supabaseUrl) required('SUPABASE_URL');
  if (!supabaseKey) throw new Error('Missing required environment variable: SUPABASE_SERVICE_ROLE_KEY');
  db = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
} catch (error) {
  startupError = error.message;
  console.error(`ZingStock startup configuration error: ${startupError}`);
}

const loginAttempts = new Map();

function sendJson(res, status, value, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
  res.end(JSON.stringify(value));
}

function cookieOptions(maxAge) {
  return `${cookieName}=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${maxAge}`;
}

function hasAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // SameSite=Strict cookies prevent cross-site browser requests.
  try { return new URL(origin).host === req.headers.host; } catch { return false; }
}

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map(part => {
    const index = part.indexOf('=');
    return index < 0 ? ['', ''] : [part.slice(0, index).trim(), part.slice(index + 1).trim()];
  }).filter(([key]) => key));
}

function readSession(req) {
  const token = parseCookies(req.headers.cookie)[cookieName];
  return readSessionToken(token, sessionSecret);
}
async function getActiveUser(userId) {
  if (!db) throw new Error('The app server is not configured.');
  const { data, error } = await db.from('approved_users').select('telegram_user_id, username, display_name, role, is_active, location, created_at').eq('telegram_user_id', userId).eq('is_active', true).maybeSingle();
  if (error) {
    console.error('Staff directory lookup failed:', error.code || 'unknown', error.message || 'unknown error');
    throw Object.assign(new Error('Could not check the staff directory. Please try again shortly.'), { status: 503 });
  }
  return data || null;
}

async function requireUser(req) {
  const userId = readSession(req);
  if (!userId) return null;
  return getActiveUser(userId);
}

function requireRole(user, roles) {
  if (!roles.includes(user.role)) {
    const error = new Error('Your assigned role cannot perform this action.');
    error.status = 403;
    throw error;
  }
}

async function readBody(req, limit = 32_768) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }); }
}

async function handleAction(user, body) {
  if (!body || typeof body.action !== 'string' || !body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload) ||
      typeof body.idempotencyKey !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(body.idempotencyKey)) {
    throw Object.assign(new Error('Action request is invalid.'), { status: 400 });
  }
  const roleRules = {
    create_requisition: ['cafe_manager', 'cafe_staff'],
    cafe_usage: ['cafe_manager', 'cafe_staff'],
    confirm_delivery: ['cafe_manager', 'cafe_staff'],
    approve_requisition: ['admin'],
    reject_requisition: ['admin'],
    dispatch_requisition: ['warehouse_manager', 'admin'],
    warehouse_adjust: ['warehouse_manager', 'admin'],
    create_product: ['admin'],
    update_product: ['admin', 'warehouse_manager'],
    toggle_product: ['admin'],
    delete_product: ['admin'],
    add_user: ['admin'],
    toggle_user: ['admin'],
    delete_user: ['admin'],
  };
  if (!roleRules[body.action]) throw Object.assign(new Error('Unknown inventory action.'), { status: 400 });
  requireRole(user, roleRules[body.action]);
  // All state-changing inventory work is performed inside the database transaction.
  const { data, error } = await db.rpc('execute_inventory_action', {
    p_action: body.action,
    p_payload: body.payload,
    p_actor_id: String(user.telegram_user_id),
    p_idempotency_key: body.idempotencyKey,
  });
  if (error) {
    const message = error.message || 'The action could not be completed.';
    const status = /not authorized|permission|only .* can|inactive/i.test(message) ? 403 : /not found/i.test(message) ? 404 : /already|stock|quantity|duplicate|must be|cannot/i.test(message) ? 409 : 400;
    throw Object.assign(new Error(message), { status });
  }
  return data;
}

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
    if (startupError || !db) return sendJson(res, 503, { error: 'The app server is not configured.' });
    if (req.method === 'GET' && url.pathname === '/api/health') {
      const { error } = await db.from('approved_users').select('telegram_user_id').limit(1);
      if (error) {
        console.error('Database health check failed:', error.code || 'unknown', error.message || 'unknown error');
        return sendJson(res, 503, { ok: false, error: 'The app cannot reach its staff database.' });
      }
      return sendJson(res, 200, { ok: true });
    }

    if (url.pathname === '/api/session' && req.method === 'POST') {
      if (!hasAllowedOrigin(req)) return sendJson(res, 403, { error: 'Request origin is not allowed.' });
      if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'JSON request body required.' });
      const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
      const attempt = loginAttempts.get(ip) || { count: 0, until: Date.now() + 60_000 };
      if (attempt.until < Date.now()) { attempt.count = 0; attempt.until = Date.now() + 60_000; }
      if (attempt.count >= 20) return sendJson(res, 429, { error: 'Too many sign-in attempts. Try again shortly.' });
      attempt.count += 1;
      loginAttempts.set(ip, attempt);
      const body = await readBody(req, 20_000);
      let userId;
      try { userId = verifyTelegramInitData(body.initData, botToken); }
      catch (error) { return sendJson(res, 401, { error: error.message }, { 'set-cookie': cookieOptions(0) }); }
      const user = await getActiveUser(userId);
      if (!user) return sendJson(res, 403, { error: 'This Telegram account is not an active approved user. Ask an administrator to add or reactivate it.' }, { 'set-cookie': cookieOptions(0) });
      return sendJson(res, 200, { user }, { 'set-cookie': `${cookieName}=${createSessionToken(userId, sessionSecret)}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=${sessionHours * 3600}` });
    }

    if (url.pathname === '/api/session' && req.method === 'GET') {
      const user = await requireUser(req);
      return user ? sendJson(res, 200, { user }) : sendJson(res, 401, { error: 'Sign-in required.' });
    }

    if (url.pathname === '/api/session' && req.method === 'DELETE') {
      if (!hasAllowedOrigin(req)) return sendJson(res, 403, { error: 'Request origin is not allowed.' });
      return sendJson(res, 200, { ok: true }, { 'set-cookie': cookieOptions(0) });
    }

    const user = await requireUser(req);
    if (!user) return sendJson(res, 401, { error: 'Sign-in required.' }, { 'set-cookie': cookieOptions(0) });

    if (url.pathname === '/api/data' && req.method === 'GET') {
      const [productsResult, requestsResult, movementsResult, usersResult] = await Promise.all([
        db.from('products').select('*').order('name', { ascending: true }),
        db.from('requisition_requests').select('*').order('created_at', { ascending: false }),
        db.from('stock_movements').select('*').order('created_at', { ascending: false }).limit(200),
        user.role === 'admin' ? db.from('approved_users').select('*').order('created_at', { ascending: true }) : Promise.resolve({ data: null, error: null }),
      ]);
      const data = [productsResult, requestsResult, movementsResult, usersResult].find(result => result.error);
      if (data) return sendJson(res, 502, { error: 'Could not load app data.' });
      return sendJson(res, 200, { products: productsResult.data || [], requisitions: requestsResult.data || [], movements: movementsResult.data || [], users: usersResult.data || [] });
    }

    if (url.pathname === '/api/actions' && req.method === 'POST') {
      if (!hasAllowedOrigin(req)) return sendJson(res, 403, { error: 'Request origin is not allowed.' });
      if (!req.headers['content-type']?.toLowerCase().startsWith('application/json')) return sendJson(res, 415, { error: 'JSON request body required.' });
      const body = await readBody(req);
      const result = await handleAction(user, body);
      return sendJson(res, 200, { result });
    }

    return sendJson(res, 404, { error: 'API route not found.' });
  }

  const dist = resolve(root, 'dist');
  let pathname = decodeURIComponent(url.pathname);
  let filePath = resolve(dist, `.${pathname}`);
  if (!filePath.startsWith(`${dist}${sep}`) && filePath !== dist) return sendJson(res, 400, { error: 'Invalid path.' });
  try {
    const info = await stat(filePath);
    if (info.isDirectory()) filePath = resolve(filePath, 'index.html');
  } catch {
    filePath = resolve(dist, 'index.html');
  }
  try {
    const body = await readFile(filePath);
    res.writeHead(200, { 'content-type': mimeTypes[extname(filePath)] || 'application/octet-stream', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' });
    res.end(body);
  } catch {
    sendJson(res, 404, { error: 'App build not found. Run npm run build first.' });
  }
}

createServer((req, res) => {
  route(req, res).catch(error => {
    console.error('Request failed:', error.message);
    sendJson(res, error.status || 500, { error: error.status ? error.message : 'The request could not be completed.' });
  });
}).listen(port, '0.0.0.0', () => console.log(`ZingStock server listening on port ${port}`));
