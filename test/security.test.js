import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createSessionToken, readSessionToken, verifyTelegramInitData } from '../server/security.js';

const botToken = '123456:unit-test-token';
const sessionSecret = 'this-is-a-test-secret-that-is-long-enough-32';

function makeInitData(userId, nowSeconds = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams({ auth_date: String(nowSeconds), query_id: 'AAE-test', user: JSON.stringify({ id: userId, first_name: 'Test' }) });
  const dataCheckString = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

test('accepts correctly signed Telegram launch data and returns its user ID', () => {
  const now = Date.now();
  assert.equal(verifyTelegramInitData(makeInitData(123456, Math.floor(now / 1000)), botToken, now), '123456');
});

test('accepts a fixed Telegram HMAC test vector', () => {
  const params = new URLSearchParams({
    auth_date: '1700000000',
    query_id: 'AAE-test',
    user: JSON.stringify({ id: 123456, first_name: 'Test' }),
    hash: '90259aa90841f9fefc0f0574db22ff3207df1fa08713387090b541865fe497b5',
  });
  assert.equal(verifyTelegramInitData(params.toString(), botToken, 1_700_000_000_000), '123456');
});

test('rejects modified Telegram launch data', () => {
  const forged = makeInitData(123456).replace('123456', '999999');
  assert.throws(() => verifyTelegramInitData(forged, botToken), /could not be verified/);
});

test('rejects expired Telegram launch data', () => {
  const now = Date.now();
  const expired = makeInitData(123456, Math.floor(now / 1000) - 601);
  assert.throws(() => verifyTelegramInitData(expired, botToken, now), /expired/);
});

test('rejects malformed or forged session cookies and accepts a valid session', () => {
  const now = Date.now();
  const token = createSessionToken('123456', sessionSecret, now, 60);
  assert.equal(readSessionToken(token, sessionSecret, now), '123456');
  assert.equal(readSessionToken(`${token}x`, sessionSecret, now), null);
  assert.equal(readSessionToken(token, 'a-different-session-secret-that-is-32chars', now), null);
  assert.equal(readSessionToken(createSessionToken('123456', sessionSecret, now, 1), sessionSecret, now + 2_000), null);
});
