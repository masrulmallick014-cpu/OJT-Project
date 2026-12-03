// Main app state. Every screen reads data and calls actions from here (useWellness()).
//
// The app runs in one of two modes, picked by EXPO_PUBLIC_API_URL in .env:
// - server mode: data is saved in MongoDB through our backend, the phone keeps a cache
// - offline mode: no server, everything is saved on this phone only
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';
import * as Crypto from 'expo-crypto';
import {
  calculateActiveCaloriesFromSteps,
  calculateBMI,
  calculateBMR,
  calculateDistanceKm,
  calculateStrideLengthCm,
  calculateStrideLengthMeters,
  createZeroBaselineMetrics,
  DEFAULT_LIVE_DIAGNOSTICS,
  DEFAULT_USER_GOALS,
  getDailyStepStorageKey,
  healthService,
} from '../services/healthService';
import { companyService } from '../services/companyService';
import {
  api,
  authSession,
  isServerConfigured,
  API_BASE_URL,
  checkHrAccessOffline,
} from '../services/apiClient';
import { communityStore } from '../lib/communityStore';
import { getSecret, setSecret, deleteSecret } from '../lib/secureStorage';
import { getTodayDateKey, formatRelativeTime, formatClockTime } from '../utils/time';
import { logWarn } from '../utils/logger';
import { computeWeeklySummary } from '../utils/weeklySummary';
import { syncDailyReminder } from '../services/reminderService';
import { pickProfilePhoto } from '../services/avatarService';
import {
  DEFAULT_EMPLOYEE_PROFILE,
  INITIAL_HEALTH_METRICS,
  MOTIVATIONAL_QUOTES,
  NOTIFICATION_PREF_FOR,
  DEFAULT_NOTIFICATION_PREFS,
  DEFAULT_PERSONALIZATION_PREFS,
  DEFAULT_CUSTOM_CHALLENGES,
  MINDFUL_SESSIONS_LIBRARY,
  SAMPLE_DIRECTORY_COWORKERS,
} from '../constants/appDefaults';

// screens and tests import these from here too
export { DEFAULT_PERSONALIZATION_PREFS, DEFAULT_CUSTOM_CHALLENGES, MINDFUL_SESSIONS_LIBRARY };

const AUTH_ACCOUNTS_KEY = '@pulsecorp_auth_accounts_v2';
const ACTIVE_SESSION_KEY = '@pulsecorp_active_session_v2';
const USER_PROFILES_KEY = '@pulsecorp_user_profiles_v2';
const APP_STATE_STORAGE_KEY = '@pulsecorp_app_workspace_v2';
const MIN_AGGREGATE_GROUP_SIZE = 5;
const OFFICE_CHAT_ROOM_ID = 'room-my-office';
const CLOUD_POLL_MS = 15000;
const HEALTH_UPLOAD_MIN_INTERVAL_MS = 30000;

const isCloud = isServerConfigured;
const workspaceKeyFor = (uid) => `${APP_STATE_STORAGE_KEY}_${uid}`;
const passwordSecretKeyFor = (uid) => `pulsecorp_pw_${uid}`;

// offline mode only: we keep a salted hash of the password in SecureStore
async function hashLocalPassword(password, saltHex) {
  return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `${saltHex}:${password}`);
}

function randomSaltHex() {
  const bytes = Crypto.getRandomBytes(16);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function makeLocalCompetition(overrides = {}) {
  const now = Date.now();
  return {
    id: `comp-${now}`,
    title: 'Team Walking Sprint',
    subtitle: 'Opt-in team step challenge. Every step at your own pace counts.',
    officeScope: 'MY_OFFICE',
    prizeBadge: 'Team Pacesetter Badge',
    startTimeIso: new Date(now).toISOString(),
    endTimeIso: new Date(now + 7 * 86400000).toISOString(),
    isEnded: false,
    winnerEmployeeId: null,
    winnerEmployeeName: null,
    winnerSteps: null,
    ...overrides,
  };
}

// set one day in a { dateKey: value } map and keep only the last 35 days
function withDayValue(history, dateKey, value) {
  const next = { ...(history || {}), [dateKey]: value };
  const keys = Object.keys(next).sort();
  keys.slice(0, Math.max(0, keys.length - 35)).forEach((k) => delete next[k]);
  return next;
}

const secondsUntil = (iso) => Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));

const EMPTY_HYDRATION = (goalMl = DEFAULT_USER_GOALS.hydrationGoalMl) => ({
  currentMl: 0,
  goalMl,
  glassesCount: 0,
  lastUpdatedAt: null,
  dateKey: getTodayDateKey(),
});

const WellnessContext = createContext(undefined);

function deriveReadinessState(score, hasData) {
  if (!hasData || score <= 0) return 'Awaiting Wearable Sync';
  if (score >= 90) return 'Peak Performance';
  if (score >= 80) return 'Optimal Readiness';
  if (score >= 65) return 'Moderate Equilibrium';
  return 'Active Recovery';
}

export function determineOnboardingStep(auth, profile) {
  if (!auth || !auth.isAuthenticated) return 'AUTH';
  if (!profile || !profile.healthPermissionsCompleted) {
    return 'HEALTH_PERMISSIONS';
  }
  if (
    !profile.onboardingCompleted ||
    profile.heightCm < 140 ||
    profile.weightKg < 35
  ) {
    return 'BIOMETRICS';
  }
  if (!profile.companyId || !profile.companyOnboardingCompleted) {
    return 'COMPANY_ID_VERIFICATION';
  }
  return 'COMPLETED';
}

// fields a user is allowed to change (same list as backend/src/routes/me.js)
function toServerProfilePatch(profile) {
  return {
    fullName: profile.fullName || '',
    department: profile.department || 'Engineering',
    jobTitle: profile.jobTitle || '',
    heightCm: Number(profile.heightCm) || 0,
    weightKg: Number(profile.weightKg) || 0,
    age: Number(profile.age) || 0,
    gender: profile.gender || 'male',
    dateOfBirth: profile.dateOfBirth || '',
    bmi: Number(profile.bmi) || 0,
    bmrKcal: Number(profile.bmrKcal) || 0,
    strideLengthMeters: Number(profile.strideLengthMeters) || 0,
    strideLengthCm: Number(profile.strideLengthCm) || 0,
    onboardingCompleted: Boolean(profile.onboardingCompleted),
    healthPermissionsCompleted: Boolean(profile.healthPermissionsCompleted),
    ...(profile.companyId ? { companyOnboardingCompleted: Boolean(profile.companyOnboardingCompleted) } : {}),
  };
}

