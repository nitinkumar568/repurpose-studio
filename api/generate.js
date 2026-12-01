const { isValidSession } = require('../lib/session');

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3-flash-preview:generateContent';
const MAX_PROMPT_CHARS = 150_000;
const MAX_SCHEMA_CHARS = 50_000;

function sendJson(res, status, payload) {
  res.setHeader('Cache-Control', 'no-store');
  res.status(status).json(payload);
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
          temperature: 0.7
        }
      })
    });

    const result = await response.text();
    if (!response.ok) {
      return sendJson(res, response.status, {
        error: 'Gemini API error (' + response.status + '): ' + result.slice(0, 400)
      });
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).send(result);
  } catch (error) {
    console.error('Gemini generation request failed:', error.message);
    return sendJson(res, 502, { error: 'Unable to reach the Gemini API. Please try again.' });
  }
};
