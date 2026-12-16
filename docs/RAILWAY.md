# Private test on Railway (invite gate)

Play money only. One service, no custom domain (free *.up.railway.app name).

Settings (Railway service variables; never commit them):

| Variable | Value |
|---|---|
| NODE_ENV | production |
| HOST | 0.0.0.0 |
| TRUST_PROXY_TLS | 1 (Railway ends HTTPS at its proxy; the app then needs X-Forwarded-Proto https) |
| ALLOWED_HOSTS | the service's <name>.up.railway.app host |
| INVITE_CODE | random, at least 12 characters (kept only in Railway and in a 0600 file on the box) |
| DB_FILE | /data/poker.db on a fresh Railway volume mounted at /data |

Build: `npm ci && npm run build`. Start: `npx tsx server/main.ts`. Health check path: /healthz.

How the gate works: every page, file and the /ws socket answer 401 with a small code form until the browser has the
HttpOnly invite cookie. POST /__invite with the right code sets it (30 days). Wrong tries: 5 per IP, then 1 per 3 minutes,
and 50 per hour for the whole server. Changing INVITE_CODE logs everyone out. Without INVITE_CODE the server refuses to
start when NODE_ENV=production or TRUST_PROXY_TLS=1. Local play on loopback without INVITE_CODE is unchanged.
