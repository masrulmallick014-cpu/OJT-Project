# PulseCorp: Codebase Analysis

> Phase 1 output. Written from reading the actual source (not file names). It describes the code
> **as it is now**, after the MongoDB migration and fixes. Section 9 lists what the original code
> looked like and what was wrong with it.

## 1. What the application is

PulseCorp is a **workplace wellness app** for employees: daily step goal, water log, 2-minute
breathing, opt-in team step challenges, a coworker community, and **privacy-first HR sharing**
(health data goes to HR only with explicit, per-category opt-in; company averages need ≥ 5 people).

## 2. Technology stack

| Layer | Technology | Version | Where |
|---|---|---|---|
| Mobile + web UI | React Native + Expo | RN 0.88, Expo SDK 58, React 19.3 | `App.js`, `src/` |
| Language | JavaScript (no TypeScript) | | everywhere |
| Device health | `expo-sensors` (pedometer, accelerometer), `react-native-health-connect` (Android), `react-native-health` (iOS HealthKit) | | `src/services/healthService.js` |
| Device storage | AsyncStorage (cache), `expo-secure-store` (secrets) | | `src/lib/secureStorage.js` |
| Notifications | `expo-notifications` (local, scheduled) | 58.1 | `src/services/reminderService.js` |
| API server | Node.js + Express 5 | Node ≥ 20 (tested on 26) | `backend/src/` |
| Database | MongoDB via Mongoose 9 | | `backend/src/models/` |
| Auth | bcryptjs (12 rounds) + JSON Web Tokens (HS256, 30 days, `tokenVersion`) | | `backend/src/routes/auth.js`, `middleware/auth.js` |
| Server hardening | helmet, cors, express-rate-limit | | `backend/src/app.js` |
| Tests | Node test runner, mongodb-memory-server, Babel harness | | `tests/`, `backend/test/` |
| Web hosting | Vercel (static web export) | | `vercel.json` |

## 3. Architecture

```
┌──────────────────────── Phone / browser (Expo app) ────────────────────────┐
│ Screens (src/features/*)                                                    │
│      │ useWellness() / useFeed() ...                             │
│ WellnessContext (state + actions)   communityStore (feed, DMs)              │
│      │                                   │                                  │
│ healthService (sensors, Health Connect)  │      reminderService (local      │
│ companyService (offline-mode data)       │       daily notification)        │
│      │                                   │                                  │
│ apiClient ── HTTPS + "Authorization: Bearer <JWT>" ───────────────┐         │
│ secureStorage (JWT)   AsyncStorage (per-user cache)               │         │
└───────────────────────────────────────────────────────────────────┼─────────┘
                                                                    ▼
┌──────────────────────── backend/ (Express) ─────────────────────────────────┐
│ helmet · cors · body limits · rate limits                                   │
│ requireAuth (verify JWT, load user from DB, check tokenVersion)             │
│ routes: auth · me · companies · health · hr · feed · connections · forum ·  │
│         chat · activities · moderation          (56 endpoints)              │
│ validate.js (types + limits)  serialize.js (what may leave the server)      │
└──────────────────────────────────────┬──────────────────────────────────────┘
                                       ▼
                        MongoDB (14 collections, Mongoose models)
```

**Two run modes** (decided once at start-up by `EXPO_PUBLIC_API_URL`):

| Mode | When | Data lives in |
|---|---|---|
| Cloud | `EXPO_PUBLIC_API_URL=auto` or a URL | MongoDB (phone keeps a cache) |
| Offline demo | `EXPO_PUBLIC_API_URL=` empty | this phone only; community shows labeled *Demo* people |

## 4. Folder structure

