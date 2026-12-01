const { isValidSession } = require('../lib/session');

const GEMINI_ENDPOINT =
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent';
const MAX_DAILY_GEMINI_CALLS = 20;
const MAX_PROMPT_CHARS = 40_000;
const MAX_SCHEMA_CHARS = 50_000;
const RESERVE_DAILY_CALL_SCRIPT = `
local count = tonumber(redis.call('GET', KEYS[1]) or '0')
local limit = tonumber(ARGV[1])
if count >= limit then
  return {0, count}
  end
  count = redis.call('INCR', KEYS[1])
  if count == 1 then
    redis.call('EXPIRE', KEYS[1], tonumber(ARGV[2]))
    end
    return {1, count}
    `;

function sendJson(res, status, payload) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(status).json(payload);
}

async function reserveDailyCall() {
    const redisUrl = process.env.UPSTASH_REDIS_REST_KV_REST_API_URL;
    const redisToken = process.env.UPSTASH_REDIS_REST_KV_REST_API_TOKEN;
    if (!redisUrl || !redisToken) {
          throw new Error('Upstash Redis is not configured.');
    }

  const now = new Date();
    const resetAt = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
    const ttlSeconds = Math.ceil((resetAt - now.getTime()) / 1000) + 60;
    const key = `repurpose:gemini:daily:${now.toISOString().slice(0, 10)}`;
    const response = await fetch(redisUrl, {
          method: 'POST',
          headers: {
                  Authorization: `Bearer ${redisToken}`,
                  'Content-Type': 'application/json'
          },
          body: JSON.stringify([
                  'EVAL',
                  RESERVE_DAILY_CALL_SCRIPT,
                  '1',
                  key,
                  String(MAX_DAILY_GEMINI_CALLS),
                  String(ttlSeconds)
                ])
    });

  if (!response.ok) {
        throw new Error(`Upstash Redis returned HTTP ${response.status}.`);
  }

  const payload = await response.json();
    const [allowedValue, countValue] = payload?.result || [];
    const allowed = Number(allowedValue);
    const count = Number(countValue);
    if ((allowed !== 0 && allowed !== 1) || !Number.isSafeInteger(count) || count < 0) {
          throw new Error('Upstash Redis returned an invalid usage counter response.');
    }

  return {
        allowed: allowed === 1,
        count,
        resetAt: Math.floor(resetAt / 1000),
        retryAfterSeconds: ttlSeconds - 60
  };
}

module.exports = async (req, res) => {
    if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return sendJson(res, 405, { error: 'Method not allowed.' });
    }

    try {
          if (!isValidSession(req)) {
                  return sendJson(res, 401, { error: 'Sign in to generate content.' });
          }

      const apiKey = process.env.GEMINI_API_KEY;
          if (!apiKey) {
                  return sendJson(res, 503, { error: 'Gemini service is not configured.' });
          }

      const { systemInstruction, userPrompt, responseSchema } = req.body || {};
          if (
                  typeof systemInstruction !== 'string' ||
                  typeof userPrompt !== 'string' ||
                  !responseSchema ||
                  typeof responseSchema !== 'object' ||
                  Array.isArray(responseSchema)
                ) {
                  return sendJson(res, 400, { error: 'Invalid generation request.' });
          }

      if (
              systemInstruction.length + userPrompt.length > MAX_PROMPT_CHARS ||
              JSON.stringify(responseSchema).length > MAX_SCHEMA_CHARS
            ) {
              return sendJson(res, 413, { error: 'Generation request is too large.' });
      }

      let quota;
          try {
                  quota = await reserveDailyCall();
          } catch (error) {
                  console.error('Gemini usage limiter failed:', error.message);
                  res.setHeader('X-Usage-Limit', 'unavailable');
                  return sendJson(res, 503, { error: 'Usage protection is unavailable. Please try again later.' });
          }

      res.setHeader('X-RateLimit-Limit', String(MAX_DAILY_GEMINI_CALLS));
          res.setHeader('X-RateLimit-Remaining', String(Math.max(0, MAX_DAILY_GEMINI_CALLS - quota.count)));
          res.setHeader('X-RateLimit-Reset', String(quota.resetAt));
          if (!quota.allowed) {
                  res.setHeader('X-Usage-Limit', 'daily');
                  res.setHeader('Retry-After', String(quota.retryAfterSeconds));
                  return sendJson(res, 429, { error: 'The shared daily Gemini request limit has been reached. Try again tomorrow.' });
          }

      const response = await fetch(GEMINI_ENDPOINT, {
              method: 'POST',
              headers: {
                        'Content-Type': 'application/json',
                        'x-goog-api-key': apiKey
              },
              body: JSON.stringify({
                        contents: [{ role: 'user', parts: [{ text: userPrompt }] }],
                        systemInstruction: { parts: [{ text: systemInstruction }] },
                        generationConfig: {
                                    responseMimeType: 'application/json',
                                    responseSchema,
                                    temperature: 0.7,
                                    maxOutputTokens: 2048
                        }
              })
      });

      const result = await response.text();
          if (!response.ok) {
                  return sendJson(res, response.status, {
                            error: `Gemini API error (${response.status}): ${result.slice(0, 400)}`
                  });
          }

      res.setHeader('Content-Type', 'application/json; charset=utf-8');
          return res.status(200).send(result);
    } catch (error) {
          console.error('Gemini generation request failed:', error.message);
          return sendJson(res, 502, { error: 'Unable to reach the Gemini API. Please try again.' });
    }
};
