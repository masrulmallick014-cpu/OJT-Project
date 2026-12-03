// companies + things shared inside one company: leaderboard, members, averages, challenge
const express = require('express');
const { Company, User, DailyHealthMetric, Competition } = require('../models');
const { requireCompany, requireHrAdmin } = require('../middleware/auth');
const { displayName, lastNDateKeys } = require('../utils/serialize');
const { avatarUrlFor } = require('../utils/avatarUrl');
const v = require('../utils/validate');
const { badRequest } = require('../utils/httpError');

const MIN_AGGREGATE_GROUP_SIZE = 5; // no averages for less than 5 people

function toCompany(c, memberCount = 0) {
  return {
    id: String(c._id),
    name: c.name,
    domain: c.corporateDomain,
    corporateDomain: c.corporateDomain,
    industry: c.industry,
    createdAt: c.createdAt,
    verifiedMemberCount: memberCount,
  };
}

function toCompetition(comp) {
  const remainingSeconds = comp.isEnded
    ? 0
    : Math.max(0, Math.round((new Date(comp.endTime).getTime() - Date.now()) / 1000));
  return {
    id: String(comp._id),
    title: comp.title,
    subtitle: comp.subtitle,
    officeScope: 'MY_OFFICE',
    prizeBadge: comp.prizeBadge,
    startTimeIso: comp.startTime.toISOString(),
    endTimeIso: comp.endTime.toISOString(),
    remainingSeconds,
    isEnded: comp.isEnded || remainingSeconds === 0,
    winnerEmployeeId: comp.winnerUserId ? String(comp.winnerUserId) : null,
    winnerEmployeeName: comp.winnerName,
    winnerSteps: comp.winnerSteps,
  };
}

// today's and this week's steps for everyone on the leaderboard
async function buildLeaderboard(companyId, requesterId, dateKey) {
  const [company, members] = await Promise.all([
    Company.findById(companyId).lean(),
    User.find({ companyId }).lean(),
  ]);
  const visible = members.filter(
    (m) => !m.hideFromLeaderboard || String(m._id) === String(requesterId),
  );
  const weekKeys = lastNDateKeys(dateKey, 7);
  const metrics = await DailyHealthMetric.find({
    userId: { $in: visible.map((m) => m._id) },
    dateKey: { $in: weekKeys },
  }).lean();

  const byUser = new Map();
  for (const m of metrics) {
    const key = String(m.userId);
    if (!byUser.has(key)) byUser.set(key, []);
    byUser.get(key).push(m);
  }

  return visible
    .map((member) => {
      const rows = byUser.get(String(member._id)) || [];
      const today = rows.find((r) => r.dateKey === dateKey);
      const weeklySteps = rows.reduce((sum, r) => sum + (r.steps || 0), 0);
      return {
        uid: String(member._id),
        companyId: String(companyId),
        companyName: company?.name || '',
        fullName: displayName(member),
        photoUrl: avatarUrlFor(member),
        department: member.department,
        jobTitle: member.jobTitle || 'Employee',
        verificationStatus: member.verificationStatus,
        todaySteps: today?.steps || 0,
        dailySteps: today?.steps || 0,
        weeklySteps,
        activeCalories: today?.activeCaloriesKcal || 0,
        activeCaloriesKcal: today?.activeCaloriesKcal || 0,
        distanceKm: today?.distanceKm || 0,
        lastSyncedAt: today?.updatedAt || null,
      };
    })
    .sort((a, b) => b.todaySteps - a.todaySteps);
}

async function currentCompetition(companyId, userId) {
  let comp = await Competition.findOne({ companyId }).sort({ createdAt: -1 });
  if (!comp) {
    const now = new Date();
    comp = await Competition.create({
      companyId,
      startTime: now,
      endTime: new Date(now.getTime() + 7 * 86400000),
      createdBy: userId,
    });
  }
  return comp;
}

