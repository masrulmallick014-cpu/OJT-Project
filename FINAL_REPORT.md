# PulseCorp: Final Report

> Covers the full transformation from the original prototype to the current version.
> Status words used here: **Implemented + tested** (automated test proves it), **Implemented**
> (built, compiles, but needs a device/account to verify), **Pending** (not done).

## 1. Original application architecture

- Expo / React Native app with **no backend and no database**. All data in AsyncStorage on one phone.
- `src/lib/supabase.js`: a hand-written imitation of a Supabase client (`select()` always `null`, realtime no-op) plus a `SupabaseRealtimeEngine` class holding hard-coded people/posts in memory.
- `backend/src/server.js`: not a server; helper functions imported into the app ("Redis" was a `Map`).
- Three incompatible database designs that were never connected (2 Supabase SQL files, 1 Prisma schema).
- One 2,300-line context (`WellnessContext.js`) doing everything.

## 2. Problems identified

See `CODEBASE_ANALYSIS.md` §9 for the full table. Most important:

1. Local login never checked the password; a "Demo Code" button logged into any email.
2. Anyone could make themselves **HR Admin** from Settings, so HR "privacy rules" were client-side only.
3. The community was fake: hard-coded profiles named after real companies, your posts published as "Alex Morgan" and lost on restart.
4. Leaderboard only contained accounts from the same phone.
5. Cloud sync wrote to a table that didn't exist, ignored the error, and reported success.
6. ID-photo picker and iOS HealthKit loaded through `eval('require')`, which never works with Metro.
7. Health numbers: Health Connect steps **double counted**, "resting heart rate" = lowest reading, invented stress score, fake sleep stages.
8. Weekly Recap mislabeled (today/all-time numbers), team goal had **+64 invented minutes**, the reminder time and the leaderboard privacy switch did nothing.
9. Streak, notifications and competition timer weren't persisted / never created.
10. ~30 empty `catch {}` blocks; ~2,000 lines of dead code.

## 3. Fake data removed or replaced

| Fake item | Where | Replaced with | Status |
|---|---|---|---|
| Hard-coded feed people/posts/stories | `src/lib/supabase.js` | Cloud: real posts from MongoDB. Offline: fictional, clearly labeled *Demo* seed data (`communityStore.js`) | Implemented + tested |
| Real company names on fake people (Stripe, OpenAI, Figma...) | seed data | Fictional companies (Northwind Labs, Cedar Analytics...) | Done |
| "Alex Morgan" as current user | `CURRENT_USER_PROFILE` | Real signed-in user (`profileToCommunityUser`) | Implemented + tested |
| Fake OTP login | `AuthScreen` | Removed | Done |
| Client-side HR role switch | Settings, AuthModal | Server role, `make-hr-admin` script | Implemented + tested |
| Fake "Redis" leaderboard / HR API | `backend/src/server.js` | Real Express routes + MongoDB | Implemented + tested |
| Same-device leaderboard | `companyService` | `GET /api/companies/mine/leaderboard` | Implemented + tested |
| "Synced to cloud" without saving | `healthService` | Real `PUT /api/health/daily`, real status | Implemented + tested |
| Invented stress score / burnout risk | `healthService` | Removed (shows "No reading yet") | Done |
| "Resting HR" = lowest reading | `healthService` | `RestingHeartRate` records; otherwise "Range today" | Implemented |
| Fake sleep stages (all light) | `healthService` | Real stages or `null` | Implemented + tested (logic) |
| Summed raw Health Connect records | `healthService` | Aggregate API (de-duplicated) | Implemented + tested (logic) |
| Mislabeled Weekly Recap | `HomeScreen` | `computeWeeklySummary` (real 7 days, phone + server) | Implemented + tested |
| `64 + myMins` team total | `ChallengesScreen` | Real teammates' synced steps | Implemented |
| All-time mindful minutes in daily challenges | `ChallengesScreen` | `mindfulMinutesToday` | Implemented |
| Reminder time that schedules nothing | Settings | Real daily local notification | Implemented + tested (scheduling logic) |
| "Keep progress private" that did nothing | Settings | `hideFromLeaderboard` on the server | Implemented + tested (server) |
| Notifications list always empty | context | Real event notifications (goals, replies, activities, check-in nudge) | Implemented |
| Unlimited taps on "check-in" | context | Once per day, persisted (`POST /api/me/check-in`) | Implemented + tested |
| Chat "sample auto-reply enabled" banner | `ChatRoomScreen` | Honest connection status | Done |

