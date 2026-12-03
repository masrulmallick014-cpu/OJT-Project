import { Platform, PermissionsAndroid } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Pedometer, Accelerometer } from 'expo-sensors';
import { getNativeHealthConnect } from './healthConnect';
import { getNativeAppleHealthKit } from './healthKit';
import { getTodayDateKey } from '../utils/time';
import { logWarn } from '../utils/logger';

const PERMISSIONS_CACHE_KEY = '@pulsecorp_health_permissions_v2';

export const DEFAULT_USER_GOALS = {
  dailyStepsGoal: 10000,
  dailyCaloriesGoal: 600,
  hydrationGoalMl: 2500,
  sleepHoursGoal: 8,
};

export { getTodayDateKey };
export const getDailyStepStorageKey = (dateKey = getTodayDateKey()) => `@pulsecorp_steps_${dateKey}`;
const formatMillisecondTimestamp = (ms) => {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  const mmm = String(d.getMilliseconds()).padStart(3, '0');
  return `${hh}:${mm}:${ss}.${mmm}`;
};

// Health formulas used below:
// BMI = weightKg / (heightCm / 100)^2
// BMR (Mifflin-St Jeor) = 10*weight + 6.25*height - 5*age + (5 male / -161 female / -78 other)
// stride (cm) = height * 0.415 (male), 0.413 (female), 0.414 (other)
// distance (km) = steps * stride / 100000
// active calories = from walking speed (METs) and BMR
export function calculateBMI(weightKg, heightCm) {
  if (!weightKg || !heightCm || heightCm <= 0) return 0;
  const heightM = heightCm / 100;
  return Math.round((weightKg / (heightM * heightM)) * 10) / 10;
}

export function calculateBMR(weightKg, heightCm, age, gender) {
  if (!weightKg || !heightCm || !age) return 0;
  const base = 10 * weightKg + 6.25 * heightCm - 5 * age;
  if (gender === 'male') return Math.round(base + 5);
  if (gender === 'female') return Math.round(base - 161);
  return Math.round(base - 78);
}

export function calculateStrideLengthCm(heightCm, gender) {
  if (!heightCm || heightCm <= 0) return 72.0;
  const factor = gender === 'male' ? 0.415 : gender === 'female' ? 0.413 : 0.414;
  return Number((heightCm * factor).toFixed(2));
}

export function calculateStrideLengthMeters(heightCm, gender) {
  const cm = calculateStrideLengthCm(heightCm, gender);
  return Number((cm / 100).toFixed(3));
}

export function calculateDistanceKm(steps, strideLengthMeters) {
  if (!steps || steps <= 0 || !strideLengthMeters || strideLengthMeters <= 0) return 0;
  const strideLengthCm = strideLengthMeters * 100;
  return Math.round(((steps * strideLengthCm) / 100000) * 100) / 100;
}

function calculateDistanceKmFromCm(steps, strideLengthCm) {
  if (!steps || steps <= 0 || !strideLengthCm || strideLengthCm <= 0) return 0;
  return Math.round(((steps * strideLengthCm) / 100000) * 100) / 100;
}

function calculateDynamicMetFromCadence(cadenceStepsPerMin) {
  if (cadenceStepsPerMin < 60) return 1.0;
  if (cadenceStepsPerMin < 100) return 3.0; // light walking
  if (cadenceStepsPerMin < 120) return 3.8; // moderate walking
  if (cadenceStepsPerMin < 140) return 5.0; // brisk walking
  if (cadenceStepsPerMin < 170) return 8.3; // running / jogging
  return 11.0; // running (170-210 spm)
}

export function calculateActiveCaloriesFromSteps(steps, strideLengthMeters, weightKg, cadenceStepsPerMin, heightCm = 172, age = 28, gender = 'male') {
  if (!steps || steps <= 0 || !weightKg || weightKg <= 0) return 0;
  const strideLengthCm = strideLengthMeters > 3
    ? strideLengthMeters
    : (strideLengthMeters || calculateStrideLengthMeters(heightCm, gender)) * 100;
  const distanceKm = (steps * strideLengthCm) / 100000;
  const effectiveCadence = cadenceStepsPerMin >= 60 && cadenceStepsPerMin <= 210 ? cadenceStepsPerMin : 105;
  const dynamicMet = calculateDynamicMetFromCadence(effectiveCadence);
  const netMet = Math.max(1.8, dynamicMet - 1.0);
  // how long the walk took, from steps and cadence
  const durationHours = steps / Math.max(60, effectiveCadence) / 60;
  const bmr = calculateBMR(weightKg, heightCm || 172, age || 28, gender);
  const bmrPerHour = bmr > 0 ? bmr / 24 : weightKg * 1.0;
  // MET-hours * BMR per hour + a small distance factor
  const metCalories = netMet * bmrPerHour * durationHours;
  const distanceCalories = distanceKm * weightKg * 0.55;
  return Math.max(0, Math.round((metCalories + distanceCalories) * 0.5));
}

// read one daily total from Health Connect.
// the aggregate API removes duplicates (phone + watch), raw sum is only a fallback
export async function readHealthConnectTotal(hc, recordType, timeRangeFilter, pickAggregate, sumRecords) {
  if (typeof hc.aggregateRecord === 'function') {
    try {
      const agg = await hc.aggregateRecord({ recordType, timeRangeFilter });
      const value = Number(pickAggregate(agg || {}));
      return Number.isFinite(value) && value > 0 ? value : 0;
    } catch (err) {
      logWarn(`health.aggregate.${recordType}`, err);
    }
  }

  try {
    const res = await hc.readRecords(recordType, { timeRangeFilter });
    return Array.isArray(res?.records) ? sumRecords(res.records) : 0;
  } catch (err) {
    logWarn(`health.read.${recordType}`, err);
    return 0;
  }
}

