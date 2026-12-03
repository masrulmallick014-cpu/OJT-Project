// Reads settings from backend/.env (see .env.example). Secrets stay on the server only.
const path = require('path');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

function readConfig(env = process.env) {
  const corsOrigins = (env.CORS_ORIGINS || '')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    mongodbUri: (env.MONGODB_URI || '').trim(),
    jwtSecret: (env.JWT_SECRET || '').trim(),
    port: Number(env.PORT) || 4000,
    corsOrigins,
    tokenLifetime: '30d',
  };
}

function assertConfigReady(config) {
  const problems = [];
  if (!config.mongodbUri) {
    problems.push(
      'MONGODB_URI is empty. Open backend/.env and paste your MongoDB connection URL after "MONGODB_URI=".',
    );
  } else if (!/^mongodb(\+srv)?:\/\//.test(config.mongodbUri)) {
    problems.push('MONGODB_URI must start with mongodb:// or mongodb+srv://');
  }
  if (config.jwtSecret.length < 32) {
    problems.push(
      'JWT_SECRET is missing or too short (needs 32+ characters). See backend/.env.example for how to generate one.',
    );
  }
  if (problems.length > 0) {
    const err = new Error(`Backend configuration problem:\n  - ${problems.join('\n  - ')}`);
    err.code = 'CONFIG_INVALID';
    throw err;
  }
}

module.exports = { readConfig, assertConfigReady };