**Kept on purpose (legitimate static content / config):** motivational quotes, breathing session
library, default challenge templates, office branches list, theme colours, offline-mode demo
seed data (labeled *Demo*, never shown in cloud mode).

## 4. Existing features fixed

Login (password verified), sign-up, logout, account deletion (server cascade), onboarding, company
join, ID photo upload, step sync, leaderboard, competition (fixed end time, HR-only control),
consent + audit log, HR individual view, aggregate insights (k ≥ 5), feed, likes, comments, polls,
connections, DMs, support board (server-side anonymity), office chat, team activities, block/report,
check-in streak, water log (daily reset), workout steps (no longer vanish after 10 s), weekly recap,
reminders, notifications, offline handling.

## 5. New features implemented

| Priority | Feature | Status |
|---|---|---|
| P0 | Real backend + MongoDB (56 endpoints, 14 collections) | Implemented + tested |
| P0 | Cloud/offline modes with automatic server address (`EXPO_PUBLIC_API_URL=auto`) | Implemented + tested |
| P0 | Boot loader (no login flash) + offline banner with 30 s auto-retry | Implemented |
| P1 | HR ID-card review screen (list, view photo, approve/reject) | Implemented + tested (API + contract) |
| P1 | Change password (signs out other devices) | Implemented + tested |
| P1 | Log out everywhere | Implemented + tested |
| P1 | Daily reminder notification | Implemented + tested (logic) |
| P2 | Per-user workspace keys (two accounts on one phone no longer share data) | Implemented |
| P3 (not built) | Password reset email, push notifications, WebSocket chat, moderator dashboard, refresh tokens | Pending |

## 6. APIs integrated

| API | Purpose | Credentials needed |
|---|---|---|
| PulseCorp backend (own) | everything shared | `MONGODB_URI`, `JWT_SECRET` in `backend/.env` |
| Android Health Connect (`react-native-health-connect`) | steps, distance, calories, heart rate, resting HR, sleep | none (user permission on device, dev build) |
| Apple HealthKit (`react-native-health`) | steps, heart rate | none (dev build on a Mac) — **untested** |
| expo-sensors | pedometer, accelerometer | none |
| expo-notifications | local daily reminder | none |
| expo-image-picker | ID photo | none |
| expo-secure-store / expo-crypto | token storage / offline password fingerprint | none |

No paid or third-party SaaS service was added.

## 7. Database changes

New MongoDB database (14 collections, see `LEARNING_GUIDE.md` §13 and `backend/src/models/`).
Removed: Supabase SQL schema + migration and Prisma schema (never deployed; recoverable from git).
No existing user data had to be migrated (there was no database before). On the phone, the old
shared workspace key is migrated once to a per-user key.

## 8. Security improvements

- bcrypt password hashing, JWT auth, token revocation (`tokenVersion`), login timing equalised.
- Server-side authorization: DB role, same-company checks, object ownership (OWASP API1/API3).
- `PATCH /api/me` field whitelist (no self-promotion to HR) — tested.
- Anonymous posts never leak author id — tested.
- helmet, CORS allow-list, rate limits (auth + per-user), posting cooldowns, body limits (100 KB / 6 MB ID only) — tested.
- Input validation on every field (types, lengths, ranges) — blocks NoSQL-operator injection (tested).
- Secrets only in `backend/.env` (git-ignored, checked by test); token in SecureStore.
- `npm audit`: **backend 0 vulnerabilities**; app: 9 (1 high, 8 moderate) all in build-time Expo/iOS config tooling (`@xmldom/xmldom`, `minimatch`, `uuid`), not shipped in the app; the only offered fix downgrades Expo → not applied.

