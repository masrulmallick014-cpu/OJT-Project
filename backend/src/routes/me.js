// my account: profile, consent, company, ID card, check-ins, delete account
const express = require('express');
const {
  User,
  Company,
  ConsentAuditLog,
  IdCardImage,
  DailyHealthMetric,
  FeedPost,
  Connection,
  DirectMessage,
  ForumPost,
  ChatMessage,
  WellnessActivity,
  Block,
  Report,
  Avatar,
} = require('../models');
const bcrypt = require('bcryptjs');
const { toProfile } = require('../utils/serialize');
const { signToken } = require('../middleware/auth');
const v = require('../utils/validate');
const { badRequest, conflict, notFound, unauthorized } = require('../utils/httpError');

const MAX_ID_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
const MAX_AVATAR_BYTES = 512 * 1024; // the app sends ~30 KB (320x320 JPEG)

async function profileResponse(user) {
  const company = user.companyId ? await Company.findById(user.companyId) : null;
  return { profile: toProfile(user, company) };
}

module.exports = function meRoutes(config) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    res.json(await profileResponse(req.user));
  });

  // change password. needs the current password.
  // tokenVersion goes up so other devices are logged out, this device gets a new token.
  router.post('/password', async (req, res) => {
    const currentPassword = v.text(req.body?.currentPassword, { field: 'Current password', required: true, max: 200 });
    const newPassword = v.text(req.body?.newPassword, { field: 'New password', required: true, max: 200 });
    if (newPassword.length < 8) throw badRequest('The new password must have at least 8 characters.');
    if (newPassword === currentPassword) throw badRequest('The new password must be different from the current one.');

    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
      throw unauthorized('Your current password is not correct.', 'BAD_CREDENTIALS');
    }
    user.passwordHash = await bcrypt.hash(newPassword, 12);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();
    res.json({ changed: true, token: signToken(user._id, config, user.tokenVersion) });
  });

  // log out everywhere: all old tokens stop working
  router.post('/logout-all', async (req, res) => {
    req.user.tokenVersion = (req.user.tokenVersion || 0) + 1;
    await req.user.save();
    res.json({ loggedOutEverywhere: true });
  });

  // update my profile. only these fields can change
  // (role, verificationStatus, companyId and consent are not allowed here)
  router.patch('/', async (req, res) => {
    const body = req.body || {};
    const user = req.user;

    if (body.email !== undefined) {
      const nextEmail = v.email(body.email);
      if (nextEmail !== user.email) {
        if (await User.exists({ email: nextEmail })) throw conflict('That email is already used by another account.');
        user.email = nextEmail;
      }
    }
    if (body.fullName !== undefined) user.fullName = v.text(body.fullName, { field: 'Full name', max: 120 });
    if (body.department !== undefined) user.department = v.text(body.department, { field: 'Department', max: 80 });
    if (body.jobTitle !== undefined) user.jobTitle = v.text(body.jobTitle, { field: 'Job title', max: 80 });
    if (body.heightCm !== undefined) user.heightCm = v.number(body.heightCm, { field: 'Height', min: 0, max: 260 });
    if (body.weightKg !== undefined) user.weightKg = v.number(body.weightKg, { field: 'Weight', min: 0, max: 400 });
    if (body.age !== undefined) user.age = v.number(body.age, { field: 'Age', min: 0, max: 120 });
    if (body.gender !== undefined) user.gender = v.oneOf(body.gender, ['male', 'female', 'other'], { field: 'Gender' });
    if (body.dateOfBirth !== undefined) user.dateOfBirth = v.text(body.dateOfBirth, { field: 'Date of birth', max: 20 });
    for (const key of ['bmi', 'bmrKcal', 'strideLengthMeters', 'strideLengthCm']) {
      if (body[key] !== undefined) user[key] = v.number(body[key], { field: key, min: 0, max: 10000 });
    }
    for (const key of ['onboardingCompleted', 'healthPermissionsCompleted', 'hideFromLeaderboard']) {
      if (body[key] !== undefined) user[key] = v.bool(body[key], { field: key });
    }
    if (body.companyOnboardingCompleted !== undefined) {
      const done = v.bool(body.companyOnboardingCompleted, { field: 'companyOnboardingCompleted' });
      if (done && !user.companyId) throw badRequest('Join a company workspace first.', 'NO_COMPANY');
      user.companyOnboardingCompleted = done;
    }
    if (body.goals && typeof body.goals === 'object') {
      const g = body.goals;
      if (g.dailyStepsGoal !== undefined) user.goals.dailyStepsGoal = v.number(g.dailyStepsGoal, { field: 'Step goal', min: 1000, max: 50000 });
      if (g.dailyCaloriesGoal !== undefined) user.goals.dailyCaloriesGoal = v.number(g.dailyCaloriesGoal, { field: 'Calorie goal', min: 50, max: 5000 });
      if (g.hydrationGoalMl !== undefined) user.goals.hydrationGoalMl = v.number(g.hydrationGoalMl, { field: 'Water goal', min: 500, max: 10000 });
      if (g.sleepHoursGoal !== undefined) user.goals.sleepHoursGoal = v.number(g.sleepHoursGoal, { field: 'Sleep goal', min: 3, max: 14 });
    }

    await user.save();
    res.json(await profileResponse(user));
  });

  // turn HR sharing on/off. every change goes into the audit log.
  router.put('/consent', async (req, res) => {
    const body = req.body || {};
    const user = req.user;
    const granular = body.granularConsent || {};
    const next = {
      hrHealthConsent: v.bool(body.hrHealthConsent, { field: 'hrHealthConsent' }),
      shareSteps: v.bool(granular.shareSteps, { field: 'shareSteps' }),
      shareHeartRateAndStress: v.bool(granular.shareHeartRateAndStress, { field: 'shareHeartRateAndStress' }),
      shareSleepAndRecovery: v.bool(granular.shareSleepAndRecovery, { field: 'shareSleepAndRecovery' }),
    };
    // categories only count when the main switch is on
    if (!next.hrHealthConsent) {
      next.shareSteps = false;
      next.shareHeartRateAndStress = false;
      next.shareSleepAndRecovery = false;
    }
    user.consent = next;
    await user.save();

    const enabled = [
      next.shareSteps && 'Steps',
      next.shareHeartRateAndStress && 'Heart Rate & Stress',
      next.shareSleepAndRecovery && 'Sleep & Readiness',
    ].filter(Boolean);
    const log = await ConsentAuditLog.create({
      userId: user._id,
      action: next.hrHealthConsent ? 'GRANTED_HR_CONSENT' : 'REVOKED_HR_CONSENT',
      details: next.hrHealthConsent
        ? `Opted in to share with HR (${enabled.join(', ') || 'No sub-metrics selected'})`
        : 'Opted out of HR health sharing (default private state)',
    });

    res.json({
      ...(await profileResponse(user)),
      auditEntry: { id: String(log._id), action: log.action, details: log.details, createdAt: log.createdAt },
    });
  });

  router.post('/ugc-rules', async (req, res) => {
    if (!req.user.ugcRulesAcceptedAt) {
      req.user.ugcRulesAcceptedAt = new Date();
      await req.user.save();
    }
    res.json(await profileResponse(req.user));
  });

  // one check-in per day. missing a day doesn't reset the count.
  router.post('/check-in', async (req, res) => {
    const dateKey = v.dateKey(req.body?.dateKey);
    const user = req.user;
    const alreadyCheckedIn = user.streak.lastCheckInDateKey === dateKey;
    if (!alreadyCheckedIn) {
      user.streak.current += 1;
      user.streak.longest = Math.max(user.streak.longest, user.streak.current);
      user.streak.lastCheckInDateKey = dateKey;
      await user.save();
    }
    res.json({ ...(await profileResponse(user)), alreadyCheckedIn });
  });

  // join a company. changing company resets ID verification.
  router.post('/company', async (req, res) => {
    const companyId = v.objectId(req.body?.companyId, 'company');
    const company = await Company.findById(companyId);
    if (!company) throw notFound('Company not found.');

    const user = req.user;
    if (String(user.companyId) !== String(company._id)) {
      user.companyId = company._id;
      user.verificationStatus = 'PENDING_ID_UPLOAD';
      user.idCard = {};
      user.companyOnboardingCompleted = false;
      await IdCardImage.deleteOne({ userId: user._id });
      await user.save();
    }
    res.json(await profileResponse(user));
  });

  // upload ID card photo. stays UNDER_REVIEW until HR decides.
  router.post('/id-card', async (req, res) => {
    const user = req.user;
    if (!user.companyId) throw badRequest('Select a company before uploading your ID card.', 'NO_COMPANY');

    const body = req.body || {};
    const mimeType = v.text(body.mimeType, { field: 'Image type', required: true, max: 40 });
    if (!/^image\/(jpeg|jpg|png|webp|heic|heif)$/i.test(mimeType)) {
      throw badRequest('ID card must be a JPEG, PNG, WebP or HEIC image.');
    }
    const width = v.number(body.width, { field: 'Image width', required: true, min: 80, max: 20000 });
    const height = v.number(body.height, { field: 'Image height', required: true, min: 80, max: 20000 });
    const base64 = v.text(body.imageBase64, { field: 'Image data', required: true, max: 6 * 1024 * 1024 })
      .replace(/^data:image\/[a-z]+;base64,/i, '');
    const data = Buffer.from(base64, 'base64');
    if (data.length === 0) throw badRequest('The selected image is empty.');
    if (data.length > MAX_ID_IMAGE_BYTES) throw badRequest('ID card image must be smaller than 4 MB.');

    await IdCardImage.findOneAndUpdate(
      { userId: user._id },
      { userId: user._id, mimeType, data },
      { upsert: true },
    );
    user.idCard = {
      fileName: v.text(body.fileName, { field: 'File name', max: 200, fallback: 'id_card.jpg' }),
      mimeType,
      width,
      height,
      fileSize: data.length,
      note: v.text(body.note, { field: 'Note', max: 300 }),
      submittedAt: new Date(),
      reviewedAt: null,
      reviewNote: 'ID photo submitted. Waiting for a verified HR Admin to review it.',
    };
    user.verificationStatus = 'UNDER_REVIEW';
    user.companyOnboardingCompleted = true;
    await user.save();
    res.json(await profileResponse(user));
  });

  // set or change my profile photo
  router.put('/avatar', async (req, res) => {
    const body = req.body || {};
    const mimeType = v.text(body.mimeType, { field: 'Image type', required: true, max: 40 }).toLowerCase();
    if (!/^image\/(jpeg|jpg|png|webp)$/.test(mimeType)) throw badRequest('Profile photo must be a JPEG, PNG or WebP image.');
    const base64 = v.text(body.imageBase64, { field: 'Image data', required: true, max: 800 * 1024 })
      .replace(/^data:image\/[a-z]+;base64,/i, '');
    const data = Buffer.from(base64, 'base64');
    if (data.length < 100) throw badRequest('The selected image is empty or broken.');
    if (data.length > MAX_AVATAR_BYTES) throw badRequest('Profile photo must be smaller than 512 KB.');

    await Avatar.findOneAndUpdate({ userId: req.user._id }, { userId: req.user._id, mimeType, data }, { upsert: true });
    req.user.hasAvatar = true;
    req.user.avatarVersion = (req.user.avatarVersion || 0) + 1;
    await req.user.save();
    res.json(await profileResponse(req.user));
  });

  router.delete('/avatar', async (req, res) => {
    await Avatar.deleteOne({ userId: req.user._id });
    req.user.hasAvatar = false;
    // keep counting up, so an old link can never show a future photo
    req.user.avatarVersion = (req.user.avatarVersion || 0) + 1;
    await req.user.save();
    res.json(await profileResponse(req.user));
  });

  // delete my account and everything I created (Play Store needs this)
  router.delete('/', async (req, res) => {
    const uid = req.user._id;
    const myConnections = await Connection.find({ $or: [{ senderId: uid }, { receiverId: uid }] }).select('_id').lean();
    const connectionIds = myConnections.map((c) => c._id);

    await Promise.all([
      DailyHealthMetric.deleteMany({ userId: uid }),
      ConsentAuditLog.deleteMany({ userId: uid }),
      IdCardImage.deleteMany({ userId: uid }),
      Avatar.deleteMany({ userId: uid }),
      FeedPost.deleteMany({ authorId: uid }),
      FeedPost.updateMany({}, { $pull: { likedBy: uid, comments: { authorId: uid }, 'pollOptions.$[].voterIds': uid } }),
      DirectMessage.deleteMany({ connectionId: { $in: connectionIds } }),
      Connection.deleteMany({ _id: { $in: connectionIds } }),
      ForumPost.deleteMany({ authorId: uid }),
      ForumPost.updateMany({}, { $pull: { upvotedBy: uid, replies: { authorId: uid } } }),
      ChatMessage.deleteMany({ senderId: uid }),
      WellnessActivity.deleteMany({ proposedById: uid }),
      WellnessActivity.updateMany({}, { $pull: { voterIds: uid, joinedIds: uid } }),
      Block.deleteMany({ $or: [{ blockerId: uid }, { blockedUserId: uid }] }),
      Report.deleteMany({ $or: [{ reporterId: uid }, { reportedAuthorId: uid }] }),
      Company.updateMany({ createdBy: uid }, { $set: { createdBy: null } }),
    ]);
    // clear my replies that were marked as accepted answers in other people's posts
    await ForumPost.updateMany(
      { acceptedReplyId: { $ne: null } },
      [{ $set: { acceptedReplyId: { $cond: [{ $in: ['$acceptedReplyId', '$replies._id'] }, '$acceptedReplyId', null] } } }],
      { updatePipeline: true },
    );
    await User.deleteOne({ _id: uid });

    res.json({ deleted: true, uid: String(uid), deletedAt: new Date().toISOString() });
  });

  return router;
};
