// Default settings and fixed data used by WellnessContext and the screens.
import { createZeroBaselineMetrics, DEFAULT_USER_GOALS } from '../services/healthService';

// which settings switch turns each kind of notification on/off
export const NOTIFICATION_PREF_FOR = {
  reminder: 'dailyCheckInReminders',
  goal: 'dailyCheckInReminders',
  team: 'teamActivityUpdates',
  community: 'communityReplies',
};

export const DEFAULT_NOTIFICATION_PREFS = {
  dailyCheckInReminders: true,
  teamActivityUpdates: true,
  communityReplies: false,
};

export const DEFAULT_PERSONALIZATION_PREFS = {
  wellnessFocus: 'balanced', // 'balanced' | 'movement' | 'calm' | 'hydration'
  preferredReminderTime: '12:30 PM',
  reminderFrequency: 'daily', // 'daily' | 'weekly' | 'paused'
  showStreaksAndCheckIns: true,
  showLeaderboardRankings: true,
  showSocialPrompts: true,
  keepChallengeProgressPrivate: false,
  visibleHomeMetrics: {
    steps: true,
    hydration: true,
    mindful: true,
    heartRate: false,
    sleep: false,
    weeklyRecap: true,
    teamUpdates: true,
  },
};

export const DEFAULT_CUSTOM_CHALLENGES = [
  {
    id: 'chg-active-mins-team',
    title: '⏱ 20 Active Minutes',
    subtitle: 'Walk, stretch or cycle.',
    category: 'Active Minutes',
    targetLabel: 'Goal: 20 active mins / day',
    targetValue: 20,
    unit: 'mins',
    durationDays: 7,
    scope: 'PRIVATE_SMALL_TEAM',
    rules: 'Any movement counts.',
    badgeLabel: 'Consistent Mover Badge',
    createdBy: 'PulseCorp Wellness',
  },
];

export const MINDFUL_SESSIONS_LIBRARY = [
  {
    id: 'mind-box-2m',
    title: '2-Min Box Breathing Reset',
    category: 'Breathing',
    durationMinutes: 2,
    kind: 'QUICK_RESET',
    subtitle: 'Calm your mind between meetings.',
    guidanceSteps: [
      '🪑 Sit and relax your shoulders',
      '⬆️ Breathe in · 4 s',
      '⏸ Hold · 4 s',
      '⬇️ Breathe out · 4 s',
    ],
  },
  {
    id: 'mind-stress-1m',
    title: '1-Min Stress Reset Breath',
    category: 'Stress Reset',
    durationMinutes: 1,
    kind: 'QUICK_RESET',
    subtitle: 'A fast calm-down for busy moments.',
    guidanceSteps: [
      '👃 Deep breath in, then one small extra sip',
      '👄 Long, slow breath out',
      '🙆 Drop your shoulders',
    ],
  },
  {
    id: 'mind-focus-5m',
    title: '5-Min Deep Focus Anchor',
    category: 'Focus',
    durationMinutes: 5,
    kind: 'GUIDED_SESSION',
    subtitle: 'Clear your head before big work.',
    guidanceSteps: [
      '📵 Phone face down, close extra tabs',
      '🎯 Pick ONE task',
      '🌬️ Breathe in 4 s, out 4 s',
      '💭 Mind wanders? Come back to the breath',
    ],
  },
  {
    id: 'mind-stretch-5m',
    title: '5-Min Neck, Shoulder & Desk Stretch',
    category: 'Desk Stretch',
    durationMinutes: 5,
    kind: 'GUIDED_SESSION',
    subtitle: 'Undo desk stiffness.',
    guidanceSteps: [
      '🔄 Roll shoulders back 5×, forward 5×',
      '↔️ Ear to shoulder, 15 s each side',
      '🙆 Open your chest, arms wide',
      '👐 Stand up, shake your wrists',
    ],
  },
  {
    id: 'mind-winddown-10m',
    title: '10-Min Post-Workday Wind-Down',
    category: 'Wind-Down',
    durationMinutes: 10,
    kind: 'GUIDED_SESSION',
    subtitle: 'Leave work stress at work.',
    guidanceSteps: [
      '✅ Write 1–2 wins from today',
      '📝 Write tomorrow’s first step',
      '🌙 Breathe slowly, switch off',
    ],
  },
];