// Health Connect sleep stage numbers
const SLEEP_STAGE = { UNKNOWN: 0, AWAKE: 1, SLEEPING: 2, OUT_OF_BED: 3, LIGHT: 4, DEEP: 5, REM: 6 };
// turn one Health Connect sleep session into our sleep summary.
// deep/REM/light/awake come from real stages. if the device didn't record them, they stay null
export function summarizeSleepSession(session, sleepGoalHours = 8) {
  if (!session?.startTime || !session?.endTime) return null;
  const totalInBed = Math.max(0, Math.round((new Date(session.endTime).getTime() - new Date(session.startTime).getTime()) / 60000));
  if (totalInBed <= 0) return null;
  const stages = Array.isArray(session.stages) ? session.stages : [];
  const minutesOf = (types) => stages
    .filter((s) => types.includes(Number(s.stage)))
    .reduce((sum, s) => sum + Math.max(0, (new Date(s.endTime).getTime() - new Date(s.startTime).getTime()) / 60000), 0);
  const hasStages = stages.length > 0;
  const awake = hasStages ? Math.round(minutesOf([SLEEP_STAGE.AWAKE, SLEEP_STAGE.OUT_OF_BED])) : null;
  const deep = hasStages ? Math.round(minutesOf([SLEEP_STAGE.DEEP])) : null;
  const rem = hasStages ? Math.round(minutesOf([SLEEP_STAGE.REM])) : null;
  const light = hasStages ? Math.round(minutesOf([SLEEP_STAGE.LIGHT, SLEEP_STAGE.SLEEPING, SLEEP_STAGE.UNKNOWN])) : null;
  // time asleep = time in bed - awake time
  const asleep = hasStages ? Math.max(0, totalInBed - awake) : totalInBed;
  const goalMinutes = sleepGoalHours * 60;
  const goalPct = Math.min(100, Math.round((asleep / Math.max(1, goalMinutes)) * 100));
  return {
    totalMinutes: asleep,
    goalMinutes,
    hoursFormatted: `${Math.floor(asleep / 60)}h ${asleep % 60}m`,
    deepSleepMinutes: deep,
    remSleepMinutes: rem,
    lightSleepMinutes: light,
    awakeMinutes: awake,
    stagesAvailable: hasStages,
    // % of your sleep goal (not a medical score)
    efficiencyPercentage: goalPct,
    recoveryScore: goalPct,
    qualityLabel: asleep >= goalMinutes ? 'Goal reached' : asleep >= goalMinutes - 60 ? 'Close to goal' : 'Below your goal',
    hasReading: true,
  };
}

export const DEFAULT_PERMISSIONS_MAP = {
  activityRecognition: 'NOT_INITIALIZED',
  pedometer: 'NOT_INITIALIZED',
  accelerometer: 'NOT_INITIALIZED',
  steps: 'NOT_INITIALIZED',
  heartRate: 'NOT_INITIALIZED',
  sleep: 'NOT_INITIALIZED',
  activeCalories: 'NOT_INITIALIZED',
  oxygenSaturation: 'NOT_INITIALIZED',
  lastCheckedAt: null,
};

export const DEFAULT_LIVE_DIAGNOSTICS = {
  sensorStatus: 'PERMISSION_REQUIRED',
  nativeHealthStoreStatus: 'PERMISSION_REQUIRED',
  pedometerHardwareAvailable: false,
  accelerometerAvailable: false,
  movementState: 'IDLE',
  liveSessionStepDelta: 0,
  todayBaselineSteps: 0,
  healthStoreSteps: 0,
  mergedTotalSteps: 0,
  cadenceStepsPerMin: 0,
  accelerationMagnitudeG: 1.0,
  peakGForce: 1.0,
  antiCheatStatus: 'IDLE',
  rejectedShakeSteps: 0,
  currentDynamicMet: 1.0,
  lastSensorEventTimestamp: null,
  lastSensorEventTimestampMs: null,
  lastStepTimestampIsoMs: null,
  lastHealthStoreSyncTimestamp: null,
  lastNativeSyncTimestampMs: null,
  dailyStorageKey: getDailyStepStorageKey(),
  cloudSyncStatus: 'LOCAL_PERSISTED',
  lastCloudSyncIso: null,
  syncSourceLabel: 'Awaiting Sensor Permission',
  permissions: DEFAULT_PERMISSIONS_MAP,
};

export function createZeroBaselineMetrics(goals = DEFAULT_USER_GOALS, source = 'uninitialized') {
  const sleepGoalHours = goals.sleepHoursGoal || 8;
  const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return {
      day: i === 6 ? 'Today' : dayLabels[d.getDay()],
      steps: 0,
      goalMet: false,
    };
  });

  const hourlyLabels = ['6 am', '9 am', '12 pm', '3 pm', '6 pm'];
  return {
    lastSyncedAt: null,
    syncSource: source,
    overallReadinessScore: 0,
    steps: {
      current: 0,
      count: 0,
      goal: goals.dailyStepsGoal,
      percentage: 0,
      distanceKm: 0,
      activeCalories: 0,
      activeMinutes: 0,
      hourlyBreakdown: hourlyLabels.map((hour) => ({ hour, steps: 0, value: 0 })),
      weeklyTrend,
    },
    activeCalories: {
      burnedKcal: 0,
      targetKcal: goals.dailyCaloriesGoal,
      percentage: 0,
    },
    heartRate: {
      currentBpm: 0,
      restingBpm: 0,
      maxBpmToday: 0,
      minBpmToday: 0,
      hrvMs: 0,
      zone: 'no_reading',
      hasReading: false,
      status: 'no_reading',
      intradayReadings: [],
    },
    sleep: {
      totalMinutes: 0,
      goalMinutes: sleepGoalHours * 60,
      hoursFormatted: 'No reading yet',
      deepSleepMinutes: 0,
      remSleepMinutes: 0,
      lightSleepMinutes: 0,
      awakeMinutes: 0,
      efficiencyPercentage: 0,
      recoveryScore: 0,
      qualityLabel: 'No reading yet',
      hasReading: false,
    },
    oxygen: {
      spo2Percentage: 0,
      lastMeasuredAt: 'No reading yet',
      status: 'no_reading',
      hasReading: false,
    },
    stress: {
      score: 0,
      label: 'No reading yet',
      recoveryMinutes: 0,
      burnoutRisk: 'low',
    },
  };
}

class RealTimeHealthService {
  pedometerSubscription = null;
  accelerometerSubscription = null;
  midnightRolloverTimer = null;
  permissionsMap = { ...DEFAULT_PERMISSIONS_MAP };
  diagnostics = { ...DEFAULT_LIVE_DIAGNOSTICS };

  // step detection state (accelerometer + shake filter)
  validStepTimestampsMs = [];
  recentGForceSamples = [];
  lastAccelPeakMs = 0;
  lastRawPedometerCount = 0;
  accelFusedStepDelta = 0;
  currentRecord = null;

