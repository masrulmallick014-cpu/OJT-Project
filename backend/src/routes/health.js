// save and read my daily health numbers (one row per day).
// only the owner can use these. HR access is in routes/hr.js.
const express = require('express');
const { DailyHealthMetric } = require('../models');
const v = require('../utils/validate');
const { lastNDateKeys } = require('../utils/serialize');

const NUMERIC_FIELDS = {
  steps: { min: 0, max: 200000 },
  distanceKm: { min: 0, max: 500 },
  activeCaloriesKcal: { min: 0, max: 20000 },
  hydrationMl: { min: 0, max: 20000 },
  mindfulMinutes: { min: 0, max: 1440 },
  currentBpm: { min: 0, max: 260 },
  restingBpm: { min: 0, max: 260 },
  sleepMinutes: { min: 0, max: 1440 },
};

function toMetric(m) {
  return {
    dateKey: m.dateKey,
    steps: m.steps,
    distanceKm: m.distanceKm,
    activeCaloriesKcal: m.activeCaloriesKcal,
    hydrationMl: m.hydrationMl,
    mindfulMinutes: m.mindfulMinutes,
    currentBpm: m.currentBpm,
    restingBpm: m.restingBpm,
    sleepMinutes: m.sleepMinutes,
    syncSource: m.syncSource,
    updatedAt: m.updatedAt,
  };
}

module.exports = function healthRoutes() {
  const router = express.Router();

  // create or update a day's row. only the fields you send change.
  router.put('/daily', async (req, res) => {
    const body = req.body || {};
    const dateKey = v.dateKey(body.dateKey);
    const $set = { companyId: req.user.companyId || null };
    for (const [field, limits] of Object.entries(NUMERIC_FIELDS)) {
      if (body[field] !== undefined && body[field] !== null) {
        $set[field] = v.number(body[field], { field, ...limits });
      }
    }
    if (body.syncSource !== undefined) {
      $set.syncSource = v.text(body.syncSource, { field: 'syncSource', max: 40 });
    }

    const metric = await DailyHealthMetric.findOneAndUpdate(
      { userId: req.user._id, dateKey },
      { $set, $setOnInsert: { userId: req.user._id, dateKey } },
      { upsert: true, returnDocument: 'after', runValidators: true },
    ).lean();
    res.json({ metric: toMetric(metric) });
  });

  router.get('/daily', async (req, res) => {
    const end = v.dateKey(req.query.end, 'end');
    const days = v.number(req.query.days, { field: 'days', min: 1, max: 90, fallback: 7 });
    const keys = lastNDateKeys(end, days);
    const rows = await DailyHealthMetric.find({ userId: req.user._id, dateKey: { $in: keys } })
      .sort({ dateKey: 1 })
      .lean();
    res.json({ metrics: rows.map(toMetric) });
  });

  return router;
};
