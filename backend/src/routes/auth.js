// sign up and login. passwords are hashed with bcrypt (12 rounds), never saved as plain text.
const express = require('express');
const bcrypt = require('bcryptjs');
const { User, Company } = require('../models');
const { signToken } = require('../middleware/auth');
const { toProfile } = require('../utils/serialize');
const { email: readEmail, text } = require('../utils/validate');
const { unauthorized, conflict, badRequest } = require('../utils/httpError');

const BCRYPT_ROUNDS = 12;

let cachedDummyHash = null;
const dummyHash = () => {
  if (!cachedDummyHash) cachedDummyHash = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);
  return cachedDummyHash;
};

module.exports = function authRoutes(config) {
  const router = express.Router();

  router.post('/signup', async (req, res) => {
    const email = readEmail(req.body?.email);
    const password = text(req.body?.password, { field: 'Password', required: true, max: 200 });
    if (password.length < 8) throw badRequest('Please choose a password with at least 8 characters.');

    if (await User.exists({ email })) {
      throw conflict('An account with this email already exists. Switch to Log In.', 'EMAIL_TAKEN');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    let user;
    try {
      user = await User.create({ email, passwordHash });
    } catch (err) {
      if (err?.code === 11000) {
        throw conflict('An account with this email already exists. Switch to Log In.', 'EMAIL_TAKEN');
      }
      throw err;
    }
    res.status(201).json({ token: signToken(user._id, config, user.tokenVersion), profile: toProfile(user, null) });
  });

  router.post('/login', async (req, res) => {
    const email = readEmail(req.body?.email);
    const password = text(req.body?.password, { field: 'Password', required: true, max: 200 });

    const user = await User.findOne({ email }).select('+passwordHash');
    // same error and about the same time for "no such email" and "wrong password",
    // so nobody can find out which emails have accounts
    const ok = await bcrypt.compare(password, user ? user.passwordHash : dummyHash());
    if (!user) throw unauthorized('Incorrect email or password.', 'BAD_CREDENTIALS');
    if (!ok) throw unauthorized('Incorrect email or password.', 'BAD_CREDENTIALS');

    const company = user.companyId ? await Company.findById(user.companyId) : null;
    res.json({ token: signToken(user._id, config, user.tokenVersion), profile: toProfile(user, company) });
  });

  return router;
};
