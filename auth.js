const crypto = require('node:crypto');
const { createSessionToken, isValidSession, sessionCookie } = require('../lib/session');

function sendJson(res, status, payload) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(payload);
}

function configuredPassword() {
  const password = process.env.APP_PASSWORD;
  if (!password || password.length < 12) {
    throw new Error('APP_PASSWORD must contain at least 12 characters.');
  }
  return password;
}

function passwordMatches(candidate, expected) {
  if (typeof candidate !== 'string' || candidate.length > 256) return false;
  const actual = Buffer.from(candidate);
  const configured = Buffer.from(expected);
  return actual.length === configured.length && crypto.timingSafeEqual(actual, configured);
}

module.exports = (req, res) => {
  try {
    configuredPassword();
    if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
      throw new Error('SESSION_SECRET must contain at least 32 characters.');
    }

    if (req.method === 'GET') {
      return isValidSession(req)
        ? sendJson(res, 200, { authenticated: true })
        : sendJson(res, 401, { error: 'Sign-in required.' });
    }

    if (req.method === 'POST') {
      const password = configuredPassword();
      if (!passwordMatches(req.body?.password, password)) {
        return sendJson(res, 401, { error: 'Incorrect access password.' });
      }

      res.setHeader('Set-Cookie', sessionCookie(createSessionToken()));
      return sendJson(res, 200, { authenticated: true });
    }

    if (req.method === 'DELETE') {
      res.setHeader('Set-Cookie', sessionCookie('', 0));
      return sendJson(res, 200, { authenticated: false });
    }

    res.setHeader('Allow', 'GET, POST, DELETE');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  } catch (error) {
    return sendJson(res, 503, { error: error.message || 'Access service is not configured.' });
  }
};
