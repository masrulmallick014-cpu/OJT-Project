// App tests: run with  npm test
// Loads the real app files in Node with React Native / Expo mocked out.
// The backend has its own tests (npm run server:test).

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const Module = require('module');
const babel = require('@babel/core');

const ROOT = path.resolve(__dirname, '..');

// fake React Native / Expo modules so the app code runs in Node
const memoryStorage = new Map();
const mockAsyncStorage = {
  getItem: async (k) => (memoryStorage.has(k) ? memoryStorage.get(k) : null),
  setItem: async (k, v) => {
    memoryStorage.set(k, String(v));
  },
  removeItem: async (k) => {
    memoryStorage.delete(k);
  },
  clear: async () => {
    memoryStorage.clear();
  },
};

// keeps what the app schedules so the reminder test can check it
const scheduledNotifications = new Map();
const mockNotifications = {
  SchedulableTriggerInputTypes: { DAILY: 'daily' },
  AndroidImportance: { DEFAULT: 3 },
  permissionGranted: true,
  getPermissionsAsync: async () => ({ granted: mockNotifications.permissionGranted, canAskAgain: true }),
  requestPermissionsAsync: async () => ({ granted: mockNotifications.permissionGranted, canAskAgain: true }),
  setNotificationHandler: () => { },
  setNotificationChannelAsync: async () => null,
  scheduleNotificationAsync: async (req) => {
    scheduledNotifications.set(req.identifier, req);
    return req.identifier;
  },
  cancelScheduledNotificationAsync: async (id) => {
    scheduledNotifications.delete(id);
  },
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === '@react-native-async-storage/async-storage') {
    return mockAsyncStorage;
  }
  if (request === 'react-native') {
    return {
      Platform: { OS: 'android' },
      PermissionsAndroid: {
        PERMISSIONS: { ACTIVITY_RECOGNITION: 'android.permission.ACTIVITY_RECOGNITION' },
        RESULTS: { GRANTED: 'granted', DENIED: 'denied' },
        request: async () => 'granted',
      },
      AppState: {
        addEventListener: () => ({ remove: () => { } }),
      },
      StyleSheet: { create: (s) => s },
      View: 'View',
      Text: 'Text',
      TouchableOpacity: 'TouchableOpacity',
      ScrollView: 'ScrollView',
      TextInput: 'TextInput',
      Modal: 'Modal',
      Switch: 'Switch',
      SafeAreaView: 'SafeAreaView',
      ActivityIndicator: 'ActivityIndicator',
    };
  }
  if (request === 'expo-notifications') {
    return mockNotifications;
  }
  if (request === 'expo-sensors') {
    return {
      Pedometer: {
        isAvailableAsync: async () => false,
        requestPermissionsAsync: async () => ({ granted: false }),
        watchStepCount: () => ({ remove: () => { } }),
      },
      Accelerometer: {
        isAvailableAsync: async () => false,
        setUpdateInterval: () => { },
        addListener: () => ({ remove: () => { } }),
      },
    };
  }
  if (request === 'expo-secure-store') {
    const secure = new Map();
    return {
      getItemAsync: async (k) => (secure.has(k) ? secure.get(k) : null),
      setItemAsync: async (k, v) => {
        secure.set(k, String(v));
      },
      deleteItemAsync: async (k) => {
        secure.delete(k);
      },
    };
  }
  if (request === 'expo-crypto') {
    const nodeCrypto = require('crypto');
    return {
      CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
      digestStringAsync: async (_alg, data) => nodeCrypto.createHash('sha256').update(data).digest('hex'),
      getRandomBytes: (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
    };
  }
  if (request === 'expo-constants') {
    return { default: { expoConfig: { hostUri: '127.0.0.1:8081' } }, expoConfig: { hostUri: '127.0.0.1:8081' } };
  }
  if (request === 'expo-image-picker') {
    return {
      CameraType: { front: 'front', back: 'back' },
      requestCameraPermissionsAsync: async () => ({ granted: Boolean(global.__picker?.granted) }),
      requestMediaLibraryPermissionsAsync: async () => ({ granted: Boolean(global.__picker?.granted) }),
      launchCameraAsync: async () => global.__picker?.result || { canceled: true },
      launchImageLibraryAsync: async () => global.__picker?.result || { canceled: true },
    };
  }
  if (request === 'expo-image-manipulator') {
    // records every step so the test can check crop + resize
    const ops = [];
    global.__manipulatorOps = ops;
    const context = {
      crop: (o) => { ops.push(['crop', o]); return context; },
      resize: (o) => { ops.push(['resize', o]); return context; },
      renderAsync: async () => ({
        saveAsync: async (opts) => {
          ops.push(['save', opts]);
          return { uri: 'file:///avatar.jpg', width: 320, height: 320, base64: opts.base64 ? 'QUJDRA==' : undefined };
        },
      }),
    };
    return {
      SaveFormat: { JPEG: 'jpeg', PNG: 'png' },
      ImageManipulator: { manipulate: (uri) => { ops.length = 0; ops.push(['load', uri]); return context; } },
    };
  }
  if (request === 'expo-haptics') {
    return {
      ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
      NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
      impactAsync: async () => { },
      notificationAsync: async () => { },
      selectionAsync: async () => { },
    };
  }
  return originalLoad.apply(this, arguments);
};

