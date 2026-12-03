// team activities: suggest, vote, join. only inside your company.
const express = require('express');
const { WellnessActivity, User, Company } = require('../models');
const { requireCompany } = require('../middleware/auth');
const { displayName } = require('../utils/serialize');
const { avatarUrlFor } = require('../utils/avatarUrl');
const { enforceCooldown } = require('../utils/moderation');
const v = require('../utils/validate');
const { notFound } = require('../utils/httpError');

async function serialize(activities, companyId) {
  const users = await User.find({ _id: { $in: activities.map((a) => a.proposedById) } }).select('fullName email hasAvatar avatarVersion').lean();
  const company = await Company.findById(companyId).select('name').lean();
  const names = new Map(users.map((u) => [String(u._id), displayName(u)]));
  const photos = new Map(users.map((u) => [String(u._id), avatarUrlFor(u)]));
  return activities.map((a) => ({
    id: String(a._id),
    title: a.title,
    description: a.description,
    suggestedTime: a.suggestedTime,
    location: a.location,
    category: a.category,
    officeBranch: company?.name || '',
    proposedById: String(a.proposedById),
    proposedByName: names.get(String(a.proposedById)) || 'Former member',
    proposedByPhotoUrl: photos.get(String(a.proposedById)) || null,
    votesCount: a.voterIds.length,
    voterUserIds: a.voterIds.map(String),
    joinedUserIds: a.joinedIds.map(String),
    createdAt: a.createdAt,
  }));
}

async function loadActivity(req) {
  const activity = await WellnessActivity.findById(v.objectId(req.params.id, 'activity'));
  if (!activity || String(activity.companyId) !== String(req.user.companyId)) throw notFound('Activity not found.');
  return activity;
}

async function respondOne(res, activity) {
  const [one] = await serialize([activity.toObject()], activity.companyId);
  res.json({ activity: one });
}

module.exports = function activityRoutes() {
  const router = express.Router();
  router.use(requireCompany);

  router.get('/', async (req, res) => {
    const activities = await WellnessActivity.find({ companyId: req.user.companyId }).sort({ createdAt: -1 }).limit(100).lean();
    res.json({ activities: await serialize(activities, req.user.companyId) });
  });

  router.post('/', async (req, res) => {
    enforceCooldown(req.user._id, 'activity', 2000);
    const activity = await WellnessActivity.create({
      companyId: req.user.companyId,
      proposedById: req.user._id,
      title: v.text(req.body?.title, { field: 'Title', required: true, max: 120 }),
      description: v.text(req.body?.description, { field: 'Description', max: 1000 }) || 'Proposed team wellness session.',
      suggestedTime: v.text(req.body?.suggestedTime, { field: 'Time', max: 60 }) || 'Fri · 4:00 PM',
      location: v.text(req.body?.location, { field: 'Location', max: 120 }) || 'Company Courtyard',
      category: v.text(req.body?.category, { field: 'Category', max: 60 }) || 'Group Activity',
      voterIds: [req.user._id],
      joinedIds: [req.user._id],
    });
    res.status(201);
    await respondOne(res, activity);
  });

  router.post('/:id/vote', async (req, res) => {
    const activity = await loadActivity(req);
    if (activity.voterIds.some((id) => String(id) === String(req.user._id))) activity.voterIds.pull(req.user._id);
    else activity.voterIds.addToSet(req.user._id);
    await activity.save();
    await respondOne(res, activity);
  });

  router.post('/:id/join', async (req, res) => {
    const activity = await loadActivity(req);
    if (activity.joinedIds.some((id) => String(id) === String(req.user._id))) activity.joinedIds.pull(req.user._id);
    else activity.joinedIds.addToSet(req.user._id);
    await activity.save();
    await respondOne(res, activity);
  });

  return router;
};