## 9. Performance improvements

- Removed a global 1-second timer that re-rendered the whole app every second (countdown now local to Challenges via `useCountdown`).
- Accelerometer-driven UI updates throttled to 2/s (steps still instant); was ~7 re-renders/s while moving.
- Health uploads throttled to 1 per 30 s (was one per step in the original design).
- Feed/leaderboard polling 15 s, DMs 5 s only while a chat is open.
- Indexed queries for leaderboard, daily rows, chat; aggregate API instead of reading every raw record.

## 10. Tests executed and results (run on Windows, Node 26.13.1)

| Command | What it covers | Result |
|---|---|---|
| `npm test` | 11 suites: compile every JS file, onboarding state machine, health math, HR checks, ID upload, community rules (real user), offline client, Android manifest + backend wiring, weekly summary, reminder scheduling, Health Connect aggregate + sleep stages | **11/11 passed** |
| `npm run server:test` | 21 API tests on a real temporary MongoDB: auth, injection, role escalation, upsert, cross-device leaderboard, HR consent, k ≥ 5, feed block/report, DMs, anonymity, competition, check-in, deletion, password change, logout-all, body limit, ID review, leaderboard privacy, history range | **21/21 passed** |
| `npm run test:contract` | the app's own `apiClient` + `communityStore` against the real server (20 flows) | **passed** |
| `npx expo export --platform web` | full production bundle | **built (492 modules)** |
| `npm audit --omit=dev` | dependencies | backend 0; app 9 build-tool advisories (see §8) |

Not run: a linter (none configured), UI tests on a real Android/iOS device, Health Connect on a
real phone, a test against **your** MongoDB Atlas (no URL provided yet).

## 11. Features still incomplete

- Password reset by email / email verification (needs an email provider).
- Push notifications for social events (needs Expo push credentials + dev build).
- Moderator dashboard for reports.
- Real-time chat (currently polling).
- Offline write queue (changes made offline fail visibly instead of syncing later).
- iOS HealthKit resting heart rate / sleep (not read yet; untested on iPhone).
- Splitting `WellnessContext.js`.

## 12. Configuration you must provide

| Setting | Where | Example |
|---|---|---|
| `MONGODB_URI` | `backend/.env` | `mongodb+srv://user:pass@cluster.mongodb.net/pulsecorp` |
| `JWT_SECRET` | `backend/.env` | already generated (keep private) |
| `CORS_ORIGINS` (production web) | `backend/.env` | `https://app.yourdomain.com` |
| `EXPO_PUBLIC_API_URL` | `.env` | `auto` (dev) / `https://api.yourdomain.com` (prod) |
| First HR Admin | terminal | `npm --prefix backend run make-hr-admin -- hr@company.com` |
| Privacy policy owner fields | `docs/PRIVACY_POLICY_AND_PLAY_STORE_COMPLIANCE.md` | `[OWNER_REQUIRED: ...]` |

## 13. Known limitations

- Dev mode uses plain HTTP on the LAN; Android release builds need HTTPS.
- Rate-limit state in memory (single server instance).
- Phone health cache unencrypted (AsyncStorage; Android backup disabled).
- "Active minutes" and calories are **estimates** from steps (labeled as such).
- This is code review + automated testing, not a security audit or penetration test.

## 14. Recommended next steps

