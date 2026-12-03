// company chat rooms. you only see rooms of your own company.
const express = require('express');
const { ChatMessage, User, Company } = require('../models');
const { requireCompany } = require('../middleware/auth');
const { displayName, initialsOf } = require('../utils/serialize');
const { avatarUrlFor } = require('../utils/avatarUrl');
const { getModerationFilter, requireUgcRules, enforceCooldown } = require('../utils/moderation');
const { badRequest } = require('../utils/httpError');
const v = require('../utils/validate');

function roomIdFrom(value) {
  const roomId = v.text(value, { field: 'Room', required: true, max: 60 });
  if (!/^room-[a-z0-9-]{1,50}$/.test(roomId)) throw badRequest('Invalid chat room.');
  return roomId;
}

async function serializeMessages(messages, companyId) {
  const users = await User.find({ _id: { $in: messages.map((m) => m.senderId) } }).select('fullName email hasAvatar avatarVersion').lean();
  const company = await Company.findById(companyId).select('name').lean();
  const names = new Map(users.map((u) => [String(u._id), displayName(u)]));
  const photos = new Map(users.map((u) => [String(u._id), avatarUrlFor(u)]));
  return messages.map((m) => {
    const name = names.get(String(m.senderId)) || 'Former member';
    return {
      id: String(m._id),
      roomId: m.roomId,
      senderId: String(m.senderId),
      senderName: name,
      senderInitials: initialsOf(name),
      senderPhotoUrl: photos.get(String(m.senderId)) || null,
      senderOffice: company?.name || '',
      text: m.text,
      createdAt: m.createdAt,
      readByCount: 1,
    };
  });
}

module.exports = function chatRoutes() {
  const router = express.Router();
  router.use(requireCompany);

  router.get('/:roomId/messages', async (req, res) => {
    const roomId = roomIdFrom(req.params.roomId);
    const filter = await getModerationFilter(req.user._id);
    const latest = await ChatMessage.find({
      companyId: req.user.companyId,
      roomId,
      senderId: { $nin: [...filter.blockedIds] },
    })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    const visible = latest.reverse().filter((m) => !filter.hiddenIds.has(String(m._id)));
    res.json({ messages: await serializeMessages(visible, req.user.companyId) });
  });

  router.post('/:roomId/messages', async (req, res) => {
    requireUgcRules(req.user);
    const roomId = roomIdFrom(req.params.roomId);
    const text = v.text(req.body?.text, { field: 'Message', required: true, max: 2000 });
    enforceCooldown(req.user._id, 'chat', 1000);
    const message = await ChatMessage.create({ companyId: req.user.companyId, roomId, senderId: req.user._id, text });
    const [serialized] = await serializeMessages([message.toObject()], req.user.companyId);
    res.status(201).json({ message: serialized });
  });

  return router;
};