export const WellnessProvider = ({ children }) => {
  const [userAuth, setUserAuth] = useState(null);
  const [userProfile, setUserProfile] = useState(null);
  const [onboardingStep, setOnboardingStep] = useState('AUTH');
  const [companies, setCompanies] = useState([]);
  const [companyRoster, setCompanyRoster] = useState([]);
  const [liveDiagnostics, setLiveDiagnostics] = useState(DEFAULT_LIVE_DIAGNOSTICS);

  const [employee, setEmployee] = useState(DEFAULT_EMPLOYEE_PROFILE);
  const [metrics, setMetrics] = useState(INITIAL_HEALTH_METRICS);
  const [goals, setGoals] = useState(DEFAULT_USER_GOALS);
  const [hydration, setHydration] = useState(() => EMPTY_HYDRATION());
  // water per day on this phone, e.g. { "2026-11-30": 750 }
  const [hydrationHistory, setHydrationHistory] = useState({});
  // my last 7 days from the server (server mode only)
  const [serverDailyMetrics, setServerDailyMetrics] = useState([]);
  const [appBooting, setAppBooting] = useState(true);
  const [activityLogs, setActivityLogs] = useState([]);
  const [joinedChallengeIds, setJoinedChallengeIds] = useState([]);
  const [favoriteQuoteIds, setFavoriteQuoteIds] = useState([]);
  const [selectedQuoteCategory, setSelectedQuoteCategory] = useState('All');
  const [currentQuote, setCurrentQuote] = useState(MOTIVATIONAL_QUOTES[0]);
  const [isGateUnlocked, setIsGateUnlocked] = useState(true);
  const [activeTab, setActiveTabState] = useState('home');
  const [moveSubTab, setMoveSubTab] = useState('challenges');
  const [mindfulMinutes, setMindfulMinutes] = useState(0);
  const [mindfulSessionHistory, setMindfulSessionHistory] = useState([]);
  const [customChallenges, setCustomChallenges] = useState(DEFAULT_CUSTOM_CHALLENGES);
  const [personalizationPrefs, setPersonalizationPrefs] = useState(
    DEFAULT_PERSONALIZATION_PREFS,
  );
  const [healthSyncPaused, setHealthSyncPaused] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [notificationPrefs, setNotificationPrefs] = useState(DEFAULT_NOTIFICATION_PREFS);
  const [syncState, setSyncState] = useState('idle');

  // community rules, blocking and reporting
  const [ugcRulesAccepted, setUgcRulesAccepted] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState([]);
  const [moderationReports, setModerationReports] = useState([]);
  const lastUgcActionMsRef = useRef(0);

  const [directoryEmployees, setDirectoryEmployees] = useState(isCloud ? [] : SAMPLE_DIRECTORY_COWORKERS);
  const [proposedActivities, setProposedActivities] = useState([]);
  const [walkingCompetition, setWalkingCompetition] = useState(() => makeLocalCompetition());
  const [reminderStatus, setReminderStatus] = useState(null);
  const [privacyAuditLogs, setPrivacyAuditLogs] = useState([]);
  const [lastCheckInDateKey, setLastCheckInDateKey] = useState('');
  const [aggregateInsights, setAggregateInsights] = useState(null);
  const [communitySyncError, setCommunitySyncError] = useState(null);
  const [usingOfflineCache, setUsingOfflineCache] = useState(false);
  const [chatRooms] = useState([
    {
      id: OFFICE_CHAT_ROOM_ID,
      name: isCloud ? 'Office Wellness Channel' : 'Office Wellness Channel (Local Demo)',
      subtitle: isCloud
        ? 'Team walks & wellness check-ins with your coworkers'
        : 'Local preview for team walks & wellness check-ins',
      type: 'OFFICE_GROUP',
      officeBranch: 'Corporate Workspace',
      onlineCount: 1,
      unreadCount: 0,
      typingUser: null,
    },
  ]);
  const [chatMessages, setChatMessages] = useState([]);
  const [forumPosts, setForumPosts] = useState([]);

  const profileRef = useRef(null);
  profileRef.current = userProfile;
  const goalsRef = useRef(goals);
  goalsRef.current = goals;
  // refs so timers always read the latest values
  const metricsRef = useRef(metrics);
  metricsRef.current = metrics;
  const hydrationRef = useRef(hydration);
  hydrationRef.current = hydration;
  const hydrationHistoryRef = useRef(hydrationHistory);
  hydrationHistoryRef.current = hydrationHistory;
  const mindfulHistoryRef = useRef(mindfulSessionHistory);
  mindfulHistoryRef.current = mindfulSessionHistory;
  const notificationPrefsRef = useRef(notificationPrefs);
  notificationPrefsRef.current = notificationPrefs;
  const workspaceUidRef = useRef(null); // whose workspace is loaded right now
  const lastHealthUploadMsRef = useRef(0);
  const healthUploadTimerRef = useRef(null);
  const previousCloudSnapshotRef = useRef({ activityIds: null, replyCounts: null, incomingIds: null });

  const setActiveTab = useCallback((tabKey) => {
    if (tabKey === 'leaderboard') {
      setActiveTabState('leaderboard');
      setMoveSubTab('challenges');
    } else if (tabKey === 'activities') {
      setActiveTabState('calm');
      setMoveSubTab('activities');
    } else if (tabKey === 'calm') {
      setActiveTabState('calm');
      setMoveSubTab('calm');
    } else if (tabKey === 'move') {
      setActiveTabState('leaderboard');
    } else {
      setActiveTabState(tabKey);
    }
  }, []);

  const syncEmployeeStateFromProfile = useCallback((profile, currentMetrics) => {
    const hasData =
      currentMetrics.steps.current > 0 ||
      currentMetrics.heartRate.hasReading ||
      currentMetrics.sleep.hasReading;
    const readinessScore = currentMetrics.overallReadinessScore || 0;
    const readinessState = deriveReadinessState(readinessScore, hasData);

    const explicitHrConsent = Boolean(profile.hrHealthConsent);
    const explicitGranular = profile.granularConsent || {
      shareSteps: false,
      shareHeartRateAndStress: false,
      shareSleepAndRecovery: false,
    };

    setEmployee((prev) => ({
      ...prev,
      id: profile.uid,
      employeeCode: `EMP-${profile.uid.slice(-5).toUpperCase()}`,
      name: profile.fullName || profile.email.split('@')[0],
      email: profile.email,
      role: profile.jobTitle || 'Employee',
      // role always comes from the server. offline accounts are normal employees.
      userRole: isCloud && profile.role === 'HR_ADMIN' ? 'HR_ADMIN' : 'EMPLOYEE',
      ...(isCloud && profile.streak
        ? {
            currentStreakDays: profile.streak.current || 0,
            longestStreakDays: profile.streak.longest || 0,
          }
        : {}),
      companyId: profile.companyId,
      companyName: profile.companyName || 'Unassigned Company',
      officeBranch: profile.companyName || 'Corporate Workspace',
      department: profile.department || 'Engineering',
      readinessScore,
      readinessState,
      hrHealthConsent: explicitHrConsent,
      granularConsent: explicitGranular,
      verificationStatus: profile.verificationStatus,
    }));

    // in server mode the coworker list is loaded from the backend
    if (isCloud) return;
    setDirectoryEmployees((prev) => {
      const existingRecord = prev.find((d) => d.id === profile.uid);
      const hrConsentValue =
        profile.hrHealthConsent !== undefined
          ? Boolean(profile.hrHealthConsent)
          : Boolean(existingRecord?.hrHealthConsent);
      const granularValue = profile.granularConsent ||
        existingRecord?.granularConsent || {
          shareSteps: false,
          shareHeartRateAndStress: false,
          shareSleepAndRecovery: false,
        };

      const record = {
        id: profile.uid,
        employeeCode: `EMP-${profile.uid.slice(-5).toUpperCase()}`,
        name: profile.fullName || profile.email.split('@')[0],
        email: profile.email,
        role: profile.jobTitle || 'Employee',
        userRole: 'EMPLOYEE',
        officeBranch: profile.companyName || 'Corporate Workspace',
        department: profile.department || 'Engineering',
        isDemo: false,
        hrHealthConsent: hrConsentValue,
        granularConsent: granularValue,
        lastSyncedAt: currentMetrics.lastSyncedAt
          ? new Date(currentMetrics.lastSyncedAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })
          : 'No reading yet',
        metrics: {
          steps: currentMetrics.steps.current,
          stepsGoal: currentMetrics.steps.goal,
          bpm: currentMetrics.heartRate.currentBpm,
          restingBpm: currentMetrics.heartRate.restingBpm,
          stressLabel: currentMetrics.stress.label,
          sleepHours: currentMetrics.sleep.hoursFormatted,
          deepSleepMinutes: currentMetrics.sleep.deepSleepMinutes,
          remSleepMinutes: currentMetrics.sleep.remSleepMinutes,
          readinessScore,
          spo2Percentage: currentMetrics.oxygen.spo2Percentage,
          activeKcal: currentMetrics.activeCalories.burnedKcal,
          hourlyBpmSeries: (currentMetrics.heartRate.intradayReadings || []).map(
            (r) => r.bpm,
          ),
        },
      };
      const exists = prev.some((d) => d.id === profile.uid);
      return exists
        ? prev.map((d) => (d.id === profile.uid ? record : d))
        : [record, ...prev];
    });
  }, []);

  // save profile on the phone so the app can open offline
  const saveProfileLocally = useCallback(async (profile) => {
    setUserProfile(profile);
    profileRef.current = profile;
    communityStore.setCurrentUser(profile);
    try {
      const raw = await AsyncStorage.getItem(USER_PROFILES_KEY);
      const map = raw ? JSON.parse(raw) : {};
      map[profile.uid] = profile;
      await AsyncStorage.setItem(USER_PROFILES_KEY, JSON.stringify(map));
    } catch (err) {
      logWarn('profile.saveLocal', err);
    }
    return profile;
  }, []);

  // use the server profile but keep phone-only fields (like the ID photo preview)
  const applyServerProfile = useCallback(
    async (serverProfile) => {
      const previous = profileRef.current;
      const merged = {
        ...serverProfile,
        idCardUri: previous?.uid === serverProfile.uid ? previous.idCardUri || null : null,
      };
      await saveProfileLocally(merged);
      if (serverProfile.goals) setGoals((prev) => ({ ...prev, ...serverProfile.goals }));
      if (serverProfile.streak) setLastCheckInDateKey(serverProfile.streak.lastCheckInDateKey || '');
      setUgcRulesAccepted(Boolean(serverProfile.ugcRulesAcceptedAt));
      return merged;
    },
    [saveProfileLocally],
  );

  // save a profile change. in server mode we send it to the backend and use what it returns,
  // because the server ignores fields the user can't change (like role)
  const persistUserProfile = useCallback(
    async (profile) => {
      await saveProfileLocally(profile);
      if (!isCloud) return profile;
      const res = await api.updateMe(toServerProfilePatch(profile));
      return applyServerProfile(res.profile);
    },
    [applyServerProfile, saveProfileLocally],
  );

  const resetWorkspaceState = useCallback(() => {
    setGoals(DEFAULT_USER_GOALS);
    setHydration(EMPTY_HYDRATION());
    setHydrationHistory({});
    setServerDailyMetrics([]);
    setActivityLogs([]);
    setJoinedChallengeIds([]);
    setProposedActivities([]);
    setChatMessages([]);
    setForumPosts([]);
    setNotificationPrefs(DEFAULT_NOTIFICATION_PREFS);
    setNotifications([]);
    setUgcRulesAccepted(false);
    setBlockedUsers([]);
    setModerationReports([]);
    setMindfulSessionHistory([]);
    setMindfulMinutes(0);
    setCustomChallenges(DEFAULT_CUSTOM_CHALLENGES);
    setPersonalizationPrefs(DEFAULT_PERSONALIZATION_PREFS);
    setHealthSyncPaused(false);
    setLastCheckInDateKey('');
    setWalkingCompetition(makeLocalCompetition());
    setPrivacyAuditLogs([]);
    setDirectoryEmployees(isCloud ? [] : SAMPLE_DIRECTORY_COWORKERS);
    setAggregateInsights(null);
    setCompanyRoster([]);
    previousCloudSnapshotRef.current = { activityIds: null, replyCounts: null, incomingIds: null };
  }, []);

  // load one user's saved data from the phone.
  // every account has its own key, so two people on the same phone don't see each other's data
  const loadWorkspaceFor = useCallback(
    async (uid) => {
      workspaceUidRef.current = uid;
      resetWorkspaceState();
      try {
        let raw = await AsyncStorage.getItem(workspaceKeyFor(uid));
        if (!raw) {
          // move data from the old key that older versions used
          const legacy = await AsyncStorage.getItem(APP_STATE_STORAGE_KEY);
          if (legacy) {
            raw = legacy;
            await AsyncStorage.setItem(workspaceKeyFor(uid), legacy);
            await AsyncStorage.removeItem(APP_STATE_STORAGE_KEY);
          }
        }
        if (!raw || workspaceUidRef.current !== uid) return;
        const ws = JSON.parse(raw);

        // personal data (saved on the phone in both modes)
        if (ws.goals) setGoals((prev) => ({ ...prev, ...ws.goals }));
        if (ws.hydration) {
          // water resets every day
          setHydration(
            ws.hydration.dateKey === getTodayDateKey()
              ? ws.hydration
              : EMPTY_HYDRATION(ws.hydration.goalMl || DEFAULT_USER_GOALS.hydrationGoalMl),
          );
        }
        if (ws.hydrationHistory && typeof ws.hydrationHistory === 'object') {
          setHydrationHistory(ws.hydrationHistory);
        } else if (ws.hydration?.dateKey && ws.hydration.currentMl > 0) {
          // old saved data has no history yet, so keep at least the last day
          setHydrationHistory({ [ws.hydration.dateKey]: ws.hydration.currentMl });
        }
        if (ws.activityLogs) setActivityLogs(ws.activityLogs);
        if (ws.joinedChallengeIds) setJoinedChallengeIds(ws.joinedChallengeIds);
        if (ws.notificationPrefs) setNotificationPrefs({ ...DEFAULT_NOTIFICATION_PREFS, ...ws.notificationPrefs });
        if (Array.isArray(ws.notifications)) setNotifications(ws.notifications);
        if (Array.isArray(ws.mindfulSessionHistory)) setMindfulSessionHistory(ws.mindfulSessionHistory);
        if (typeof ws.mindfulMinutes === 'number') setMindfulMinutes(ws.mindfulMinutes);
        if (Array.isArray(ws.customChallenges) && ws.customChallenges.length > 0) {
          setCustomChallenges(ws.customChallenges);
        }
        if (ws.personalizationPrefs) {
          setPersonalizationPrefs((prev) => ({
            ...prev,
            ...ws.personalizationPrefs,
            visibleHomeMetrics: {
              ...prev.visibleHomeMetrics,
              ...(ws.personalizationPrefs.visibleHomeMetrics || {}),
            },
          }));
        }
        if (ws.healthSyncPaused !== undefined) setHealthSyncPaused(Boolean(ws.healthSyncPaused));

        // shared data (in server mode this comes from the backend)
        if (!isCloud) {
          if (ws.proposedActivities) setProposedActivities(ws.proposedActivities);
          if (ws.chatMessages) setChatMessages(ws.chatMessages);
          if (ws.forumPosts) setForumPosts(ws.forumPosts);
          if (ws.ugcRulesAccepted !== undefined) setUgcRulesAccepted(Boolean(ws.ugcRulesAccepted));
          if (Array.isArray(ws.blockedUsers)) setBlockedUsers(ws.blockedUsers);
          if (Array.isArray(ws.moderationReports)) setModerationReports(ws.moderationReports);
          if (Array.isArray(ws.privacyAuditLogs)) setPrivacyAuditLogs(ws.privacyAuditLogs);
          if (ws.walkingCompetition?.endTimeIso) setWalkingCompetition(ws.walkingCompetition);
          if (ws.streak) {
            setLastCheckInDateKey(ws.streak.lastCheckInDateKey || '');
            setEmployee((prev) => ({
              ...prev,
              currentStreakDays: ws.streak.current || 0,
              longestStreakDays: ws.streak.longest || 0,
            }));
          }
        }
      } catch (err) {
        logWarn('workspace.load', err);
      }
    },
    [resetWorkspaceState],
  );

  useEffect(() => {
    const bootstrap = async () => {
      try {
        const [loadedPerms, sessionRaw, profilesRaw, accountsRaw] = await Promise.all([
          healthService.loadCachedPermissions(),
          AsyncStorage.getItem(ACTIVE_SESSION_KEY),
          AsyncStorage.getItem(USER_PROFILES_KEY),
          AsyncStorage.getItem(AUTH_ACCOUNTS_KEY),
        ]);
        setLiveDiagnostics((prev) => ({ ...prev, permissions: loadedPerms }));
        const profilesMap = profilesRaw ? JSON.parse(profilesRaw) : {};
        const cachedSession = sessionRaw ? JSON.parse(sessionRaw) : null;

        // server mode: ask the backend who is logged in
        if (isCloud) {
          const token = await authSession.load();
          if (!token) {
            setOnboardingStep('AUTH');
            return;
          }
          let profile = null;
          let offline = false;
          try {
            profile = (await api.getMe()).profile;
          } catch (err) {
            if (err?.status === 401) {
              await AsyncStorage.removeItem(ACTIVE_SESSION_KEY);
              setOnboardingStep('AUTH');
              return;
            }
            // server is down, so open with the cached data
            logWarn('bootstrap.getMe', err);
            profile = cachedSession?.uid ? profilesMap[cachedSession.uid] : null;
            if (!profile) {
              setOnboardingStep('AUTH');
              return;
            }
            offline = true;
          }
          const session = {
            uid: profile.uid,
            email: profile.email,
            isAuthenticated: true,
            authMode: 'SERVER',
            lastLoginAt: cachedSession?.lastLoginAt || new Date().toISOString(),
          };
          await AsyncStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
          setUserAuth(session);
          setUsingOfflineCache(offline);
          await loadWorkspaceFor(profile.uid);
          const prof = offline ? await saveProfileLocally(profile) : await applyServerProfile(profile);
          syncEmployeeStateFromProfile(prof, INITIAL_HEALTH_METRICS);
          setOnboardingStep(determineOnboardingStep(session, prof));
          return;
        }

        // offline mode
        // older versions saved a weak password hash in AsyncStorage, remove it
        if (accountsRaw) {
          const parsedAccounts = JSON.parse(accountsRaw);
          if (Array.isArray(parsedAccounts) && parsedAccounts.some((a) => a.passwordHash)) {
            const sanitized = parsedAccounts.map(({ uid, email, createdAt, authMode }) => ({
              uid,
              email,
              authMode: authMode || 'LOCAL_DEVICE_DEMO',
              createdAt,
            }));
            await AsyncStorage.setItem(AUTH_ACCOUNTS_KEY, JSON.stringify(sanitized));
          }
        }
        setCompanies(await companyService.getCompanies());

        if (cachedSession?.isAuthenticated && cachedSession.uid) {
          if (cachedSession.expiresAt && new Date(cachedSession.expiresAt).getTime() < Date.now()) {
            await AsyncStorage.removeItem(ACTIVE_SESSION_KEY);
            setOnboardingStep('AUTH');
            return;
          }
          setUserAuth(cachedSession);
          await loadWorkspaceFor(cachedSession.uid);
          const prof = profilesMap[cachedSession.uid] || null;
          if (prof) {
            await saveProfileLocally(prof);
            syncEmployeeStateFromProfile(prof, INITIAL_HEALTH_METRICS);
            if (prof.companyId) {
              setCompanyRoster(await companyService.getVerifiedCompanyLeaderboard(prof.companyId));
            }
          }
          setOnboardingStep(determineOnboardingStep(cachedSession, prof));
        }
      } catch (err) {
        logWarn('bootstrap', err);
      } finally {
        setAppBooting(false);
      }
    };
    bootstrap();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persistWorkspace = useCallback(
    async (overrides = {}) => {
      const uid = workspaceUidRef.current;
      if (!uid) return;
      try {
        const payload = {
          goals,
          hydration,
          hydrationHistory,
          activityLogs,
          joinedChallengeIds,
          proposedActivities,
          chatMessages,
          forumPosts,
          notificationPrefs,
          notifications,
          ugcRulesAccepted,
          blockedUsers,
          moderationReports,
          mindfulMinutes,
          mindfulSessionHistory,
          customChallenges,
          personalizationPrefs,
          healthSyncPaused,
          privacyAuditLogs,
          walkingCompetition,
          streak: {
            current: employee.currentStreakDays,
            longest: employee.longestStreakDays,
            lastCheckInDateKey,
          },
          ...overrides,
        };
        await AsyncStorage.setItem(workspaceKeyFor(uid), JSON.stringify(payload));
      } catch (err) {
        logWarn('workspace.save', err);
      }
    },
    [
      activityLogs,
      blockedUsers,
      chatMessages,
      customChallenges,
      employee.currentStreakDays,
      employee.longestStreakDays,
      forumPosts,
      goals,
      healthSyncPaused,
      hydration,
      hydrationHistory,
      joinedChallengeIds,
      lastCheckInDateKey,
      mindfulMinutes,
      mindfulSessionHistory,
      moderationReports,
      notificationPrefs,
      notifications,
      personalizationPrefs,
      privacyAuditLogs,
      proposedActivities,
      ugcRulesAccepted,
      walkingCompetition,
    ],
  );

  // persistWorkspace changes whenever saved data changes. Helpers that only need to *call* it
  // read it from this ref, so they stay the same function and don't restart timers.
  const persistWorkspaceRef = useRef(persistWorkspace);
  persistWorkspaceRef.current = persistWorkspace;

  // show an in-app notification (if the user's setting allows it) and save it
  const addNotification = useCallback(({ key, kind = 'reminder', title, body, targetTab = null }) => {
    const prefKey = NOTIFICATION_PREF_FOR[kind];
    if (prefKey && !notificationPrefsRef.current[prefKey]) return;
    setNotifications((prev) => {
      if (key && prev.some((n) => n.key === key)) return prev; // already shown
      const next = [
        { id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, key, kind, title, body, targetTab, read: false, createdAt: new Date().toISOString() },
        ...prev,
      ].slice(0, 30);
      persistWorkspaceRef.current({ notifications: next });
      return next;
    });
  }, []);

  // upload today's numbers to the server.
  // max once every 30 seconds, calls in between are merged into one upload
  const uploadTodayHealth = useCallback(
    async ({ force = false } = {}) => {
      if (!isCloud || !profileRef.current) return;
      const elapsed = Date.now() - lastHealthUploadMsRef.current;
      if (!force && elapsed < HEALTH_UPLOAD_MIN_INTERVAL_MS) {
        if (!healthUploadTimerRef.current) {
          healthUploadTimerRef.current = setTimeout(() => {
            healthUploadTimerRef.current = null;
            uploadTodayHealth({ force: true });
          }, HEALTH_UPLOAD_MIN_INTERVAL_MS - elapsed);
        }
        return;
      }
      lastHealthUploadMsRef.current = Date.now();
      const m = metricsRef.current;
      const today = getTodayDateKey();
      const water = hydrationRef.current;
      const mindfulToday = (mindfulHistoryRef.current || [])
        .filter((s) => getTodayDateKey(new Date(s.completedAt)) === today)
        .reduce((sum, s) => sum + (s.durationMinutes || 0), 0);
      try {
        healthService.setCloudSyncStatus('SYNCING');
        await api.putDailyMetrics({
          dateKey: today,
          steps: m.steps.current,
          distanceKm: m.steps.distanceKm,
          activeCaloriesKcal: m.activeCalories.burnedKcal,
          hydrationMl: water.dateKey === today ? water.currentMl : 0,
          mindfulMinutes: mindfulToday,
          currentBpm: m.heartRate.hasReading ? m.heartRate.currentBpm : null,
          restingBpm: m.heartRate.hasReading ? m.heartRate.restingBpm : null,
          sleepMinutes: m.sleep.hasReading ? m.sleep.totalMinutes : null,
          syncSource: m.syncSource || 'pedometer_live',
        });
        healthService.setCloudSyncStatus('SYNCED_TO_SERVER', new Date().toISOString());
      } catch (err) {
        logWarn('health.upload', err);
        healthService.setCloudSyncStatus(err?.code === 'NETWORK' ? 'OFFLINE_WILL_RETRY' : 'SERVER_REJECTED');
      }
    },
    [],
  );

  const updateNotificationPrefs = useCallback(
    (updates) => {
      setNotificationPrefs((prev) => {
        const next = { ...prev, ...updates };
        persistWorkspace({ notificationPrefs: next });
        return next;
      });
    },
    [persistWorkspace],
  );

  const setStepGoal = useCallback(
    (newStepGoal) => {
      const safeGoal = Math.max(1000, Math.min(50000, Number(newStepGoal) || 8000));
      setGoals((prev) => {
        const nextGoals = { ...prev, dailyStepsGoal: safeGoal };
        persistWorkspace({ goals: nextGoals });
        return nextGoals;
      });
      if (isCloud) {
        api.updateMe({ goals: { dailyStepsGoal: safeGoal } }).catch((err) => logWarn('goals.save', err));
      }
      setMetrics((prev) => {
        const pct = Math.min(
          100,
          Math.round((prev.steps.current / Math.max(1, safeGoal)) * 100),
        );
        return {
          ...prev,
          steps: {
            ...prev.steps,
            goal: safeGoal,
            percentage: pct,
          },
        };
      });
    },
    [persistWorkspace],
  );

  const runNativeStoreSync = useCallback(async () => {
    const activeProfile = profileRef.current;
    if (!activeProfile) return;

    try {
      setSyncState('reading_records');
      const syncedMetrics = await healthService.syncNativeHealthStore(
        activeProfile,
        goalsRef.current,
      );
      const diag = healthService.getLiveDiagnostics();
      setMetrics(syncedMetrics);
      setLiveDiagnostics(diag);
      syncEmployeeStateFromProfile(activeProfile, syncedMetrics);

      metricsRef.current = syncedMetrics;
      if (isCloud) {
        // server mode: upload, the leaderboard is read back from the server
        uploadTodayHealth();
      } else if (activeProfile.companyId) {
        // offline mode: leaderboard only has accounts on this phone
        const weeklyTotal = (syncedMetrics.steps.weeklyTrend || []).reduce(
          (sum, d) => sum + d.steps,
          0,
        );
        const updatedRoster = await companyService.syncMemberMetricsToRoster(
          activeProfile,
          syncedMetrics.steps.current,
          weeklyTotal,
          syncedMetrics.activeCalories.burnedKcal,
          syncedMetrics.steps.distanceKm,
        );
        setCompanyRoster(updatedRoster);
      }
      setSyncState('success');
      setTimeout(() => setSyncState('idle'), 800);
    } catch (err) {
      logWarn('health.sync', err);
      setSyncState('failed');
      setTimeout(() => setSyncState('idle'), 1200);
    }
  }, [syncEmployeeStateFromProfile, uploadTodayHealth]);

  useEffect(() => {
    if (
      !userAuth?.isAuthenticated ||
      !userProfile ||
      onboardingStep !== 'COMPLETED' ||
      healthSyncPaused
    ) {
      healthService.stopRealtimeHardwareStream();
      return;
    }

    healthService.startRealtimeHardwareStream(
      userProfile,
      goals,
      async (stepMetrics, calorieMetrics, diag) => {
        setLiveDiagnostics(diag);
        setMetrics((prev) => {
          const stepRatio = Math.min(
            1,
            stepMetrics.current / Math.max(1, stepMetrics.goal),
          );
          const readiness =
            stepMetrics.current > 0 || prev.sleep.hasReading || prev.heartRate.hasReading
              ? Math.round(stepRatio * 100)
              : 0;
          const nextMetrics = {
            ...prev,
            steps: stepMetrics,
            activeCalories: calorieMetrics,
            overallReadinessScore: readiness,
            lastSyncedAt: new Date().toISOString(),
          };
          syncEmployeeStateFromProfile(userProfile, nextMetrics);
          metricsRef.current = nextMetrics;
          return nextMetrics;
        });

        if (isCloud) {
          uploadTodayHealth();
        } else if (userProfile.companyId) {
          const weeklyTotal = (stepMetrics.weeklyTrend || []).reduce(
            (sum, d) => sum + d.steps,
            0,
          );
          const updatedRoster = await companyService.syncMemberMetricsToRoster(
            userProfile,
            stepMetrics.current,
            weeklyTotal,
            calorieMetrics.burnedKcal,
            stepMetrics.distanceKm,
          );
          setCompanyRoster(updatedRoster);
        }
      },
    );

    runNativeStoreSync();
    const pollInterval = setInterval(() => {
      runNativeStoreSync();
    }, 10000);

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        runNativeStoreSync();
      }
    });

    return () => {
      clearInterval(pollInterval);
      appStateSub.remove();
      healthService.stopRealtimeHardwareStream();
    };
  }, [
    userAuth?.isAuthenticated,
    onboardingStep,
    userProfile?.uid,
    userProfile?.heightCm,
    userProfile?.weightKg,
    userProfile?.gender,
    userProfile?.companyId,
    userProfile?.verificationStatus,
    goals,
    healthSyncPaused,
    runNativeStoreSync,
    syncEmployeeStateFromProfile,
    uploadTodayHealth,
  ]);

  // offline leaderboard. in server mode it is polled below
  useEffect(() => {
    if (isCloud || !userProfile?.companyId) return undefined;
    const unsubscribe = companyService.subscribeToCompanyLeaderboard(
      userProfile.companyId,
      (liveMembers) => {
        setCompanyRoster(liveMembers);
      },
    );
    return () => {
      unsubscribe();
    };
  }, [userProfile?.companyId]);

  // server mode: reload company data every 15 seconds
  // (leaderboard, challenge, coworkers, averages, forum, chat, activities)
  const refreshCompanyDataFromServer = useCallback(async () => {
    const profile = profileRef.current;
    if (!isCloud || !profile?.companyId) return;
    const today = getTodayDateKey();
    const results = await Promise.allSettled([
      api.getLeaderboard(today),
      api.getCompetition(),
      api.getMembers(),
      api.getAggregate(today),
      api.getForumPosts(),
      api.getChatMessages(OFFICE_CHAT_ROOM_ID),
      api.getActivities(),
      api.getBlocks(),
      api.getReports(),
    ]);
    const [board, comp, members, agg, forum, chat, activities, blocks, reports] = results.map((r) =>
      r.status === 'fulfilled' ? r.value : null,
    );
    const firstError = results.find((r) => r.status === 'rejected');
    if (firstError) logWarn('cloud.refresh', firstError.reason);

    if (board) setCompanyRoster(board.members);
    if (comp) setWalkingCompetition((prev) => ({ ...comp.competition, officeScope: prev.officeScope }));
    if (members) setDirectoryEmployees(members.members);
    if (agg) setAggregateInsights(agg);
    if (blocks) setBlockedUsers(blocks.blockedUsers);
    if (reports) setModerationReports(reports.reports);
    if (chat) {
      setChatMessages(
        chat.messages.map((m) => ({ ...m, timestamp: formatClockTime(m.createdAt) })),
      );
    }

    const snapshot = previousCloudSnapshotRef.current;
    if (forum) {
      setForumPosts(forum.posts);
      // notify about new replies on my posts (skip the first load)
      const replyCounts = new Map(forum.posts.filter((p) => p.isMine).map((p) => [p.id, p.replies.length]));
      if (snapshot.replyCounts) {
        forum.posts
          .filter((p) => p.isMine && replyCounts.get(p.id) > (snapshot.replyCounts.get(p.id) ?? replyCounts.get(p.id)))
          .forEach((p) =>
            addNotification({
              key: `reply-${p.id}-${replyCounts.get(p.id)}`,
              kind: 'community',
              title: 'New reply on your post',
              body: `Someone replied to "${p.title}".`,
              targetTab: 'community',
            }),
          );
      }
      snapshot.replyCounts = replyCounts;
    }
    if (activities) {
      setProposedActivities(activities.activities);
      const ids = new Set(activities.activities.map((a) => a.id));
      if (snapshot.activityIds) {
        activities.activities
          .filter((a) => !snapshot.activityIds.has(a.id) && a.proposedById !== profile.uid)
          .forEach((a) =>
            addNotification({
              key: `activity-${a.id}`,
              kind: 'team',
              title: 'New team activity proposed',
              body: `${a.proposedByName} suggested "${a.title}" (${a.suggestedTime}).`,
              targetTab: 'activities',
            }),
          );
      }
      snapshot.activityIds = ids;
    }
  }, [addNotification]);

  // the timer calls the newest version through a ref, so it only restarts when the user or company changes
  const refreshCompanyDataRef = useRef(refreshCompanyDataFromServer);
  refreshCompanyDataRef.current = refreshCompanyDataFromServer;
  useEffect(() => {
    if (!isCloud || onboardingStep !== 'COMPLETED' || !userProfile?.companyId) return undefined;
    const run = () => refreshCompanyDataRef.current();
    run();
    const timer = setInterval(run, CLOUD_POLL_MS);
    const appStateSub = AppState.addEventListener('change', (next) => {
      if (next === 'active') run();
    });
    return () => {
      clearInterval(timer);
      appStateSub.remove();
    };
  }, [onboardingStep, userProfile?.companyId]);

  // server mode: company list for onboarding
  useEffect(() => {
    if (!isCloud || !userAuth?.isAuthenticated) return;
    api
      .listCompanies()
      .then((res) => setCompanies(res.companies))
      .catch((err) => logWarn('companies.load', err));
  }, [userAuth?.isAuthenticated, onboardingStep]);

  // server mode: my last 7 days, so the weekly recap also counts other phones
  useEffect(() => {
    if (!isCloud || onboardingStep !== 'COMPLETED' || !userProfile?.uid) return undefined;
    const load = () =>
      api
        .getDailyMetrics(getTodayDateKey(), 7)
        .then((res) => setServerDailyMetrics(res.metrics))
        .catch((err) => logWarn('health.history', err));
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [onboardingStep, userProfile?.uid]);

  // opened from cache? try the server again every 30 seconds
  useEffect(() => {
    if (!isCloud || !usingOfflineCache) return undefined;
    const timer = setInterval(async () => {
      try {
        const res = await api.getMe();
        const prof = await applyServerProfile(res.profile);
        syncEmployeeStateFromProfile(prof, metricsRef.current);
        setUsingOfflineCache(false);
      } catch (err) {
        logWarn('offline.retry', err);
      }
    }, 30000);
    return () => clearInterval(timer);
  }, [applyServerProfile, syncEmployeeStateFromProfile, usingOfflineCache]);

  // daily reminder notification, based on settings
  useEffect(() => {
    if (onboardingStep !== 'COMPLETED') return;
    const enabled =
      Boolean(notificationPrefs.dailyCheckInReminders) && personalizationPrefs?.reminderFrequency !== 'paused';
    syncDailyReminder({
      enabled,
      timeLabel: personalizationPrefs?.preferredReminderTime,
      askPermission: enabled,
    }).then((res) => setReminderStatus(res.status));
  }, [
    onboardingStep,
    notificationPrefs.dailyCheckInReminders,
    personalizationPrefs?.preferredReminderTime,
    personalizationPrefs?.reminderFrequency,
  ]);

  // "keep my progress private" hides me from the company leaderboard
  useEffect(() => {
    if (!isCloud || !userProfile?.uid || onboardingStep !== 'COMPLETED') return;
    const wantHidden = Boolean(personalizationPrefs?.keepChallengeProgressPrivate);
    if (Boolean(userProfile.hideFromLeaderboard) === wantHidden) return;
    api
      .updateMe({ hideFromLeaderboard: wantHidden })
      .then((res) => applyServerProfile(res.profile))
      .catch((err) => logWarn('leaderboard.privacy', err));
  }, [
    applyServerProfile,
    onboardingStep,
    personalizationPrefs?.keepChallengeProgressPrivate,
    userProfile?.hideFromLeaderboard,
    userProfile?.uid,
  ]);

  // new day: reset water and remind to check in (once a day)
  useEffect(() => {
    if (onboardingStep !== 'COMPLETED') return undefined;
    const checkDay = () => {
      const today = getTodayDateKey();
      setHydration((prev) => (prev.dateKey === today ? prev : EMPTY_HYDRATION(prev.goalMl)));
      if (lastCheckInDateKey !== today && new Date().getHours() >= 11) {
        addNotification({
          key: `checkin-reminder-${today}`,
          kind: 'reminder',
          title: 'Time for a quick check-in',
          body: 'Take a 2-minute breathing pause, drink some water, or go for a short walk.',
          targetTab: 'calm',
        });
      }
    };
    checkDay();
    const timer = setInterval(checkDay, 60000);
    return () => clearInterval(timer);
  }, [onboardingStep, lastCheckInDateKey, addNotification]);

  // step goal reached (once a day)
  useEffect(() => {
    if (onboardingStep !== 'COMPLETED') return;
    if (metrics.steps.current > 0 && metrics.steps.current >= goals.dailyStepsGoal) {
      addNotification({
        key: `steps-goal-${getTodayDateKey()}`,
        kind: 'goal',
        title: 'Daily step goal reached',
        body: `You walked ${metrics.steps.current.toLocaleString()} steps today. Nice work!`,
        targetTab: 'home',
      });
    }
  }, [metrics.steps.current, goals.dailyStepsGoal, onboardingStep, addNotification]);

  // log out if the server says our token is not valid anymore
  const logoutRef = useRef(null);
  useEffect(() => {
    authSession.onUnauthorized(() => logoutRef.current?.());
    return () => authSession.onUnauthorized(null);
  }, []);

  // sign up, login, logout, delete account
  const createInitialUserProfile = (uid, cleanEmail) => ({
    uid,
    email: cleanEmail,
    fullName: '',
    heightCm: 0,
    weightKg: 0,
    gender: 'male',
    age: 0,
    dateOfBirth: '',
    department: 'Engineering',
    jobTitle: '',
    bmi: 0,
    bmrKcal: 0,
    strideLengthMeters: 0,
    companyId: null,
    companyName: '',
    verificationStatus: 'PENDING_ID_UPLOAD',
    idCardUri: null,
    idCardFileName: null,
    idCardDimensions: null,
    idCardFileSize: null,
    idCardSubmittedAt: null,
    idCardVerifiedAt: null,
    idCardVerificationNote: null,
    hrHealthConsent: false,
    granularConsent: {
      shareSteps: false,
      shareHeartRateAndStress: false,
      shareSleepAndRecovery: false,
    },
    onboardingCompleted: false,
    healthPermissionsCompleted: false,
    companyOnboardingCompleted: false,
  });

  const makeSession = (uid, email, authMode) => ({
    uid,
    email,
    isAuthenticated: true,
    authMode,
    lastLoginAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
  });

  // after login/sign up: save session, load data, go to the right screen
  const startSession = useCallback(
    async (session, profile) => {
      await AsyncStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
      setUserAuth(session);
      setUsingOfflineCache(false);
      await loadWorkspaceFor(session.uid);
      const prof = isCloud ? await applyServerProfile(profile) : await saveProfileLocally(profile);
      syncEmployeeStateFromProfile(prof, INITIAL_HEALTH_METRICS);
      if (!isCloud && prof.companyId) {
        setCompanyRoster(await companyService.getVerifiedCompanyLeaderboard(prof.companyId));
      }
      await healthService.loadCachedPermissions();
      setLiveDiagnostics(healthService.getLiveDiagnostics());
      setOnboardingStep(determineOnboardingStep(session, prof));
      return prof;
    },
    [applyServerProfile, loadWorkspaceFor, saveProfileLocally, syncEmployeeStateFromProfile],
  );

  const signUpWithEmail = useCallback(
    async (email, password) => {
      const cleanEmail = (email || '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new Error('Please enter a valid work email address (for example, name@company.com).');
      }
      if (!password || password.length < 8) {
        throw new Error('Please choose a password with at least 8 characters.');
      }

      if (isCloud) {
        // the server hashes the password with bcrypt
        const res = await api.signup(cleanEmail, password);
        await authSession.save(res.token);
        await startSession(makeSession(res.profile.uid, res.profile.email, 'SERVER'), res.profile);
        return;
      }

      const rawAccounts = await AsyncStorage.getItem(AUTH_ACCOUNTS_KEY);
      const accounts = rawAccounts ? JSON.parse(rawAccounts) : [];
      if (accounts.some((a) => a.email === cleanEmail)) {
        throw new Error(
          'A local profile with this email already exists on this device. Switch to Log In to continue.',
        );
      }
      const uid = `usr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      // offline: only a salted hash, stored in SecureStore
      const salt = randomSaltHex();
      await setSecret(
        passwordSecretKeyFor(uid),
        JSON.stringify({ salt, digest: await hashLocalPassword(password, salt) }),
      );
      accounts.push({ uid, email: cleanEmail, authMode: 'LOCAL_DEVICE_DEMO', createdAt: new Date().toISOString() });
      await AsyncStorage.setItem(AUTH_ACCOUNTS_KEY, JSON.stringify(accounts));
      await startSession(makeSession(uid, cleanEmail, 'LOCAL_DEVICE_DEMO'), createInitialUserProfile(uid, cleanEmail));
    },
    [startSession],
  );

  const loginWithEmail = useCallback(
    async (email, password) => {
      const cleanEmail = (email || '').trim().toLowerCase();
      if (!cleanEmail.includes('@')) {
        throw new Error('Please enter a valid work email address.');
      }
      if (!password) {
        throw new Error('Please enter your password.');
      }

      if (isCloud) {
        const res = await api.login(cleanEmail, password);
        await authSession.save(res.token);
        await startSession(makeSession(res.profile.uid, res.profile.email, 'SERVER'), res.profile);
        return;
      }

      const rawAccounts = await AsyncStorage.getItem(AUTH_ACCOUNTS_KEY);
      const accounts = rawAccounts ? JSON.parse(rawAccounts) : [];
      const account = accounts.find((a) => a.email === cleanEmail);
      if (!account) {
        throw new Error('No local profile found for this email on this device. Switch to Sign Up to create one.');
      }
      const stored = await getSecret(passwordSecretKeyFor(account.uid));
      if (stored) {
        const { salt, digest } = JSON.parse(stored);
        if ((await hashLocalPassword(password, salt)) !== digest) {
          throw new Error('Incorrect email or password.');
        }
      } else {
        // old profiles had no password, so the first login sets one
        if (password.length < 8) {
          throw new Error('Please choose a password with at least 8 characters.');
        }
        const salt = randomSaltHex();
        await setSecret(
          passwordSecretKeyFor(account.uid),
          JSON.stringify({ salt, digest: await hashLocalPassword(password, salt) }),
        );
      }

      const profilesRaw = await AsyncStorage.getItem(USER_PROFILES_KEY);
      const profilesMap = profilesRaw ? JSON.parse(profilesRaw) : {};
      const profile = profilesMap[account.uid] || createInitialUserProfile(account.uid, cleanEmail);
      await startSession(makeSession(account.uid, cleanEmail, 'LOCAL_DEVICE_DEMO'), profile);
    },
    [startSession],
  );

  const loggingOutRef = useRef(false);
  const logout = useCallback(async () => {
    if (loggingOutRef.current) return;
    loggingOutRef.current = true;
    try {
      healthService.stopRealtimeHardwareStream();
      syncDailyReminder({ enabled: false }); // stop my reminders on this phone
      if (isCloud && (await authSession.load())) {
        await uploadTodayHealth({ force: true }); // upload latest numbers first
      }
      await authSession.clear();
      await AsyncStorage.removeItem(ACTIVE_SESSION_KEY);
      workspaceUidRef.current = null;
      communityStore.setCurrentUser(null);
      resetWorkspaceState();
      setUserAuth(null);
      setUserProfile(null);
      profileRef.current = null;
      setEmployee(DEFAULT_EMPLOYEE_PROFILE);
      setMetrics(createZeroBaselineMetrics(DEFAULT_USER_GOALS));
      setUsingOfflineCache(false);
      setOnboardingStep('AUTH');
    } finally {
      loggingOutRef.current = false;
    }
  }, [resetWorkspaceState, uploadTodayHealth]);
  logoutRef.current = logout;

  // delete the account and all its data.
  // server mode: the backend deletes everything. if that fails, nothing is deleted.
  const deleteAccount = useCallback(async () => {
    const targetUid = userAuth?.uid || userProfile?.uid || employee.id;
    const targetEmail = userAuth?.email || userProfile?.email || employee.email;

    healthService.stopRealtimeHardwareStream();
    syncDailyReminder({ enabled: false });
    if (isCloud) {
      await api.deleteMe();
      await authSession.clear();
    }

    try {
      const rawAccounts = await AsyncStorage.getItem(AUTH_ACCOUNTS_KEY);
      if (rawAccounts) {
        const accounts = JSON.parse(rawAccounts);
        const remaining = Array.isArray(accounts)
          ? accounts.filter((a) => a.uid !== targetUid && a.email !== targetEmail)
          : [];
        await AsyncStorage.setItem(AUTH_ACCOUNTS_KEY, JSON.stringify(remaining));
      }

      const rawProfiles = await AsyncStorage.getItem(USER_PROFILES_KEY);
      if (rawProfiles) {
        const map = JSON.parse(rawProfiles);
        if (map && targetUid && map[targetUid]) {
          delete map[targetUid];
          await AsyncStorage.setItem(USER_PROFILES_KEY, JSON.stringify(map));
        }
      }

      const rawRoster = await AsyncStorage.getItem('@pulsecorp_company_roster_db_v2');
      if (rawRoster) {
        const roster = JSON.parse(rawRoster);
        if (Array.isArray(roster)) {
          await AsyncStorage.setItem(
            '@pulsecorp_company_roster_db_v2',
            JSON.stringify(roster.filter((m) => m.uid !== targetUid)),
          );
        }
      }
      const rawSubmissions = await AsyncStorage.getItem('@pulsecorp_id_submissions_db_v2');
      if (rawSubmissions) {
        const subs = JSON.parse(rawSubmissions);
        if (Array.isArray(subs)) {
          await AsyncStorage.setItem(
            '@pulsecorp_id_submissions_db_v2',
            JSON.stringify(subs.filter((s) => s.uid !== targetUid)),
          );
        }
      }

      const stepKey = getDailyStepStorageKey();
      await Promise.all([
        AsyncStorage.removeItem(ACTIVE_SESSION_KEY),
        AsyncStorage.removeItem(APP_STATE_STORAGE_KEY),
        targetUid ? AsyncStorage.removeItem(workspaceKeyFor(targetUid)) : Promise.resolve(),
        AsyncStorage.removeItem('@pulsecorp_health_permissions_v2'),
        AsyncStorage.removeItem(stepKey),
        targetUid ? AsyncStorage.removeItem(`${stepKey}_${targetUid}`) : Promise.resolve(),
        targetUid ? deleteSecret(passwordSecretKeyFor(targetUid)) : Promise.resolve(),
      ]);
    } catch (err) {
      logWarn('deleteAccount.localCleanup', err);
    }

    communityStore.purgeUserContent(targetUid);
    workspaceUidRef.current = null;
    resetWorkspaceState();
    setUserAuth(null);
    setUserProfile(null);
    profileRef.current = null;
    setEmployee(DEFAULT_EMPLOYEE_PROFILE);
    setMetrics(createZeroBaselineMetrics(DEFAULT_USER_GOALS));
    setUsingOfflineCache(false);
    setOnboardingStep('AUTH');
    return { deleted: true, uid: targetUid };
  }, [employee.email, employee.id, resetWorkspaceState, userAuth?.email, userAuth?.uid, userProfile?.email, userProfile?.uid]);

  // onboarding: body info and company
  const saveBodyInfo = useCallback(
    async (input) => {
      if (!userAuth) throw new Error('Not authenticated.');

      const bmi = calculateBMI(input.weightKg, input.heightCm);
      const bmrKcal = calculateBMR(
        input.weightKg,
        input.heightCm,
        input.age,
        input.gender,
      );
      const strideLengthMeters = calculateStrideLengthMeters(
        input.heightCm,
        input.gender,
      );
      const strideLengthCm = calculateStrideLengthCm(
        input.heightCm,
        input.gender,
      );

      const updated = {
        ...(userProfile || createInitialUserProfile(userAuth.uid, userAuth.email)),
        fullName: input.fullName,
        heightCm: input.heightCm,
        weightKg: input.weightKg,
        gender: input.gender,
        age: input.age,
        dateOfBirth: input.dateOfBirth,
        department: input.department,
        jobTitle: input.jobTitle,
        bmi,
        bmrKcal,
        strideLengthMeters,
        strideLengthCm,
        onboardingCompleted: true,
      };

      await persistUserProfile(updated);
      syncEmployeeStateFromProfile(updated, metrics);

      setOnboardingStep(determineOnboardingStep(userAuth, updated));
    },
    [metrics, persistUserProfile, syncEmployeeStateFromProfile, userAuth, userProfile],
  );

  const selectCompanyForUser = useCallback(
    async (company) => {
      if (!userProfile) throw new Error('Complete your profile info first.');
      if (isCloud) {
        const res = await api.joinCompany(company.id);
        const joined = await applyServerProfile(res.profile);
        syncEmployeeStateFromProfile(joined, metrics);
        return;
      }
      const assigned = await companyService.assignUserToCompany(userProfile, company);
      const updated = {
        ...userProfile,
        companyId: assigned.companyId,
        companyName: assigned.companyName,
        corporateDomain: assigned.corporateDomain,
        verificationStatus: assigned.verificationStatus,
      };
      await persistUserProfile(updated);
      syncEmployeeStateFromProfile(updated, metrics);
      const leaderboard = await companyService.getVerifiedCompanyLeaderboard(company.id);
      setCompanyRoster(leaderboard);
    },
    [applyServerProfile, metrics, persistUserProfile, syncEmployeeStateFromProfile, userProfile],
  );

  const registerAndSelectCompany = useCallback(
    async (name, corporateDomain, industry) => {
      if (!userProfile) throw new Error('Complete your profile info first.');
      if (isCloud) {
        const res = await api.createCompany(name, corporateDomain, industry);
        const list = await api.listCompanies();
        setCompanies(list.companies);
        await selectCompanyForUser(res.company);
        return;
      }
      const created = await companyService.registerCompany(
        name,
        corporateDomain,
        industry,
        userProfile.uid,
      );
      const allCompanies = await companyService.getCompanies();
      setCompanies(allCompanies);
      await selectCompanyForUser(created);
    },
    [selectCompanyForUser, userProfile],
  );

  const submitAndVerifyIdCard = useCallback(
    async (asset, optionalNote) => {
      if (!userProfile || !userProfile.companyId) {
        throw new Error('Select a company before uploading your ID card.');
      }

      if (isCloud) {
        // server mode: upload the photo, HR will review it
        if (!asset?.base64) throw new Error('Could not read the photo data. Please choose the image again.');
        const res = await api.uploadIdCard({
          fileName: asset.fileName,
          mimeType: asset.mimeType,
          width: asset.width,
          height: asset.height,
          note: optionalNote || '',
          imageBase64: asset.base64,
        });
        const uploaded = await saveProfileLocally({ ...(await applyServerProfile(res.profile)), idCardUri: asset.uri });
        syncEmployeeStateFromProfile(uploaded, metrics);
        return {
          status: uploaded.verificationStatus,
          verifiedAt: null,
          rejectionReason: null,
          extractedText: optionalNote ? `Badge ID/Note: ${optionalNote}` : 'Photo uploaded for HR review.',
        };
      }

      const submission = await companyService.submitIdCardUpload(
        userProfile.uid,
        userProfile.companyId,
        asset,
      );

      const underReviewProfile = {
        ...userProfile,
        verificationStatus: 'UNDER_REVIEW',
        idCardUri: submission.uri,
        idCardFileName: asset.fileName,
        idCardDimensions: { width: submission.width, height: submission.height },
        idCardFileSize: submission.fileSize,
        idCardSubmittedAt: submission.submittedAt,
      };
      await persistUserProfile(underReviewProfile);

      const verification = await companyService.verifyEmployeeIdCard(
        userProfile.uid,
        userProfile.companyId,
        underReviewProfile,
        asset,
        optionalNote,
      );

      const finalProfile = {
        ...underReviewProfile,
        verificationStatus: verification.status,
        idCardVerifiedAt: verification.verifiedAt,
        ocrExtractedText: verification.extractedText,
        companyOnboardingCompleted: verification.status !== 'REJECTED',
        idCardVerificationNote:
          verification.status === 'UNDER_REVIEW'
            ? 'ID photo saved locally and marked Under Review for HR.'
            : verification.rejectionReason,
      };
      await persistUserProfile(finalProfile);
      syncEmployeeStateFromProfile(finalProfile, metrics);

      const [allCompanies, leaderboard] = await Promise.all([
        companyService.getCompanies(),
        companyService.getVerifiedCompanyLeaderboard(userProfile.companyId),
      ]);
      setCompanies(allCompanies);
      setCompanyRoster(leaderboard);

      return verification;
    },
    [applyServerProfile, metrics, persistUserProfile, saveProfileLocally, syncEmployeeStateFromProfile, userProfile],
  );

  const advanceFromCompanyVerification = useCallback(async () => {
    if (!userProfile) return;
    const updated = {
      ...userProfile,
      companyOnboardingCompleted: true,
    };
    await persistUserProfile(updated);
    setOnboardingStep(determineOnboardingStep(userAuth, updated));
  }, [persistUserProfile, userAuth, userProfile]);

  const requestAllHealthPermissions = useCallback(async () => {
    setSyncState('requesting_permissions');
    const perms = await healthService.requestAllPermissions();
    setLiveDiagnostics(healthService.getLiveDiagnostics());
    setSyncState('idle');
    return perms;
  }, []);

  const completeHealthPermissionsOnboarding = useCallback(async () => {
    if (!userAuth) return;
    const baseProfile = userProfile || createInitialUserProfile(userAuth.uid, userAuth.email);
    const updated = {
      ...baseProfile,
      healthPermissionsCompleted: true,
    };
    await persistUserProfile(updated);
    const nextStep = determineOnboardingStep(userAuth, updated);
    setOnboardingStep(nextStep);
    await runNativeStoreSync();
  }, [persistUserProfile, runNativeStoreSync, userAuth, userProfile]);

  const forceSyncNow = useCallback(async () => {
    await runNativeStoreSync();
  }, [runNativeStoreSync]);

  const selectedWinningActivity =
    proposedActivities.length > 0
      ? [...proposedActivities].sort((a, b) => b.votesCount - a.votesCount)[0]
      : null;

  const refreshQuote = useCallback(
    (categoryOverride) => {
      if (categoryOverride) setSelectedQuoteCategory(categoryOverride);
      const activeCat = categoryOverride ?? selectedQuoteCategory;
      const pool =
        activeCat === 'All'
          ? MOTIVATIONAL_QUOTES
          : MOTIVATIONAL_QUOTES.filter((q) => q.category === activeCat);
      const list = pool.length > 0 ? pool : MOTIVATIONAL_QUOTES;
      const otherQuotes = list.filter((q) => q.id !== currentQuote.id);
      const source = otherQuotes.length > 0 ? otherQuotes : list;
      const next = source[Math.floor(Math.random() * source.length)];
      setCurrentQuote(next);
    },
    [currentQuote.id, selectedQuoteCategory],
  );

  const toggleFavoriteQuote = useCallback((quoteId) => {
    setFavoriteQuoteIds((prev) =>
      prev.includes(quoteId) ? prev.filter((id) => id !== quoteId) : [...prev, quoteId],
    );
  }, []);

  const unlockDailyGate = useCallback(() => {
    setIsGateUnlocked(true);
  }, []);

  const addWaterIntake = useCallback(
    (amountMl) => {
      const today = getTodayDateKey();
      setHydration((prev) => {
        const base = prev.dateKey === today ? prev.currentMl : 0; // new day = start from 0
        const nextMl = Math.min(Math.max(base + amountMl, 0), 6000);
        const updated = {
          currentMl: nextMl,
          goalMl: goals.hydrationGoalMl,
          glassesCount: Math.round(nextMl / 250),
          lastUpdatedAt: new Date().toISOString(),
          dateKey: today,
        };
        hydrationRef.current = updated;
        const nextHistory = withDayValue(hydrationHistoryRef.current, today, nextMl);
        hydrationHistoryRef.current = nextHistory;
        setHydrationHistory(nextHistory);
        persistWorkspace({ hydration: updated, hydrationHistory: nextHistory });
        if (base < goals.hydrationGoalMl && nextMl >= goals.hydrationGoalMl) {
          addNotification({
            key: `water-goal-${today}`,
            kind: 'goal',
            title: 'Water goal reached',
            body: `You logged ${nextMl} ml of water today.`,
            targetTab: 'home',
          });
        }
        return updated;
      });
      uploadTodayHealth();
    },
    [addNotification, goals.hydrationGoalMl, persistWorkspace, uploadTodayHealth],
  );

  const logWorkoutActivity = useCallback(
    (type, durationMinutes) => {
      const cadenceMap = {
        Walking: 105,
        Running: 155,
        Cycling: 80,
        'Strength Training': 40,
        'Desk Mobility': 45,
        HIIT: 135,
      };
      const cadence = cadenceMap[type] || 100;
      const estimatedSteps = Math.round(cadence * durationMinutes);
      const stride = userProfile?.strideLengthMeters || 0.72;
      const weight = userProfile?.weightKg || 70;
      const estimatedCalories = calculateActiveCaloriesFromSteps(
        estimatedSteps,
        stride,
        weight,
        cadence,
      );

      const newEntry = {
        id: `act-${Date.now()}`,
        type,
        durationMinutes,
        estimatedSteps,
        estimatedCalories,
        timestamp: new Date().toISOString(),
      };

      setActivityLogs((prev) => {
        const next = [newEntry, ...prev];
        persistWorkspace({ activityLogs: next });
        return next;
      });

      // save these steps in today's record so the next sensor sync doesn't drop them
      healthService
        .addManualSteps(userProfile?.uid, estimatedSteps)
        .then(() => runNativeStoreSync())
        .catch((err) => logWarn('workout.save', err));

      setMetrics((prev) => {
        const nextSteps = prev.steps.current + estimatedSteps;
        const nextDist = calculateDistanceKm(nextSteps, stride);
        const nextCal = prev.activeCalories.burnedKcal + estimatedCalories;
        const stepPct = Math.min(
          100,
          Math.round((nextSteps / Math.max(1, goals.dailyStepsGoal)) * 100),
        );
        const calPct = Math.min(
          100,
          Math.round((nextCal / Math.max(1, goals.dailyCaloriesGoal)) * 100),
        );
        return {
          ...prev,
          steps: {
            ...prev.steps,
            current: nextSteps,
            count: nextSteps,
            percentage: stepPct,
            distanceKm: nextDist,
            activeCalories: nextCal,
          },
          activeCalories: {
            burnedKcal: nextCal,
            targetKcal: goals.dailyCaloriesGoal,
            percentage: calPct,
          },
          lastSyncedAt: new Date().toISOString(),
        };
      });
    },
    [
      goals.dailyCaloriesGoal,
      goals.dailyStepsGoal,
      persistWorkspace,
      runNativeStoreSync,
      userProfile?.strideLengthMeters,
      userProfile?.uid,
      userProfile?.weightKg,
    ],
  );

  const toggleJoinChallenge = useCallback(
    (challengeId) => {
      setJoinedChallengeIds((prev) => {
        const next = prev.includes(challengeId)
          ? prev.filter((id) => id !== challengeId)
          : [...prev, challengeId];
        persistWorkspace({ joinedChallengeIds: next });
        return next;
      });
    },
    [persistWorkspace],
  );

  // Settings > Edit profile. returns { ok, error }
  const updateProfileAndGoals = useCallback(
    async (profileUpdate, goalsUpdate) => {
      const nextGoals = { ...goals, ...goalsUpdate };
      if (nextGoals.dailyStepsGoal !== undefined) {
        nextGoals.dailyStepsGoal = Math.max(1000, Math.min(50000, Number(nextGoals.dailyStepsGoal) || 10000));
      }
      try {
        if (userProfile) {
          const nextUserProfile = {
            ...userProfile,
            fullName: profileUpdate.name ?? userProfile.fullName,
            // in server mode the company comes from the workspace you joined
            companyName: isCloud ? userProfile.companyName : profileUpdate.companyName ?? userProfile.companyName,
            jobTitle: profileUpdate.role ?? userProfile.jobTitle,
            department: profileUpdate.department ?? userProfile.department,
          };
          if (isCloud) {
            const res = await api.updateMe({
              ...toServerProfilePatch(nextUserProfile),
              email: profileUpdate.email ?? userProfile.email,
              goals: { dailyStepsGoal: nextGoals.dailyStepsGoal },
            });
            const saved = await applyServerProfile(res.profile);
            syncEmployeeStateFromProfile(saved, metrics);
          } else {
            const saved = await persistUserProfile({
              ...nextUserProfile,
              email: profileUpdate.email ?? userProfile.email,
            });
            syncEmployeeStateFromProfile(saved, metrics);
          }
        }
        setGoals(nextGoals);
        persistWorkspace({ goals: nextGoals });
        return { ok: true };
      } catch (err) {
        logWarn('profile.update', err);
        return { ok: false, error: err?.message || 'Could not save your profile.' };
      }
    },
    [applyServerProfile, goals, metrics, persistUserProfile, persistWorkspace, syncEmployeeStateFromProfile, userProfile],
  );

  const completeMindfulSession = useCallback(
    (minutes, sessionMeta = null) => {
      const safeMins = Math.max(1, Number(minutes) || 2);
      const historyItem = {
        id: `mhist-${Date.now()}`,
        title: sessionMeta?.title || 'Guided Breathing Pause',
        category: sessionMeta?.category || 'Breathing',
        durationMinutes: safeMins,
        completedAt: new Date().toISOString(),
      };
      setMindfulMinutes((prev) => {
        const nextMins = prev + safeMins;
        setMindfulSessionHistory((prevHist) => {
          const nextHist = [historyItem, ...prevHist].slice(0, 30);
          persistWorkspace({
            mindfulMinutes: nextMins,
            mindfulSessionHistory: nextHist,
          });
          mindfulHistoryRef.current = nextHist;
          return nextHist;
        });
        return nextMins;
      });
      uploadTodayHealth();
    },
    [persistWorkspace, uploadTodayHealth],
  );

  const clearMindfulSessionHistory = useCallback(() => {
    setMindfulSessionHistory([]);
    persistWorkspace({ mindfulSessionHistory: [] });
  }, [persistWorkspace]);

  const updatePersonalizationPrefs = useCallback(
    (updates) => {
      setPersonalizationPrefs((prev) => {
        const next = {
          ...prev,
          ...updates,
          visibleHomeMetrics: {
            ...prev.visibleHomeMetrics,
            ...(updates.visibleHomeMetrics || {}),
          },
        };
        persistWorkspace({ personalizationPrefs: next });
        return next;
      });
    },
    [persistWorkspace],
  );

  const createCustomChallenge = useCallback(
    (input) => {
      const cleanTitle = (input.title || '').trim();
      if (!cleanTitle) {
        return { ok: false, error: 'Please enter a challenge title.' };
      }
      const targetVal = Math.max(1, Number(input.targetValue) || 15);
      const durationDays = Math.max(1, Math.min(30, Number(input.durationDays) || 7));
      const category = input.category || 'Active Minutes';
      const unit =
        category === 'Steps'
          ? 'steps'
          : category === 'Hydration'
          ? 'ml'
          : 'mins';
      const newChg = {
        id: `chg-custom-${Date.now()}`,
        title: cleanTitle,
        subtitle:
          (input.subtitle || '').trim() ||
          `Employee-created ${category.toLowerCase()} challenge (${durationDays} days).`,
        category,
        targetLabel: `Goal: ${targetVal.toLocaleString()} ${unit} / day`,
        targetValue: targetVal,
        unit,
        durationDays,
        scope: input.scope || 'PRIVATE_SMALL_TEAM',
        rules:
          (input.rules || '').trim() ||
          'Move at your own pace. Personal progress can remain private.',
        badgeLabel: input.badgeLabel || `${cleanTitle} Finisher`,
        createdBy: employee.name || 'Employee',
      };
      setCustomChallenges((prev) => {
        const next = [newChg, ...prev];
        setJoinedChallengeIds((prevJoined) => {
          const nextJoined = [newChg.id, ...prevJoined];
          persistWorkspace({
            customChallenges: next,
            joinedChallengeIds: nextJoined,
          });
          return nextJoined;
        });
        return next;
      });
      return { ok: true, challenge: newChg };
    },
    [employee.name, persistWorkspace],
  );

  const togglePauseHealthSync = useCallback(() => {
    setHealthSyncPaused((prev) => {
      const next = !prev;
      if (next) {
        healthService.stopRealtimeHardwareStream();
      }
      persistWorkspace({ healthSyncPaused: next });
      return next;
    });
  }, [persistWorkspace]);

  const disconnectHealthSource = useCallback(async () => {
    healthService.stopRealtimeHardwareStream();
    setHealthSyncPaused(true);
    await AsyncStorage.removeItem('@pulsecorp_health_permissions_v2').catch((err) =>
      logWarn('health.disconnect', err),
    );
    await healthService.loadCachedPermissions();
    setLiveDiagnostics(healthService.getLiveDiagnostics());
    persistWorkspace({ healthSyncPaused: true });
  }, [persistWorkspace]);

  // one check-in per day (missing a day doesn't reset the count).
  // returns { ok, alreadyCheckedIn }
  const checkInDailyStreak = useCallback(async () => {
    const today = getTodayDateKey();
    if (lastCheckInDateKey === today) return { ok: true, alreadyCheckedIn: true };
    if (isCloud) {
      try {
        const res = await api.checkIn(today);
        const saved = await applyServerProfile(res.profile);
        syncEmployeeStateFromProfile(saved, metricsRef.current);
        return { ok: true, alreadyCheckedIn: Boolean(res.alreadyCheckedIn) };
      } catch (err) {
        logWarn('checkIn', err);
        return { ok: false, error: err?.message || 'Could not save your check-in.' };
      }
    }
    const current = (employee.currentStreakDays || 0) + 1;
    const longest = Math.max(employee.longestStreakDays || 0, current);
    setEmployee((prev) => ({ ...prev, currentStreakDays: current, longestStreakDays: longest }));
    setLastCheckInDateKey(today);
    persistWorkspace({ streak: { current, longest, lastCheckInDateKey: today } });
    return { ok: true, alreadyCheckedIn: false };
  }, [
    applyServerProfile,
    employee.currentStreakDays,
    employee.longestStreakDays,
    lastCheckInDateKey,
    persistWorkspace,
    syncEmployeeStateFromProfile,
  ]);

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => {
      const next = prev.map((n) => ({ ...n, read: true }));
      persistWorkspace({ notifications: next });
      return next;
    });
  }, [persistWorkspace]);

  // for forum, chat and activities in server mode:
  // update the screen first, then send to the server. if it fails, show the error and reload
  const syncCommunityChange = useCallback(
    (serverCall, onServerResult) => {
      if (!isCloud) return;
      serverCall()
        .then((res) => {
          if (onServerResult) onServerResult(res);
        })
        .catch((err) => {
          logWarn('community.save', err);
          setCommunitySyncError({ message: err?.message || 'Could not save your change.', at: Date.now() });
          refreshCompanyDataFromServer();
        });
    },
    [refreshCompanyDataFromServer],
  );

  const replaceById = (list, oldId, item) => list.map((x) => (x.id === oldId ? item : x));

  const proposeWellnessActivity = useCallback(
    (input) => {
      const newActivity = {
        id: `tmp-act-${Date.now()}`,
        title: input.title.trim(),
        description: input.description.trim() || 'Proposed team wellness session.',
        suggestedTime: input.suggestedTime.trim() || 'Fri · 4:00 PM',
        location: input.location.trim() || 'Company Courtyard',
        category: input.category,
        officeBranch: employee.officeBranch || 'Corporate Workspace',
        proposedById: employee.id,
        proposedByName: employee.name || 'Employee',
        votesCount: 1,
        voterUserIds: [employee.id],
        joinedUserIds: [employee.id],
        createdAt: new Date().toISOString(),
      };
      setProposedActivities((prev) => {
        const next = [newActivity, ...prev];
        persistWorkspace({ proposedActivities: next });
        return next;
      });
      syncCommunityChange(
        () => api.proposeActivity(newActivity),
        (res) => setProposedActivities((prev) => replaceById(prev, newActivity.id, res.activity)),
      );
    },
    [employee.id, employee.name, employee.officeBranch, persistWorkspace, syncCommunityChange],
  );

  const toggleVoteWellnessActivity = useCallback(
    (activityId) => {
      setProposedActivities((prev) => {
        const next = prev.map((act) => {
          if (act.id !== activityId) return act;
          const alreadyVoted = act.voterUserIds.includes(employee.id);
          return {
            ...act,
            votesCount: Math.max(0, act.votesCount + (alreadyVoted ? -1 : 1)),
            voterUserIds: alreadyVoted
              ? act.voterUserIds.filter((uid) => uid !== employee.id)
              : [...act.voterUserIds, employee.id],
          };
        });
        persistWorkspace({ proposedActivities: next });
        return next;
      });
      if (!activityId.startsWith('tmp-')) {
        syncCommunityChange(
          () => api.voteActivity(activityId),
          (res) => setProposedActivities((prev) => replaceById(prev, activityId, res.activity)),
        );
      }
    },
    [employee.id, persistWorkspace, syncCommunityChange],
  );

  const toggleJoinWellnessActivity = useCallback(
    (activityId) => {
      setProposedActivities((prev) => {
        const next = prev.map((act) => {
          if (act.id !== activityId) return act;
          const isJoined = act.joinedUserIds.includes(employee.id);
          const nextJoined = isJoined
            ? act.joinedUserIds.filter((uid) => uid !== employee.id)
            : [...act.joinedUserIds, employee.id];
          return { ...act, joinedUserIds: nextJoined };
        });
        persistWorkspace({ proposedActivities: next });
        return next;
      });
      if (!activityId.startsWith('tmp-')) {
        syncCommunityChange(
          () => api.joinActivity(activityId),
          (res) => setProposedActivities((prev) => replaceById(prev, activityId, res.activity)),
        );
      }
    },
    [employee.id, persistWorkspace, syncCommunityChange],
  );

  // HR only. returns { ok, error }
  const setCompetitionScope = useCallback((scope) => {
    setWalkingCompetition((prev) => ({ ...prev, officeScope: scope }));
  }, []);

  // server mode: only a verified HR admin can end/restart the challenge (server checks too).
  // offline mode: you are the only user, so you can try these buttons
  const canManageCompetition = !isCloud || employee.userRole === 'HR_ADMIN';

  const simulateCompetitionEnd = useCallback(async () => {
    if (isCloud) {
      if (!canManageCompetition) return { ok: false, error: 'Only HR can end the company challenge.' };
      try {
        const res = await api.endCompetition(getTodayDateKey());
        setWalkingCompetition((prev) => ({ ...res.competition, officeScope: prev.officeScope }));
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err?.message || 'Could not end the challenge.' };
      }
    }
    const sorted = [...companyRoster].sort((a, b) => b.todaySteps - a.todaySteps);
    const topWinner = sorted[0];
    setWalkingCompetition((prev) => {
      const next = {
        ...prev,
        endTimeIso: new Date().toISOString(),
        isEnded: true,
        winnerEmployeeId: topWinner?.uid || employee.id,
        winnerEmployeeName: topWinner?.fullName || employee.name,
        winnerSteps: topWinner?.todaySteps ?? metrics.steps.current,
      };
      persistWorkspace({ walkingCompetition: next });
      return next;
    });
    return { ok: true };
  }, [canManageCompetition, companyRoster, employee.id, employee.name, metrics.steps.current, persistWorkspace]);

  const resetCompetitionTimer = useCallback(
    async (title, durationHours, prizeBadge) => {
      const hours = Math.max(1, Number(durationHours) || 48);
      if (isCloud) {
        if (!canManageCompetition) return { ok: false, error: 'Only HR can restart the company challenge.' };
        try {
          const res = await api.startCompetition(title.trim(), hours, prizeBadge.trim());
          setWalkingCompetition((prev) => ({ ...res.competition, officeScope: prev.officeScope }));
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err?.message || 'Could not restart the challenge.' };
        }
      }
      setWalkingCompetition((prev) => {
        const next = makeLocalCompetition({
          officeScope: prev.officeScope,
          title: title.trim() || 'Team Walking Sprint',
          prizeBadge: prizeBadge.trim() || 'Team Pacesetter Badge',
          endTimeIso: new Date(Date.now() + hours * 3600 * 1000).toISOString(),
        });
        persistWorkspace({ walkingCompetition: next });
        return next;
      });
      return { ok: true };
    },
    [canManageCompetition, persistWorkspace],
  );

  const updateHrPrivacyConsent = useCallback(
    async (hrHealthConsent, granularUpdate) => {
      const nextGranular = {
        ...employee.granularConsent,
        ...(granularUpdate || {}),
      };
      setEmployee((prev) => ({ ...prev, hrHealthConsent, granularConsent: nextGranular }));

      if (isCloud) {
        // the server saves the choice and writes an audit log entry
        try {
          const res = await api.updateConsent(hrHealthConsent, nextGranular);
          const saved = await applyServerProfile(res.profile);
          syncEmployeeStateFromProfile(saved, metricsRef.current);
          if (res.auditEntry) {
            setPrivacyAuditLogs((prev) => [
              { ...res.auditEntry, timestamp: formatClockTime(res.auditEntry.createdAt) },
              ...prev,
            ]);
          }
          setDirectoryEmployees((prev) =>
            prev.map((d) => (d.id === employee.id ? { ...d, hrHealthConsent: saved.hrHealthConsent, granularConsent: saved.granularConsent } : d)),
          );
          return { ok: true };
        } catch (err) {
          logWarn('consent.save', err);
          // put the switches back to what the server has
          setEmployee((prev) => ({
            ...prev,
            hrHealthConsent: Boolean(userProfile?.hrHealthConsent),
            granularConsent: userProfile?.granularConsent || prev.granularConsent,
          }));
          return { ok: false, error: err?.message || 'Could not save your privacy choice.' };
        }
      }

      if (userProfile) {
        await persistUserProfile({ ...userProfile, hrHealthConsent, granularConsent: nextGranular });
      }
      setDirectoryEmployees((prev) =>
        prev.map((d) => (d.id === employee.id ? { ...d, hrHealthConsent, granularConsent: nextGranular } : d)),
      );
      const enabled = [
        nextGranular.shareSteps && 'Steps',
        nextGranular.shareHeartRateAndStress && 'Heart Rate & Stress',
        nextGranular.shareSleepAndRecovery && 'Sleep & Readiness',
      ].filter(Boolean);
      const entry = {
        id: `audit-${Date.now()}`,
        action: hrHealthConsent ? 'GRANTED_HR_CONSENT' : 'REVOKED_HR_CONSENT',
        details: hrHealthConsent
          ? `Opted in to share with HR (${enabled.join(', ') || 'No sub-metrics selected'})`
          : 'Opted out of HR health sharing (default private state)',
        timestamp: formatClockTime(),
      };
      setPrivacyAuditLogs((prev) => {
        const next = [entry, ...prev].slice(0, 20);
        persistWorkspace({ privacyAuditLogs: next });
        return next;
      });
      return { ok: true };
    },
    [applyServerProfile, employee.granularConsent, employee.id, persistUserProfile, persistWorkspace, syncEmployeeStateFromProfile, userProfile],
  );

  // HR opens one employee's shared health summary.
  // server mode: the backend checks role, same company and the employee's consent.
  // offline mode: you are never HR, so this is always blocked.
  const inspectEmployeeHealthForHr = useCallback(
    async (targetEmployeeId) => {
      const target = directoryEmployees.find((d) => d.id === targetEmployeeId);
      if (!target) {
        return { allowed: false, status: 404, errorMessage: 'Employee record not found.' };
      }
      if (isCloud) {
        try {
          const res = await api.hrGetEmployeeHealth(targetEmployeeId, getTodayDateKey());
          return { allowed: true, status: 200, employee: res.employee };
        } catch (err) {
          return { allowed: false, status: err?.status || 0, errorMessage: err?.message };
        }
      }
      const check = checkHrAccessOffline({
        requesterRole: employee.userRole,
        targetEmployeeName: target.name,
        targetHrConsent: target.hrHealthConsent,
      });
      return check.allowed
        ? { allowed: true, status: 200, employee: target }
        : { allowed: false, status: check.status, errorMessage: check.message };
    },
    [directoryEmployees, employee.userRole],
  );

  const getCompanyAggregateInsights = useCallback(() => {
    if (isCloud) {
      return (
        aggregateInsights || {
          totalMembers: directoryEmployees.length,
          optedInCount: directoryEmployees.filter((e) => e.hrHealthConsent).length,
          minGroupSizeRequired: MIN_AGGREGATE_GROUP_SIZE,
          meetsMinimumGroupSize: false,
          avgSteps: null,
        }
      );
    }
    const optedInMembers = directoryEmployees.filter((e) => e.hrHealthConsent);
    const totalMembers = directoryEmployees.length;
    const meetsMinimumGroupSize = optedInMembers.length >= MIN_AGGREGATE_GROUP_SIZE;
    const avgSteps = meetsMinimumGroupSize
      ? Math.round(
          optedInMembers.reduce((sum, e) => sum + (e.metrics?.steps || 0), 0) /
            Math.max(1, optedInMembers.length),
        )
      : null;
    return {
      totalMembers,
      optedInCount: optedInMembers.length,
      minGroupSizeRequired: MIN_AGGREGATE_GROUP_SIZE,
      meetsMinimumGroupSize,
      avgSteps,
    };
  }, [aggregateInsights, directoryEmployees]);

  // community: rules, block, report
  const acceptUgcRules = useCallback(() => {
    setUgcRulesAccepted(true);
    communityStore.acceptUgcRules();
    persistWorkspace({ ugcRulesAccepted: true });
  }, [persistWorkspace]);

  const blockCommunityUser = useCallback(
    (targetUserId, targetUserName = 'User') => {
      if (!targetUserId || targetUserId === employee.id || String(targetUserId).startsWith('anonymous-')) return false;
      communityStore.blockUser(targetUserId);
      setBlockedUsers((prev) => {
        if (prev.some((u) => u.id === targetUserId)) return prev;
        const next = [...prev, { id: targetUserId, name: targetUserName, blockedAt: new Date().toISOString() }];
        persistWorkspace({ blockedUsers: next });
        return next;
      });
      return true;
    },
    [employee.id, persistWorkspace],
  );

  const unblockCommunityUser = useCallback(
    (targetUserId) => {
      communityStore.unblockUser(targetUserId);
      setBlockedUsers((prev) => {
        const next = prev.filter((u) => u.id !== targetUserId);
        persistWorkspace({ blockedUsers: next });
        return next;
      });
      if (isCloud) setTimeout(() => refreshCompanyDataFromServer(), 500);
      return true;
    },
    [persistWorkspace, refreshCompanyDataFromServer],
  );

  const reportCommunityContent = useCallback(
    ({ targetId, targetType = 'POST', authorId, authorName, reason, details = '' }) => {
      const res = communityStore.reportContent({ targetId, targetType, authorId, authorName, reason, details });
      if (!res.ok) return res;
      setModerationReports((prev) => {
        const next = [res.report, ...prev];
        persistWorkspace({ moderationReports: next });
        return next;
      });
      // hide the reported post/message right away
      if (targetType === 'FORUM_POST') {
        setForumPosts((prev) => {
          const next = prev.filter((p) => p.id !== targetId);
          persistWorkspace({ forumPosts: next });
          return next;
        });
      } else if (targetType === 'CHAT_MESSAGE') {
        setChatMessages((prev) => {
          const next = prev.filter((m) => m.id !== targetId);
          persistWorkspace({ chatMessages: next });
          return next;
        });
      }
      return res;
    },
    [persistWorkspace],
  );

  const sendChatMessage = useCallback(
    (roomId, text) => {
      if (!ugcRulesAccepted) {
        return { ok: false, requiresUgcAcceptance: true, error: 'Please accept the Community Guidelines before sending messages.' };
      }
      const trimmed = (text || '').trim();
      if (!trimmed) return { ok: false, error: 'Message cannot be empty.' };
      if (trimmed.length > 2000) return { ok: false, error: 'Messages can be at most 2000 characters.' };
      const now = Date.now();
      if (now - lastUgcActionMsRef.current < 1200) {
        return { ok: false, error: 'Please wait a moment before sending another message.' };
      }
      lastUgcActionMsRef.current = now;

      const initials =
        (employee.name || 'U')
          .split(' ')
          .map((p) => p[0])
          .join('')
          .slice(0, 2)
          .toUpperCase() || 'US';
      const newMsg = {
        id: `tmp-msg-${now}`,
        roomId,
        senderId: employee.id,
        senderName: employee.name || 'Employee',
        senderInitials: initials,
        senderOffice: employee.officeBranch || 'Corporate Workspace',
        text: trimmed,
        createdAt: new Date(now).toISOString(),
        timestamp: formatClockTime(now),
        readByCount: 1,
      };
      setChatMessages((prev) => {
        const next = [...prev, newMsg];
        persistWorkspace({ chatMessages: next });
        return next;
      });
      syncCommunityChange(
        () => api.sendChatMessage(roomId, trimmed),
        (res) =>
          setChatMessages((prev) =>
            replaceById(prev, newMsg.id, { ...res.message, timestamp: formatClockTime(res.message.createdAt) }),
          ),
      );
      return { ok: true, message: newMsg };
    },
    [employee.id, employee.name, employee.officeBranch, persistWorkspace, syncCommunityChange, ugcRulesAccepted],
  );

  const createForumPost = useCallback(
    (input) => {
      if (!ugcRulesAccepted) {
        return { ok: false, requiresUgcAcceptance: true, error: 'Please accept the Community Guidelines before publishing a post.' };
      }
      if (!(input.title || '').trim()) return { ok: false, error: 'Please add a title.' };
      const now = Date.now();
      if (now - lastUgcActionMsRef.current < 2000) {
        return { ok: false, error: 'Please wait a moment before creating another post.' };
      }
      lastUgcActionMsRef.current = now;

      const newPost = {
        id: `tmp-post-${now}`,
        kind: input.kind,
        category: input.category,
        title: input.title.trim(),
        body: (input.body || '').trim(),
        authorId: employee.id,
        authorName: input.isAnonymous ? 'Anonymous Colleague' : employee.name || 'Employee',
        authorOffice: employee.officeBranch || 'Corporate Workspace',
        isAnonymous: Boolean(input.isAnonymous),
        isMine: true,
        upvotes: 1,
        upvotedByIds: [employee.id],
        acceptedReplyId: null,
        replies: [],
        createdAt: new Date(now).toISOString(),
      };
      setForumPosts((prev) => {
        const next = [newPost, ...prev];
        persistWorkspace({ forumPosts: next });
        return next;
      });
      syncCommunityChange(
        () =>
          api.createForumPost({
            kind: newPost.kind,
            category: newPost.category,
            title: newPost.title,
            body: newPost.body,
            isAnonymous: newPost.isAnonymous,
          }),
        (res) => setForumPosts((prev) => replaceById(prev, newPost.id, res.post)),
      );
      return { ok: true, post: newPost };
    },
    [employee.id, employee.name, employee.officeBranch, persistWorkspace, syncCommunityChange, ugcRulesAccepted],
  );

  const upvoteForumPost = useCallback(
    (postId) => {
      setForumPosts((prev) => {
        const next = prev.map((post) => {
          if (post.id !== postId) return post;
          const hasUpvoted = post.upvotedByIds.includes(employee.id);
          return {
            ...post,
            upvotes: hasUpvoted ? Math.max(0, post.upvotes - 1) : post.upvotes + 1,
            upvotedByIds: hasUpvoted
              ? post.upvotedByIds.filter((id) => id !== employee.id)
              : [...post.upvotedByIds, employee.id],
          };
        });
        persistWorkspace({ forumPosts: next });
        return next;
      });
      if (!postId.startsWith('tmp-')) {
        syncCommunityChange(
          () => api.upvoteForumPost(postId),
          (res) => setForumPosts((prev) => replaceById(prev, postId, res.post)),
        );
      }
    },
    [employee.id, persistWorkspace, syncCommunityChange],
  );

  const addForumReply = useCallback(
    (postId, content) => {
      if (!ugcRulesAccepted) {
        return { ok: false, requiresUgcAcceptance: true, error: 'Please accept the Community Guidelines before posting a reply.' };
      }
      const trimmed = (content || '').trim();
      if (!trimmed) return { ok: false, error: 'Reply cannot be empty.' };
      if (trimmed.length > 2000) return { ok: false, error: 'Replies can be at most 2000 characters.' };
      setForumPosts((prev) => {
        const next = prev.map((post) => {
          if (post.id !== postId) return post;
          return {
            ...post,
            replies: [
              ...post.replies,
              {
                id: `tmp-reply-${Date.now()}`,
                postId,
                authorId: employee.id,
                authorName: employee.name || 'Employee',
                authorOffice: employee.officeBranch || 'Corporate Workspace',
                content: trimmed,
                upvotes: 1,
                upvotedByIds: [employee.id],
                isAcceptedSolution: false,
                createdAt: new Date().toISOString(),
              },
            ],
          };
        });
        persistWorkspace({ forumPosts: next });
        return next;
      });
      if (!postId.startsWith('tmp-')) {
        syncCommunityChange(
          () => api.replyToForumPost(postId, trimmed),
          (res) => setForumPosts((prev) => replaceById(prev, postId, res.post)),
        );
      }
      return { ok: true };
    },
    [employee.id, employee.name, employee.officeBranch, persistWorkspace, syncCommunityChange, ugcRulesAccepted],
  );

  const upvoteForumReply = useCallback(
    (postId, replyId) => {
      setForumPosts((prev) => {
        const next = prev.map((post) => {
          if (post.id !== postId) return post;
          return {
            ...post,
            replies: post.replies.map((r) => {
              if (r.id !== replyId) return r;
              const already = r.upvotedByIds.includes(employee.id);
              return {
                ...r,
                upvotes: already ? Math.max(0, r.upvotes - 1) : r.upvotes + 1,
                upvotedByIds: already
                  ? r.upvotedByIds.filter((id) => id !== employee.id)
                  : [...r.upvotedByIds, employee.id],
              };
            }),
          };
        });
        persistWorkspace({ forumPosts: next });
        return next;
      });
      if (!postId.startsWith('tmp-') && !replyId.startsWith('tmp-')) {
        syncCommunityChange(
          () => api.upvoteForumReply(postId, replyId),
          (res) => setForumPosts((prev) => replaceById(prev, postId, res.post)),
        );
      }
    },
    [employee.id, persistWorkspace, syncCommunityChange],
  );

  // only the person who asked can pick the best answer
  const markReplyAsAcceptedSolution = useCallback(
    (postId, replyId) => {
      const target = forumPosts.find((p) => p.id === postId);
      if (!target || (target.authorId !== employee.id && !target.isMine)) {
        return { ok: false, error: 'Only the author of the question can mark the accepted answer.' };
      }
      setForumPosts((prev) => {
        const next = prev.map((post) => {
          if (post.id !== postId) return post;
          const isTogglingOff = post.acceptedReplyId === replyId;
          return {
            ...post,
            acceptedReplyId: isTogglingOff ? null : replyId,
            replies: post.replies.map((r) => ({ ...r, isAcceptedSolution: !isTogglingOff && r.id === replyId })),
          };
        });
        persistWorkspace({ forumPosts: next });
        return next;
      });
      if (!postId.startsWith('tmp-') && !replyId.startsWith('tmp-')) {
        syncCommunityChange(
          () => api.setAcceptedReply(postId, replyId),
          (res) => setForumPosts((prev) => replaceById(prev, postId, res.post)),
        );
      }
      return { ok: true };
    },
    [employee.id, forumPosts, persistWorkspace, syncCommunityChange],
  );

  // account security (server mode)
  const changePassword = useCallback(async (currentPassword, newPassword) => {
    if (!isCloud) return { ok: false, error: 'Password changes need the PulseCorp server.' };
    try {
      const res = await api.changePassword(currentPassword, newPassword);
      // all old tokens are now invalid, keep this phone logged in with the new one
      await authSession.save(res.token);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not change your password.' };
    }
  }, []);

  const logoutEverywhere = useCallback(async () => {
    if (!isCloud) return { ok: false, error: 'This needs the PulseCorp server.' };
    try {
      await api.logoutEverywhere();
      await logout();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not sign out other devices.' };
    }
  }, [logout]);

  // profile photo
  // source: 'library' or 'camera'. returns { ok, cancelled, error }
  const updateProfilePhoto = useCallback(
    async (source = 'library') => {
      if (!userProfile) return { ok: false, error: 'Please log in first.' };
      try {
        const photo = await pickProfilePhoto(source);
        if (!photo) return { ok: false, cancelled: true };
        if (isCloud) {
          const res = await api.uploadAvatar(photo.mimeType, photo.base64);
          const saved = await applyServerProfile(res.profile);
          syncEmployeeStateFromProfile(saved, metricsRef.current);
        } else {
          // offline mode: keep the small photo inside the saved profile on this phone
          const saved = await saveProfileLocally({ ...userProfile, photoUrl: photo.dataUri });
          syncEmployeeStateFromProfile(saved, metricsRef.current);
        }
        return { ok: true };
      } catch (err) {
        logWarn('profile.photo', err);
        return { ok: false, error: err?.message || 'Could not update your photo.' };
      }
    },
    [applyServerProfile, saveProfileLocally, syncEmployeeStateFromProfile, userProfile],
  );

  const removeProfilePhoto = useCallback(async () => {
    if (!userProfile) return { ok: false, error: 'Please log in first.' };
    try {
      if (isCloud) {
        const res = await api.deleteAvatar();
        await applyServerProfile(res.profile);
      } else {
        await saveProfileLocally({ ...userProfile, photoUrl: null });
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not remove your photo.' };
    }
  }, [applyServerProfile, saveProfileLocally, userProfile]);

  // HR: ID card review
  const listPendingIdCards = useCallback(async () => {
    if (!isCloud) return { ok: false, error: 'ID review needs the PulseCorp server.' };
    try {
      const res = await api.hrListIdCards();
      return { ok: true, submissions: res.submissions };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not load pending ID cards.' };
    }
  }, []);

  const loadIdCardImage = useCallback(async (userId) => {
    try {
      const res = await api.hrGetIdCardImage(userId);
      return { ok: true, uri: `data:${res.mimeType};base64,${res.base64}` };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not load the ID photo.' };
    }
  }, []);

  const reviewIdCard = useCallback(async (userId, status) => {
    try {
      await api.hrReviewIdCard(userId, status);
      refreshCompanyDataFromServer();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not save the review.' };
    }
  }, [refreshCompanyDataFromServer]);

  const blockedIdSet = new Set(blockedUsers.map((u) => u.id));
  const visibleForumPosts = forumPosts.filter((p) => !blockedIdSet.has(p.authorId));
  const visibleChatMessages = chatMessages.filter((m) => !blockedIdSet.has(m.senderId));

  return (
    <WellnessContext.Provider
      value={{
        userProfile,
        onboardingStep,
        setOnboardingStep,
        companies,
        companyRoster,
        liveDiagnostics,
        // true = server + MongoDB, false = this phone only
        isCloudMode: isCloud,
        serverUrl: API_BASE_URL,
        usingOfflineCache,
        signUpWithEmail,
        loginWithEmail,
        logout,
        changePassword,
        logoutEverywhere,
        updateProfilePhoto,
        removeProfilePhoto,
        listPendingIdCards,
        loadIdCardImage,
        reviewIdCard,
        deleteAccount,
        saveBodyInfo,
        selectCompanyForUser,
        registerAndSelectCompany,
        submitAndVerifyIdCard,
        advanceFromCompanyVerification,
        requestAllHealthPermissions,
        completeHealthPermissionsOnboarding,
        forceSyncNow,

        employee,
        metrics,
        syncState,
        isSyncing:
          syncState === 'requesting_permissions' ||
          syncState === 'reading_records' ||
          syncState === 'updating_profile',
        isGateUnlocked,
        activeTab,
        setActiveTab,
        moveSubTab,
        currentQuote,
        selectedQuoteCategory,
        favoriteQuoteIds,
        goals,
        setStepGoal,
        hydration,
        activityLogs,
        joinedChallengeIds,
        customChallenges,
        createCustomChallenge,
        mindfulMinutes,
        mindfulSessionHistory,
        clearMindfulSessionHistory,
        personalizationPrefs,
        updatePersonalizationPrefs,
        healthSyncPaused,
        togglePauseHealthSync,
        disconnectHealthSource,
        notifications: notifications.map((n) => ({ ...n, timeAgo: formatRelativeTime(n.createdAt) })),
        notificationPrefs,
        updateNotificationPrefs,
        hasCheckedInToday: lastCheckInDateKey === getTodayDateKey(),
        directoryEmployees,
        proposedActivities,
        selectedWinningActivity,
        walkingCompetition: {
          ...walkingCompetition,
          isEnded: walkingCompetition.isEnded || secondsUntil(walkingCompetition.endTimeIso) === 0,
        },
        // last 7 days for the weekly recap (utils/weeklySummary.js)
        weeklySummary: computeWeeklySummary({
          weeklyTrend: metrics.steps.weeklyTrend,
          serverDays: serverDailyMetrics,
          hydrationHistory,
          mindfulHistory: mindfulSessionHistory,
          activityLogs,
          dailyStepsGoal: goals.dailyStepsGoal,
        }),
        reminderStatus,
        appBooting,
        // mindful minutes today (mindfulMinutes is the all-time total)
        mindfulMinutesToday: mindfulSessionHistory
          .filter((s) => getTodayDateKey(new Date(s.completedAt)) === getTodayDateKey())
          .reduce((sum, s) => sum + (Number(s.durationMinutes) || 0), 0),
        canManageCompetition,
        communitySyncError,
        privacyAuditLogs,
        chatRooms,
        chatMessages: visibleChatMessages,
        forumPosts: visibleForumPosts,
        ugcRulesAccepted,
        acceptUgcRules,
        blockedUsers,
        blockCommunityUser,
        unblockCommunityUser,
        moderationReports,
        reportCommunityContent,
        getCompanyAggregateInsights,
        unlockDailyGate,
        refreshQuote,
        toggleFavoriteQuote,
        addWaterIntake,
        logWorkoutActivity,
        toggleJoinChallenge,
        updateProfileAndGoals,
        completeMindfulSession,
        checkInDailyStreak,
        markAllNotificationsRead,
        proposeWellnessActivity,
        toggleVoteWellnessActivity,
        toggleJoinWellnessActivity,
        setCompetitionScope,
        simulateCompetitionEnd,
        resetCompetitionTimer,
        updateHrPrivacyConsent,
        inspectEmployeeHealthForHr,
        sendChatMessage,
        createForumPost,
        upvoteForumPost,
        addForumReply,
        upvoteForumReply,
        markReplyAsAcceptedSolution,
      }}
    >
      {children}
    </WellnessContext.Provider>
  );
};

export function useWellness() {
  const ctx = useContext(WellnessContext);
  if (!ctx) {
    throw new Error('useWellness must be used within a WellnessProvider');
  }
  return ctx;
}
