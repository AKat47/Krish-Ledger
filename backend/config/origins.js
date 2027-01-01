// Browser origins allowed to call the API (CORS).
//
// ALLOWED_ORIGINS  comma-separated list of exact origins, e.g.
//                  "https://krish-ledger.vercel.app,https://my-preview.vercel.app"
// FRONTEND_URL     a single extra origin (kept for existing deployments)
//
// With neither set, only the production frontend is allowed, plus the local
// Vite dev server when NODE_ENV is not "production".

const PRODUCTION_FRONTEND = 'https://krish-ledger.vercel.app';
const LOCAL_DEV = ['http://localhost:5173', 'http://127.0.0.1:5173'];

const clean = s => s.trim().replace(/\/+$/, '');

function allowedOrigins(env = process.env) {
  const list = (env.ALLOWED_ORIGINS || '').split(',').map(clean).filter(Boolean);
  if (!list.length) {
    list.push(PRODUCTION_FRONTEND);
    if (env.NODE_ENV !== 'production') list.push(...LOCAL_DEV);
  }
  if (env.FRONTEND_URL && clean(env.FRONTEND_URL)) list.push(clean(env.FRONTEND_URL));
  return [...new Set(list)];
}

module.exports = { allowedOrigins, PRODUCTION_FRONTEND };
