const { Block, Report } = require('../models');
const { HttpError } = require('./httpError');

// who I blocked + what I reported (both hidden from me)
async function getModerationFilter(userId) {
  const [blocks, reports] = await Promise.all([
    Block.find({ blockerId: userId }).select('blockedUserId').lean(),
    Report.find({ reporterId: userId }).select('targetId').lean(),
  ]);
  return {
    blockedIds: new Set(blocks.map((b) => String(b.blockedUserId))),
    hiddenIds: new Set(reports.map((r) => r.targetId)),
  };
}

function requireUgcRules(user) {
  if (!user.ugcRulesAcceptedAt) {
    throw new HttpError(
      403,
      'Please accept the Community Guidelines before posting.',
      'UGC_RULES_REQUIRED',
    );
  }
}

// simple anti-spam: one action per cooldownMs per user.
// kept in memory, fine for one server
const lastActionAt = new Map();
function enforceCooldown(userId, bucket, cooldownMs = 1500) {
  const key = `${userId}:${bucket}`;
  const now = Date.now();
  const last = lastActionAt.get(key) || 0;
  if (now - last < cooldownMs) {
    throw new HttpError(429, 'Please wait a moment before posting again.', 'COOLDOWN');
  }
  lastActionAt.set(key, now);
}

function resetCooldowns() {
  lastActionAt.clear();
}

module.exports = { getModerationFilter, requireUgcRules, enforceCooldown, resetCooldowns };
