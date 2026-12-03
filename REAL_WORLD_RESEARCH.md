# PulseCorp: Real-World Research

> Phase 2 output. How production apps and official platform docs solve the problems this app has,
> and what was decided for PulseCorp. Each section: **what real apps do → why → does PulseCorp
> need it → how it was implemented**. Sources are listed per section and at the end.
>
> Note on sources: official docs (Android, Expo, OWASP, Express, MongoDB) were preferred. Some
> findings came from vendor blogs or community posts; those are marked as such. Library APIs were
> double-checked against the **installed type definitions** in `node_modules`, not just web pages.

---

## 1. Product category: corporate wellness / step-challenge apps

**What real apps do.** Workplace wellness started as "a pedometer and a month-long step challenge"
and grew into broader health hubs. Current step-challenge apps (e.g. MOVE•ZEN•GO, Step Challenge,
WellChallenge on the App Store) offer: leaderboards, team challenges, wearable sync (Apple Health,
Garmin, Fitbit), background step sync, and ask users to grant step/calorie permissions before
joining a corporate challenge. Privacy-wise, the common model is: **the app gives the employee
personal insights, while HR/management only receives anonymized, aggregate data**.

**Why.** SHRM reports that employees disengage when they lack control over data collection or feel
data is used beyond the activity's purpose. Vendors let people delete personal data while keeping
aggregate participation records.

**PulseCorp needs it?** Yes, it is the core of the product.

**Implemented.**
- Leaderboard and competition served from MongoDB, so every coworker's phone counts (`routes/companies.js`).
- HR sees **nothing** about an individual unless that person opts in, and then only the categories they ticked (`routes/hr.js`); company averages hidden until **k ≥ 5** opted-in people (`/mine/aggregate`).
- Leaderboard opt-out ("keep my progress private" → `hideFromLeaderboard`).
- Full self-service deletion (`DELETE /api/me`) and an audit log for every consent change.

