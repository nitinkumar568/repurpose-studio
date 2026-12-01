# RepurposeStudio

Single-page content repurposing app prepared for Vercel. Gemini requests are proxied through a serverless function; the API key is never sent to the browser. The app uses a shared team password and an eight-hour signed, HTTP-only session cookie. A persistent shared counter limits the team to 20 Gemini calls per UTC day.

## Deploy to Vercel

1. Revoke the Gemini key that was exposed, then create a replacement in Google AI Studio.
2. Push this folder to a GitHub repository. Public repositories expose all source code; do not commit `.env` files or API keys.
3. Import the repository in Vercel and deploy it as a static site with the included Node.js functions.
4. Install the **Upstash for Redis** integration from the Vercel Marketplace, create a Free Redis database, and connect it to this project for Production and Preview. The integration supplies:
   - `UPSTASH_REDIS_REST_KV_REST_API_URL`
   - `UPSTASH_REDIS_REST_KV_REST_API_TOKEN`
5. In **Project Settings → Environment Variables**, add:
   - `GEMINI_API_KEY`: the new Gemini API key.
   - `APP_PASSWORD`: a long, unique password to share only with your team (at least 12 characters).
   - `SESSION_SECRET`: a randomly generated secret with at least 32 characters.
6. Apply the variables to Production (and Preview only if needed), then redeploy.
7. Open the deployment URL and sign in with the team password.

The generation endpoint fails closed if Upstash is unavailable or unconfigured. It counts every valid request, including retries, against the shared 20-call daily limit. The limit resets at midnight UTC. Requests are limited to 40,000 combined prompt characters and 2,048 output tokens. Daily-limit and limiter-availability errors are not automatically retried by the browser.

The `.env.example` file documents the variable names only; never replace its placeholders with real secrets or commit a populated `.env` file.

## Local development

Install Node.js and the Vercel CLI, copy `.env.example` to `.env.local`, fill in the values locally, then run `npm run dev`. Keep `.env.local` private.

The shared password does not provide individual user accounts or per-user usage limits. The daily Gemini limit is shared by everyone using the app. Share the deployment URL and password only with trusted team members, and monitor Gemini usage and quotas.