```
C:\ojt
├── App.js, index.js            entry points
├── app.json                    Expo config: permissions, plugins (Health Connect, secure store, image picker, notifications)
├── metro.config.js             bundler config (skips backend/, optional native modules)
├── .env / .env.example         app settings (EXPO_PUBLIC_API_URL only, no secrets)
├── src/
│   ├── context/WellnessContext.js      the "brain": 44 state values + 67 actions (~2,760 lines)
│   ├── navigation/RootNavigator.js     picks the screen (onboarding state machine), tabs, notifications modal
│   ├── features/                       screens
│   │   ├── auth/AuthScreen.js          sign up / log in
│   │   ├── onboarding/                 health permissions → body info → company + ID photo
│   │   ├── dashboard/HomeScreen.js     Today: steps ring, water, breathing, weekly recap
│   │   ├── challenges/ChallengesScreen.js   leaderboard, competition, personal challenges
│   │   ├── mindful/MindfulScreen.js    breathing library, team activities
│   │   ├── community/CommunityScreen.js     feed, office chat, support board, tips
│   │   ├── social/                     feed, connections, 1-on-1 chat
│   │   ├── gate/MotivationalGateScreen.js   optional daily quote gate
│   │   └── settings/                   profile, privacy, HR tools, account security, diagnostics
│   ├── services/
│   │   ├── apiClient.js                every HTTP call to the backend
│   │   ├── healthService.js            sensors + Health Connect/HealthKit + health maths
│   │   ├── healthConnect(.android).js, healthKit(.ios).js   platform-specific native loaders
│   │   ├── companyService.js           ID photo picker + offline-mode company/roster storage
│   │   └── reminderService.js          schedules the daily reminder
│   ├── lib/
│   │   ├── communityStore.js           feed/connections/DMs store + hooks (cloud or demo)
│   │   └── secureStorage.js            SecureStore wrapper (web fallback)
│   ├── utils/                          logger, time, weeklySummary, useCountdown, haptics
│   ├── constants/appDefaults.js        default settings, quotes, mindful sessions, demo coworkers
│   └── theme/, components/common/      colours, typography, icons, progress ring, badge
├── backend/
│   ├── src/index.js                    start: read .env → connect MongoDB → listen
│   ├── src/app.js                      Express app (security middleware + routes + error handler)
│   ├── src/models/*.js                 one Mongoose model per collection
│   ├── src/routes/*.js                 API endpoints
│   ├── src/middleware/auth.js          JWT check, HR/company guards
│   ├── src/utils/                      validation, serialization, moderation helpers, errors
│   ├── scripts/make-hr-admin.js        the only way to grant/revoke HR Admin
│   └── test/api.test.js                21 API tests on a real temporary MongoDB
├── tests/
│   ├── releaseVerification.test.js     11 app suites (compile, logic, privacy, config)
│   └── appServerContract.test.js       the app's own client code against the real server
├── android/                            generated native Android project
└── docs/, public/                      privacy policy, Play Store notes, delete-account page
```

## 5. Important files and responsibilities

| File | Responsibility |
|---|---|
| `src/context/WellnessContext.js` | Boot (token → `GET /api/me`), sign-up/login/logout/delete, per-user workspace cache, step streaming + upload, company data polling, consent, HR tools, forum/chat/activities, notifications, reminders, weekly summary. |
| `src/services/apiClient.js` | Resolves the server URL (`auto` = Metro host:4000), adds the JWT, 15 s timeout, turns server errors into `ApiError(status, message, code)`, logs out on invalid token. |
| `src/lib/communityStore.js` | Optimistic updates for feed/likes/comments/polls/connections/DMs; reverts and shows `syncError` when the server refuses; offline demo data clearly labeled. |
| `src/services/healthService.js` | Pedometer + accelerometer fusion with anti-shake filter; Health Connect aggregate totals; resting HR; sleep stages; daily step record with midnight rollover. |
| `backend/src/middleware/auth.js` | Verifies JWT, re-loads the user (role always from DB), rejects tokens after password change. |
| `backend/src/routes/hr.js` | HR-only: individual health (consent + category filtered), ID-card review. |
| `backend/src/routes/companies.js` | Leaderboard (respects hide-me), directory, k ≥ 5 aggregate, competition. |
| `backend/src/routes/me.js` | Own profile (whitelisted fields), consent + audit log, check-in, company join, ID upload, password, logout-all, full deletion. |

