// block users and report content
const express = require('express');
const { isValidObjectId } = require('mongoose');
const { Block, Report, User, FeedPost, ForumPost, ChatMessage, DirectMessage } = require('../models');
const { displayName } = require('../utils/serialize');
const v = require('../utils/validate');
const { badRequest, notFound } = require('../utils/httpError');

const TARGET_TYPES = ['POST', 'FORUM_POST', 'REPLY', 'CHAT_MESSAGE', 'DIRECT_MESSAGE', 'USER'];

// find who wrote the reported item (on the server, we don't trust the app)
async function findAuthorOf(targetType, targetId) {
  if (!isValidObjectId(targetId)) return null;
  switch (targetType) {
    case 'POST':
      return (await FeedPost.findById(targetId).select('authorId').lean())?.authorId || null;
    case 'FORUM_POST':
      return (await ForumPost.findById(targetId).select('authorId').lean())?.authorId || null;
    case 'REPLY': {
      const post = await ForumPost.findOne({ 'replies._id': targetId }).select('replies').lean();
      return post?.replies.find((r) => String(r._id) === targetId)?.authorId || null;
    }
    case 'CHAT_MESSAGE':
      return (await ChatMessage.findById(targetId).select('senderId').lean())?.senderId || null;
    case 'DIRECT_MESSAGE':
      return (await DirectMessage.findById(targetId).select('senderId').lean())?.senderId || null;
    case 'USER':
      return (await User.exists({ _id: targetId })) ? targetId : null;
    default:
      return null;
  }
}

function serializeReport(r) {
  return {
    id: String(r._id),
    targetId: r.targetId,
    targetType: r.targetType,
    authorId: r.reportedAuthorId ? String(r.reportedAuthorId) : 'unknown',
    reason: r.reason,
    details: r.details,
    status: r.status,
    createdAt: r.createdAt,
  };
}

module.exports = function moderationRoutes() {
  const router = express.Router();

  router.get('/blocks', async (req, res) => {
    const blocks = await Block.find({ blockerId: req.user._id }).sort({ createdAt: -1 }).lean();
    res.json({
      blockedUsers: blocks.map((b) => ({ id: String(b.blockedUserId), name: b.blockedUserName, blockedAt: b.createdAt })),
    });
  });

  router.post('/blocks', async (req, res) => {
    const targetId = v.objectId(req.body?.userId, 'user');
    if (targetId === String(req.user._id)) throw badRequest('You cannot block yourself.');
    const target = await User.findById(targetId).select('fullName email').lean();
    if (!target) throw notFound('User not found.');
    await Block.updateOne(
      { blockerId: req.user._id, blockedUserId: targetId },
      { $setOnInsert: { blockerId: req.user._id, blockedUserId: targetId, blockedUserName: displayName(target) } },
      { upsert: true },
    );
    res.status(201).json({ blocked: true });
  });

  router.delete('/blocks/:userId', async (req, res) => {
    await Block.deleteOne({ blockerId: req.user._id, blockedUserId: v.objectId(req.params.userId, 'user') });
    res.json({ blocked: false });
  });

  router.get('/reports', async (req, res) => {
    const reports = await Report.find({ reporterId: req.user._id }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ reports: reports.map(serializeReport) });
  });

  router.post('/reports', async (req, res) => {
    const targetType = v.oneOf(req.body?.targetType, TARGET_TYPES, { field: 'Target type', fallback: 'POST' });
    const targetId = v.text(req.body?.targetId, { field: 'Target', required: true, max: 64 });
    const reason = v.text(req.body?.reason, { field: 'Reason', required: true, min: 3, max: 200 });
    const details = v.text(req.body?.details, { field: 'Details', max: 1000 });
    const reportedAuthorId = await findAuthorOf(targetType, targetId);
    const report = await Report.create({ reporterId: req.user._id, targetType, targetId, reportedAuthorId, reason, details });
    res.status(201).json({ report: serializeReport(report) });
  });

  return router;
};
