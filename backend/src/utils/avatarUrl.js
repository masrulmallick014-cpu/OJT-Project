// Signed links for profile photos.
// A browser <img> can't send our login token, so instead the link carries a signature
// (an HMAC code that only the server can make). Changing the photo bumps avatarVersion,
// so old links stop working.
const crypto = require('crypto');

let signingKey = null;

// called once from createApp(). We derive a separate key so the JWT secret isn't reused directly.
function setAvatarSecret(jwtSecret) {
  signingKey = crypto.createHmac('sha256', jwtSecret).update('avatar-links-v1').digest();
}

function signatureFor(userId, version) {
  if (!signingKey) throw new Error('Avatar signing key is not set.');
  return crypto.createHmac('sha256', signingKey).update(`${userId}:${version}`).digest('base64url').slice(0, 32);
}

function isValidSignature(userId, version, sig) {
  if (typeof sig !== 'string' || sig.length !== 32) return false;
  const expected = Buffer.from(signatureFor(userId, version));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

// "/api/avatars/<id>?v=3&sig=..." or null when the user has no photo
function avatarUrlFor(user) {
  if (!user || !user.hasAvatar || !user.avatarVersion) return null;
  const id = String(user._id);
  return `/api/avatars/${id}?v=${user.avatarVersion}&sig=${signatureFor(id, user.avatarVersion)}`;
}

module.exports = { setAvatarSecret, isValidSignature, avatarUrlFor };
