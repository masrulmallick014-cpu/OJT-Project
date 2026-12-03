// Serves profile photos. No login token needed, but the link must carry a valid signature
// (see utils/avatarUrl.js), so only people who got the link from our API can load it.
const express = require('express');
const { isValidObjectId } = require('mongoose');
const { User, Avatar } = require('../models');
const { isValidSignature } = require('../utils/avatarUrl');
const { forbidden, notFound } = require('../utils/httpError');

module.exports = function avatarRoutes() {
  const router = express.Router();

  router.get('/:userId', async (req, res) => {
    const { userId } = req.params;
    const version = Number(req.query.v);
    if (!isValidObjectId(userId) || !Number.isInteger(version) || version < 1) throw notFound('Photo not found.');
    if (!isValidSignature(userId, version, req.query.sig)) throw forbidden('This photo link is not valid.');

    const user = await User.findById(userId).select('hasAvatar avatarVersion').lean();
    // old link (photo was changed or removed)
    if (!user || !user.hasAvatar || user.avatarVersion !== version) throw notFound('Photo not found.');

    const avatar = await Avatar.findOne({ userId }).lean();
    if (!avatar) throw notFound('Photo not found.');

    // the web app runs on another port, so allow it to show this image
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    // the version is in the link, so the image for this link never changes
    res.set('Cache-Control', 'private, max-age=31536000, immutable');
    res.set('Content-Type', avatar.mimeType);
    res.send(Buffer.from(avatar.data.buffer || avatar.data));
  });

  return router;
};
