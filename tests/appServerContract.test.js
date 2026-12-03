// the app's own apiClient + communityStore talking to the real backend (temporary MongoDB).
// run: npm run test:contract
const path = require('path');
const fs = require('fs');
const Module = require('module');
const assert = require('assert');

const ROOT = path.resolve(__dirname, '..');
const backendRequire = Module.createRequire(path.join(ROOT, 'backend', 'package.json'));
const { MongoMemoryServer } = backendRequire('mongodb-memory-server');
const { connectDatabase, disconnectDatabase } = require(path.join(ROOT, 'backend/src/db'));
const { createApp } = require(path.join(ROOT, 'backend/src/app'));
const { User } = require(path.join(ROOT, 'backend/src/models'));

// fake React Native / Expo modules (same as in releaseVerification.test.js)
const mem = new Map();
const mocks = {
  '@react-native-async-storage/async-storage': {
    getItem: async (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: async (k, v) => void mem.set(k, String(v)),
    removeItem: async (k) => void mem.delete(k),
  },
  'react-native': { Platform: { OS: 'android' }, StyleSheet: { create: (s) => s } },
  'expo-constants': { default: { expoConfig: { hostUri: '127.0.0.1:8081' } } },
  'expo-secure-store': (() => {
    const s = new Map();
    return {
      getItemAsync: async (k) => (s.has(k) ? s.get(k) : null),
      setItemAsync: async (k, v) => void s.set(k, v),
      deleteItemAsync: async (k) => void s.delete(k),
    };
  })(),
};
const origLoad = Module._load;
Module._load = function (request, ...rest) {
  if (mocks[request]) return mocks[request];
  return origLoad.call(this, request, ...rest);
};
const babel = require(path.join(ROOT, 'node_modules/@babel/core'));
const origJs = require.extensions['.js'];
require.extensions['.js'] = function (mod, filename) {
  if (filename.includes('node_modules') || filename.includes(`${path.sep}backend${path.sep}`)) {
    return origJs(mod, filename);
  }
  const out = babel.transformSync(fs.readFileSync(filename, 'utf8'), { filename, presets: ['babel-preset-expo'] });
  mod._compile(out.code, filename);
};

(async () => {
  const mongod = await MongoMemoryServer.create();
  await connectDatabase(mongod.getUri('contract'));
  const server = createApp(
    { jwtSecret: 'contract-secret-'.repeat(3), corsOrigins: [], tokenLifetime: '1h' },
    { enableRateLimits: false },
  ).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${server.address().port}`;

  const { api, authSession, isServerConfigured, resolvePhotoUrl, API_BASE_URL } = require(path.join(ROOT, 'src/services/apiClient'));
  assert.strictEqual(isServerConfigured, true);
  const today = new Date().toISOString().slice(0, 10);
  const step = (name) => console.log(`  ok  ${name}`);

  // Two coworkers on "two phones"
  const a = await api.signup('asha@acme.test', 'walking-is-good');
  step('signup returns token + profile');
  const b = await api.signup('bilal@acme.test', 'walking-is-good');
  await authSession.save(a.token);
  const patched = await api.updateMe({ fullName: 'Asha Rao', jobTitle: 'Designer', role: 'HR_ADMIN', onboardingCompleted: true, healthPermissionsCompleted: true, heightCm: 165, weightKg: 60 });
  assert.strictEqual(patched.profile.role, 'EMPLOYEE');
  step('profile PATCH works and role escalation is ignored');
  const company = (await api.createCompany('Acme Labs', 'acme.test', 'Tech')).company;
  const joined = await api.joinCompany(company.id);
  assert.strictEqual(joined.profile.companyName, 'Acme Labs');
  const listed = await api.listCompanies();
  assert.ok(listed.companies.some((c) => c.id === company.id));
  step('create / list / join company');
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(1500, 9)]).toString('base64');
  const withPhoto = await api.uploadAvatar('image/jpeg', jpeg);
  const photoLink = resolvePhotoUrl(withPhoto.profile.photoUrl);
  assert.ok(photoLink && photoLink.startsWith(API_BASE_URL + '/api/avatars/'));
  const photoRes = await fetch(photoLink);
  assert.strictEqual(photoRes.status, 200);
  assert.strictEqual(photoRes.headers.get('content-type'), 'image/jpeg');
  step('profile photo upload; the signed link loads without a login token');
  await api.updateMe({ companyOnboardingCompleted: true });
  await api.putDailyMetrics({ dateKey: today, steps: 4200, distanceKm: 3.1, activeCaloriesKcal: 150, hydrationMl: 750, mindfulMinutes: 2, currentBpm: null, restingBpm: null, sleepMinutes: null, syncSource: 'pedometer_live' });
  step('daily health upload (with nulls, as the app sends)');
  const tinyPng = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const card = await api.uploadIdCard({ fileName: 'id.png', mimeType: 'image/png', width: 800, height: 500, note: 'EMP-1', imageBase64: tinyPng });
  assert.strictEqual(card.profile.verificationStatus, 'UNDER_REVIEW');
  step('ID card upload -> UNDER_REVIEW');
  const checkIn = await api.checkIn(today);
  assert.strictEqual(checkIn.profile.streak.current, 1);
  step('daily check-in');
  const consent = await api.updateConsent(true, { shareSteps: true, shareHeartRateAndStress: false, shareSleepAndRecovery: false });
  assert.ok(consent.auditEntry.details.includes('Steps'));
  step('consent + audit entry');

  // Bilal on the other phone
  await authSession.save(b.token);
  await api.updateMe({ fullName: 'Bilal Khan' });
  await api.joinCompany(company.id);
  await api.putDailyMetrics({ dateKey: today, steps: 9100 });
  const board = await api.getLeaderboard(today);
  assert.deepStrictEqual(board.members.map((m) => m.fullName), ['Bilal Khan', 'Asha Rao']);
  step('leaderboard shows BOTH phones, ranked by steps');
  const members = await api.getMembers();
  assert.strictEqual(members.members.length, 2);
  const agg = await api.getAggregate(today);
  assert.strictEqual(agg.meetsMinimumGroupSize, false);
  step('directory + aggregate (hidden under 5 people)');
  await assert.rejects(() => api.hrGetEmployeeHealth(a.profile.uid, today), (e) => e.status === 403);
  step('non-HR blocked from HR endpoint');
  const comp = await api.getCompetition();
  assert.ok(comp.competition.endTimeIso);
  await assert.rejects(() => api.endCompetition(today), (e) => e.status === 403);
  step('competition readable, only HR can end it');

  // HR flow (role set like scripts/make-hr-admin.js does)
  await User.updateOne({ email: 'bilal@acme.test' }, { role: 'HR_ADMIN', verificationStatus: 'VERIFIED' });
  const hrView = await api.hrGetEmployeeHealth(a.profile.uid, today);
  assert.strictEqual(hrView.employee.metrics.steps, 4200);
  assert.strictEqual(hrView.employee.metrics.bpm, undefined);
  step('verified HR sees ONLY the categories Asha shared');
  const ended = await api.endCompetition(today);
  assert.strictEqual(ended.competition.winnerEmployeeName, 'Bilal Khan');
  step('HR ends competition, winner from real data');

  // Community through the app's own store, in cloud mode
  const { communityStore } = require(path.join(ROOT, 'src/lib/communityStore'));
  assert.strictEqual(communityStore.isCloud, true);
  await authSession.save(a.token);
  const me = (await api.getMe()).profile;
  communityStore.setCurrentUser(me);
  communityStore.acceptUgcRules();
  await new Promise((r) => setTimeout(r, 300));
  const post = communityStore.createPost('Lunch walk done!', 'WIN', 'Walking');
  assert.strictEqual(post.ok, true);
  await new Promise((r) => setTimeout(r, 500));
  await communityStore.refresh();
  const mine = communityStore.posts.find((p) => p.content === 'Lunch walk done!');
  assert.ok(mine && !mine.id.startsWith('tmp-'), 'post saved on the server with a real id');
  assert.strictEqual(mine.author.full_name, 'Asha Rao');
  assert.strictEqual(communityStore.syncError, null, JSON.stringify(communityStore.syncError));
  step('communityStore: post saved to MongoDB under the real name');
  const req = communityStore.sendFriendRequest(b.profile.uid);
  assert.ok(req);
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(communityStore.friendRequests.some((fr) => fr.receiver_id === b.profile.uid && !fr.id.startsWith('tmp-')));
  step('communityStore: connection request saved');

  // Forum / chat / activities (what WellnessContext calls)
  const forum = await api.createForumPost({ kind: 'IDEA', category: 'Wellness', title: 'Standing desks?', body: '', isAnonymous: true });
  await api.replyToForumPost(forum.post.id, 'Yes please');
  await api.setAcceptedReply(forum.post.id, (await api.getForumPosts()).posts[0].replies[0].id);
  await api.sendChatMessage('room-my-office', 'Walk at 4?');
  assert.strictEqual((await api.getChatMessages('room-my-office')).messages.length, 1);
  const act = await api.proposeActivity({ title: 'Stretch break', description: '', suggestedTime: 'Fri 4pm', location: 'Lobby', category: 'Stretch' });
  await api.voteActivity(act.activity.id);
  step('forum post/reply/accept, chat, activities');
  await authSession.save(b.token);
  const seen = (await api.getForumPosts()).posts[0];
  assert.strictEqual(seen.authorName, 'Anonymous Colleague');
  assert.notStrictEqual(seen.authorId, a.profile.uid);
  step('anonymous forum post hides the author from coworkers');


  // Password change through the app client: old token stops working, new one works
  await authSession.save(b.token);
  const pw = await api.changePassword('walking-is-good', 'even-better-pass');
  await assert.rejects(() => api.getMe(), (e) => e.status === 401);
  await authSession.save(pw.token);
  assert.strictEqual((await api.getMe()).profile.email, 'bilal@acme.test');
  step('change password: old token rejected, new token works');

  // HR ID review through the app client (Bilal is a verified HR Admin now)
  const pendingCards = await api.hrListIdCards();
  assert.ok(pendingCards.submissions.some((s) => s.userId === a.profile.uid));
  const photo = await api.hrGetIdCardImage(a.profile.uid);
  assert.strictEqual(photo.mimeType, 'image/png');
  await api.hrReviewIdCard(a.profile.uid, 'VERIFIED');
  assert.strictEqual((await api.hrListIdCards()).submissions.length, 0);
  step('HR ID review: list, view photo, approve');

  // Delete Asha's account
  await authSession.save(a.token);
  await api.deleteMe();
  await assert.rejects(() => api.getMe(), (e) => e.status === 401);
  step('account deletion; old token rejected');

  console.log('\nCONTRACT CHECK PASSED: app client and server agree.');
  server.close();
  await disconnectDatabase();
  await mongod.stop();
  process.exit(0);
})().catch((err) => {
  console.error('\nCONTRACT CHECK FAILED:', err);
  process.exit(1);
});
