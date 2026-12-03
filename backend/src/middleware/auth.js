// Login check for protected routes.
// we verify the token, then load the user from the database,
// so the role always comes from the database and not from the app.
const jwt = require('jsonwebtoken');
const { User } = require('../models');
const { unauthorized, forbidden, badRequest } = require('../utils/httpError');

function signToken(userId, config, tokenVersion = 0) {
  return jwt.sign({ sub: String(userId), tv: tokenVersion }, config.jwtSecret, {
    expiresIn: config.tokenLifetime,
    algorithm: 'HS256',
  });
}

function requireAuth(config) {
  return async (req, _res, next) => {
    const header = req.get('authorization') || '';
    const match = header.match(/^Bearer (.+)$/);
    if (!match) throw unauthorized('Please log in to continue.');

    let payload;
    try {
      payload = jwt.verify(match[1], config.jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw unauthorized('Your session has expired. Please log in again.', 'TOKEN_INVALID');
    }

    const user = await User.findById(payload.sub);
    if (!user) throw unauthorized('This account no longer exists.', 'ACCOUNT_GONE');
    // token is older than the last password change / "log out everywhere"
    if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      throw unauthorized('You were signed out. Please log in again.', 'TOKEN_INVALID');
    }
    req.user = user;
    next();
  };
}

function requireHrAdmin(req, _res, next) {
  if (req.user.role !== 'HR_ADMIN' || req.user.verificationStatus !== 'VERIFIED') {
    throw forbidden('Only a verified HR Admin can do this. Roles are assigned by your administrator.');
  }
  next();
}

function requireCompany(req, _res, next) {
  if (!req.user.companyId) throw badRequest('Join a company workspace first.', 'NO_COMPANY');
  next();
}

module.exports = { signToken, requireAuth, requireHrAdmin, requireCompany };