Sources: [SHRM: wellness platforms & data privacy](https://www.shrm.org/topics-tools/news/benefits-compensation/wellness-platforms-provide-flexibility-raise-data-privacy-concerns),
[Computerworld: 14 ways to improve wellness programs with wearables](https://www.computerworld.com/article/1647427/14-ways-to-improve-corporate-wellness-programs-with-wearables-2.html),
[TalkAndroid: guide to corporate wellness apps](https://www.talkandroid.com/522116-a-guide-to-corporate-wellness-apps/) (commentary),
App Store listings: [MOVE•ZEN•GO](https://apps.apple.com/us/app/movezengo/id1594403776), [Step Challenge](https://apps.apple.com/bw/app/step-challenge/id1672797678), [WellChallenge](https://apps.apple.com/se/app/wellchallenge/id6478206447?l=en-GB).

---

## 2. Reading steps from Android Health Connect without double counting

**What real apps do.** Use Health Connect's **Aggregate API** (`StepsRecord.COUNT_TOTAL`) instead
of reading raw records and adding them up. Health Connect de-duplicates Activity data using the
priority list the **user** sets, so a phone and a watch writing the same walk are counted once. The
docs note that on-device phone steps have `DataOrigin = android` and are included automatically
when you don't filter by origin.

**Why.** If two apps both write steps, summing raw `Steps` records doubles the count.

**PulseCorp needs it?** Yes. The original code summed raw records (`readRecords('Steps')`).

**Implemented.** `readHealthConnectTotal()` in `src/services/healthService.js` calls
`aggregateRecord({ recordType, timeRangeFilter })` for Steps (`COUNT_TOTAL`), ActiveCaloriesBurned
(`ACTIVE_CALORIES_TOTAL.inKilocalories`) and Distance (`DISTANCE.inMeters`), and only falls back to
summing raw records if aggregate is unavailable. The exact field names were verified in
`node_modules/react-native-health-connect/lib/typescript/types/aggregate.types.d.ts`.
Tested in suite 11 (aggregate 3000 vs raw 6000).

Also from the record types: Health Connect has a real **`RestingHeartRate`** record and
**sleep stages** (`SleepStageType`: AWAKE=1, LIGHT=4, DEEP=5, REM=6 ...). The app now reads those
instead of inventing them.

Sources: [Android: Read aggregated data](https://developer.android.com/health-and-fitness/health-connect/aggregate-data),
[Android: Track steps](https://developer.android.com/health-and-fitness/health-connect/features/steps),
[Android: Read raw data](https://developer.android.com/health-and-fitness/health-connect/read-data),
[StepsRecord reference](https://developer.android.com/reference/androidx/health/connect/client/records/StepsRecord),
[react-native-health-connect docs](https://matinzd.github.io/react-native-health-connect/docs/get-started),
[react-native-health-connect wiki (Expo / dev build note)](https://github.com/matinzd/react-native-health-connect/wiki).

---

## 3. Native health libraries and Expo Go

**What real apps do.** Health Connect and HealthKit wrappers are native modules; they need a
**development build** (`npx expo run:android` / EAS), not Expo Go. The library README states it
can't be used in Expo Go.

**Implemented.** Platform files (`healthConnect.android.js`, `healthKit.ios.js`) with static imports
(the old `eval('require')` trick never works with Metro), and README instructions to use a dev build.

Sources: [react-native-health-connect wiki](https://github.com/matinzd/react-native-health-connect/wiki),
[npm: react-native-health-connect](https://npmjs.com/package/react-native-health-connect).

---

## 4. Frontend ↔ backend communication and authentication

**What real apps do.**
- Never let a mobile app hold database credentials; the app talks to an API server and the
  **server** enforces access rules. (Supabase calls its public key safe *only because* Row Level
  Security runs on the server; the same principle applies to any backend.)
- Store the session token in the OS keystore (`expo-secure-store` → Android Keystore / iOS
  Keychain), never in AsyncStorage (React Native docs: AsyncStorage is unencrypted).
- Many production apps use short-lived access tokens + refresh tokens (community guides suggest
  5–15 min; Clerk's Expo SDK uses 60 s tokens). That is the "gold standard" but adds complexity.

**PulseCorp needs it?** Server-side enforcement and secure token storage: yes (done). Refresh-token
rotation: not yet (see "Not adopted").

**Implemented.** Express API; bcrypt (12 rounds) password hashes; HS256 JWT signed with
`JWT_SECRET`; token in SecureStore; the server re-loads the user on every request so the **role
comes from the database**; `tokenVersion` lets the server revoke all tokens (password change,
"log out everywhere"). Login uses one error message for wrong email/password and a dummy bcrypt
compare so response time doesn't reveal which emails exist.

Sources: [Expo SecureStore docs](https://docs.expo.dev/versions/latest/sdk/securestore),
[React Native security docs (AsyncStorage is unencrypted)](https://reactnative.dev/docs/security),
[Supabase: Securing your data](https://supabase.com/docs/guides/database/secure-data),
[Expo forum: storing JWT in SecureStore](https://forums.expo.dev/t/storing-jwt-in-securestore/7416),
[Clerk: session expiry in React Native](https://clerk.com/articles/how-to-handle-session-expiry-in-a-react-native-app-with-clerk) (vendor),
[Refresh-token flow guide](https://maratib.github.io/guides/reactnative/bun/auth-system) (community).

---

## 5. API security: OWASP API Security Top 10 (2023)

**What real apps do.** OWASP ranks **Broken Object Level Authorization (BOLA)** as API1:2023: APIs
expose object ids in URLs, and every handler must check the caller may access *that* object.
**API3:2023 (Broken Object Property Level Authorization)** merges "excessive data exposure" and
"mass assignment": control which fields can be read and written.

**PulseCorp needs it?** Yes; health data is sensitive.

**Implemented.**
- BOLA: every `:id` route checks ownership/scope (same company for HR, forum, activities, chat;
  participant for connections/messages; receiver-only for accepting requests; author-only for
  deleting posts or marking accepted answers).
- Mass assignment: `PATCH /api/me` whitelists fields; `role`, `verificationStatus`, `companyId`,
  `consent` cannot be set there (tested).
- Excessive exposure: `serialize.js` decides output; password hash `select: false`; anonymous forum
  posts never contain the author id for others (tested); public cards never include email.
- Rate limiting (API4): 20 auth attempts / 15 min / IP, 300 req / min / user, posting cooldowns.

Sources: [OWASP API Security Project](https://owasp.org/projects/api-security-project),
[Indusface: BOLA explained](https://www.indusface.com/learning/owasp-api-top-10-broken-object-level-authorization/),
[Barracuda: BOPLA](https://blog.barracuda.com/2023/05/23/owasp-top-10-api-broken-object-property-level-authorization),
[ISACA: reviewing the 2023 OWASP API Top 10](https://www.isaca.org/resources/news-and-trends/industry-news/2023/reviewing-the-2023-owasp-api-top-10).

---

## 6. Express production hardening

**What real apps do.** Express's official production-security guide: don't run vulnerable Express
versions, set security headers (Helmet), rate-limit authentication, disable `X-Powered-By`.
Behind a proxy, configure `trust proxy` or per-IP limits break.

**Implemented.** Express 5 (current), `helmet()`, `x-powered-by` disabled, `trust proxy` = 1,
`express-rate-limit`, CORS allow-list via `CORS_ORIGINS`, and **body size limits**: 100 KB for all
routes, 6 MB only for the ID-photo upload (tested: 150 KB profile update → 413).

Sources: [Express: Production best practices — security](https://www.expressjs.com/en/advanced/best-practice-security.html).

---

## 7. Database design for daily health data (MongoDB)

**What real apps do.** Two common patterns: MongoDB **time series collections** (automatic
bucketing by a `metaField` + `timeField`; best for raw intraday samples), or the classic
**one document per entity per period** (e.g. per user per day), where updates are cheap and the
document is the natural unit to read.

**PulseCorp needs it?** The app stores one total per day (steps, water, mindful minutes, resting
HR, sleep). Raw intraday samples are not uploaded.

**Implemented.** `dailyhealthmetrics`: one document per `(userId, dateKey)` with a **unique
index**, upserted via `findOneAndUpdate(..., { upsert: true })`; `{ companyId, dateKey }` index
for leaderboards. A time-series collection would be the right move if minute-level data is ever
stored.

Sources: [MongoDB: time series collections](https://mongodb.com/docs/v5.0/core/timeseries-collections),
[MongoDB: time series considerations](https://mongodb.com/docs/manual/core/timeseries/timeseries-considerations),
[MongoDB blog: schema design for time series data](https://blog.mongodb.org/post/65517193370/schema-design-for-time-series-data-in-mongodb),
[MongoDB anti-pattern: reduce collections](https://www.mongodb.com/docs/v7.0/data-modeling/design-antipatterns/reduce-collections/).

---

## 8. Reminders and notifications

**What real apps do.** Habit apps schedule **local notifications** on the device for daily
reminders (no server needed) and use **push** (server-sent) for social events. With
`expo-notifications`, remote push no longer works in Expo Go on Android from SDK 53, but local
notifications still do. SDK 58 has typed triggers (`SchedulableTriggerInputTypes.DAILY` with
`hour`/`minute`).

**PulseCorp needs it?** The Settings screen already offered a "preferred reminder time" that did
nothing. Local reminders: yes. Push for social events: later (needs a push service + dev build).

**Implemented.** `src/services/reminderService.js` schedules one DAILY notification at the chosen
time when "Daily check-in reminders" is on, cancels it when off, on logout and on account deletion,
and reports the real status (scheduled / permission denied / unsupported on web) in Settings.
Trigger fields verified in `node_modules/expo-notifications/build/Notifications.types.d.ts`.
In-app notifications (goal reached, new activity, reply to my post) are created from real events.

Sources: [Expo Notifications SDK 58](https://docs.expo.dev/versions/v58.0.0/sdk/notifications/),
[Expo Notifications (latest)](https://docs.expo.dev/versions/latest/sdk/notifications),
[Expo forum: daily local notification](https://forums.expo.io/t/local-notification-trigger-daily/42654).

---

## 9. Loading, empty, error and offline states

**What real apps do.** Show a splash/loader while restoring the session (no flash of the login
screen), optimistic updates with rollback, clear empty states, and an explicit "offline" indicator.

**Implemented.** Boot loader (`appBooting`), offline banner with automatic 30-second retry,
optimistic community updates that roll back and show the server's message, empty states for
leaderboard teammates, HR review list, reminders. Errors that were swallowed by ~30 empty `catch {}`
blocks now go through `logWarn`.

---

## 10. Decisions: adopted vs. not adopted

| Practice | Decision | Reason |
|---|---|---|
| Server-side auth & authorization | **Adopted** | Core security requirement |
| bcrypt + JWT + SecureStore | **Adopted** | Standard, free, no external account |
| Token revocation (`tokenVersion`) | **Adopted** | Password change / lost phone |
| Health Connect aggregate API | **Adopted** | Fixes double counting |
| Local daily reminders | **Adopted** | Turns a fake setting into a real feature |
| Refresh tokens (short-lived access) | Not yet | Adds complexity; revocation already covered; recommended next step |
| Push notifications (FCM/APNs) | Not yet | Needs Expo push credentials + dev build |
| WebSockets for chat | Not yet | 15 s polling is enough for a pilot |
| Email verification / password reset | Not yet | Needs an email provider account (SMTP / Resend / SES) |
| MongoDB time-series collection | Not needed | Only daily totals are stored |
| Encrypted on-device health cache (MMKV) | Not yet | Native dependency + migration of all AsyncStorage keys |

## All sources

- https://developer.android.com/health-and-fitness/health-connect/aggregate-data
- https://developer.android.com/health-and-fitness/health-connect/features/steps
- https://developer.android.com/health-and-fitness/health-connect/read-data
- https://developer.android.com/reference/androidx/health/connect/client/records/StepsRecord
- https://matinzd.github.io/react-native-health-connect/docs/get-started
- https://github.com/matinzd/react-native-health-connect/wiki
- https://npmjs.com/package/react-native-health-connect
- https://docs.expo.dev/versions/v58.0.0/sdk/notifications/
- https://docs.expo.dev/versions/latest/sdk/notifications
- https://forums.expo.io/t/local-notification-trigger-daily/42654
- https://docs.expo.dev/versions/latest/sdk/securestore
- https://forums.expo.dev/t/storing-jwt-in-securestore/7416
- https://reactnative.dev/docs/security
- https://supabase.com/docs/guides/database/secure-data
- https://clerk.com/articles/how-to-handle-session-expiry-in-a-react-native-app-with-clerk
- https://maratib.github.io/guides/reactnative/bun/auth-system
- https://owasp.org/projects/api-security-project
- https://www.indusface.com/learning/owasp-api-top-10-broken-object-level-authorization/
- https://blog.barracuda.com/2023/05/23/owasp-top-10-api-broken-object-property-level-authorization
- https://www.isaca.org/resources/news-and-trends/industry-news/2023/reviewing-the-2023-owasp-api-top-10
- https://www.expressjs.com/en/advanced/best-practice-security.html
- https://mongodb.com/docs/v5.0/core/timeseries-collections
- https://mongodb.com/docs/manual/core/timeseries/timeseries-considerations
- https://blog.mongodb.org/post/65517193370/schema-design-for-time-series-data-in-mongodb
- https://www.mongodb.com/docs/v7.0/data-modeling/design-antipatterns/reduce-collections/
- https://www.shrm.org/topics-tools/news/benefits-compensation/wellness-platforms-provide-flexibility-raise-data-privacy-concerns
- https://www.computerworld.com/article/1647427/14-ways-to-improve-corporate-wellness-programs-with-wearables-2.html
- https://www.talkandroid.com/522116-a-guide-to-corporate-wellness-apps/
- https://apps.apple.com/us/app/movezengo/id1594403776
- https://apps.apple.com/bw/app/step-challenge/id1672797678
- https://apps.apple.com/se/app/wellchallenge/id6478206447?l=en-GB

---

## Addendum (2026-11-30): profile photos and a social-app look

| Question | What I found | What we did |
|---|---|---|
| What makes Instagram's UI recognizable? | Round profile photos with a gradient "story" ring, a horizontal row of people at the top of the feed, every post laid out the same way (photo + name, content, action icons below), a fixed icon-only bottom bar, and a profile header with labelled number stats. | Built the same *design language* with our own colors (orange → pink → violet), our own wordmark and icons. No Instagram logo, name or brand assets are used. |
| What size should a profile photo be? | Instagram shows photos at about 110×110 px but stores them at 320×320; uploads are cropped to a 1:1 square. | The app crops to a square and resizes to **320×320 JPEG** (about 30 KB) before uploading. |
| How do you crop and resize in Expo? | `expo-image-picker` `allowsEditing` + `aspect: [1, 1]` crops on the phone (iOS is always square). `expo-image-manipulator` resizes; it also works on web, which has no crop screen. | `src/services/avatarService.js` uses both and crops the middle square itself when needed. |
| Where to store photos? | Object storage (S3 etc.) + a CDN is the usual choice at scale; small images (tens of KB) can live in MongoDB as BSON binary; GridFS is only needed for files over 16 MB. | Small photos are stored in their own `avatars` collection (Buffer). Moving to object storage later only needs a change in `routes/avatars.js`. |
| How can a web `<img>` show a private image without the login token? | Signed URLs: the server adds an HMAC signature (and often an expiry) to the link and checks it with a constant-time compare. | `utils/avatarUrl.js` signs `userId:version`. Changing or removing the photo bumps the version, so old links stop working. Helmet's `Cross-Origin-Resource-Policy` is set to `cross-origin` only on this route, so the web app can show the image. |

Sources:
- [Unboxing Instagram App (Medium)](https://medium.com/sketch-app-sources/unboxing-instagram-app-24f1e605b7a1)
- [Deconstructing Instagram (Design Bootcamp)](https://medium.com/design-bootcamp/deconstructing-instagram-b3dc1c2f99bc)
- [Behind Instagram's brand evolution (Meta design blog)](https://www.meta.com/design-at-meta/blog/behind-instagrams-brand-evolution-movement-inclusivity-and-a-new-purpose/)
- [Instagram brand layout guidance](https://about.instagram.com/brand/layout)
- [Buffer: Instagram image sizes 2026](https://buffer.com/resources/instagram-image-size/)
- [Expert Photography: Instagram profile picture size guide](https://expertphotography.com/instagram-profile-picture-size-guide)
- [Expo ImagePicker docs](https://docs.expo.dev/versions/latest/sdk/imagepicker.md)
- [Expo ImageManipulator docs (SDK 58)](https://docs.expo.dev/versions/v58.0.0/sdk/imagemanipulator/)
- [Expo forum: iOS crop to square](https://forums.expo.dev/t/ios-crop-to-square-using-imagepicker/67163)
- [OneUptime: images in MongoDB vs object storage](https://oneuptime.com/blog/post/2026-03-31-mongodb-store-images-in-mongodb-vs-object-storage/view)
- [MongoDB forum: storing images](https://mongodb.com/community/forums/t/process-of-storing-images-in-mongodb/15093)
- [Cloudflare: serve private images with signed URLs](https://developers.cloudflare.com/images/optimization/hosted-images/serve-private-images/)
- [Bytescale: signed URLs](https://www.bytescale.com/docs/secure-urls/signed-urls)