## 6. Features (user-facing) and how they work

| Feature | Frontend | Backend / storage | Real data? |
|---|---|---|---|
| Sign up / login / logout | AuthScreen → `signUpWithEmail` / `loginWithEmail` | `/api/auth/*`, bcrypt, JWT | ✅ |
| Onboarding (3 steps) | HealthPermissions → Onboarding → CompanyVerification | `PATCH /api/me`, `/api/me/company`, `/api/me/id-card` | ✅ |
| Live steps | healthService (sensors + Health Connect aggregate) | `PUT /api/health/daily` (≤ every 30 s) | ✅ (device) |
| Heart rate / sleep | Health Connect HeartRate, RestingHeartRate, SleepSession (+stages) | uploaded in daily row | ✅ when a watch writes data |
| Water / breathing / workouts | Home quick actions | daily row + phone cache | ✅ (user-entered) |
| Weekly recap | `utils/weeklySummary.js` | `GET /api/health/daily?days=7` | ✅ last 7 days |
| Daily reminder | `reminderService` | none (local notification) | ✅ |
| In-app notifications | goal reached, new activity, reply on my post, check-in nudge | derived from real events | ✅ |
| Check-in count | once per day | `POST /api/me/check-in` | ✅ |
| Company leaderboard + competition | ChallengesScreen | `/api/companies/mine/*` | ✅ across devices |
| HR consent + audit log | Settings | `PUT /api/me/consent`, `consentauditlogs` | ✅ |
| HR individual summary | Settings (HR only) | `/api/hr/employees/:id/health` | ✅ consent-filtered |
| HR ID review | Settings → HrIdReviewCard | `/api/hr/id-cards*` | ✅ |
| Company aggregate | Settings | `/api/companies/mine/aggregate` (k ≥ 5) | ✅ |
| Feed, likes, replies, polls | FeedScreen + communityStore | `/api/feed/*` | ✅ (cloud) / labeled demo (offline) |
| Connections + DMs | Carousel, RequestsInbox, ChatRoom | `/api/connections/*` | ✅ |
| Support board / tips (anonymous option) | CommunityScreen | `/api/forum/*` | ✅, anonymity enforced server-side |
| Office chat | CommunityScreen | `/api/chat/:room/messages` | ✅ (polling every 15 s) |
| Team activities (suggest, vote, join) | MindfulScreen / Home | `/api/activities/*` | ✅ |
| Block / report | Feed, Community, Settings | `/api/moderation/*` | ✅ |
| Change password / log out everywhere | AccountSecurityCard | `/api/me/password`, `/api/me/logout-all` | ✅ |
| Delete account | Settings | `DELETE /api/me` (cascades 14 collections) | ✅ |

## 6b. Quick lookup (where is what)

**Which screen shows when** (`src/navigation/RootNavigator.js` → `renderCurrentScreen`):
`appBooting` → loader. Otherwise `determineOnboardingStep` (in WellnessContext) decides:

| Condition | Step | Screen |
|---|---|---|
| no login | `AUTH` | `features/auth/AuthScreen.js` |
| `healthPermissionsCompleted` false | `HEALTH_PERMISSIONS` | `features/onboarding/HealthPermissionsScreen.js` |
| `onboardingCompleted` false, or height < 140 / weight < 35 | `BIOMETRICS` | `features/onboarding/OnboardingScreen.js` |
| no `companyId`, or `companyOnboardingCompleted` false | `COMPANY_ID_VERIFICATION` | `features/onboarding/CompanyVerificationScreen.js` |
| all done | `COMPLETED` | optional `gate/MotivationalGateScreen.js`, then the tabs |