// fake coworkers for offline mode (in server mode they come from the backend)
export const SAMPLE_DIRECTORY_COWORKERS = [
  {
    id: 'demo-emp-rohan',
    employeeCode: 'DEMO-01',
    name: 'Rohan Mehta (Demo Sample)',
    email: 'rohan.demo@example.com',
    role: 'Product Engineer',
    userRole: 'EMPLOYEE',
    officeBranch: 'Bengaluru HQ',
    department: 'Engineering',
    isDemo: true,
    hrHealthConsent: false,
    granularConsent: {
      shareSteps: false,
      shareHeartRateAndStress: false,
      shareSleepAndRecovery: false,
    },
    lastSyncedAt: 'Demo sample',
    metrics: {
      steps: 6420,
      stepsGoal: 10000,
      bpm: 72,
      restingBpm: 64,
      stressLabel: 'Optimal',
      sleepHours: '7h 20m',
      deepSleepMinutes: 85,
      remSleepMinutes: 95,
      readinessScore: 84,
      spo2Percentage: 98,
      activeKcal: 310,
      hourlyBpmSeries: [68, 72, 75, 71, 72],
    },
  },
  {
    id: 'demo-emp-ananya',
    employeeCode: 'DEMO-02',
    name: 'Ananya Rao (Demo Sample · Opted In)',
    email: 'ananya.demo@example.com',
    role: 'UX Researcher',
    userRole: 'EMPLOYEE',
    officeBranch: 'Bengaluru HQ',
    department: 'Design & Creative',
    isDemo: true,
    hrHealthConsent: true,
    granularConsent: {
      shareSteps: true,
      shareHeartRateAndStress: true,
      shareSleepAndRecovery: true,
    },
    lastSyncedAt: 'Demo sample',
    metrics: {
      steps: 8150,
      stepsGoal: 10000,
      bpm: 70,
      restingBpm: 62,
      stressLabel: 'Low Rest',
      sleepHours: '7h 45m',
      deepSleepMinutes: 95,
      remSleepMinutes: 105,
      recoveryScore: 88,
      readinessScore: 88,
      spo2Percentage: 98,
      activeKcal: 390,
      hourlyBpmSeries: [65, 69, 74, 70, 68],
    },
  },
];

export const DEFAULT_EMPLOYEE_PROFILE = {
  id: '',
  employeeCode: '',
  name: '',
  email: '',
  role: '',
  userRole: 'EMPLOYEE',
  companyId: null,
  companyName: '',
  officeBranch: '',
  department: 'Engineering',
  tier: 'Bronze Associate',
  avatarUrl: '',
  currentStreakDays: 0,
  longestStreakDays: 0,
  readinessScore: 0,
  readinessState: 'Awaiting Wearable Sync',
  hrHealthConsent: false,
  granularConsent: {
    shareSteps: false,
    shareHeartRateAndStress: false,
    shareSleepAndRecovery: false,
  },
  competitionTrophies: [],
  verificationStatus: 'PENDING_ID_UPLOAD',
};

export const INITIAL_HEALTH_METRICS = createZeroBaselineMetrics(DEFAULT_USER_GOALS, 'uninitialized');

export const MOTIVATIONAL_QUOTES = [
  {
    id: 'q-01',
    quote: 'Progress isn’t always a leap. Sometimes, it’s a deep breath.',
    author: 'Your Daily Pause',
    category: 'Resilience',
    readinessTag: 'Mindful Balance',
  },
  {
    id: 'q-02',
    quote: 'Small daily habits compound into extraordinary calm and creative clarity.',
    author: 'Your Daily Pause',
    category: 'Discipline',
    readinessTag: 'Steady Momentum',
  },
  {
    id: 'q-03',
    quote: 'Protect your energy like your most valuable studio asset.',
    author: 'Your Daily Pause',
    category: 'Peak Energy',
    readinessTag: 'Creative Flow',
  },
  {
    id: 'q-04',
    quote: 'Rest is not the absence of ambition; it is the foundation of sustainable craft.',
    author: 'Your Daily Pause',
    category: 'Stoic Focus',
    readinessTag: 'Deep Recovery',
  },
  {
    id: 'q-05',
    quote: 'Great teams move together — one mindful step, one honest check-in at a time.',
    author: 'Your Daily Pause',
    category: 'Leadership',
    readinessTag: 'Team Harmony',
  },
];