1. Paste `MONGODB_URI`, run `npm run server`, test on two phones.
2. Deploy the backend with HTTPS (Render / Railway / Fly.io) and set `CORS_ORIGINS`.
3. Add refresh tokens (short-lived access token) and email password reset.
4. Split `WellnessContext.js` into auth / health / company / community contexts.
5. Add ESLint + Prettier and a CI job running `npm run test:all`.
6. Add Expo push notifications for replies / connection requests.
7. Encrypt the on-device health cache.

---

## Code clean-up pass (2026-11-30)

No behaviour was changed. This pass only made the code easier to read:

- Rewrote about 450 comments in plain, short English. Removed "before this fix" history notes, since git keeps that history.
- Renamed unclear functions: `verifyHrTelemetryAccessLocally` is now `checkHrAccessOffline`, `useAlgorithmicFeed` is now `useFeed`, `saveBiometricOnboarding` is now `saveBodyInfo`, and `rpcGetRankedFeed` is now `getRankedFeed`.
- Switched 15 files from 4-space to 2-space indentation, so every file uses the same style.
- Tidied `healthService.js`, which looked like compiled TypeScript output: added blank lines between functions, put `} else {` on one line, and made short `if` statements one line each.
- Moved fixed data (default settings, the mindful session list, demo coworkers) from `WellnessContext.js` into `src/constants/appDefaults.js`. That file shrank from about 3,080 lines to about 2,860.
- After the pass, all tests still pass: app 11/11, backend 21/21, and the contract check. The web build still works (493 modules).

## Unused files and code removed (2026-11-30)

The app works the same as before. Everything removed below was not used by any screen, test or config:

