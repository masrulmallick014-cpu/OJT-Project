// Numbers for the "Weekly Recap" card (last 7 days only).
//
// inputs:
//   weeklyTrend:      [{ steps }] from the phone, oldest first
//   serverDays:       [{ dateKey, steps, hydrationMl, mindfulMinutes }] from the server
//   hydrationHistory: { '2026-11-30': 750 } water per day on this phone
//   mindfulHistory:   [{ completedAt, durationMinutes }]
//   activityLogs:     [{ timestamp }]
import { getTodayDateKey } from './time';

export function lastSevenDateKeys(today = new Date()) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (6 - i));
    return getTodayDateKey(d);
  });
}

export function computeWeeklySummary({
  today = new Date(),
  weeklyTrend = [],
  serverDays = [],
  hydrationHistory = {},
  mindfulHistory = [],
  activityLogs = [],
  dailyStepsGoal = 10000,
} = {}) {
  const keys = lastSevenDateKeys(today);
  const inWindow = (iso) => {
    if (!iso) return false;
    const key = getTodayDateKey(new Date(iso));
    return keys.includes(key);
  };
  const serverByKey = new Map((serverDays || []).map((d) => [d.dateKey, d]));

  // steps per day = higher of phone and server
  // (server also has days from another phone or before a reinstall)
  const stepsPerDay = keys.map((key, i) => {
    const local = Number(weeklyTrend[i]?.steps) || 0;
    const remote = Number(serverByKey.get(key)?.steps) || 0;
    return Math.max(local, remote);
  });

  const waterPerDay = keys.map((key) =>
    Math.max(Number(hydrationHistory[key]) || 0, Number(serverByKey.get(key)?.hydrationMl) || 0),
  );

  const localMindful = (mindfulHistory || [])
    .filter((s) => inWindow(s.completedAt))
    .reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0);
  const serverMindful = keys.reduce((sum, key) => sum + (Number(serverByKey.get(key)?.mindfulMinutes) || 0), 0);

  const totalSteps = stepsPerDay.reduce((a, b) => a + b, 0);
  const totalWaterMl = waterPerDay.reduce((a, b) => a + b, 0);

  return {
    dateKeys: keys,
    stepsPerDay,
    totalSteps,
    activeDays: stepsPerDay.filter((s) => s > 0).length,
    goalDays: stepsPerDay.filter((s) => s >= dailyStepsGoal).length,
    totalWaterMl,
    waterGlasses: Math.round(totalWaterMl / 250),
    mindfulMinutes: Math.max(localMindful, serverMindful),
    walksLogged: (activityLogs || []).filter((a) => inWindow(a.timestamp)).length,
    hasAnyData: totalSteps > 0 || totalWaterMl > 0 || localMindful > 0 || serverMindful > 0,
  };
}

// one friendly tip based on the numbers
export function weeklySuggestion(summary) {
  if (!summary.hasAnyData) {
    return 'Start small: one glass of water.';
  }
  if (summary.mindfulMinutes === 0) {
    return 'Try a 2-min breathing break.';
  }
  if (summary.waterGlasses < 14) {
    return 'Keep a bottle on your desk.';
  }
  if (summary.activeDays < 4) {
    return 'Walk 10 min after lunch.';
  }
  return 'Great rhythm! Rest days count too.';
}
