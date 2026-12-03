// Creates the Express app (security headers, CORS, rate limits, routes, errors).
// It's separate from index.js so the tests can use it with a test database.
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const { rateLimit } = require('express-rate-limit');
const mongoose = require('mongoose');
const { requireAuth } = require('./middleware/auth');
const { HttpError } = require('./utils/httpError');
const { setAvatarSecret } = require('./utils/avatarUrl');

function createApp(config, { enableRateLimits = true } = {}) {
  setAvatarSecret(config.jwtSecret);
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // needed for real client IPs behind a host proxy

  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins.length > 0 ? config.corsOrigins : true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  // max body size: 6 MB for the ID card photo, 1 MB for the profile photo, 100 KB for everything else
  app.use('/api/me/id-card', express.json({ limit: '6mb' }));
  app.use('/api/me/avatar', express.json({ limit: '1mb' }));
  app.use(express.json({ limit: '100kb' }));

  const noLimit = (_req, _res, next) => next();
  // max 20 login / sign up tries per 15 minutes per IP
  const authLimiter = enableRateLimits
    ? rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false })
    : noLimit;
  // max 300 requests per minute per user
  const apiLimiter = enableRateLimits
    ? rateLimit({
        windowMs: 60 * 1000,
        limit: 300,
        standardHeaders: 'draft-8',
        legacyHeaders: false,
        keyGenerator: (req) => String(req.user?._id || 'anonymous'),
      })
    : noLimit;

  // public: check if the server and database are up
  app.get('/api/health-check', (_req, res) => {
    const dbState = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
    res.json({ ok: dbState === 'connected', database: dbState, time: new Date().toISOString() });
  });

  app.use('/api/auth', authLimiter, require('./routes/auth')(config));

  // public, but only with a signed link (see utils/avatarUrl.js)
  const photoLimiter = enableRateLimits
    ? rateLimit({ windowMs: 60 * 1000, limit: 600, standardHeaders: 'draft-8', legacyHeaders: false })
    : noLimit;
  app.use('/api/avatars', photoLimiter, require('./routes/avatars')());

  // everything below needs a login token
  const auth = requireAuth(config);
  app.use('/api/me', auth, apiLimiter, require('./routes/me')(config));
  app.use('/api/companies', auth, apiLimiter, require('./routes/companies')());
  app.use('/api/health', auth, apiLimiter, require('./routes/health')());
  app.use('/api/hr', auth, apiLimiter, require('./routes/hr')());
  app.use('/api/feed', auth, apiLimiter, require('./routes/feed')());
  app.use('/api/connections', auth, apiLimiter, require('./routes/connections')());
  app.use('/api/forum', auth, apiLimiter, require('./routes/forum')());
  app.use('/api/chat', auth, apiLimiter, require('./routes/chat')());
  app.use('/api/activities', auth, apiLimiter, require('./routes/activities')());
  app.use('/api/moderation', auth, apiLimiter, require('./routes/moderation')());

  app.use((req, _res, next) => next(new HttpError(404, `No route for ${req.method} ${req.path}`, 'NOT_FOUND')));

  // turn every error into JSON the app can show
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    let status = err.status || err.statusCode || 500;
    let message = err.message;
    let code = err.code;

    if (err instanceof mongoose.Error.ValidationError) {
      status = 400;
      message = Object.values(err.errors)[0]?.message || 'Invalid data.';
      code = 'VALIDATION_FAILED';
    } else if (err instanceof mongoose.Error.CastError) {
      status = 400;
      message = `Invalid value for ${err.path}.`;
      code = 'INVALID_ID';
    } else if (err?.code === 11000) {
      status = 409;
      message = 'That record already exists.';
      code = 'DUPLICATE';
    } else if (err?.type === 'entity.parse.failed') {
      status = 400;
      message = 'Request body is not valid JSON.';
      code = 'BAD_JSON';
    } else if (err?.type === 'entity.too.large') {
      status = 413;
      message = 'Upload is too large.';
      code = 'TOO_LARGE';
    }

    if (status >= 500) {
      console.error('[api] Unexpected error:', err);
      message = 'Something went wrong on the server. Please try again.';
      code = 'SERVER_ERROR';
    }
    res.status(status).json({ error: message, code: typeof code === 'string' ? code : 'ERROR' });
  });

  return app;
}

module.exports = { createApp };