// compile our own files with Babel (they use import/export)
const originalJsExtension = require.extensions['.js'];
require.extensions['.js'] = function (mod, filename) {
  if (filename.includes('node_modules')) {
    return originalJsExtension(mod, filename);
  }
  const src = fs.readFileSync(filename, 'utf8');
  const transformed = babel.transformSync(src, {
    filename,
    presets: ['babel-preset-expo'],
    retainLines: true,
  });
  mod._compile(transformed.code, filename);
};

const results = [];
async function runTest(name, fn) {
  try {
    await fn();
    results.push({ name, status: 'PASS' });
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    results.push({ name, status: 'FAIL', error: err.message });
    console.error(`  [FAIL] ${name}: ${err.message}`);
    throw err;
  }
}

(async () => {
  console.log('PulseCorp app tests\n');

  await runTest('1. every .js file compiles, no TypeScript files', async () => {
    const walk = (dir) => {
      let files = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (['node_modules', '.git', '.expo', 'android', 'ios'].includes(entry.name)) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) files = files.concat(walk(full));
        else files.push(full);
      }
      return files;
    };
    const allFiles = walk(ROOT);
    const tsFiles = allFiles.filter((f) => /\.(ts|tsx)$/.test(f));
    assert.strictEqual(tsFiles.length, 0, `Unexpected TypeScript files found: ${tsFiles.join(', ')}`);

    const jsFiles = allFiles.filter((f) => f.endsWith('.js') && !f.endsWith('.test.js'));
    assert.ok(jsFiles.length >= 40, `Expected at least 40 JS files, found ${jsFiles.length}`);
    for (const file of jsFiles) {
      const code = fs.readFileSync(file, 'utf8');
      const res = babel.transformSync(code, {
        filename: file,
        presets: ['babel-preset-expo'],
      });
      assert.ok(res && res.code, `Failed to compile ${file}`);
    }
  });

  const {
    determineOnboardingStep,
    MINDFUL_SESSIONS_LIBRARY,
    DEFAULT_PERSONALIZATION_PREFS,
    DEFAULT_CUSTOM_CHALLENGES,
  } = require('../src/context/WellnessContext');

  await runTest('2. onboarding steps, mindful sessions and default settings', async () => {
    assert.strictEqual(determineOnboardingStep(null, null), 'AUTH');
    assert.strictEqual(determineOnboardingStep({ isAuthenticated: false }, null), 'AUTH');

    const auth = { isAuthenticated: true, uid: 'usr_1' };
    assert.strictEqual(
      determineOnboardingStep(auth, { healthPermissionsCompleted: false }),
      'HEALTH_PERMISSIONS',
    );
    assert.strictEqual(
      determineOnboardingStep(auth, {
        healthPermissionsCompleted: true,
        onboardingCompleted: false,
        heightCm: 0,
        weightKg: 0,
      }),
      'BIOMETRICS',
    );
    assert.strictEqual(
      determineOnboardingStep(auth, {
        healthPermissionsCompleted: true,
        onboardingCompleted: true,
        heightCm: 175,
        weightKg: 70,
        companyId: null,
        companyOnboardingCompleted: false,
      }),
      'COMPANY_ID_VERIFICATION',
    );
    assert.strictEqual(
      determineOnboardingStep(auth, {
        healthPermissionsCompleted: true,
        onboardingCompleted: true,
        heightCm: 175,
        weightKg: 70,
        companyId: 'comp-1',
        companyOnboardingCompleted: true,
      }),
      'COMPLETED',
    );

    assert.strictEqual(MINDFUL_SESSIONS_LIBRARY.length, 5);
    const categories = MINDFUL_SESSIONS_LIBRARY.map((s) => s.category);
    assert.ok(categories.includes('Breathing'));
    assert.ok(categories.includes('Stress Reset'));
    assert.ok(categories.includes('Focus'));
    assert.ok(categories.includes('Desk Stretch'));
    assert.ok(categories.includes('Wind-Down'));

    assert.strictEqual(DEFAULT_PERSONALIZATION_PREFS.visibleHomeMetrics.steps, true);
    assert.strictEqual(DEFAULT_PERSONALIZATION_PREFS.visibleHomeMetrics.heartRate, false);
    assert.strictEqual(DEFAULT_CUSTOM_CHALLENGES[0].category, 'Active Minutes');
  });

  const {
    calculateBMI,
    calculateBMR,
    calculateStrideLengthMeters,
    calculateDistanceKm,
    createZeroBaselineMetrics,
    DEFAULT_PERMISSIONS_MAP,
    healthService,
  } = require('../src/services/healthService');

  await runTest('3. health numbers start at zero and say "No reading yet" without permission', async () => {
    const zero = createZeroBaselineMetrics();
    assert.strictEqual(zero.steps.current, 0);
    assert.strictEqual(zero.heartRate.hasReading, false);
    assert.strictEqual(zero.heartRate.currentBpm, 0);
    assert.strictEqual(zero.sleep.hasReading, false);
    assert.strictEqual(zero.sleep.hoursFormatted, 'No reading yet');
    assert.strictEqual(DEFAULT_PERMISSIONS_MAP.pedometer, 'NOT_INITIALIZED');

    const bmi = calculateBMI(70, 175);
    assert.strictEqual(bmi, 22.9);
    const bmr = calculateBMR(70, 175, 28, 'male');
    assert.ok(bmr > 1600 && bmr < 1750);
    const stride = calculateStrideLengthMeters(175, 'male');
    assert.ok(stride > 0.7 && stride < 0.75);
    const dist = calculateDistanceKm(10000, stride);
    assert.ok(dist > 7.0 && dist < 7.5);

    const perms = await healthService.requestAllPermissions();
    assert.strictEqual(perms.pedometer, 'DENIED');
    assert.strictEqual(perms.oxygenSaturation, 'DENIED');
  });

  const { checkHrAccessOffline, isServerConfigured, api, ApiError } = require('../src/services/apiClient');

  await runTest('4. HR access needs the HR role and the employee\'s consent', async () => {
    const nonHrCheck = checkHrAccessOffline({
      requesterRole: 'EMPLOYEE',
      targetHrConsent: true,
      targetEmployeeName: 'Test Employee',
    });
    assert.strictEqual(nonHrCheck.allowed, false);
    assert.strictEqual(nonHrCheck.status, 403);

    const noConsentCheck = checkHrAccessOffline({
      requesterRole: 'HR_ADMIN',
      targetHrConsent: false,
      targetEmployeeName: 'Test Employee',
    });
    assert.strictEqual(noConsentCheck.allowed, false);
    assert.strictEqual(noConsentCheck.status, 403);

    const validCheck = checkHrAccessOffline({
      requesterRole: 'HR_ADMIN',
      targetHrConsent: true,
      targetEmployeeName: 'Test Employee',
    });
    assert.strictEqual(validCheck.allowed, true);
    assert.strictEqual(validCheck.status, 200);

    // the app must not be able to make itself HR admin
    const ctxSource = fs.readFileSync(path.join(ROOT, 'src', 'context', 'WellnessContext.js'), 'utf8');
    assert.ok(!ctxSource.includes('loginAsDemoHrAdmin'), 'Client-side HR role switch must not exist');
    const settingsSource = fs.readFileSync(path.join(ROOT, 'src', 'features', 'settings', 'SettingsScreen.js'), 'utf8');
    assert.ok(!settingsSource.includes('loginAsDemoHrAdmin'), 'Settings must not offer an HR role switch');
  });

  const { companyService } = require('../src/services/companyService');

  await runTest('5. ID card upload goes to UNDER_REVIEW, tiny images are rejected', async () => {
    const beforeUpload = await companyService.verifyEmployeeIdCard(
      'usr-test',
      'comp-acme-01',
      { uid: 'usr-test', fullName: 'Test User', companyName: 'Acme' },
      null,
    );
    assert.strictEqual(beforeUpload.status, 'PENDING_ID_UPLOAD');

    await assert.rejects(
      async () => {
        await companyService.submitIdCardUpload('usr-test', 'comp-acme-01', {
          uri: 'file:///tiny.jpg',
          fileName: 'tiny.jpg',
          width: 40,
          height: 40,
          fileSize: 500,
          mimeType: 'image/jpeg',
        });
      },
      /too small/i,
    );

    const validAsset = {
      uri: 'file:///id_card.jpg',
      fileName: 'id_card.jpg',
      width: 800,
      height: 500,
      fileSize: 85000,
      mimeType: 'image/jpeg',
    };
    await companyService.submitIdCardUpload('usr-test', 'comp-acme-01', validAsset);
    const underReview = await companyService.verifyEmployeeIdCard(
      'usr-test',
      'comp-acme-01',
      { uid: 'usr-test', fullName: 'Test User', companyName: 'Acme' },
      validAsset,
    );
    assert.strictEqual(underReview.status, 'UNDER_REVIEW');
  });

  const { communityStore } = require('../src/lib/communityStore');

  await runTest('6. community: rules, rate limit, ranking, report, block and delete', async () => {
    communityStore.setCurrentUser({ uid: 'usr_test_1', email: 'priya@example.com', fullName: 'Priya Sharma', companyName: 'Acme', jobTitle: 'Engineer' });
    assert.strictEqual(communityStore.currentUser.full_name, 'Priya Sharma');
    assert.strictEqual(communityStore.ugcRulesAcceptedAt, null);

    const blockedPost = communityStore.createPost('Hello world!', 'WIN', 'Wellness');
    assert.strictEqual(blockedPost.ok, false);
    assert.strictEqual(blockedPost.requiresUgcAcceptance, true);

    communityStore.acceptUgcRules();
    const created = communityStore.createPost('Completed a 15-minute walk!', 'WIN', 'Walking');
    assert.strictEqual(created.ok, true);
    assert.strictEqual(created.post.is_demo, false);
    assert.strictEqual(created.post.author.full_name, 'Priya Sharma', 'Posts must use the real user, not a hard-coded name');

    const rateLimited = communityStore.createPost('Spam post', 'WIN', 'Spam');
    assert.strictEqual(rateLimited.ok, false);

    // feed ranking: my brand-new post is first, and cheering a post does not reorder the feed
    const rankedBefore = communityStore.getRankedFeed().map((p) => p.id);
    assert.strictEqual(rankedBefore[0], created.post.id, 'My new post must show at the top');
    communityStore.toggleLikePost(rankedBefore[rankedBefore.length - 1], true);
    assert.deepStrictEqual(communityStore.getRankedFeed().map((p) => p.id), rankedBefore, 'Feed must not jump when I cheer a post');
    // a post from a connected coworker scores higher than the same post from a stranger
    const ctx = { now: Date.now(), myId: 'usr_test_1', myCompany: 'Acme', friendIds: new Set(['friend-1']), likedTopics: new Map() };
    const samePost = { id: 'x', created_at: new Date().toISOString(), likes_count: 0, comments_count: 0, topic_tag: 'Walking' };
    assert.ok(
      communityStore.scorePost({ ...samePost, author_id: 'friend-1' }, ctx) > communityStore.scorePost({ ...samePost, author_id: 'stranger' }, ctx),
      'Connected coworkers rank higher',
    );

    const reportRes = communityStore.reportContent({
      targetId: 'demo-post-101',
      targetType: 'POST',
      authorId: 'demo-maya',
      authorName: 'Maya Lin',
      reason: 'Spam or Misleading Content',
    });
    assert.strictEqual(reportRes.ok, true);
    assert.ok(!communityStore.getRankedFeed().some((p) => p.id === 'demo-post-101'), 'Reported post must be hidden');

    communityStore.blockUser('demo-kai');
    assert.ok(!communityStore.getRankedFeed().some((p) => p.author_id === 'demo-kai'), 'Blocked author must be hidden');

    const unaccepted = communityStore.sendDirectMessage('demo-fr-zara', 'Hello');
    assert.strictEqual(unaccepted.ok, false, 'DM must be blocked while the connection is PENDING');

    communityStore.lastActionTimestampMs = 0;
    const accepted = communityStore.sendDirectMessage('demo-fr-maya', 'Hello Maya!');
    assert.strictEqual(accepted.ok, true);
    assert.strictEqual(accepted.message.sender_id, 'usr_test_1');

    communityStore.purgeUserContent('usr_test_1');
    assert.ok(!communityStore.getRankedFeed().some((p) => p.id === created.post.id), 'Deleted user posts must be purged');
    assert.strictEqual(communityStore.ugcRulesAcceptedAt, null);
    assert.strictEqual(communityStore.blockedUserIds.size, 0);
  });

  await runTest('7. no server = clear error, and no database secrets in the app', async () => {
    if (!isServerConfigured) {
      await assert.rejects(
        () => api.login('test@company.com', 'password123'),
        (err) => err instanceof ApiError && err.code === 'NO_SERVER',
      );
    }
    const appEnvExample = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    assert.ok(!/MONGODB_URI/.test(appEnvExample), 'The app .env must never contain the database URL');
    assert.ok(!/JWT_SECRET/.test(appEnvExample), 'The app .env must never contain the token secret');

    const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    assert.ok(/^\.env$/m.test(gitignore), '.env files (including backend/.env) must be git-ignored');
  });

  await runTest('8. Android manifest (API 36, no backup) and backend auth/HR checks', async () => {
    const gradleProps = fs.readFileSync(path.join(ROOT, 'android', 'gradle.properties'), 'utf8');
    assert.ok(gradleProps.includes('android.targetSdkVersion=36'), 'gradle.properties must set android.targetSdkVersion=36');

    const manifest = fs.readFileSync(path.join(ROOT, 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
    assert.ok(!manifest.includes('SYSTEM_ALERT_WINDOW'), 'Production manifest must not request SYSTEM_ALERT_WINDOW');
    assert.ok(!manifest.includes('READ_EXTERNAL_STORAGE'), 'Production manifest must not request READ_EXTERNAL_STORAGE');
    assert.ok(!manifest.includes('WRITE_EXTERNAL_STORAGE'), 'Production manifest must not request WRITE_EXTERNAL_STORAGE');
    assert.ok(!manifest.includes('READ_OXYGEN_SATURATION'), 'Unused READ_OXYGEN_SATURATION permission must be removed');
    assert.ok(manifest.includes('android:allowBackup="false"'), 'Manifest must set allowBackup="false" for health privacy');
    assert.ok(manifest.includes('androidx.health.ACTION_SHOW_PERMISSIONS_RATIONALE'), 'Health Connect rationale intent must exist');
    assert.ok(manifest.includes('ViewPermissionUsageActivity'), 'Android 14+ ViewPermissionUsageActivity alias must exist');

    const appJs = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'app.js'), 'utf8');
    assert.ok(/app\.use\('\/api\/hr', auth/.test(appJs), 'HR routes must require login');
    const hrJs = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'routes', 'hr.js'), 'utf8');
    assert.ok(hrJs.includes('requireHrAdmin'), 'HR routes must require the HR Admin role from the database');
    const meJs = fs.readFileSync(path.join(ROOT, 'backend', 'src', 'routes', 'me.js'), 'utf8');
    assert.ok(!/user\.role\s*=/.test(meJs), 'Users must not be able to change their own role');
    assert.ok(meJs.includes("router.delete('/'"), 'Full account deletion endpoint must exist');
  });

  const { computeWeeklySummary, lastSevenDateKeys } = require('../src/utils/weeklySummary');

  await runTest('9. weekly recap uses only the last 7 days, phone + server', async () => {
    const today = new Date(2026, 10, 30, 12, 0, 0); // 30 Nov 2026, local time
    const keys = lastSevenDateKeys(today);
    assert.strictEqual(keys.length, 7);
    assert.strictEqual(keys[6], '2026-11-30');
    assert.strictEqual(keys[0], '2026-11-24');

    const summary = computeWeeklySummary({
      today,
      weeklyTrend: [0, 0, 0, 0, 0, 2000, 4000].map((steps) => ({ steps })),
      serverDays: [
        { dateKey: '2026-11-25', steps: 9000, hydrationMl: 1000, mindfulMinutes: 0 }, // from another phone
        { dateKey: '2026-11-29', steps: 1500, hydrationMl: 0, mindfulMinutes: 0 }, // phone has more (2000)
      ],
      hydrationHistory: { '2026-11-30': 500, '2026-11-01': 9999 }, // old day must be ignored
      mindfulHistory: [
        { completedAt: '2026-11-30T09:00:00', durationMinutes: 2 },
        { completedAt: '2026-10-01T09:00:00', durationMinutes: 50 }, // outside the window
      ],
      activityLogs: [{ timestamp: '2026-11-28T10:00:00' }, { timestamp: '2026-09-01T10:00:00' }],
      dailyStepsGoal: 8000,
    });
    assert.strictEqual(summary.totalSteps, 9000 + 2000 + 4000);
    assert.strictEqual(summary.activeDays, 3);
    assert.strictEqual(summary.goalDays, 1);
    assert.strictEqual(summary.totalWaterMl, 1500);
    assert.strictEqual(summary.waterGlasses, 6);
    assert.strictEqual(summary.mindfulMinutes, 2);
    assert.strictEqual(summary.walksLogged, 1);

    const empty = computeWeeklySummary({ today });
    assert.strictEqual(empty.hasAnyData, false);
    assert.strictEqual(empty.totalSteps, 0);
  });

  const { syncDailyReminder, parseReminderTime } = require('../src/services/reminderService');

  await runTest('10. daily reminder: scheduled, cancelled, permission denied', async () => {
    assert.deepStrictEqual(parseReminderTime('12:30 PM'), { hour: 12, minute: 30 });
    assert.deepStrictEqual(parseReminderTime('09:30 AM'), { hour: 9, minute: 30 });
    assert.deepStrictEqual(parseReminderTime('05:30 PM'), { hour: 17, minute: 30 });
    assert.strictEqual(parseReminderTime('nonsense'), null);

    mockNotifications.permissionGranted = true;
    const on = await syncDailyReminder({ enabled: true, timeLabel: '03:30 PM', askPermission: true });
    assert.strictEqual(on.status, 'scheduled');
    const scheduled = scheduledNotifications.get('pulsecorp-daily-checkin');
    assert.ok(scheduled, 'a notification must really be scheduled');
    assert.strictEqual(scheduled.trigger.type, 'daily');
    assert.strictEqual(scheduled.trigger.hour, 15);
    assert.strictEqual(scheduled.trigger.minute, 30);

    const off = await syncDailyReminder({ enabled: false, timeLabel: '03:30 PM' });
    assert.strictEqual(off.status, 'cancelled');
    assert.strictEqual(scheduledNotifications.has('pulsecorp-daily-checkin'), false);

    mockNotifications.permissionGranted = false;
    const denied = await syncDailyReminder({ enabled: true, timeLabel: '03:30 PM', askPermission: true });
    assert.strictEqual(denied.status, 'permission_denied');
    assert.strictEqual(scheduledNotifications.size, 0);
    mockNotifications.permissionGranted = true;
  });

  const { readHealthConnectTotal, summarizeSleepSession } = require('../src/services/healthService');

  await runTest('11. Health Connect totals are not double counted, sleep stages are real', async () => {
    const range = { operator: 'between', startTime: 'a', endTime: 'b' };
    const records = [{ count: 3000 }, { count: 3000 }]; // phone + watch wrote the same steps
    const withAggregate = {
      aggregateRecord: async () => ({ COUNT_TOTAL: 3000 }),
      readRecords: async () => ({ records }),
    };
    const steps = await readHealthConnectTotal(withAggregate, 'Steps', range, (a) => a.COUNT_TOTAL, (rs) => rs.reduce((s, r) => s + r.count, 0));
    assert.strictEqual(steps, 3000, 'must use the de-duplicated aggregate, not 6000');

    const noAggregate = { readRecords: async () => ({ records: [{ count: 1200 }] }) };
    assert.strictEqual(
      await readHealthConnectTotal(noAggregate, 'Steps', range, (a) => a.COUNT_TOTAL, (rs) => rs.reduce((s, r) => s + r.count, 0)),
      1200,
    );
    const broken = { readRecords: async () => { throw new Error('permission denied'); } };
    assert.strictEqual(await readHealthConnectTotal(broken, 'Steps', range, () => 0, () => 0), 0);

    const t = (h, m) => new Date(2026, 10, 30, h, m).toISOString();
    const staged = summarizeSleepSession(
      {
        startTime: t(0, 0),
        endTime: t(7, 0),
        stages: [
          { startTime: t(0, 0), endTime: t(1, 0), stage: 4 }, // light 60
          { startTime: t(1, 0), endTime: t(2, 30), stage: 5 }, // deep 90
          { startTime: t(2, 30), endTime: t(3, 0), stage: 1 }, // awake 30
          { startTime: t(3, 0), endTime: t(4, 30), stage: 6 }, // rem 90
          { startTime: t(4, 30), endTime: t(7, 0), stage: 4 }, // light 150
        ],
      },
      8,
    );
    assert.strictEqual(staged.totalMinutes, 390, 'asleep = 7h in bed minus 30 min awake');
    assert.strictEqual(staged.deepSleepMinutes, 90);
    assert.strictEqual(staged.remSleepMinutes, 90);
    assert.strictEqual(staged.awakeMinutes, 30);
    assert.strictEqual(staged.lightSleepMinutes, 210);

    const noStages = summarizeSleepSession({ startTime: t(0, 0), endTime: t(6, 0) }, 8);
    assert.strictEqual(noStages.totalMinutes, 360);
    assert.strictEqual(noStages.deepSleepMinutes, null, 'unknown stages must stay null, not be made up');
    assert.strictEqual(noStages.stagesAvailable, false);
    assert.strictEqual(summarizeSleepSession(null), null);
  });

  await runTest('12. profile photo is cropped to a 320x320 JPEG, photo links work', async () => {
    const { pickProfilePhoto } = require('../src/services/avatarService');
    const { resolvePhotoUrl, API_BASE_URL } = require('../src/services/apiClient');

    global.__picker = { granted: false };
    await assert.rejects(() => pickProfilePhoto('library'), /denied/i, 'denied permission must show a clear error');

    global.__picker = { granted: true, result: { canceled: true } };
    assert.strictEqual(await pickProfilePhoto('library'), null, 'cancel returns null');

    global.__picker = { granted: true, result: { canceled: false, assets: [{ uri: 'file:///wide.jpg', width: 1200, height: 800 }] } };
    const photo = await pickProfilePhoto('camera');
    const ops = global.__manipulatorOps;
    assert.deepStrictEqual(ops[1], ['crop', { originX: 200, originY: 0, width: 800, height: 800 }], 'wide photo: middle square is kept');
    assert.deepStrictEqual(ops[2], ['resize', { width: 320, height: 320 }]);
    assert.strictEqual(ops[3][1].format, 'jpeg');
    assert.ok(ops[3][1].compress < 1, 'photo is compressed');
    assert.strictEqual(photo.mimeType, 'image/jpeg');
    assert.strictEqual(photo.dataUri, 'data:image/jpeg;base64,QUJDRA==');

    global.__picker = { granted: true, result: { canceled: false, assets: [{ uri: 'file:///square.jpg', width: 640, height: 640 }] } };
    await pickProfilePhoto('library');
    assert.ok(!global.__manipulatorOps.some((op) => op[0] === 'crop'), 'square photo is not cropped');
    delete global.__picker;

    assert.strictEqual(resolvePhotoUrl(null), null);
    assert.strictEqual(resolvePhotoUrl('data:image/jpeg;base64,AAA'), 'data:image/jpeg;base64,AAA');
    // server links need a server address; without one (offline mode) there is no photo to show
    assert.strictEqual(
      resolvePhotoUrl('/api/avatars/abc?v=1&sig=x'),
      API_BASE_URL ? `${API_BASE_URL}/api/avatars/abc?v=1&sig=x` : null,
    );
  });

  console.log(`\nall ${results.length} tests passed`);
})();
