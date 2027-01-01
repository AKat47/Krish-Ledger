const express   = require('express');
const mongoose  = require('mongoose');
const cors      = require('cors');
const { rateLimit } = require('express-rate-limit');
require('dotenv').config({ quiet: true });

const { allowedOrigins } = require('./config/origins');
const { requireApiKey, HEADER } = require('./middleware/auth');

const app = express();

app.disable('x-powered-by');
// Render terminates TLS in front of the app: trust exactly one proxy hop so
// req.ip (used by the rate limiter) is the real client address.
app.set('trust proxy', 1);

app.use(cors({
  // Exact-match allow-list, read per request so env changes apply on restart
  // and tests can vary it.
  origin: (origin, cb) => cb(null, !!origin && allowedOrigins().includes(origin)),
  allowedHeaders: ['Content-Type', HEADER],
  methods: ['GET', 'POST', 'PUT', 'DELETE'],
}));
app.use(express.json({ limit: '100kb' }));

app.get('/api/health', (req, res) =>
  res.json({ status: 'ok', db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' })
);

// Slow down passcode guessing: at most 60 rejected (401) requests per IP
// every 15 minutes. Successful requests are not counted. The app loads four
// collections per attempt, so this is about 15 wrong passcodes per window.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 60,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  requestWasSuccessful: (req, res) => res.statusCode !== 401,
  message: { error: 'Too many attempts, try again later' },
});

app.use('/api', authLimiter, requireApiKey);

app.use('/api/crops',    require('./routes/crops'));
app.use('/api/expenses', require('./routes/expenses'));
app.use('/api/income',   require('./routes/income'));
app.use('/api/inputs',   require('./routes/inputs'));

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // Client errors: bad JSON / too large (body-parser), our own 400s,
  // and Mongoose validation / cast failures.
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
  if (err.name === 'ValidationError' || err.name === 'CastError') {
    return res.status(400).json({ error: err.message });
  }
  console.error(err.stack);
  const expose = process.env.NODE_ENV !== 'production';
  res.status(500).json({ error: expose && err.message ? err.message : 'Server Error' });
});

// Only connect and listen when run directly (node server.js), so tests can import the app.
if (require.main === module) {
  const PORT = process.env.PORT || 5000;
  if (!process.env.LEDGER_API_KEY) {
    console.warn(process.env.NODE_ENV === 'production'
      ? '⚠️  LEDGER_API_KEY is not set: all /api requests will be refused (503).'
      : '⚠️  LEDGER_API_KEY is not set: the API is open (development only).');
  }
  mongoose.connect(process.env.MONGODB_URI)
    .then(() => {
      console.log('✅ MongoDB connected');
      console.log('   CORS origins:', allowedOrigins().join(', '));
      app.listen(PORT, () => console.log(`🚀 Running on ${PORT}`));
    })
    .catch(err => { console.error('❌', err.message); process.exit(1); });
}

module.exports = app;