Tabs: `home` → HomeScreen, `leaderboard` → ChallengesScreen, `calm` → MindfulScreen,
`community` → CommunityScreen (its first tab embeds `social/FeedScreen.js`), `profile` → `profile/ProfileScreen.js`.
Settings is not a tab: the gear icon (top-left of the top bar) sets `activeTab = 'settings'` → `settings/SettingsScreen.js`,
which hides the top bar and tab bar and draws its own back arrow (also the Android back button). Closing it returns to the tab you came from.
Feed order: `communityStore.getRankedFeed()` scores posts (closeness, liked topics, freshness, cheers/replies, already-seen,
your own new post first) and keeps the order until the list of posts changes. Double-tap a post = cheer.
On web, the whole app is drawn inside a fake phone frame (RootNavigator styles).

**Main actions → server call:**

| Action (WellnessContext unless noted) | API (`apiClient.js`) | Route file |
|---|---|---|
| `signUpWithEmail` / `loginWithEmail` | `signup` / `login` | `routes/auth.js` |
| boot: saved token → profile | `getMe` | `routes/me.js` |
| `saveBodyInfo`, `updateProfileAndGoals`, `persistUserProfile` | `updateMe` (PATCH) | `routes/me.js` |
| `selectCompanyForUser` / `registerAndSelectCompany` | `joinCompany` / `createCompany` | `me.js` / `companies.js` |
| `submitAndVerifyIdCard` | `uploadIdCard` | `me.js` |
| `uploadTodayHealth` (max once per 30 s) | `putDailyMetrics` | `routes/health.js` |
| `checkInDailyStreak` | `checkIn` | `me.js` |
| `updateHrPrivacyConsent` | `updateConsent` | `me.js` (+ `consentauditlogs`) |
| `inspectEmployeeHealthForHr` | `hrGetEmployeeHealth` | `routes/hr.js` |
| `listPendingIdCards` / `loadIdCardImage` / `reviewIdCard` | `hrListIdCards` / `hrGetIdCardImage` / `hrReviewIdCard` | `hr.js` |
| `simulateCompetitionEnd` / `resetCompetitionTimer` (HR) | `endCompetition` / `startCompetition` | `companies.js` |
| `createForumPost`, `addForumReply`, upvotes, `markReplyAsAcceptedSolution` | `createForumPost` ... `setAcceptedReply` | `routes/forum.js` |
| `sendChatMessage` | `sendChatMessage` | `routes/chat.js` |
| `proposeWellnessActivity` / `toggleVote...` / `toggleJoin...` | `proposeActivity` / `voteActivity` / `joinActivity` | `routes/activities.js` |
| `blockCommunityUser` / `reportCommunityContent` | `blockUser` / `reportContent` | `routes/moderation.js` |
| feed, likes, comments, polls, friends, DMs (`communityStore`) | `getFeed` ... `sendDirectMessage` | `feed.js`, `connections.js` |
| `changePassword` / `logoutEverywhere` | same names | `me.js` |
| `deleteAccount` | `deleteMe` | `me.js` (deletes from all collections) |
| `updateProfilePhoto` / `removeProfilePhoto` (uses `avatarService.pickProfilePhoto`) | `uploadAvatar` / `deleteAvatar` | `me.js`; photos served by `routes/avatars.js` |

**Profile photos:**
- one component draws every photo: `components/common/Avatar.js`
- links come from the server as `/api/avatars/<id>?v=<version>&sig=<HMAC>`; `resolvePhotoUrl()` in `apiClient.js` adds the server address
- server fields that carry the link:

  | Field | Where it appears |
  |---|---|
  | `photoUrl` | profile, leaderboard, directory, HR screens |
  | `photo_url` | feed authors and people |
  | `author_photo_url` | feed comments |
  | `senderPhotoUrl` | chat |
  | `authorPhotoUrl` | forum (always null for anonymous posts) |
  | `proposedByPhotoUrl` | activities |
- limits: 320×320 JPEG on the phone; the server accepts up to 512 KB
- colors and gradients: `theme/colors.js`; the photo ring uses `gradients.brand`, buttons use `gradients.primaryButton`

