const { Schema, model } = require('mongoose');

const VERIFICATION_STATUSES = ['PENDING_ID_UPLOAD', 'UNDER_REVIEW', 'VERIFIED', 'REJECTED'];

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    // bcrypt hash. select: false = not returned unless we ask for it
    passwordHash: { type: String, required: true, select: false },

    // role is only changed by scripts/make-hr-admin.js
    role: { type: String, enum: ['EMPLOYEE', 'HR_ADMIN'], default: 'EMPLOYEE' },

    // +1 on password change / "log out everywhere", so old tokens stop working
    tokenVersion: { type: Number, default: 0 },

    fullName: { type: String, default: '', trim: true, maxlength: 120 },
    department: { type: String, default: 'Engineering', trim: true, maxlength: 80 },
    jobTitle: { type: String, default: '', trim: true, maxlength: 80 },

    // body info (for stride length and calories)
    heightCm: { type: Number, default: 0, min: 0, max: 260 },
    weightKg: { type: Number, default: 0, min: 0, max: 400 },
    age: { type: Number, default: 0, min: 0, max: 120 },
    gender: { type: String, enum: ['male', 'female', 'other'], default: 'male' },
    dateOfBirth: { type: String, default: '', maxlength: 20 },
    bmi: { type: Number, default: 0 },
    bmrKcal: { type: Number, default: 0 },
    strideLengthMeters: { type: Number, default: 0 },
    strideLengthCm: { type: Number, default: 0 },

    companyId: { type: Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    verificationStatus: { type: String, enum: VERIFICATION_STATUSES, default: 'PENDING_ID_UPLOAD' },
    idCard: {
      fileName: { type: String, default: null },
      mimeType: { type: String, default: null },
      width: { type: Number, default: null },
      height: { type: Number, default: null },
      fileSize: { type: Number, default: null },
      note: { type: String, default: '' },
      submittedAt: { type: Date, default: null },
      reviewedAt: { type: Date, default: null },
      reviewNote: { type: String, default: null },
    },

    // sharing health data with HR is off by default
    consent: {
      hrHealthConsent: { type: Boolean, default: false },
      shareSteps: { type: Boolean, default: false },
      shareHeartRateAndStress: { type: Boolean, default: false },
      shareSleepAndRecovery: { type: Boolean, default: false },
    },

    goals: {
      dailyStepsGoal: { type: Number, default: 10000, min: 1000, max: 50000 },
      dailyCaloriesGoal: { type: Number, default: 600, min: 50, max: 5000 },
      hydrationGoalMl: { type: Number, default: 2500, min: 500, max: 10000 },
      sleepHoursGoal: { type: Number, default: 8, min: 3, max: 14 },
    },

    onboardingCompleted: { type: Boolean, default: false },
    healthPermissionsCompleted: { type: Boolean, default: false },
    companyOnboardingCompleted: { type: Boolean, default: false },

    ugcRulesAcceptedAt: { type: Date, default: null },
    hideFromLeaderboard: { type: Boolean, default: false },
    // profile photo: hasAvatar says if there is one, avatarVersion goes up on every change
    hasAvatar: { type: Boolean, default: false },
    avatarVersion: { type: Number, default: 0 },

    streak: {
      current: { type: Number, default: 0 },
      longest: { type: Number, default: 0 },
      lastCheckInDateKey: { type: String, default: '' },
    },
  },
  { timestamps: true },
);

module.exports = model('User', userSchema);
module.exports.VERIFICATION_STATUSES = VERIFICATION_STATUSES;
