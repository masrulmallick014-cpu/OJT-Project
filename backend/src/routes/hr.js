// HR admin routes. every route needs:
// 1. role HR_ADMIN and verified (requireHrAdmin, reads the role from the database)
// 2. the employee is in the same company
// health data also needs the employee's consent, and only the shared categories are returned.
const express = require('express');
const { User, Company, DailyHealthMetric, IdCardImage } = require('../models');
const { requireHrAdmin, requireCompany } = require('../middleware/auth');
const { displayName } = require('../utils/serialize');
const { avatarUrlFor } = require('../utils/avatarUrl');
const v = require('../utils/validate');
const { forbidden, notFound } = require('../utils/httpError');

async function findCoworker(req, id) {
  const target = await User.findById(v.objectId(id, 'employee id'));
  if (!target || String(target.companyId) !== String(req.user.companyId)) {
    throw notFound('Employee record not found in your company.');
  }
  return target;
}

module.exports = function hrRoutes() {
  const router = express.Router();
  router.use(requireCompany, requireHrAdmin);

  router.get('/employees/:id/health', async (req, res) => {
    const target = await findCoworker(req, req.params.id);
    const name = displayName(target);
    if (!target.consent?.hrHealthConsent) {
      throw forbidden(`Access blocked: ${name} has not opted in to share health data with HR.`, 'NO_CONSENT');
    }
    const dateKey = v.dateKey(req.query.date);
    const [company, today] = await Promise.all([
      Company.findById(target.companyId).lean(),
      DailyHealthMetric.findOne({ userId: target._id, dateKey }).lean(),
    ]);

    const c = target.consent;
    const metrics = {};
    if (c.shareSteps) {
      metrics.steps = today?.steps || 0;
      metrics.stepsGoal = target.goals?.dailyStepsGoal || 10000;
      metrics.activeKcal = today?.activeCaloriesKcal || 0;
    }
    if (c.shareHeartRateAndStress) {
      metrics.bpm = today?.currentBpm || 0;
      metrics.restingBpm = today?.restingBpm || 0;
    }
    if (c.shareSleepAndRecovery && today?.sleepMinutes) {
      metrics.sleepHours = `${Math.floor(today.sleepMinutes / 60)}h ${today.sleepMinutes % 60}m`;
    }

    res.json({
      employee: {
        id: String(target._id),
        employeeCode: `EMP-${String(target._id).slice(-5).toUpperCase()}`,
        name,
        photoUrl: avatarUrlFor(target),
        role: target.jobTitle || 'Employee',
        userRole: target.role,
        officeBranch: company?.name || '',
        department: target.department,
        isDemo: false,
        hrHealthConsent: true,
        granularConsent: {
          shareSteps: Boolean(c.shareSteps),
          shareHeartRateAndStress: Boolean(c.shareHeartRateAndStress),
          shareSleepAndRecovery: Boolean(c.shareSleepAndRecovery),
        },
        lastSyncedAt: today?.updatedAt || 'No reading yet',
        metrics,
      },
    });
  });

  // ID cards waiting for review in my company
  router.get('/id-cards', async (req, res) => {
    const pending = await User.find({ companyId: req.user.companyId, verificationStatus: 'UNDER_REVIEW' })
      .sort({ 'idCard.submittedAt': 1 })
      .lean();
    res.json({
      submissions: pending.map((u) => ({
        userId: String(u._id),
        name: displayName(u),
        photoUrl: avatarUrlFor(u),
        email: u.email,
        department: u.department,
        fileName: u.idCard?.fileName,
        submittedAt: u.idCard?.submittedAt,
        note: u.idCard?.note || '',
      })),
    });
  });

  // the ID photo as image bytes, or ?format=base64 for { mimeType, base64 }
  // (the web app can't send the login header with a normal <img>)
  router.get('/id-cards/:userId/image', async (req, res) => {
    const target = await findCoworker(req, req.params.userId);
    const image = await IdCardImage.findOne({ userId: target._id }).lean();
    if (!image) throw notFound('No ID image uploaded.');
    const bytes = Buffer.from(image.data.buffer || image.data);
    res.set('Cache-Control', 'no-store');
    if (req.query.format === 'base64') {
      return res.json({ mimeType: image.mimeType, base64: bytes.toString('base64') });
    }
    res.set('Content-Type', image.mimeType);
    return res.send(bytes);
  });

  // approve or reject an ID card
  router.patch('/id-cards/:userId', async (req, res) => {
    const target = await findCoworker(req, req.params.userId);
    const status = v.oneOf(req.body?.status, ['VERIFIED', 'REJECTED'], { field: 'status' });
    target.verificationStatus = status;
    target.idCard.reviewedAt = new Date();
    target.idCard.reviewNote =
      v.text(req.body?.note, { field: 'Note', max: 300 }) ||
      (status === 'VERIFIED' ? 'ID verified by HR.' : 'ID rejected by HR. Please upload a clearer photo.');
    if (status === 'REJECTED') target.companyOnboardingCompleted = false;
    await target.save();
    res.json({ userId: String(target._id), verificationStatus: target.verificationStatus });
  });

  return router;
};