**Timers:**
- company data (leaderboard, challenge, coworkers, averages, forum, chat, activities, blocks, reports): every 15 s
- community feed/friends (`communityStore`): every 15 s; an open DM chat: every 5 s
- Health Connect / HealthKit read: every 10 s, and when the app comes back to the front
- health upload: at most once per 30 s
- last-7-days history: every 60 s
- offline retry: every 30 s
- new-day check (water reset, check-in nudge after 11 am): every 60 s
- step record rollover: at midnight
- challenge countdown: every 1 s, only inside ChallengesScreen (`useCountdown`)

**Limits and rules:**
- password: at least 8 characters
- bcrypt: 12 rounds
- JWT: 30 days, includes `tv` (token version)
- login/sign-up: 20 tries per 15 min per IP
- API: 300 requests per minute per user
- request body: 100 KB, or 6 MB for the ID card route
- ID photo: max 4 MB, min 80×80 px
- HR averages: need at least 5 opted-in people
- posting cooldowns: 1–2 s
- water: capped at 6000 ml per day
- steps: one daily row holds max 200 000
- a step only counts if acceleration is 1.1–3.0 g and pace is 60–210 steps/min

**Saved on the phone:**
- AsyncStorage:
  - `@pulsecorp_active_session_v2` (who is logged in)
  - `@pulsecorp_user_profiles_v2` (profile cache)
  - `@pulsecorp_auth_accounts_v2` (offline accounts, no passwords)
  - `@pulsecorp_app_workspace_v2_<uid>` (water, settings, notifications, logs)
  - `@pulsecorp_steps_YYYY-MM-DD[_<uid>]` (today's steps)
  - `@pulsecorp_community_v3_<uid>` (offline community)
  - `@pulsecorp_health_permissions_v2`
  - offline company data: `@pulsecorp_companies_db_v2`, `@pulsecorp_company_roster_db_v2` and `@pulsecorp_id_submissions_db_v2`
- SecureStore (encrypted):
  - `pulsecorp_api_token` (login token)
  - `pulsecorp_pw_<uid>` (offline password hash)

**Settings files:**
- `.env`: `EXPO_PUBLIC_API_URL` (`auto` / URL / empty = offline mode)
- `backend/.env`: `MONGODB_URI`, `JWT_SECRET` (32+ chars), `PORT` (4000), `CORS_ORIGINS`
- HR admins are made with `npm --prefix backend run make-hr-admin -- email`

**Offline mode (no server):** the same screens work, with these stand-ins:
- `companyService.js` keeps companies, the roster and ID submissions in AsyncStorage
- `communityStore.js` shows demo people and posts
- `SAMPLE_DIRECTORY_COWORKERS` provides the coworker list
- you can never be HR

## 7. Data flow (example: one step)

1. `Pedometer.watchStepCount` / accelerometer peak → `evaluateAntiCheatStepGate` (1.1–3.0 g, 60–210 steps/min).
2. Valid step → today's record (`@pulsecorp_steps_YYYY-MM-DD_<uid>` in AsyncStorage) → `emitCurrentStepState` → `setMetrics` → Home ring updates.
3. Every 10 s `runNativeStoreSync` merges Health Connect's **aggregate** total: `max(sensor, healthConnect) + manualWorkoutSteps`.
4. `uploadTodayHealth` (throttled to 1 per 30 s) → `PUT /api/health/daily` → MongoDB `dailyhealthmetrics` upsert on `(userId, dateKey)`.
5. Coworkers' apps poll `GET /api/companies/mine/leaderboard` every 15 s → sorted by today's steps.

## 8. Backend and database

**14 collections:** `users`, `companies`, `dailyhealthmetrics` (unique userId+dateKey), `consentauditlogs`,
`idcardimages`, `feedposts` (embedded comments, poll options), `connections` (unique pairKey),
`directmessages`, `forumposts` (embedded replies), `chatmessages`, `wellnessactivities`, `blocks`
(unique pair), `reports`, `competitions`.

**Authorization model:**
- every route except `/api/auth/*` and `/api/health-check` requires a valid JWT;
- object-level checks on every id in a URL (same company, own connection, own post, receiver-only accept);
- role checks use the **database** role (`requireHrAdmin` = `HR_ADMIN` + `VERIFIED`);
- field-level checks: `PATCH /api/me` whitelists fields (no `role`, `verificationStatus`, `companyId`, `consent`).

## 9. Original state (before this work) — problems found

| Area | Original code | Problem |
|---|---|---|
| Database | Supabase client written by hand, `select()` always `null`; no `.env`; 3 incompatible schemas (Supabase SQL ×2, Prisma) | No database was ever used |
| "Backend" | `backend/src/server.js` imported into the app bundle; "Redis" = a JS `Map` | No server existed |
| Login | Local login never checked the password; "Demo Code" OTP logged into any email | Anyone could open any account on the device |
| Roles | "HR Admin (Demo)" button in Settings | Anyone could become HR |
| Community | All posts/people hard-coded; your posts published as "Alex Morgan" and lost on restart | Fake social data presented as a feed |
| Leaderboard | AsyncStorage roster | Only accounts on the same phone |
| Cloud sync | upsert into non-existent table, error ignored, status "SYNCED" | Silent failure |
| ID photo | `eval('require')('expo-image-picker')` (never works with Metro), package missing | Crash on phones |
| iOS health | same `eval('require')` trick | HealthKit could never load |
| Streak / notifications / timer | memory only / never created / reset each launch | Not real features |
| Health numbers | summed raw Health Connect records; "resting HR" = lowest reading; invented stress score `(bpm-50)*1.4`; sleep stages faked (all "light") | Double counting + invented analytics |
| Weekly recap | today's water + all-time totals labeled "weekly" | Mislabeled numbers |
| Team goal | `64 + myMinutes` | Invented teammates' minutes |
| Reminder time | saved, never scheduled | Fake setting |
| Privacy toggle | "keep progress private" never reached the leaderboard | Fake setting |
| Errors | ~30 empty `catch {}` | Failures invisible |
| Dead code | DashboardScreen, quotesLibrary, types, Card | ~2,000 unused lines |

## 10. Remaining technical debt (honest list)

1. **`WellnessContext.js` is ~2,760 lines** holding 44 state values and 67 actions; any change re-renders every screen. Should be split (auth / health / community / company contexts).
2. **Polling, not push:** chat and leaderboard refresh every 15 s (DMs every 5 s). Fine for a pilot; WebSockets/SSE later.
3. **No offline write queue:** changes made while the server is unreachable fail with a visible error instead of syncing later.
4. **Phone health cache is unencrypted AsyncStorage** (Android backup disabled). Sensitive enough to move to encrypted storage (e.g. MMKV with encryption).
5. **Rate-limit and cooldown state is in memory**, so it resets on restart and isn't shared between multiple server instances.
6. **`companyService` and SAMPLE coworkers** exist only for offline demo mode; two code paths to maintain.
7. **No linter / formatter config**, no CI pipeline.
8. **Build-tool vulnerabilities** reported by `npm audit` (xmldom, minimatch, uuid inside Expo/iOS config plugins); not shipped in the app; fix needs Expo upstream.

## 11. Potential security issues (current)

- JWT lifetime is 30 days with no refresh token; revocation works through `tokenVersion` (password change / logout-all), but a stolen token stays valid until then.
- Development mode uses **plain HTTP** on the LAN; production must use HTTPS (Android blocks cleartext in release builds).
- `CORS_ORIGINS` empty = all browser origins allowed (fine for dev, set it in production).
- ID-card photos are stored in MongoDB; access is HR-only per company, but there is no automatic deletion after review (retention policy TBD by the owner).
- Moderation reports are collected, but there is no moderator dashboard yet.
- This is a code review plus automated tests, **not** a penetration test or formal audit.