module.exports = function companyRoutes() {
  const router = express.Router();

  router.get('/', async (_req, res) => {
    const [companies, counts] = await Promise.all([
      Company.find().sort({ name: 1 }).limit(500).lean(),
      User.aggregate([
        { $match: { companyId: { $ne: null }, verificationStatus: 'VERIFIED' } },
        { $group: { _id: '$companyId', count: { $sum: 1 } } },
      ]),
    ]);
    const countById = new Map(counts.map((c) => [String(c._id), c.count]));
    res.json({ companies: companies.map((c) => toCompany(c, countById.get(String(c._id)) || 0)) });
  });

  router.post('/', async (req, res) => {
    const name = v.text(req.body?.name, { field: 'Company name', required: true, max: 120 });
    const corporateDomain = v
      .text(req.body?.corporateDomain, { field: 'Company email domain', required: true, max: 120 })
      .toLowerCase()
      .replace(/^@/, '');
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(corporateDomain)) {
      throw badRequest('Valid company email domain (e.g., acme.com) is required.');
    }
    const industry = v.text(req.body?.industry, { field: 'Industry', max: 80 }) || 'Technology & Enterprise';

    const existing = await Company.findOne({ $or: [{ corporateDomain }, { name }] })
      .collation({ locale: 'en', strength: 2 }) // case-insensitive name match
      .lean();
    if (existing) return res.json({ company: toCompany(existing) });

    const created = await Company.create({ name, corporateDomain, industry, createdBy: req.user._id });
    res.status(201).json({ company: toCompany(created) });
  });

  router.get('/mine/leaderboard', requireCompany, async (req, res) => {
    const dateKey = v.dateKey(req.query.date);
    res.json({ members: await buildLeaderboard(req.user.companyId, req.user._id, dateKey) });
  });

  // coworker list: names + if they share with HR. no health numbers.
  router.get('/mine/members', requireCompany, async (req, res) => {
    const [company, members] = await Promise.all([
      Company.findById(req.user.companyId).lean(),
      User.find({ companyId: req.user.companyId }).sort({ fullName: 1 }).limit(500).lean(),
    ]);
    res.json({
      members: members.map((m) => ({
        id: String(m._id),
        employeeCode: `EMP-${String(m._id).slice(-5).toUpperCase()}`,
        name: displayName(m),
        photoUrl: avatarUrlFor(m),
        role: m.jobTitle || 'Employee',
        userRole: m.role,
        officeBranch: company?.name || '',
        department: m.department,
        isDemo: false,
        hrHealthConsent: Boolean(m.consent?.hrHealthConsent),
        granularConsent: {
          shareSteps: Boolean(m.consent?.shareSteps),
          shareHeartRateAndStress: Boolean(m.consent?.shareHeartRateAndStress),
          shareSleepAndRecovery: Boolean(m.consent?.shareSleepAndRecovery),
        },
      })),
    });
  });

  // company averages, only if 5+ people share (so nobody can be singled out)
  router.get('/mine/aggregate', requireCompany, async (req, res) => {
    const dateKey = v.dateKey(req.query.date);
    const [totalMembers, optedIn] = await Promise.all([
      User.countDocuments({ companyId: req.user.companyId }),
      User.find({ companyId: req.user.companyId, 'consent.hrHealthConsent': true }).select('_id').lean(),
    ]);
    const optedInCount = optedIn.length;
    const meetsMinimumGroupSize = optedInCount >= MIN_AGGREGATE_GROUP_SIZE;
    let avgSteps = null;
    if (meetsMinimumGroupSize) {
      const rows = await DailyHealthMetric.find({
        userId: { $in: optedIn.map((u) => u._id) },
        dateKey,
      }).lean();
      // no row today = 0 steps
      avgSteps = Math.round(rows.reduce((sum, r) => sum + (r.steps || 0), 0) / optedInCount);
    }
    res.json({
      totalMembers,
      optedInCount,
      minGroupSizeRequired: MIN_AGGREGATE_GROUP_SIZE,
      meetsMinimumGroupSize,
      avgSteps,
    });
  });

  router.get('/mine/competition', requireCompany, async (req, res) => {
    const comp = await currentCompetition(req.user.companyId, req.user._id);
    res.json({ competition: toCompetition(comp) });
  });

  // start a new challenge (HR only)
  router.post('/mine/competition', requireCompany, requireHrAdmin, async (req, res) => {
    const title = v.text(req.body?.title, { field: 'Title', max: 120 }) || 'Team Walking Sprint';
    const prizeBadge = v.text(req.body?.prizeBadge, { field: 'Prize badge', max: 80 }) || 'Team Pacesetter Badge';
    const durationHours = v.number(req.body?.durationHours, { field: 'Duration (hours)', min: 1, max: 24 * 60, fallback: 168 });
    const now = new Date();
    const comp = await Competition.create({
      companyId: req.user.companyId,
      title,
      prizeBadge,
      startTime: now,
      endTime: new Date(now.getTime() + durationHours * 3600 * 1000),
      createdBy: req.user._id,
    });
    res.status(201).json({ competition: toCompetition(comp) });
  });

  // end the challenge and pick the winner from synced steps (HR only)
  router.post('/mine/competition/end', requireCompany, requireHrAdmin, async (req, res) => {
    const dateKey = v.dateKey(req.body?.dateKey);
    const comp = await currentCompetition(req.user.companyId, req.user._id);
    const board = await buildLeaderboard(req.user.companyId, req.user._id, dateKey);
    const top = board[0];
    comp.isEnded = true;
    comp.endTime = new Date();
    comp.winnerUserId = top ? top.uid : null;
    comp.winnerName = top ? top.fullName : null;
    comp.winnerSteps = top ? top.todaySteps : null;
    await comp.save();
    res.json({ competition: toCompetition(comp) });
  });

  return router;
};
