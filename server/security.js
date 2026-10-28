import { createHmac, timingSafeEqual } from 'node:crypto';

export function createSessionToken(userId, secret, now = Date.now(), lifetimeSeconds = 12 * 60 * 60) {
  if (!secret || secret.length < 32) throw new Error('Session signing secret must be at least 32 characters.');
  const payload = Buffer.from(JSON.stringify({ userId: String(userId), exp: Math.floor(now / 1000) + lifetimeSeconds })).toString('base64url');
  const signature = createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

export function readSessionToken(token, secret, now = Date.now()) {
  if (!token || !secret || secret.length < 32) return null;
  const [payload, signature, extra] = token.split('.');
  if (!payload || !signature || extra) return null;
  const expected = Buffer.from(createHmac('sha256', secret).update(payload).digest('base64url'));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof decoded.userId !== 'string' || !/^\d{1,20}$/.test(decoded.userId) || !Number.isInteger(decoded.exp) || decoded.exp <= now / 1000) return null;
    return decoded.userId;
  } catch {
    return null;
  }
}

export function verifyTelegramInitData(initData, botToken, now = Date.now(), maxAgeSeconds = 10 * 60) {
  if (typeof initData !== 'string' || !initData || initData.length > 16_384) throw new Error('Open this app from Telegram to sign in.');
  if (!botToken) throw new Error('Telegram sign-in is not configured.');
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) throw new Error('Telegram sign-in data is invalid.');
  const entries = [...params.entries()].filter(([key]) => key !== 'hash').sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([key, value]) => `${key}=${value}`).join('\n');
  // Telegram derives the WebApp key using HMAC(bot token, "WebAppData").
  const secretKey = createHmac('sha256', botToken).update('WebAppData').digest();
  const expected = createHmac('sha256', secretKey).update(dataCheckString).digest();
  const received = Buffer.from(hash, 'hex');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw new Error('Telegram sign-in data could not be verified.');
  const authDate = Number(params.get('auth_date'));
  const currentSeconds = Math.floor(now / 1000);
  if (!Number.isInteger(authDate) || authDate > currentSeconds + 60 || currentSeconds - authDate > maxAgeSeconds) throw new Error('Telegram sign-in data has expired. Reopen the app from Telegram.');
  let user;
  try { user = JSON.parse(params.get('user') || ''); } catch { throw new Error('Telegram sign-in data is missing a valid user.'); }
  if (!user || !/^\d{1,20}$/.test(String(user.id))) throw new Error('Telegram sign-in data is missing a valid user.');
  return String(user.id);
}
