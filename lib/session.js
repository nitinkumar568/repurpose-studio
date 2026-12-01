const crypto = require('node:crypto');

const COOKIE_NAME = 'repurpose_session';
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('SESSION_SECRET must contain at least 32 characters.');
  }
  return secret;
}

function signatureFor(expiry) {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(expiry)
    .digest('base64url');
}

function createSessionToken() {
  const expiry = String(Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS);
  return expiry + '.' + signatureFor(expiry);
}

function isValidSession(req) {
  const cookies = (req.headers.cookie || '').split(';');
  const entry = cookies.map(cookie => cookie.trim()).find(cookie => cookie.startsWith(COOKIE_NAME + '='));
  if (!entry) return false;

  const token = entry.slice(COOKIE_NAME.length + 1);
  const [expiry, signature, extra] = token.split('.');
  if (!expiry || !signature || extra !== undefined || !/^\d+$/.test(expiry)) return false;
  if (Number(expiry) <= Math.floor(Date.now() / 1000)) return false;

  try {
    const expected = Buffer.from(signatureFor(expiry));
    const actual = Buffer.from(signature);
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function sessionCookie(token, maxAge = SESSION_TTL_SECONDS) {
  return COOKIE_NAME + '=' + token + '; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=' + maxAge;
}

module.exports = {
  createSessionToken,
  isValidSession,
  sessionCookie
};
