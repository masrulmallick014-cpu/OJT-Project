// people list, friend requests and direct messages.
// you can only message accepted friends, and never someone you blocked.
const express = require('express');
const { User, Company, Connection, DirectMessage } = require('../models');
const { toPublicCard } = require('../utils/serialize');
const { getModerationFilter, requireUgcRules, enforceCooldown } = require('../utils/moderation');
const v = require('../utils/validate');
const { notFound, forbidden, badRequest } = require('../utils/httpError');

async function cardsFor(userIds) {
  const users = await User.find({ _id: { $in: userIds } }).lean();
  const companies = await Company.find({ _id: { $in: users.map((u) => u.companyId).filter(Boolean) } })
    .select('name')
    .lean();
  const companyName = new Map(companies.map((c) => [String(c._id), c.name]));
  return new Map(users.map((u) => [String(u._id), toPublicCard(u, companyName.get(String(u.companyId)))]));
}

function serializeConnection(c, cards) {
  return {
    id: String(c._id),
    sender_id: String(c.senderId),
    receiver_id: String(c.receiverId),
    sender: cards.get(String(c.senderId)) || toPublicCard(null),
    receiver: cards.get(String(c.receiverId)) || toPublicCard(null),
    status: c.status,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  };
}

function serializeMessage(m) {
  return {
    id: String(m._id),
    friendship_id: String(m.connectionId),
    sender_id: String(m.senderId),
    receiver_id: String(m.receiverId),
    content: m.content,
    reaction: m.reaction,
    is_read: true,
    is_demo: false,
    delivery_status: 'sent',
    created_at: m.createdAt,
  };
}

// get a connection I am part of and check that we can message
async function loadChattableConnection(req, id) {
  const connection = await Connection.findById(v.objectId(id, 'connection')).lean();
  const me = String(req.user._id);
  if (!connection || (String(connection.senderId) !== me && String(connection.receiverId) !== me)) {
    throw notFound('Connection not found.');
  }
  if (connection.status !== 'ACCEPTED') {
    throw forbidden(`Connection status is '${connection.status}'. Both people must accept before messaging.`);
  }
  const partnerId = String(connection.senderId) === me ? connection.receiverId : connection.senderId;
  const filter = await getModerationFilter(req.user._id);
  if (filter.blockedIds.has(String(partnerId))) {
    throw forbidden('You have blocked this user. Unblock them in Profile & Settings to message.');
  }
  return { connection, partnerId, filter };
}

module.exports = function connectionRoutes() {
  const router = express.Router();

  // people I can add (finished profile, not me, not blocked)
  router.get('/people', async (req, res) => {
    const filter = await getModerationFilter(req.user._id);
    const users = await User.find({
      _id: { $ne: req.user._id, $nin: [...filter.blockedIds] },
      fullName: { $ne: '' },
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .select('_id')
      .lean();
    const cards = await cardsFor(users.map((u) => u._id));
    res.json({ profiles: users.map((u) => cards.get(String(u._id))).filter(Boolean) });
  });

  router.get('/', async (req, res) => {
    const me = req.user._id;
    const connections = await Connection.find({ $or: [{ senderId: me }, { receiverId: me }] })
      .sort({ updatedAt: -1 })
      .lean();
    const cards = await cardsFor(connections.flatMap((c) => [c.senderId, c.receiverId]));
    res.json({ connections: connections.map((c) => serializeConnection(c, cards)) });
  });

  router.post('/', async (req, res) => {
    const targetId = v.objectId(req.body?.userId, 'user');
    const me = String(req.user._id);
    if (targetId === me) throw badRequest('You cannot connect with yourself.');
    const target = await User.findById(targetId).select('_id').lean();
    if (!target) throw notFound('User not found.');
    const filter = await getModerationFilter(req.user._id);
    if (filter.blockedIds.has(targetId)) throw forbidden('Unblock this user before connecting.');

    const pairKey = Connection.pairKeyFor(me, targetId);
    let connection = await Connection.findOne({ pairKey });
    if (!connection) {
      connection = await Connection.create({ senderId: me, receiverId: targetId, pairKey });
    } else if (connection.status === 'DECLINED') {
      // a declined request can be sent again
      connection.senderId = me;
      connection.receiverId = targetId;
      connection.status = 'PENDING';
      await connection.save();
    }
    const cards = await cardsFor([connection.senderId, connection.receiverId]);
    res.status(201).json({ connection: serializeConnection(connection.toObject(), cards) });
  });

  // only the person who got the request can accept or decline
  router.patch('/:id', async (req, res) => {
    const status = v.oneOf(req.body?.status, ['ACCEPTED', 'DECLINED'], { field: 'status' });
    const connection = await Connection.findById(v.objectId(req.params.id, 'connection'));
    if (!connection || String(connection.receiverId) !== String(req.user._id)) {
      throw notFound('Connection request not found.');
    }
    connection.status = status;
    await connection.save();
    const cards = await cardsFor([connection.senderId, connection.receiverId]);
    res.json({ connection: serializeConnection(connection.toObject(), cards) });
  });

  router.get('/:id/messages', async (req, res) => {
    const { connection, filter } = await loadChattableConnection(req, req.params.id);
    const messages = await DirectMessage.find({ connectionId: connection._id }).sort({ createdAt: 1 }).limit(200).lean();
    res.json({ messages: messages.filter((m) => !filter.hiddenIds.has(String(m._id))).map(serializeMessage) });
  });

  router.post('/:id/messages', async (req, res) => {
    requireUgcRules(req.user);
    const { connection, partnerId } = await loadChattableConnection(req, req.params.id);
    const content = v.text(req.body?.content, { field: 'Message', required: true, max: 2000 });
    enforceCooldown(req.user._id, 'dm', 1000);
    const message = await DirectMessage.create({
      connectionId: connection._id,
      senderId: req.user._id,
      receiverId: partnerId,
      content,
    });
    res.status(201).json({ message: serializeMessage(message) });
  });

  // emoji reaction (same emoji again removes it)
  router.patch('/:id/messages/:messageId', async (req, res) => {
    const { connection } = await loadChattableConnection(req, req.params.id);
    const emoji = v.text(req.body?.reaction, { field: 'Reaction', required: true, max: 8 });
    const message = await DirectMessage.findOne({
      _id: v.objectId(req.params.messageId, 'message'),
      connectionId: connection._id,
    });
    if (!message) throw notFound('Message not found.');
    message.reaction = message.reaction === emoji ? null : emoji;
    await message.save();
    res.json({ message: serializeMessage(message) });
  });

  return router;
};
