// Turns database documents into the JSON the app uses.
// also decides what NOT to send (password hash, other people's emails...).

const { avatarUrlFor } = require('./avatarUrl');

function initialsOf(name, fallback = 'US') {
  const value = String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  return value || fallback;
}

function displayName(user) {
  if (!user) return 'Former member';
  return user.fullName || String(user.email || '').split('@')[0] || 'Member';
}

const iso = (d) => (d ? new Date(d).toISOString() : null);

// my full profile (userProfile in the app)
function toProfile(user, company) {
  return {
    uid: String(user._id),
    email: user.email,
    role: user.role,
    fullName: user.fullName,
    department: user.department,
    jobTitle: user.jobTitle,
    heightCm: user.heightCm,
    weightKg: user.weightKg,
    age: user.age,
    gender: user.gender,
    dateOfBirth: user.dateOfBirth,
    bmi: user.bmi,
    bmrKcal: user.bmrKcal,
    strideLengthMeters: user.strideLengthMeters,
    strideLengthCm: user.strideLengthCm,
    companyId: user.companyId ? String(user.companyId) : null,
    companyName: company ? company.name : '',
    corporateDomain: company ? company.corporateDomain : '',
    verificationStatus: user.verificationStatus,
    idCardFileName: user.idCard?.fileName || null,
    idCardDimensions:
      user.idCard?.width && user.idCard?.height
        ? { width: user.idCard.width, height: user.idCard.height }
        : null,
    idCardFileSize: user.idCard?.fileSize || null,
    idCardSubmittedAt: iso(user.idCard?.submittedAt),
    idCardVerifiedAt: user.verificationStatus === 'VERIFIED' ? iso(user.idCard?.reviewedAt) : null,
    idCardVerificationNote: user.idCard?.reviewNote || null,
    hrHealthConsent: Boolean(user.consent?.hrHealthConsent),
    granularConsent: {
      shareSteps: Boolean(user.consent?.shareSteps),
      shareHeartRateAndStress: Boolean(user.consent?.shareHeartRateAndStress),
      shareSleepAndRecovery: Boolean(user.consent?.shareSleepAndRecovery),
    },
    goals: {
      dailyStepsGoal: user.goals?.dailyStepsGoal ?? 10000,
      dailyCaloriesGoal: user.goals?.dailyCaloriesGoal ?? 600,
      hydrationGoalMl: user.goals?.hydrationGoalMl ?? 2500,
      sleepHoursGoal: user.goals?.sleepHoursGoal ?? 8,
    },
    onboardingCompleted: user.onboardingCompleted,
    healthPermissionsCompleted: user.healthPermissionsCompleted,
    companyOnboardingCompleted: user.companyOnboardingCompleted,
    ugcRulesAcceptedAt: iso(user.ugcRulesAcceptedAt),
    hideFromLeaderboard: Boolean(user.hideFromLeaderboard),
    photoUrl: avatarUrlFor(user),
    streak: {
      current: user.streak?.current || 0,
      longest: user.streak?.longest || 0,
      lastCheckInDateKey: user.streak?.lastCheckInDateKey || '',
    },
    createdAt: iso(user.createdAt),
  };
}

// what others can see about a user (no email, no health data)
function toPublicCard(user, companyName) {
  if (!user) {
    return {
      id: 'deleted-user',
      username: 'former.member',
      full_name: 'Former member',
      avatar_url: 'FM',
      photo_url: null,
      company_name: '',
      role_title: '',
      seniority_tier: 'MID',
      vibe_status: '',
      streak_count: 0,
      interests: [],
      is_online: false,
      is_demo: false,
      created_at: null,
    };
  }
  const name = displayName(user);
  return {
    id: String(user._id),
    username: name.toLowerCase().replace(/\s+/g, '.'),
    full_name: name,
    avatar_url: initialsOf(name),
    photo_url: avatarUrlFor(user),
    company_name: companyName || '',
    role_title: user.jobTitle || 'Employee',
    seniority_tier: 'MID',
    vibe_status: user.department ? `${user.department} team` : 'PulseCorp member',
    streak_count: user.streak?.current || 0,
    interests: [],
    is_online: false,
    is_demo: false,
    created_at: iso(user.createdAt),
  };
}

// the 7 date keys ending at endDateKey, oldest first
function lastNDateKeys(endDateKey, n = 7) {
  const [y, m, d] = endDateKey.split('-').map(Number);
  const keys = [];
  for (let i = n - 1; i >= 0; i -= 1) {
    const day = new Date(Date.UTC(y, m - 1, d - i));
    keys.push(day.toISOString().slice(0, 10));
  }
  return keys;
}

module.exports = { toProfile, toPublicCard, initialsOf, displayName, iso, lastNDateKeys };