- **Files:**
  - `project_structure.txt` (4.5 MB file list from the old TypeScript version)
  - `dist-web/` and `dist/` (old web builds; `npm run build:web` makes a new one)
  - `web/` (a copy of `public/delete-account.html`)
  - `.expo/` (Expo's local cache)
  - `.vscode/` (empty)
  - the Android build caches
  - `app.config.js` (its plugins now live in `app.json`)
  - `src/theme/index.js` (nothing imported it)
  - `src/constants/mockData.js` (merged into `appDefaults.js`)
- **App code:**
  - 6 context actions that no screen called: `openOnboardingFlow`, `syncWearable`, `setQuoteCategory`, `resetWaterIntake`, `approveActivityByHr`, `resetAllAppData`
  - the unused `wearable` and `rhythmRange` state
  - `pedometerStatus`
  - 2 unused `healthService` methods
  - 3 unused API client wrappers
  - unused style blocks
  - `export` on names that only their own file uses
- **Server code:**
  - routes that the app never called: `POST /api/activities/:id/approve` (with the `hrApproved` field), `GET /api/me/consent-log`, `DELETE /api/feed/:id` and `DELETE /api/forum/:id`
  - The consent audit log is still written on every change.
- **Packages:** removed `expo-status-bar`, which nothing used.
- **Config:**
  - Removed `intentFilters` from `app.json`. Expo turned them into wrong action names, and the `react-native-health-connect` plugin already adds the correct ones.
  - The custom manifest plugin now only does what `app.json` can't: `allowBackup="false"` and the Android 14 permission-usage alias.
  - Added `blockedPermissions` so the build no longer requests microphone or old storage permissions.
  - Removed unused path aliases from `jsconfig.json`.
- **Data:** removed made-up quote authors. The quotes were credited to "Seneca", "Marcus Aurelius" and "Elena Rostova", but none of them wrote those lines.
- **Bug fixed:** on the welcome screen, picking a quote category now highlights the chosen category.
- **Not removed:** the `android/` folder, because the tests read its manifest and Gradle settings. It is older than `app.json`, so run `npx expo prebuild --clean` before building for a phone.

## Profile photos and new social-app design (2026-11-30)

Research and sources: `REAL_WORLD_RESEARCH.md`, "Addendum".

**Profile photos (implemented and tested):**
- **Picking a photo:** choose from the gallery or take one with the camera. The app crops it to a square and shrinks it to a 320×320 JPEG (about 30 KB). Code: `src/services/avatarService.js`, using the new package `expo-image-manipulator`.
- **Server:**
  - `PUT /api/me/avatar` uploads a photo. It accepts JPEG, PNG or WebP up to 512 KB, with a request body limit of 1 MB.
  - `DELETE /api/me/avatar` removes it.
  - `GET /api/avatars/:userId?v=&sig=` serves the photo. It needs no login, but the link must carry a valid HMAC signature. An old link stops working once the photo is changed or removed.
- **Storage:** photos live in a new `avatars` collection. `users` has two new fields, `hasAvatar` and `avatarVersion`. Deleting an account also deletes its photo.
- **Where photos appear:**
  - your profile, the bottom tab bar and onboarding step 2 (where adding a photo is optional)
  - feed posts, comments and the row of people at the top of the feed
  - friend requests, direct-message chats and office chat
  - forum posts and replies (anonymous posts never send the photo)
  - the leaderboard podium and ranking list, the coworker directory, and the HR screens
- **Offline mode:** the photo is kept inside the profile saved on the phone.

**New look (implemented; not yet checked on a real phone screen):**
- **Theme:** a new color theme (`src/theme/colors.js`): white, ink black, and a sunset gradient of orange, pink and violet. About 380 hard-coded old colors in the screens were mapped to it.
- **`Avatar` component:** a new reusable component (`src/components/common/Avatar.js`). It shows the photo, or colorful initials when there is no photo. It can draw a gradient ring and a camera "edit" badge.
- **Top bar and tabs:** a wordmark top bar with a streak pill and a notifications heart. The bottom bar has icons only, and your photo is the last tab.
- **Feed:**
  - a row of people at the top
  - short posts shown as colorful square tiles
  - heart, reply, message and save icons under each post, then "N cheers" and the caption with the name in bold
  - a "…" menu with Report and Block
  - a "You're all caught up" ending
- **Profile:** an Instagram-style header with a big photo, a stats row, a short bio, "Edit profile" and "Change photo" buttons, and shortcut bubbles.
- **Bug fixed:** the leaderboard no longer labels real coworkers "· Demo" in server mode.
- **Bug fixed (web would not open):** the theme file had not been saved with the new `brand` gradient, so the app crashed on start. It is now saved, and checked in a real (headless) Chrome with screenshots of Home, Feed, Profile and Challenges.
- **Bug fixed (server overload):** the 15-second company reload restarted itself after every reload, so it ran about once a second and hit the server rate limit ("Too many requests"). It now uses refs and runs once per 15 s. Measured: 17 reloads in 20 s before the fix, 1 after.
- **Cleanup:** removed 72 style blocks the new layout no longer uses.

**Tests after this change:**
- app 12/12 (new suite 12 checks the photo crop, resize and links)
- server 23/23 (2 new photo tests)
- contract check passed (new photo step)
- web build passes (508 modules)

## Less reading, more icons + Settings page (2026-12-02)

Full explanation (what, why, other options): `UI_CHANGES_EXPLAINED.md`.
- **Settings:** a gear at the top-left of the top bar opens a new Settings page (`src/features/settings/SettingsScreen.js`, rewritten). It has a search box, icon rows with current values, and one short page per topic. Supports the Android back button.
- **Profile:** a new `src/features/profile/ProfileScreen.js` shows only the photo, stats, bio, buttons, shortcut bubbles and a "Today" grid. Every setting moved to Settings.
- **Short text + icons:** applied on all screens and pop-ups. `Icon.js` has 11 new icons, and Mindful/Challenges categories got emoji.
- **Feed:**
  - Instagram-style ranking in `communityStore.getRankedFeed()`, based on closeness, liked topics, freshness, popularity, already-seen, and your own new post on top.
  - The order stays the same until the list of posts changes.
  - Double-tap to cheer.
- **Not added on purpose:** addiction tricks (endless feed, fake notifications, streaks that reset). The reasons are in `UI_CHANGES_EXPLAINED.md` §8.
- **Tests:**
  - app 12/12, with a new ranking check in suite 6
  - server 23/23
  - contract check passed
  - web build passes
  - headless-Chrome screenshots checked for Home, Settings (3 pages), Profile, Feed, Challenges and Mindful
- **Not checked yet:** a real phone.

## Files: modified, created, deleted

**Created — backend (all new):**
`backend/package.json`, `backend/package-lock.json`, `backend/.env.example`, `backend/.env` (git-ignored),
`backend/src/{index,app,config,db}.js`, `backend/src/middleware/auth.js`,
`backend/src/models/{User,Company,DailyHealthMetric,ConsentAuditLog,IdCardImage,FeedPost,Connection,DirectMessage,ForumPost,ChatMessage,WellnessActivity,Block,Report,Competition,index}.js`,
`backend/src/routes/{auth,me,companies,health,hr,feed,connections,forum,chat,activities,moderation}.js`,
`backend/src/utils/{httpError,validate,serialize,moderation}.js`,
`backend/scripts/make-hr-admin.js`, `backend/test/api.test.js`

**Created — app:**
`src/lib/communityStore.js`, `src/lib/secureStorage.js`, `src/services/reminderService.js`,
`src/services/healthKit.js`, `src/services/healthKit.ios.js`, `src/utils/logger.js`, `src/utils/time.js`,
`src/utils/weeklySummary.js`, `src/utils/useCountdown.js`, `src/constants/appDefaults.js`,
`src/features/settings/AccountSecurityCard.js`, `src/features/settings/HrIdReviewCard.js`,
`tests/appServerContract.test.js`, `.env` (git-ignored)

**Created — docs:** `CODEBASE_ANALYSIS.md`, `REAL_WORLD_RESEARCH.md`, `LEARNING_GUIDE.md`, `FINAL_REPORT.md`

**Modified:**
`src/context/WellnessContext.js`, `src/services/apiClient.js`, `src/services/healthService.js`,
`src/services/companyService.js`, `src/navigation/RootNavigator.js`, `src/utils/haptics.js`,
`src/features/auth/AuthScreen.js`, `src/features/settings/SettingsScreen.js`,
`src/features/challenges/ChallengesScreen.js`, `src/features/dashboard/HomeScreen.js`,
`src/features/community/CommunityScreen.js`, `src/features/social/{FeedScreen,ChatRoomScreen,CrossCompanyCarousel,RequestsInboxModal}.js`,
`tests/releaseVerification.test.js`, `package.json`, `package-lock.json`, `app.json`, `metro.config.js`,
`.env.example`, `.gitignore`, `README.md`, `docs/PRIVACY_POLICY_AND_PLAY_STORE_COMPLIANCE.md`,
`public/delete-account.html`

**Deleted (recoverable from git):**
`backend/src/server.js`, `backend/prisma/schema.prisma`, `supabase/schema.sql`,
`supabase/migrations/20261124000000_production_schema_and_rls.sql`, `src/lib/supabase.js`, `lib/supabase.js`,
`src/features/auth/AuthModal.js`, `src/features/dashboard/DashboardScreen.js`, `src/constants/quotesLibrary.js`,
`src/types/index.js`, `src/components/common/Card.js`, `src/constants/mockData.js`,
`src/theme/index.js`, `app.config.js`, `project_structure.txt`, `dist-web/`, `web/`, `.expo/`

**New dependencies (all free):** app: `expo-secure-store`, `expo-crypto`, `expo-image-picker`,
`expo-notifications`, `react-native-health`; backend: `express`, `mongoose`, `bcryptjs`,
`jsonwebtoken`, `helmet`, `cors`, `express-rate-limit`, `dotenv`, dev: `mongodb-memory-server`.
