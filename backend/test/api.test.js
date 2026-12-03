// API tests against a temporary MongoDB (mongodb-memory-server). Run: npm test
const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { connectDatabase, disconnectDatabase } = require('../src/db');
const { createApp } = require('../src/app');
const { User, DailyHealthMetric, FeedPost, ConsentAuditLog } = require('../src/models');
const { resetCooldowns } = require('../src/utils/moderation');

const config = { mongodbUri: '', jwtSecret: 'test-secret-'.repeat(4), port: 0, corsOrigins: [], tokenLifetime: '1h' };
const TODAY = '2026-11-30';
let mongod;
let server;
let base;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await connectDatabase(mongod.getUri('pulsecorp-test'));
  server = createApp(config, { enableRateLimits: false }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}/api`;
});

after(async () => {
  server?.close();
  await disconnectDatabase();
  await mongod?.stop();
});

beforeEach(() => resetCooldowns());

async function call(method, path, { token, body } = {}) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json };
}

let counter = 0;
async function newUser(name, { companyId } = {}) {
  counter += 1;
  const email = `${name.toLowerCase().replace(/\s+/g, '.')}.${counter}@example.com`;
  const signup = await call('POST', '/auth/signup', { body: { email, password: 'correct-horse-9' } });
  assert.equal(signup.status, 201, JSON.stringify(signup.body));
  const token = signup.body.token;
  await call('PATCH', '/me', { token, body: { fullName: name, jobTitle: 'Engineer' } });
  if (companyId) await call('POST', '/me/company', { token, body: { companyId } });
  return { token, email, uid: signup.body.profile.uid };
}

async function newCompany(token, domain) {
  const res = await call('POST', '/companies', { token, body: { name: `Co ${domain}`, corporateDomain: domain } });
  assert.ok([200, 201].includes(res.status), JSON.stringify(res.body));
  return res.body.company.id;
}

async function makeVerifiedHr(uid) {
  await User.updateOne({ _id: uid }, { role: 'HR_ADMIN', verificationStatus: 'VERIFIED' });
}

test('health check reports the database as connected', async () => {
  const res = await call('GET', '/health-check');
  assert.equal(res.status, 200);
  assert.equal(res.body.database, 'connected');
});

test('sign up hashes the password; login checks it', async () => {
  const email = 'login.check@example.com';
  const signup = await call('POST', '/auth/signup', { body: { email, password: 'super-secret-1' } });
  assert.equal(signup.status, 201);
  const stored = await User.findOne({ email }).select('+passwordHash').lean();
  assert.notEqual(stored.passwordHash, 'super-secret-1');
  assert.match(stored.passwordHash, /^\$2[aby]\$12\$/);

  assert.equal((await call('POST', '/auth/signup', { body: { email, password: 'super-secret-1' } })).status, 409);
  assert.equal((await call('POST', '/auth/signup', { body: { email: 'x@example.com', password: 'short' } })).status, 400);
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'WRONG-password' } })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { email: 'nobody@example.com', password: 'whatever1' } })).status, 401);
  const ok = await call('POST', '/auth/login', { body: { email, password: 'super-secret-1' } });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token);
  assert.equal(ok.body.profile.passwordHash, undefined);
});

test('rejects NoSQL-injection style login payloads', async () => {
  const res = await call('POST', '/auth/login', { body: { email: { $ne: null }, password: { $ne: null } } });
  assert.equal(res.status, 400);
});

test('protected routes need a valid token', async () => {
  assert.equal((await call('GET', '/me')).status, 401);
  assert.equal((await call('GET', '/me', { token: 'not-a-real-token' })).status, 401);
});

test('users cannot make themselves HR Admin or self-verify', async () => {
  const { token } = await newUser('Self Promoter');
  const res = await call('PATCH', '/me', {
    token,
    body: { role: 'HR_ADMIN', verificationStatus: 'VERIFIED', fullName: 'Still Employee' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.profile.role, 'EMPLOYEE');
  assert.equal(res.body.profile.verificationStatus, 'PENDING_ID_UPLOAD');
  assert.equal(res.body.profile.fullName, 'Still Employee');
});

test('daily health upsert keeps one row per user per day', async () => {
  const { token, uid } = await newUser('Walker');
  await call('PUT', '/health/daily', { token, body: { dateKey: TODAY, steps: 1200, hydrationMl: 500 } });
  const second = await call('PUT', '/health/daily', { token, body: { dateKey: TODAY, steps: 3400 } });
  assert.equal(second.status, 200);
  assert.equal(second.body.metric.steps, 3400);
  assert.equal(second.body.metric.hydrationMl, 500, 'fields not sent must be kept');
  assert.equal(await DailyHealthMetric.countDocuments({ userId: uid }), 1);
  assert.equal((await call('PUT', '/health/daily', { token, body: { dateKey: 'yesterday', steps: 1 } })).status, 400);
});

test('company leaderboard includes coworkers from other devices', async () => {
  const a = await newUser('Asha Leader');
  const companyId = await newCompany(a.token, 'leaderboard.test');
  await call('POST', '/me/company', { token: a.token, body: { companyId } });
  const b = await newUser('Bilal Second', { companyId });
  await call('PUT', '/health/daily', { token: a.token, body: { dateKey: TODAY, steps: 9000 } });
  await call('PUT', '/health/daily', { token: b.token, body: { dateKey: TODAY, steps: 4000 } });

  const res = await call('GET', `/companies/mine/leaderboard?date=${TODAY}`, { token: b.token });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.members.map((m) => [m.fullName, m.todaySteps]), [
    ['Asha Leader', 9000],
    ['Bilal Second', 4000],
  ]);
});

test('HR access needs verified HR role, same company, and the employee opt-in', async () => {
  const hr = await newUser('Hana HR');
  const companyId = await newCompany(hr.token, 'hr.test');
  await call('POST', '/me/company', { token: hr.token, body: { companyId } });
  const emp = await newUser('Eli Employee', { companyId });
  await call('PUT', '/health/daily', { token: emp.token, body: { dateKey: TODAY, steps: 5000, currentBpm: 72 } });

  // A normal employee is blocked.
  assert.equal((await call('GET', `/hr/employees/${emp.uid}/health?date=${TODAY}`, { token: emp.token })).status, 403);

  await makeVerifiedHr(hr.uid);
  // HR, but no consent yet.
  const noConsent = await call('GET', `/hr/employees/${emp.uid}/health?date=${TODAY}`, { token: hr.token });
  assert.equal(noConsent.status, 403);
  assert.equal(noConsent.body.code, 'NO_CONSENT');

  // Employee opts in to steps only.
  const consent = await call('PUT', '/me/consent', {
    token: emp.token,
    body: { hrHealthConsent: true, granularConsent: { shareSteps: true } },
  });
  assert.equal(consent.status, 200);
  assert.equal(await ConsentAuditLog.countDocuments({ userId: emp.uid }), 1);

  const allowed = await call('GET', `/hr/employees/${emp.uid}/health?date=${TODAY}`, { token: hr.token });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.body.employee.metrics.steps, 5000);
  assert.equal(allowed.body.employee.metrics.bpm, undefined, 'heart rate was not shared');

  // An HR admin from another company can't see this employee.
  const otherHr = await newUser('Omar OtherHR');
  const otherCompany = await newCompany(otherHr.token, 'other.test');
  await call('POST', '/me/company', { token: otherHr.token, body: { companyId: otherCompany } });
  await makeVerifiedHr(otherHr.uid);
  assert.equal((await call('GET', `/hr/employees/${emp.uid}/health?date=${TODAY}`, { token: otherHr.token })).status, 404);
});

test('aggregate insights stay hidden until 5 people opt in', async () => {
  const first = await newUser('Agg One');
  const companyId = await newCompany(first.token, 'agg.test');
  await call('POST', '/me/company', { token: first.token, body: { companyId } });
  const members = [first];
  for (let i = 2; i <= 5; i += 1) members.push(await newUser(`Agg ${i}`, { companyId }));

  for (const m of members.slice(0, 4)) {
    await call('PUT', '/me/consent', { token: m.token, body: { hrHealthConsent: true, granularConsent: { shareSteps: true } } });
    await call('PUT', '/health/daily', { token: m.token, body: { dateKey: TODAY, steps: 1000 } });
  }
  let agg = await call('GET', `/companies/mine/aggregate?date=${TODAY}`, { token: first.token });
  assert.equal(agg.body.optedInCount, 4);
  assert.equal(agg.body.avgSteps, null);

  await call('PUT', '/me/consent', { token: members[4].token, body: { hrHealthConsent: true, granularConsent: {} } });
  await call('PUT', '/health/daily', { token: members[4].token, body: { dateKey: TODAY, steps: 6000 } });
  agg = await call('GET', `/companies/mine/aggregate?date=${TODAY}`, { token: first.token });
  assert.equal(agg.body.meetsMinimumGroupSize, true);
  assert.equal(agg.body.avgSteps, 2000);
});

test('feed posts use the real author name, and block/report hide content', async () => {
  const author = await newUser('Priya Poster');
  const reader = await newUser('Rahul Reader');

  const early = await call('POST', '/feed', { token: author.token, body: { content: 'Hello!' } });
  assert.equal(early.status, 403);
  assert.equal(early.body.code, 'UGC_RULES_REQUIRED');

  await call('POST', '/me/ugc-rules', { token: author.token });
  const created = await call('POST', '/feed', {
    token: author.token,
    body: { content: 'Walked 5k steps at lunch', postType: 'WIN', topicTag: 'Walking' },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.post.author.full_name, 'Priya Poster');

  let feed = await call('GET', '/feed', { token: reader.token });
  assert.ok(feed.body.posts.some((p) => p.id === created.body.post.id));

  await call('POST', '/moderation/reports', {
    token: reader.token,
    body: { targetType: 'POST', targetId: created.body.post.id, reason: 'Spam or Misleading Content' },
  });
  feed = await call('GET', '/feed', { token: reader.token });
  assert.ok(!feed.body.posts.some((p) => p.id === created.body.post.id), 'reported post hidden');

  resetCooldowns();
  const second = await call('POST', '/feed', { token: author.token, body: { content: 'Second post' } });
  await call('POST', '/moderation/blocks', { token: reader.token, body: { userId: author.uid } });
  feed = await call('GET', '/feed', { token: reader.token });
  assert.ok(!feed.body.posts.some((p) => p.id === second.body.post.id), 'blocked author hidden');
});

test('direct messages require an accepted connection', async () => {
  const a = await newUser('Dev Alpha');
  const b = await newUser('Dev Beta');
  await call('POST', '/me/ugc-rules', { token: a.token });
  const request = await call('POST', '/connections', { token: a.token, body: { userId: b.uid } });
  assert.equal(request.status, 201);
  const connectionId = request.body.connection.id;

  assert.equal((await call('POST', `/connections/${connectionId}/messages`, { token: a.token, body: { content: 'hi' } })).status, 403);
  // Only the receiver can accept.
  assert.equal((await call('PATCH', `/connections/${connectionId}`, { token: a.token, body: { status: 'ACCEPTED' } })).status, 404);
  assert.equal((await call('PATCH', `/connections/${connectionId}`, { token: b.token, body: { status: 'ACCEPTED' } })).status, 200);

  const sent = await call('POST', `/connections/${connectionId}/messages`, { token: a.token, body: { content: 'hi' } });
  assert.equal(sent.status, 201);
  const thread = await call('GET', `/connections/${connectionId}/messages`, { token: b.token });
  assert.deepEqual(thread.body.messages.map((m) => m.content), ['hi']);

  const stranger = await newUser('Stranger');
  assert.equal((await call('GET', `/connections/${connectionId}/messages`, { token: stranger.token })).status, 404);
});

test('anonymous forum posts hide the author from coworkers', async () => {
  const author = await newUser('Quiet Author');
  const companyId = await newCompany(author.token, 'forum.test');
  await call('POST', '/me/company', { token: author.token, body: { companyId } });
  const coworker = await newUser('Curious Coworker', { companyId });
  await call('POST', '/me/ugc-rules', { token: author.token });

  const created = await call('POST', '/forum', {
    token: author.token,
    body: { kind: 'WORK_DIFFICULTY', title: 'Too many meetings', body: 'Help', isAnonymous: true },
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.post.authorId, author.uid, 'the author still sees it as theirs');

  const seen = (await call('GET', '/forum', { token: coworker.token })).body.posts[0];
  assert.equal(seen.authorName, 'Anonymous Colleague');
  assert.notEqual(seen.authorId, author.uid);
  assert.ok(!JSON.stringify(seen).includes(author.uid), 'author id never leaks');
});

test('only HR can control the company competition, and it keeps its end time', async () => {
  const emp = await newUser('Comp Employee');
  const companyId = await newCompany(emp.token, 'comp.test');
  await call('POST', '/me/company', { token: emp.token, body: { companyId } });

  const first = await call('GET', '/companies/mine/competition', { token: emp.token });
  const again = await call('GET', '/companies/mine/competition', { token: emp.token });
  assert.equal(first.body.competition.endTimeIso, again.body.competition.endTimeIso);
  assert.ok(first.body.competition.remainingSeconds > 6 * 86400);

  assert.equal((await call('POST', '/companies/mine/competition/end', { token: emp.token, body: { dateKey: TODAY } })).status, 403);
});

test('daily check-in counts once per day', async () => {
  const { token } = await newUser('Checker');
  const one = await call('POST', '/me/check-in', { token, body: { dateKey: TODAY } });
  const twice = await call('POST', '/me/check-in', { token, body: { dateKey: TODAY } });
  assert.equal(one.body.profile.streak.current, 1);
  assert.equal(twice.body.profile.streak.current, 1);
  assert.equal(twice.body.alreadyCheckedIn, true);
});

test('deleting the account removes the user and their data', async () => {
  const doomed = await newUser('Leaving Soon');
  await call('POST', '/me/ugc-rules', { token: doomed.token });
  await call('POST', '/feed', { token: doomed.token, body: { content: 'bye' } });
  await call('PUT', '/health/daily', { token: doomed.token, body: { dateKey: TODAY, steps: 10 } });

  const res = await call('DELETE', '/me', { token: doomed.token });
  assert.equal(res.status, 200);
  assert.equal(await User.countDocuments({ _id: doomed.uid }), 0);
  assert.equal(await FeedPost.countDocuments({ authorId: doomed.uid }), 0);
  assert.equal(await DailyHealthMetric.countDocuments({ userId: doomed.uid }), 0);
  assert.equal((await call('GET', '/me', { token: doomed.token })).status, 401);
});

test('changing the password needs the current one and signs out other sessions', async () => {
  const { token, email } = await newUser('Pass Changer');
  const other = await call('POST', '/auth/login', { body: { email, password: 'correct-horse-9' } });
  const otherToken = other.body.token;

  assert.equal(
    (await call('POST', '/me/password', { token, body: { currentPassword: 'wrong-one-1', newPassword: 'brand-new-pass' } })).status,
    401,
  );
  assert.equal(
    (await call('POST', '/me/password', { token, body: { currentPassword: 'correct-horse-9', newPassword: 'short' } })).status,
    400,
  );
  const changed = await call('POST', '/me/password', {
    token,
    body: { currentPassword: 'correct-horse-9', newPassword: 'brand-new-pass' },
  });
  assert.equal(changed.status, 200);
  assert.ok(changed.body.token);

  assert.equal((await call('GET', '/me', { token: otherToken })).status, 401, 'other device signed out');
  assert.equal((await call('GET', '/me', { token })).status, 401, 'old token on this device also invalid');
  assert.equal((await call('GET', '/me', { token: changed.body.token })).status, 200, 'new token works');
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'correct-horse-9' } })).status, 401);
  assert.equal((await call('POST', '/auth/login', { body: { email, password: 'brand-new-pass' } })).status, 200);
});

test('log out everywhere invalidates every existing token', async () => {
  const { token } = await newUser('Everywhere Leaver');
  assert.equal((await call('POST', '/me/logout-all', { token })).status, 200);
  assert.equal((await call('GET', '/me', { token })).status, 401);
});

test('large request bodies are rejected except for the ID photo upload', async () => {
  const { token } = await newUser('Big Sender');
  const huge = 'x'.repeat(150 * 1024);
  const tooBig = await call('PATCH', '/me', { token, body: { fullName: huge } });
  assert.equal(tooBig.status, 413);
});

test('HR reviews ID cards: list pending, view photo, approve', async () => {
  const hr = await newUser('Ira Reviewer');
  const companyId = await newCompany(hr.token, 'idreview.test');
  await call('POST', '/me/company', { token: hr.token, body: { companyId } });
  await makeVerifiedHr(hr.uid);
  const emp = await newUser('Neha Newjoiner', { companyId });
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const upload = await call('POST', '/me/id-card', {
    token: emp.token,
    body: { fileName: 'id.png', mimeType: 'image/png', width: 800, height: 500, imageBase64: png },
  });
  assert.equal(upload.status, 200);
  assert.equal(upload.body.profile.verificationStatus, 'UNDER_REVIEW');

  // Employees can't use the review tools.
  assert.equal((await call('GET', '/hr/id-cards', { token: emp.token })).status, 403);

  const pending = await call('GET', '/hr/id-cards', { token: hr.token });
  assert.deepEqual(pending.body.submissions.map((s) => s.name), ['Neha Newjoiner']);
  const image = await call('GET', `/hr/id-cards/${emp.uid}/image?format=base64`, { token: hr.token });
  assert.equal(image.status, 200);
  assert.equal(image.body.mimeType, 'image/png');
  assert.equal(image.body.base64, png);

  const approved = await call('PATCH', `/hr/id-cards/${emp.uid}`, { token: hr.token, body: { status: 'VERIFIED' } });
  assert.equal(approved.status, 200);
  const me = await call('GET', '/me', { token: emp.token });
  assert.equal(me.body.profile.verificationStatus, 'VERIFIED');
  assert.equal((await call('GET', '/hr/id-cards', { token: hr.token })).body.submissions.length, 0);
});

test('hideFromLeaderboard keeps you off coworkers\' leaderboard but you still see yourself', async () => {
  const a = await newUser('Private Person');
  const companyId = await newCompany(a.token, 'private.test');
  await call('POST', '/me/company', { token: a.token, body: { companyId } });
  const b = await newUser('Public Person', { companyId });
  await call('PATCH', '/me', { token: a.token, body: { hideFromLeaderboard: true } });

  const seenByB = await call('GET', `/companies/mine/leaderboard?date=${TODAY}`, { token: b.token });
  assert.deepEqual(seenByB.body.members.map((m) => m.fullName), ['Public Person']);
  const seenByA = await call('GET', `/companies/mine/leaderboard?date=${TODAY}`, { token: a.token });
  assert.ok(seenByA.body.members.some((m) => m.fullName === 'Private Person'));
});

test('daily history returns only my last N days', async () => {
  const me = await newUser('History Owner');
  const someone = await newUser('Someone Else');
  await call('PUT', '/health/daily', { token: me.token, body: { dateKey: '2026-11-28', steps: 100 } });
  await call('PUT', '/health/daily', { token: me.token, body: { dateKey: TODAY, steps: 300 } });
  await call('PUT', '/health/daily', { token: me.token, body: { dateKey: '2026-10-01', steps: 999 } });
  await call('PUT', '/health/daily', { token: someone.token, body: { dateKey: TODAY, steps: 5000 } });
  const res = await call('GET', `/health/daily?end=${TODAY}&days=7`, { token: me.token });
  assert.deepEqual(res.body.metrics.map((m) => [m.dateKey, m.steps]), [['2026-11-28', 100], [TODAY, 300]]);
});

// a real (tiny) JPEG-sized payload: 2 KB of bytes is enough for the server checks
const FAKE_JPEG_BASE64 = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2048, 7)]).toString('base64');

test('profile photo: upload, signed link, shown to others, replace, remove', async () => {
  const owner = await newUser('Photo Owner');
  const companyId = await newCompany(owner.token, 'photo.test');
  await call('POST', '/me/company', { token: owner.token, body: { companyId } });
  const friend = await newUser('Photo Friend', { companyId });

  assert.equal((await call('GET', '/me', { token: owner.token })).body.profile.photoUrl, null);

  const bad = await call('PUT', '/me/avatar', { token: owner.token, body: { mimeType: 'text/html', imageBase64: FAKE_JPEG_BASE64 } });
  assert.equal(bad.status, 400);

  const up = await call('PUT', '/me/avatar', { token: owner.token, body: { mimeType: 'image/jpeg', imageBase64: FAKE_JPEG_BASE64 } });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  const link = up.body.profile.photoUrl;
  assert.match(link, /^\/api\/avatars\/[a-f0-9]{24}\?v=1&sig=[\w-]{32}$/);

  // the signed link works without a login token, and other web pages may show it
  const img = await fetch(base.replace(/\/api$/, '') + link);
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/jpeg');
  assert.equal(img.headers.get('cross-origin-resource-policy'), 'cross-origin');
  assert.equal((await img.arrayBuffer()).byteLength, 2052);

  // a changed signature is refused
  const tampered = await fetch(base.replace(/\/api$/, '') + link.replace(/sig=.{4}/, 'sig=AAAA'));
  assert.equal(tampered.status, 403);

  // coworkers see the photo on the leaderboard and directory
  const board = await call('GET', `/companies/mine/leaderboard?date=${TODAY}`, { token: friend.token });
  assert.equal(board.body.members.find((m) => m.uid === owner.uid).photoUrl, link);
  const members = await call('GET', '/companies/mine/members', { token: friend.token });
  assert.equal(members.body.members.find((m) => m.id === owner.uid).photoUrl, link);

  // feed posts carry the author's photo
  await call('POST', '/me/ugc-rules', { token: owner.token });
  const post = await call('POST', '/feed', { token: owner.token, body: { content: 'Hello with a photo' } });
  assert.equal(post.body.post.author.photo_url, link);

  // anonymous forum posts never include the photo
  const anon = await call('POST', '/forum', {
    token: owner.token,
    body: { kind: 'IDEA', title: 'Secret idea', isAnonymous: true },
  });
  assert.equal(anon.body.post.authorPhotoUrl, null);

  // a new photo makes the old link stop working
  const second = await call('PUT', '/me/avatar', { token: owner.token, body: { mimeType: 'image/png', imageBase64: FAKE_JPEG_BASE64 } });
  assert.match(second.body.profile.photoUrl, /\?v=2&/);
  assert.equal((await fetch(base.replace(/\/api$/, '') + link)).status, 404);

  const removed = await call('DELETE', '/me/avatar', { token: owner.token });
  assert.equal(removed.body.profile.photoUrl, null);
  assert.equal((await fetch(base.replace(/\/api$/, '') + second.body.profile.photoUrl)).status, 404);
});

test('profile photo: too big is rejected, and deleting the account removes it', async () => {
  const user = await newUser('Big Photo');
  const huge = Buffer.alloc(600 * 1024, 1).toString('base64');
  const res = await call('PUT', '/me/avatar', { token: user.token, body: { mimeType: 'image/jpeg', imageBase64: huge } });
  assert.ok([400, 413].includes(res.status), `status ${res.status}`);

  await call('PUT', '/me/avatar', { token: user.token, body: { mimeType: 'image/jpeg', imageBase64: FAKE_JPEG_BASE64 } });
  const { Avatar } = require('../src/models');
  assert.equal(await Avatar.countDocuments({ userId: user.uid }), 1);
  await call('DELETE', '/me', { token: user.token });
  assert.equal(await Avatar.countDocuments({ userId: user.uid }), 0);
});