  async loadCachedPermissions() {
    try {
      const raw = await AsyncStorage.getItem(PERMISSIONS_CACHE_KEY);
      if (raw) {
        this.permissionsMap = { ...DEFAULT_PERMISSIONS_MAP, ...JSON.parse(raw) };
        this.diagnostics.permissions = this.permissionsMap;
      }
    } catch (err) {
      logWarn('healthService', err);
    }
    return this.permissionsMap;
  }

  async savePermissions(map) {
    this.permissionsMap = map;
    this.diagnostics.permissions = map;
    try {
      await AsyncStorage.setItem(PERMISSIONS_CACHE_KEY, JSON.stringify(map));
    } catch (err) {
      logWarn('healthService', err);
    }
  }

  getLiveDiagnostics() {
    return { ...this.diagnostics, permissions: { ...this.permissionsMap } };
  }

  // ask for pedometer and Health Connect / HealthKit permissions
  async requestAllPermissions() {
    const nextMap = {
      ...this.permissionsMap,
      lastCheckedAt: new Date().toISOString(),
    };
    if (Platform.OS === 'android') {
      try {
        const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION, {
          title: 'Physical Activity Recognition',
          message: 'PulseCorp needs access to your physical activity sensor to stream real-time step counts and cadence.',
          buttonPositive: 'Allow',
          buttonNegative: 'Deny',
        });
        nextMap.activityRecognition =
          result === PermissionsAndroid.RESULTS.GRANTED ? 'GRANTED' : 'DENIED';
      } catch {
        nextMap.activityRecognition = 'DENIED';
      }
    } else {
      nextMap.activityRecognition = 'GRANTED';
    }
    try {
      const isAvail = await Pedometer.isAvailableAsync();
      this.diagnostics.pedometerHardwareAvailable = isAvail;
      if (typeof Pedometer.requestPermissionsAsync === 'function') {
        const perm = await Pedometer.requestPermissionsAsync();
        nextMap.pedometer = perm.granted ? 'GRANTED' : 'DENIED';
      } else {
        nextMap.pedometer = isAvail ? 'GRANTED' : 'DENIED';
      }
    } catch {
      nextMap.pedometer = 'DENIED';
    }
    try {
      const accelAvail = await Accelerometer.isAvailableAsync();
      this.diagnostics.accelerometerAvailable = accelAvail;
      nextMap.accelerometer = accelAvail ? 'GRANTED' : 'DENIED';
    } catch {
      nextMap.accelerometer = 'DENIED';
    }
    const hc = getNativeHealthConnect();
    if (hc) {
      try {
        const initialized = await hc.initialize();
        if (initialized) {
          const grantedList = await hc.requestPermission([
            { accessType: 'read', recordType: 'Steps' },
            { accessType: 'read', recordType: 'Distance' },
            { accessType: 'read', recordType: 'ActiveCaloriesBurned' },
            { accessType: 'read', recordType: 'HeartRate' },
            { accessType: 'read', recordType: 'RestingHeartRate' },
            { accessType: 'read', recordType: 'SleepSession' },
          ]);
          const hasType = (t) => Array.isArray(grantedList) && grantedList.some((g) => g.recordType === t)
            ? 'GRANTED'
            : 'DENIED';
          nextMap.steps = hasType('Steps');
          nextMap.heartRate = hasType('HeartRate');
          nextMap.sleep = hasType('SleepSession');
          nextMap.activeCalories = hasType('ActiveCaloriesBurned');
          nextMap.oxygenSaturation = 'DENIED';
          this.diagnostics.nativeHealthStoreStatus = 'CONNECTED';
        }
      } catch {
        nextMap.steps = nextMap.pedometer === 'GRANTED' ? 'GRANTED' : 'DENIED';
        nextMap.heartRate = 'DENIED';
        nextMap.sleep = 'DENIED';
        nextMap.activeCalories = nextMap.pedometer === 'GRANTED' ? 'GRANTED' : 'DENIED';
        nextMap.oxygenSaturation = 'DENIED';
        this.diagnostics.nativeHealthStoreStatus = 'PERMISSION_REQUIRED';
      }
    } else if (Platform.OS === 'ios') {
      const hk = getNativeAppleHealthKit();
      if (hk && hk.Constants?.Permissions) {
        const P = hk.Constants.Permissions;
        const permissions = {
          permissions: {
            read: [
              P.StepCount,
              P.DistanceWalkingRunning,
              P.ActiveEnergyBurned,
              P.HeartRate,
              P.RestingHeartRate,
              P.SleepAnalysis,
              P.OxygenSaturation,
            ],
            write: [],
          },
        };
        const granted = await new Promise((resolve) => {
          hk.initHealthKit(permissions, (err) => resolve(!err));
        });
        const status = granted ? 'GRANTED' : 'DENIED';
        nextMap.steps = status;
        nextMap.heartRate = status;
        nextMap.sleep = status;
        nextMap.activeCalories = status;
        nextMap.oxygenSaturation = status;
        this.diagnostics.nativeHealthStoreStatus = granted
          ? 'CONNECTED'
          : 'PERMISSION_REQUIRED';
      } else {
        const fallback = nextMap.pedometer === 'GRANTED' ? 'GRANTED' : 'DENIED';
        nextMap.steps = fallback;
        nextMap.activeCalories = fallback;
        nextMap.heartRate = 'DENIED';
        nextMap.sleep = 'DENIED';
        nextMap.oxygenSaturation = 'DENIED';
        this.diagnostics.nativeHealthStoreStatus = 'UNAVAILABLE_ON_PLATFORM';
      }
    } else {
      const pedGranted = nextMap.pedometer === 'GRANTED';
      nextMap.steps = pedGranted ? 'GRANTED' : 'DENIED';
      nextMap.activeCalories = pedGranted ? 'GRANTED' : 'DENIED';
      nextMap.heartRate = 'DENIED';
      nextMap.sleep = 'DENIED';
      nextMap.oxygenSaturation = 'DENIED';
      this.diagnostics.nativeHealthStoreStatus = 'UNAVAILABLE_ON_PLATFORM';
    }
    await this.savePermissions(nextMap);
    return nextMap;
  }

  // today's steps are saved on the phone under @pulsecorp_steps_YYYY-MM-DD
  // and start again at midnight
  async loadOrInitDailyRecord(uid) {
    const todayKey = getTodayDateKey();
    const primaryDateStorageKey = getDailyStepStorageKey(todayKey); // @pulsecorp_steps_YYYY-MM-DD
    const userScopedKey = `${primaryDateStorageKey}_${uid}`;
    this.diagnostics.dailyStorageKey = primaryDateStorageKey;
    try {
      const rawUser = await AsyncStorage.getItem(userScopedKey);
      const rawDate = await AsyncStorage.getItem(primaryDateStorageKey);
      const raw = rawUser || rawDate;
      if (raw) {
        const parsed = JSON.parse(raw);
        // only use the saved record if it belongs to this user
        // (the key has no user id, so another account on the phone could have written it)
        if (parsed.dateKey === todayKey && parsed.uid === uid) {
          this.currentRecord = parsed;
          return parsed;
        }
      }
    } catch (err) {
      logWarn('healthService', err);
    }
    // new day: carry the weekly history over from yesterday's record
    let previousWeeklyHistory = {};
    if (this.currentRecord && this.currentRecord.dateKey !== todayKey) {
      previousWeeklyHistory = {
        ...(this.currentRecord.weeklyHistory || {}),
        [this.currentRecord.dateKey]: this.currentRecord.mergedTotalSteps || 0,
      };
    }
    const initial = {
      dateKey: todayKey,
      storageKey: primaryDateStorageKey,
      uid,
      baselineSteps: 0,
      liveSessionStepDelta: 0,
      rejectedShakeSteps: 0,
      healthStoreSteps: 0,
      mergedTotalSteps: 0,
      hourlySteps: {},
      weeklyHistory: previousWeeklyHistory,
      lastCloudSyncIso: null,
      updatedAt: new Date().toISOString(),
    };
    this.currentRecord = initial;
    await this.persistDailyRecord(initial);
    return initial;
  }

  // save today's step record on the phone (WellnessContext uploads it)
  async persistDailyRecord(record) {
    const todayKey = getTodayDateKey();
    if (record.dateKey !== todayKey) {
      const prevHistory = {
        ...(record.weeklyHistory || {}),
        [record.dateKey]: record.mergedTotalSteps || 0,
      };
      record = {
        dateKey: todayKey,
        storageKey: getDailyStepStorageKey(todayKey),
        uid: record.uid,
        baselineSteps: 0,
        liveSessionStepDelta: 0,
        rejectedShakeSteps: 0,
        healthStoreSteps: 0,
        mergedTotalSteps: 0,
        hourlySteps: {},
        weeklyHistory: prevHistory,
        lastCloudSyncIso: record.lastCloudSyncIso,
        updatedAt: new Date().toISOString(),
      };
      this.lastRawPedometerCount = 0;
      this.accelFusedStepDelta = 0;
      this.diagnostics.dailyStorageKey = record.storageKey;
    }
    this.currentRecord = record;
    const primaryDateStorageKey = getDailyStepStorageKey(record.dateKey);
    const userScopedKey = `${primaryDateStorageKey}_${record.uid}`;
    try {
      const serialized = JSON.stringify(record);
      await Promise.all([
        AsyncStorage.setItem(primaryDateStorageKey, serialized),
        AsyncStorage.setItem(userScopedKey, serialized),
      ]);
    } catch (err) {
      logWarn('health.persistDailyRecord', err);
    }
  }

  // add steps from a manually logged workout (kept across sensor syncs)
  async addManualSteps(uid, steps) {
    const extra = Math.max(0, Math.round(Number(steps) || 0));
    if (!uid || extra === 0) return;
    const record = this.currentRecord && this.currentRecord.dateKey === getTodayDateKey()
      ? this.currentRecord
      : await this.loadOrInitDailyRecord(uid);
    record.manualSteps = (record.manualSteps || 0) + extra;
    record.mergedTotalSteps = Math.max(record.baselineSteps + record.liveSessionStepDelta, record.healthStoreSteps) + record.manualSteps;
    record.updatedAt = new Date().toISOString();
    await this.persistDailyRecord(record);
  }

  // WellnessContext tells us if the last upload worked (shown in Diagnostics)
  setCloudSyncStatus(status, syncedAtIso = null) {
    this.diagnostics.cloudSyncStatus = status;
    if (syncedAtIso) {
      this.diagnostics.lastCloudSyncIso = syncedAtIso;
      if (this.currentRecord) this.currentRecord.lastCloudSyncIso = syncedAtIso;
    }
  }

  scheduleMidnightRollover(uid, onRollover) {
    if (this.midnightRolloverTimer) {
      clearTimeout(this.midnightRolloverTimer);
    }
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 0, 200);
    const msUntilMidnight = Math.max(1000, midnight.getTime() - now.getTime());
    this.midnightRolloverTimer = setTimeout(async () => {
      await this.loadOrInitDailyRecord(uid);
      this.lastRawPedometerCount = 0;
      this.accelFusedStepDelta = 0;
      onRollover();
      this.scheduleMidnightRollover(uid, onRollover);
    }, msUntilMidnight);
  }

  // shake filter: is this a real step?
  // - accelerometer peak must be between 1.1g and 3.0g
  // - cadence must be between 60 and 210 steps per minute
  evaluateAntiCheatStepGate(nowMs, proposedStepIncrement) {
    // look at the last 1.5 seconds
    this.recentGForceSamples = this.recentGForceSamples.filter((s) => s.t >= nowMs - 1500);
    const peakG = this.recentGForceSamples.length > 0
      ? Math.max(...this.recentGForceSamples.map((s) => s.g))
      : this.diagnostics.accelerationMagnitudeG;
    const roundedPeakG = Math.round(peakG * 100) / 100;
    // too strong (shaking) or too weak (vibration) is not a step
    if (this.diagnostics.accelerometerAvailable && this.recentGForceSamples.length > 0) {
      if (roundedPeakG > 3.0 || roundedPeakG < 1.1) {
        return {
          allowed: false,
          status: 'BLOCKED_SHAKE_GFORCE',
          cadenceSpm: this.diagnostics.cadenceStepsPerMin,
          peakG: roundedPeakG,
        };
      }
    }
    const windowCutoff = nowMs - 10000; // last 10 seconds
    const previewTimestamps = [
      ...this.validStepTimestampsMs.filter((t) => t >= windowCutoff),
    ];
    for (let i = 0; i < proposedStepIncrement; i++) {
      previewTimestamps.push(nowMs);
    }
    let cadenceSpm = Math.round(previewTimestamps.length * 6);
    if (previewTimestamps.length >= 2) {
      const firstT = previewTimestamps[0];
      const spanSec = Math.max(1, (nowMs - firstT) / 1000);
      const instantaneousSpm = Math.round(((previewTimestamps.length - 1) / spanSec) * 60);
      cadenceSpm = Math.max(cadenceSpm, Math.min(220, instantaneousSpm));
    } else if (previewTimestamps.length === 1) {
      // first step of a walk: assume a normal pace (92 spm)
      cadenceSpm = 92;
    }
    if (cadenceSpm < 60 || cadenceSpm > 210) {
      return {
        allowed: false,
        status: 'BLOCKED_CADENCE',
        cadenceSpm,
        peakG: roundedPeakG,
      };
    }
    return {
      allowed: true,
      status: 'VALID_GAIT',
      cadenceSpm,
      peakG: roundedPeakG,
    };
  }

  // start live step counting.
  // uses the pedometer + accelerometer (every 150 ms) so steps show up on screen right away
  async startRealtimeHardwareStream(userProfile, goals, onRealtimeUpdate) {
    this.stopRealtimeHardwareStream();
    const record = await this.loadOrInitDailyRecord(userProfile.uid);
    // save steps from the last session before starting a new listener
    if (record.liveSessionStepDelta > 0) {
      // manual workout steps are stored separately, don't add them here
      record.baselineSteps = Math.max(0, record.mergedTotalSteps - (record.manualSteps || 0));
      record.liveSessionStepDelta = 0;
      await this.persistDailyRecord(record, true);
    }
    this.lastRawPedometerCount = 0;
    this.accelFusedStepDelta = 0;
    let pedometerAvailable = false;
    try {
      pedometerAvailable = await Pedometer.isAvailableAsync();
    } catch {
      pedometerAvailable = false;
    }
    let accelAvailable = false;
    try {
      accelAvailable = await Accelerometer.isAvailableAsync();
    } catch {
      accelAvailable = false;
    }
    // getStepCountAsync only works on iOS
    if (pedometerAvailable && Platform.OS === 'ios') {
      try {
        const startOfDay = new Date();
        startOfDay.setHours(0, 0, 0, 0);
        const now = new Date();
        const res = await Pedometer.getStepCountAsync(startOfDay, now);
        if (res && typeof res.steps === 'number' && res.steps > record.baselineSteps) {
          record.baselineSteps = res.steps;
          record.mergedTotalSteps = Math.max(record.baselineSteps, record.healthStoreSteps) + (record.manualSteps || 0);
          await this.persistDailyRecord(record, true);
        }
      } catch (err) {
        logWarn('healthService', err);
      }
    }
    this.diagnostics = {
      ...this.diagnostics,
      pedometerHardwareAvailable: pedometerAvailable,
      accelerometerAvailable: accelAvailable,
      sensorStatus: pedometerAvailable || accelAvailable
        ? 'LIVE_PEDOMETER_STREAMING'
        : 'PERMISSION_REQUIRED',
      todayBaselineSteps: record.baselineSteps,
      liveSessionStepDelta: record.liveSessionStepDelta,
      rejectedShakeSteps: record.rejectedShakeSteps || 0,
      healthStoreSteps: record.healthStoreSteps,
      mergedTotalSteps: record.mergedTotalSteps,
      dailyStorageKey: record.storageKey,
      lastCloudSyncIso: record.lastCloudSyncIso,
      syncSourceLabel: Platform.OS === 'android'
        ? 'Sub-200ms Sensor-Fusion (Pedometer + 150ms Accel + Health Connect)'
        : Platform.OS === 'ios'
          ? 'Sub-200ms Sensor-Fusion (CoreMotion + 150ms Accel + HealthKit)'
          : 'Sub-200ms Sensor-Fusion Stream',
    };
    const emitCurrentStepState = () => {
      const activeRecord = this.currentRecord || record;
      const totalSteps = activeRecord.mergedTotalSteps;
      const strideCm = userProfile.strideLengthCm ||
        calculateStrideLengthCm(userProfile.heightCm, userProfile.gender);
      const strideMeters = strideCm / 100;
      const distanceKm = calculateDistanceKmFromCm(totalSteps, strideCm);
      const activeCalories = calculateActiveCaloriesFromSteps(totalSteps, strideMeters, userProfile.weightKg, this.diagnostics.cadenceStepsPerMin, userProfile.heightCm, userProfile.age, userProfile.gender);
      const activeMinutes = Math.round(totalSteps / 100);
      const hourlyLabels = ['6 am', '9 am', '12 pm', '3 pm', '6 pm'];
      const hourlyBreakdown = hourlyLabels.map((hour) => {
        const val = activeRecord.hourlySteps[hour] || 0;
        return { hour, steps: val, value: val };
      });
      const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const weeklyTrend = Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (6 - i));
        const dKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const stepsForDay = i === 6 ? totalSteps : activeRecord.weeklyHistory[dKey] || 0;
        return {
          day: i === 6 ? 'Today' : dayLabels[d.getDay()],
          steps: stepsForDay,
          goalMet: stepsForDay >= goals.dailyStepsGoal,
        };
      });
      const stepPct = Math.min(100, Math.round((totalSteps / Math.max(1, goals.dailyStepsGoal)) * 100));
      const calPct = Math.min(100, Math.round((activeCalories / Math.max(1, goals.dailyCaloriesGoal)) * 100));
      onRealtimeUpdate({
        current: totalSteps,
        count: totalSteps,
        goal: goals.dailyStepsGoal,
        percentage: stepPct,
        distanceKm,
        activeCalories,
        activeMinutes,
        hourlyBreakdown,
        weeklyTrend,
      }, {
        burnedKcal: activeCalories,
        targetKcal: goals.dailyCaloriesGoal,
        percentage: calPct,
      }, this.getLiveDiagnostics());
    };
    // reset at midnight
    this.scheduleMidnightRollover(userProfile.uid, emitCurrentStepState);
    // send the saved numbers to the screen right away
    emitCurrentStepState();
    // the accelerometer fires every 150 ms. new steps update the screen right away,
    // other motion values update max twice a second so the app doesn't re-render all the time
    let lastDiagnosticsEmitMs = 0;
    const emitThrottledDiagnostics = (nowMs) => {
      if (nowMs - lastDiagnosticsEmitMs < 500) return;
      lastDiagnosticsEmitMs = nowMs;
      emitCurrentStepState();
    };
    // add valid steps to today's record
    const applyValidatedStepIncrement = (increment, nowMs, cadenceSpm, peakG) => {
      if (increment <= 0) return;
      const activeRecord = this.currentRecord || record;
      for (let i = 0; i < increment; i++) {
        this.validStepTimestampsMs.push(nowMs);
      }
      this.validStepTimestampsMs = this.validStepTimestampsMs.filter((t) => t >= nowMs - 10000);
      activeRecord.liveSessionStepDelta += increment;
      const hardwareSensorSteps = activeRecord.baselineSteps + activeRecord.liveSessionStepDelta;
      activeRecord.mergedTotalSteps = Math.max(hardwareSensorSteps, activeRecord.healthStoreSteps) + (activeRecord.manualSteps || 0);
      activeRecord.updatedAt = new Date(nowMs).toISOString();
      const currentHour = new Date(nowMs).getHours();
      const bucketLabel = currentHour < 8
        ? '6 am'
        : currentHour < 11
          ? '9 am'
          : currentHour < 14
            ? '12 pm'
            : currentHour < 17
              ? '3 pm'
              : '6 pm';
      activeRecord.hourlySteps[bucketLabel] =
        (activeRecord.hourlySteps[bucketLabel] || 0) + increment;
      let movementState = 'WALKING';
      if (cadenceSpm >= 140 || peakG >= 1.95) {
        movementState = 'RUNNING';
      } else if (cadenceSpm >= 115) {
        movementState = 'BRISK_WALK';
      } else if (cadenceSpm >= 60) {
        movementState = 'WALKING';
      } else {
        movementState = 'IDLE';
      }
      const dynamicMet = calculateDynamicMetFromCadence(cadenceSpm);
      this.diagnostics = {
        ...this.diagnostics,
        sensorStatus: 'LIVE_PEDOMETER_STREAMING',
        movementState,
        antiCheatStatus: 'VALID_GAIT',
        peakGForce: peakG,
        cadenceStepsPerMin: cadenceSpm,
        currentDynamicMet: dynamicMet,
        liveSessionStepDelta: activeRecord.liveSessionStepDelta,
        todayBaselineSteps: activeRecord.baselineSteps,
        mergedTotalSteps: activeRecord.mergedTotalSteps,
        lastSensorEventTimestamp: nowMs,
        lastSensorEventTimestampMs: nowMs,
        lastStepTimestampIsoMs: formatMillisecondTimestamp(nowMs),
      };
      this.persistDailyRecord(activeRecord, true);
      emitCurrentStepState();
    };
    // 1) pedometer
    if (pedometerAvailable) {
      try {
        this.pedometerSubscription = Pedometer.watchStepCount((result) => {
          const nowMs = Date.now();
          const rawTotal = Math.max(0, result.steps || 0);
          const rawDelta = Math.max(0, rawTotal - this.lastRawPedometerCount);
          this.lastRawPedometerCount = rawTotal;
          if (rawDelta <= 0) return;
          // skip steps the accelerometer already counted
          const unfusedIncrement = Math.max(0, rawTotal - this.accelFusedStepDelta);
          this.accelFusedStepDelta = Math.max(this.accelFusedStepDelta, rawTotal);
          if (unfusedIncrement <= 0) return;
          const gate = this.evaluateAntiCheatStepGate(nowMs, unfusedIncrement);
          if (!gate.allowed) {
            const activeRecord = this.currentRecord || record;
            activeRecord.rejectedShakeSteps =
              (activeRecord.rejectedShakeSteps || 0) + unfusedIncrement;
            this.diagnostics.antiCheatStatus = gate.status;
            this.diagnostics.rejectedShakeSteps = activeRecord.rejectedShakeSteps;
            this.diagnostics.peakGForce = gate.peakG;
            this.persistDailyRecord(activeRecord, false);
            emitCurrentStepState();
            return;
          }
          applyValidatedStepIncrement(unfusedIncrement, nowMs, gate.cadenceSpm, gate.peakG);
        });
      } catch {
        this.diagnostics.sensorStatus = 'PERMISSION_REQUIRED';
      }
    }
    // 2) accelerometer, every 150 ms, with the shake filter
    if (accelAvailable) {
      try {
        Accelerometer.setUpdateInterval(150);
        this.accelerometerSubscription = Accelerometer.addListener(({ x, y, z }) => {
          const nowMs = Date.now();
          const mag = Math.sqrt(x * x + y * y + z * z);
          const roundedMag = Math.round(mag * 100) / 100;
          this.recentGForceSamples.push({ t: nowMs, g: roundedMag });
          this.recentGForceSamples = this.recentGForceSamples.filter((s) => s.t >= nowMs - 1500);
          const peakG = Math.max(...this.recentGForceSamples.map((s) => s.g));
          // forget steps older than 10 seconds
          this.validStepTimestampsMs = this.validStepTimestampsMs.filter((t) => t >= nowMs - 10000);
          // shaking the phone (> 3g) is not walking
          if (roundedMag > 3.0) {
            const activeRecord = this.currentRecord || record;
            activeRecord.rejectedShakeSteps = (activeRecord.rejectedShakeSteps || 0) + 1;
            this.diagnostics.accelerationMagnitudeG = roundedMag;
            this.diagnostics.peakGForce = peakG;
            this.diagnostics.antiCheatStatus = 'BLOCKED_SHAKE_GFORCE';
            this.diagnostics.rejectedShakeSteps = activeRecord.rejectedShakeSteps;
            this.diagnostics.lastSensorEventTimestamp = nowMs;
            this.diagnostics.lastSensorEventTimestampMs = nowMs;
            emitThrottledDiagnostics(nowMs);
            return;
          }
          // a real step is a peak between 1.15g and 3g,
          // 285 to 1000 ms after the last one (60 to 210 steps per minute)
          const dtSinceLastPeak = nowMs - this.lastAccelPeakMs;
          if (roundedMag >= 1.15 && roundedMag <= 3.0 && dtSinceLastPeak >= 285) {
            this.lastAccelPeakMs = nowMs;
            if (dtSinceLastPeak <= 1000 || this.validStepTimestampsMs.length === 0) {
              const gate = this.evaluateAntiCheatStepGate(nowMs, 1);
              if (gate.allowed) {
                this.accelFusedStepDelta += 1;
                this.diagnostics.accelerationMagnitudeG = roundedMag;
                applyValidatedStepIncrement(1, nowMs, gate.cadenceSpm, gate.peakG);
                return;
              } else {
                const activeRecord = this.currentRecord || record;
                activeRecord.rejectedShakeSteps =
                  (activeRecord.rejectedShakeSteps || 0) + 1;
                this.diagnostics.antiCheatStatus = gate.status;
                this.diagnostics.rejectedShakeSteps = activeRecord.rejectedShakeSteps;
              }
            }
          }
          // no steps for 3 seconds and phone is still -> idle
          const timeSinceLastStep = this.validStepTimestampsMs.length > 0
            ? nowMs - this.validStepTimestampsMs[this.validStepTimestampsMs.length - 1]
            : 99999;
          let nextMovement = this.diagnostics.movementState;
          let nextCadence = this.diagnostics.cadenceStepsPerMin;
          if (timeSinceLastStep > 3000 && Math.abs(roundedMag - 1.0) < 0.1) {
            nextMovement = 'IDLE';
            nextCadence = 0;
            this.diagnostics.antiCheatStatus = 'IDLE';
            this.diagnostics.currentDynamicMet = 1.0;
          }
          const gChanged = Math.abs(roundedMag - this.diagnostics.accelerationMagnitudeG) >= 0.04 ||
            nextMovement !== this.diagnostics.movementState;
          this.diagnostics.accelerationMagnitudeG = roundedMag;
          this.diagnostics.peakGForce = peakG;
          this.diagnostics.movementState = nextMovement;
          this.diagnostics.cadenceStepsPerMin = nextCadence;
          if (gChanged) {
            this.diagnostics.lastSensorEventTimestamp = nowMs;
            this.diagnostics.lastSensorEventTimestampMs = nowMs;
            emitThrottledDiagnostics(nowMs);
          }
        });
      } catch (err) {
        logWarn('healthService', err);
      }
    }
  }

  stopRealtimeHardwareStream() {
    if (this.pedometerSubscription) {
      try {
        this.pedometerSubscription.remove();
      } catch (err) {
        logWarn('healthService', err);
      }
      this.pedometerSubscription = null;
    }
    if (this.accelerometerSubscription) {
      try {
        this.accelerometerSubscription.remove();
      } catch (err) {
        logWarn('healthService', err);
      }
      this.accelerometerSubscription = null;
    }
    if (this.midnightRolloverTimer) {
      clearTimeout(this.midnightRolloverTimer);
      this.midnightRolloverTimer = null;
    }
  }

  // read Health Connect (Android) or HealthKit (iPhone).
  // final steps = max(phone sensor steps, health app steps)
  async syncNativeHealthStore(userProfile, goals) {
    const record = await this.loadOrInitDailyRecord(userProfile.uid);
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
    const sleepGoalHours = goals.sleepHoursGoal || 8;
    const strideCm = userProfile.strideLengthCm ||
      calculateStrideLengthCm(userProfile.heightCm, userProfile.gender);
    const strideMeters = strideCm / 100;
    const metrics = createZeroBaselineMetrics(goals, 'pedometer_live');
    let nativeSteps = 0;
    let nativeCalories = 0;
    let nativeDistanceKm = 0;
    // Android: Health Connect
    const hc = getNativeHealthConnect();
    if (hc) {
      try {
        const initialized = await hc.initialize();
        if (initialized) {
          const timeRangeFilter = {
            operator: 'between',
            startTime: startOfDay.toISOString(),
            endTime: now.toISOString(),
          };
          // steps, calories and distance use the aggregate API, because summing raw records
          // would count the same steps twice when a phone and a watch both write them
          nativeSteps = await readHealthConnectTotal(hc, 'Steps', timeRangeFilter, (agg) => agg.COUNT_TOTAL, (records) => records.reduce((sum, r) => sum + (Number(r.count) || 0), 0));
          nativeCalories = Math.round(await readHealthConnectTotal(hc, 'ActiveCaloriesBurned', timeRangeFilter, (agg) => agg.ACTIVE_CALORIES_TOTAL?.inKilocalories, (records) => records.reduce((sum, r) => sum + (Number(r.energy?.inKilocalories) || 0), 0)));
          const meters = await readHealthConnectTotal(hc, 'Distance', timeRangeFilter, (agg) => agg.DISTANCE?.inMeters, (records) => records.reduce((sum, r) => sum + (Number(r.distance?.inMeters) || 0), 0));
          nativeDistanceKm = Math.round((meters / 1000) * 100) / 100;
          try {
            const hrRecords = await hc.readRecords('HeartRate', { timeRangeFilter });
            const samples = [];
            if (Array.isArray(hrRecords?.records)) {
              hrRecords.records.forEach((rec) => {
                if (Array.isArray(rec.samples)) {
                  rec.samples.forEach((s) => {
                    const bpm = Number(s.beatsPerMinute);
                    if (bpm > 0) {
                      const d = new Date(s.time || rec.startTime);
                      samples.push({
                        time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
                        bpm,
                        ms: d.getTime(),
                      });
                    }
                  });
                }
              });
            }
            samples.sort((a, b) => a.ms - b.ms);
            // resting heart rate from RestingHeartRate records (usually written by a watch)
            let restingBpm = null;
            try {
              const restingRecords = await hc.readRecords('RestingHeartRate', { timeRangeFilter });
              const list = Array.isArray(restingRecords?.records) ? restingRecords.records : [];
              const latest = list
                .filter((r) => Number(r.beatsPerMinute) > 0)
                .sort((a, b) => new Date(a.time).getTime() - new Date(b.time).getTime())
                .pop();
              if (latest) restingBpm = Math.round(Number(latest.beatsPerMinute));
            } catch (err) {
              logWarn('health.restingHeartRate', err);
            }
            if (samples.length > 0) {
              const bpms = samples.map((s) => s.bpm);
              const latestBpm = bpms[bpms.length - 1];
              metrics.heartRate = {
                currentBpm: latestBpm,
                restingBpm,
                maxBpmToday: Math.max(...bpms),
                minBpmToday: Math.min(...bpms),
                hrvMs: 0,
                zone: latestBpm > 135
                  ? 'peak'
                  : latestBpm > 110
                    ? 'cardio'
                    : latestBpm > 90
                      ? 'fat_burn'
                      : 'rest',
                hasReading: true,
                status: latestBpm > 100 ? 'elevated' : latestBpm < 65 ? 'athletic' : 'optimal',
                intradayReadings: samples.slice(-12).map(({ time, bpm }) => ({ time, bpm })),
              };
            }
          } catch (err) {
            logWarn('health.heartRate', err);
          }
          try {
            const sleepStart = new Date(now.getTime() - 24 * 60 * 60 * 1000);
            const sleepRecords = await hc.readRecords('SleepSession', {
              timeRangeFilter: {
                operator: 'between',
                startTime: sleepStart.toISOString(),
                endTime: now.toISOString(),
              },
            });
            if (Array.isArray(sleepRecords?.records) && sleepRecords.records.length > 0) {
              const latestSleep = [...sleepRecords.records]
                .sort((a, b) => new Date(a.endTime).getTime() - new Date(b.endTime).getTime())
                .pop();
              const summary = summarizeSleepSession(latestSleep, sleepGoalHours);
              if (summary) metrics.sleep = summary;
            }
          } catch (err) {
            logWarn('health.sleep', err);
          }
          metrics.syncSource = 'health_connect';
        }
      } catch (err) {
        logWarn('healthService', err);
      }
    }
    // iPhone: HealthKit
    const hk = getNativeAppleHealthKit();
    if (hk && Platform.OS === 'ios') {
      try {
        const opts = {
          date: now.toISOString(),
          startDate: startOfDay.toISOString(),
          endDate: now.toISOString(),
        };
        const stepCount = await new Promise((resolve) => {
          hk.getStepCount(opts, (err, res) => resolve(!err && res?.value ? Number(res.value) : 0));
        });
        if (stepCount > 0) nativeSteps = Math.round(stepCount);
        const hrSamples = await new Promise((resolve) => {
          hk.getHeartRateSamples(opts, (err, results) => {
            if (err || !Array.isArray(results)) return resolve([]);
            resolve(results
              .filter((r) => Number(r.value) > 0)
              .map((r) => {
                const d = new Date(r.startDate);
                return {
                  time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
                  bpm: Math.round(Number(r.value)),
                };
              }));
          });
        });
        if (hrSamples.length > 0) {
          const bpms = hrSamples.map((s) => s.bpm);
          const latestBpm = bpms[bpms.length - 1];
          metrics.heartRate = {
            currentBpm: latestBpm,
            restingBpm: null, // not read from HealthKit yet
            maxBpmToday: Math.max(...bpms),
            minBpmToday: Math.min(...bpms),
            hrvMs: 0,
            zone: latestBpm > 135
              ? 'peak'
              : latestBpm > 110
                ? 'cardio'
                : latestBpm > 90
                  ? 'fat_burn'
                  : 'rest',
            hasReading: true,
            status: latestBpm > 100 ? 'elevated' : latestBpm < 65 ? 'athletic' : 'optimal',
            intradayReadings: hrSamples.slice(-12),
          };
        }
        metrics.syncSource = 'apple_healthkit';
      } catch (err) {
        logWarn('healthService', err);
      }
    }
    // take the higher of sensor steps and health app steps
    record.healthStoreSteps = nativeSteps;
    const hardwareSensorSteps = record.baselineSteps + record.liveSessionStepDelta;
    // add manually logged workout steps on top
    const mergedSteps = Math.max(hardwareSensorSteps, nativeSteps) + (record.manualSteps || 0);
    record.mergedTotalSteps = mergedSteps;
    record.updatedAt = now.toISOString();
    await this.persistDailyRecord(record, true);
    const stepDerivedDistanceKm = calculateDistanceKmFromCm(mergedSteps, strideCm);
    const mergedDistanceKm = Math.max(stepDerivedDistanceKm, nativeDistanceKm);
    const stepDerivedCalories = calculateActiveCaloriesFromSteps(mergedSteps, strideMeters, userProfile.weightKg, this.diagnostics.cadenceStepsPerMin, userProfile.heightCm, userProfile.age, userProfile.gender);
    const mergedCalories = Math.max(stepDerivedCalories, nativeCalories);
    const hourlyLabels = ['6 am', '9 am', '12 pm', '3 pm', '6 pm'];
    const dayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const stepPct = Math.min(100, Math.round((mergedSteps / Math.max(1, goals.dailyStepsGoal)) * 100));
    const calPct = Math.min(100, Math.round((mergedCalories / Math.max(1, goals.dailyCaloriesGoal)) * 100));
    metrics.steps = {
      current: mergedSteps,
      count: mergedSteps,
      goal: goals.dailyStepsGoal,
      percentage: stepPct,
      distanceKm: mergedDistanceKm,
      activeCalories: mergedCalories,
      activeMinutes: Math.round(mergedSteps / 100),
      hourlyBreakdown: hourlyLabels.map((hour) => {
        const val = record.hourlySteps[hour] || 0;
        return { hour, steps: val, value: val };
      }),
      weeklyTrend: Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (6 - i));
        const dKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const stepsForDay = i === 6 ? mergedSteps : record.weeklyHistory[dKey] || 0;
        return {
          day: i === 6 ? 'Today' : dayLabels[d.getDay()],
          steps: stepsForDay,
          goalMet: stepsForDay >= goals.dailyStepsGoal,
        };
      }),
    };
    metrics.activeCalories = {
      burnedKcal: mergedCalories,
      targetKcal: goals.dailyCaloriesGoal,
      percentage: calPct,
    };
    const stepRatio = Math.min(1, mergedSteps / Math.max(1, goals.dailyStepsGoal));
    const sleepRatio = metrics.sleep.hasReading
      ? Math.min(1, metrics.sleep.totalMinutes / Math.max(1, sleepGoalHours * 60))
      : 0;
    if (mergedSteps > 0 || metrics.sleep.hasReading || metrics.heartRate.hasReading) {
      metrics.overallReadinessScore = Math.round(stepRatio * (metrics.sleep.hasReading ? 50 : 100) +
        (metrics.sleep.hasReading ? sleepRatio * 50 : 0));
    } else {
      metrics.overallReadinessScore = 0;
    }
    // no stress score: heart rate alone can't measure stress, so we don't guess one
    metrics.lastSyncedAt = now.toISOString();
    const syncMs = Date.now();
    this.diagnostics.healthStoreSteps = nativeSteps;
    this.diagnostics.mergedTotalSteps = mergedSteps;
    this.diagnostics.lastHealthStoreSyncTimestamp = syncMs;
    this.diagnostics.lastNativeSyncTimestampMs = syncMs;
    return metrics;
  }
}

export const healthService = new RealTimeHealthService();
