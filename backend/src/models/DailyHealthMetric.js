const { Schema, model } = require('mongoose');

// one document per user per day ("2026-11-30").
// the phone sends updates during the day and we overwrite that day (upsert)
const dailyHealthMetricSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', default: null },
    dateKey: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
    steps: { type: Number, default: 0, min: 0, max: 200000 },
    distanceKm: { type: Number, default: 0, min: 0, max: 500 },
    activeCaloriesKcal: { type: Number, default: 0, min: 0, max: 20000 },
    hydrationMl: { type: Number, default: 0, min: 0, max: 20000 },
    mindfulMinutes: { type: Number, default: 0, min: 0, max: 1440 },
    currentBpm: { type: Number, default: null, min: 0, max: 260 },
    restingBpm: { type: Number, default: null, min: 0, max: 260 },
    sleepMinutes: { type: Number, default: null, min: 0, max: 1440 },
    syncSource: { type: String, default: 'manual', maxlength: 40 },
  },
  { timestamps: true },
);

dailyHealthMetricSchema.index({ userId: 1, dateKey: 1 }, { unique: true });
dailyHealthMetricSchema.index({ companyId: 1, dateKey: 1 });

module.exports = model('DailyHealthMetric', dailyHealthMetricSchema);
