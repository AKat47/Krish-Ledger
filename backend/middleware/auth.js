const crypto = require('crypto');

// Shared-passcode guard for the ledger API.
//
// Every /api request (except /api/health) must carry the passcode in the
// X-Ledger-Key header, matching LEDGER_API_KEY on the server. The family
// types the passcode into the app once per device; it is never baked into
// the frontend bundle.
//
// If LEDGER_API_KEY is not set:
//   - NODE_ENV=production  -> the API refuses requests (503), so a missing
//                             variable never leaves the data open.
//   - any other NODE_ENV   -> requests are allowed, for local development.

const HEADER = 'X-Ledger-Key';

const digest = s => crypto.createHash('sha256').update(String(s)).digest();

function requireApiKey(req, res, next) {
  const expected = process.env.LEDGER_API_KEY;
  if (!expected) {
    if (process.env.NODE_ENV === 'production') {
      return res.status(503).json({ error: 'Server is not configured: LEDGER_API_KEY is not set' });
    }
    return next();
  }
  const given = req.get(HEADER);
  // Compare fixed-length digests so the check takes the same time whatever
  // the input length.
  if (given && crypto.timingSafeEqual(digest(given), digest(expected))) return next();
  return res.status(401).json({ error: 'Passcode required' });
}

module.exports = { requireApiKey, HEADER };
