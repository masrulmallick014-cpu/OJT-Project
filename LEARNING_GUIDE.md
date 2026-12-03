# PulseCorp Learning Guide (Hinglish)

> Ye guide isliye hai taaki tum is codebase ko **khud samajh sako, debug kar sako aur naye features
> add kar sako**. Har feature ke liye: kya karta hai, kyun chahiye, kaunsi files, step-by-step flow,
> frontend↔backend baat-cheet, database tak data kaise pahunchta hai, kya galat ho sakta hai, aur
> kaunse coding concepts use hue hain.
>
> Diagrams Mermaid me hain: GitHub / VS Code (Markdown Preview Mermaid extension) me render hote hain.

---

## 0. Big picture (sabse pehle ye samjho)

```mermaid
flowchart LR
  subgraph Phone["📱 Phone / Browser (Expo app)"]
    UI["Screens<br/>src/features/*"] --> CTX["WellnessContext<br/>(app ka dimaag)"]
    UI --> CS["communityStore<br/>(feed, DMs)"]
    CTX --> HS["healthService<br/>(sensors, Health Connect)"]
    CTX --> API["apiClient.js"]
    CS --> API
    CTX --> AS[("AsyncStorage<br/>cache")]
    API --> SS[("SecureStore<br/>login token")]
  end
  API -- "HTTPS JSON<br/>Authorization: Bearer JWT" --> EX
  subgraph Server["🖥️ backend/ (Node + Express)"]
    EX["app.js<br/>helmet · cors · rate limit"] --> AUTH["requireAuth<br/>(JWT check)"]
    AUTH --> R["routes/*.js<br/>(56 endpoints)"]
    R --> M["models/*.js<br/>(Mongoose)"]
  end
  M --> DB[("MongoDB<br/>14 collections")]
```

**Ek line me:** Screen button dabati hai → WellnessContext ka function chalta hai → `apiClient`
server ko HTTP request bhejta hai (JWT token ke saath) → server check karta hai "tum kaun ho, kya
tumhe ye karne ki permission hai" → MongoDB me save/read → JSON response wapas → state update →
screen re-render.

### Do modes

| Mode | Kab | Data kahan |
|---|---|---|
| **Cloud** | `.env` me `EXPO_PUBLIC_API_URL=auto` (ya URL) | MongoDB (phone pe sirf cache) |
| **Offline demo** | `EXPO_PUBLIC_API_URL=` khaali | Sirf phone (AsyncStorage). Community me *Demo* log dikhte hain |

```js
// src/services/apiClient.js
const RAW_API_URL = (process.env.EXPO_PUBLIC_API_URL || '').trim();
export const isServerConfigured = Boolean(RAW_API_URL);   // true = cloud mode
```

> 💡 `EXPO_PUBLIC_` se shuru hone wali har cheez app ke andar dikhti hai. Isliye **database URL aur
> JWT_SECRET sirf `backend/.env` me** hain, app ke `.env` me kabhi nahi.

---

## 1. App start hona (boot)

**Kya karta hai:** App khulte hi check karta hai ki tum pehle se logged in ho ya nahi, aur sahi
screen dikhata hai.

**Kyun:** Har baar login karwana bura UX hai; aur bina check kiye login screen "flash" hoti thi.

**Files:** `index.js` → `App.js` → `src/context/WellnessContext.js` (bootstrap effect) →
`src/navigation/RootNavigator.js`.

```mermaid
sequenceDiagram
  participant App as App.js
  participant C as WellnessContext
  participant S as SecureStore
  participant API as Server
  App->>C: <WellnessProvider> mount
  C->>C: appBooting = true (loader dikhao)
  C->>S: authSession.load() (JWT token)
  alt token nahi mila
    C->>App: onboardingStep = 'AUTH' (login screen)
  else token mila
    C->>API: GET /api/me
    alt 200 OK
      API-->>C: { profile }
      C->>C: loadWorkspaceFor(uid), applyServerProfile()
    else 401 (token invalid)
      C->>App: 'AUTH'
    else network error
      C->>C: cached profile use karo, usingOfflineCache = true (banner)
    end
  end
  C->>App: appBooting = false
```

**Concepts:** `useEffect(() => {...}, [])` = component mount hone par **ek baar** chalta hai.
`try/catch/finally` = `finally` hamesha chalta hai, isliye `setAppBooting(false)` wahan hai.

**Onboarding state machine** (kaunsi screen dikhani hai):

```js
// WellnessContext.js
export function determineOnboardingStep(auth, profile) {
  if (!auth || !auth.isAuthenticated) return 'AUTH';
  if (!profile || !profile.healthPermissionsCompleted) return 'HEALTH_PERMISSIONS';
  if (!profile.onboardingCompleted || profile.heightCm < 140 || profile.weightKg < 35) return 'BIOMETRICS';
  if (!profile.companyId || !profile.companyOnboardingCompleted) return 'COMPANY_ID_VERIFICATION';
  return 'COMPLETED';
}
```

`RootNavigator` bas is value ko dekh kar screen choose karta hai. Ye **pure function** hai (same
input → same output), isliye test karna easy hai (test suite 2).

---

## 2. Sign up / Login (authentication)

**Kya karta hai:** Account banata hai, password check karta hai, login token deta hai.

**Kyun:** Bina real auth ke koi bhi kisi ka data dekh sakta tha (pehle local login password check
hi nahi karta tha, aur "Demo Code" kisi bhi email se login kar deta tha).

**Files:** `src/features/auth/AuthScreen.js`, `WellnessContext.js` (`signUpWithEmail`,
`loginWithEmail`, `startSession`), `src/services/apiClient.js`, `backend/src/routes/auth.js`,
`backend/src/middleware/auth.js`, `backend/src/models/User.js`.

```mermaid
sequenceDiagram
  participant U as User
  participant A as AuthScreen
  participant C as WellnessContext
  participant API as POST /api/auth/login
  participant DB as MongoDB users
  U->>A: email + password, "Sign In"
  A->>C: loginWithEmail(email, password)
  C->>API: { email, password }
  API->>DB: findOne({ email }).select('+passwordHash')
  API->>API: bcrypt.compare(password, hash)
  alt galat
    API-->>C: 401 { error: "Incorrect email or password.", code: "BAD_CREDENTIALS" }
    C-->>A: throw Error → red message
  else sahi
    API-->>C: 200 { token, profile }
    C->>C: authSession.save(token) (SecureStore)
    C->>C: startSession → workspace load → next screen
  end
```

**Request / response example:**

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "asha@acme.com", "password": "walking-is-good" }
```
```json
200 OK
{
  "token": "eyJhbGciOiJIUzI1NiIs...",
  "profile": { "uid": "6750...", "email": "asha@acme.com", "role": "EMPLOYEE",
               "companyId": null, "verificationStatus": "PENDING_ID_UPLOAD", "...": "..." }
}
```

**Server side ka important code:**

```js
// backend/src/routes/auth.js
const user = await User.findOne({ email }).select('+passwordHash');
// "email nahi mila" aur "password galat" me same time lage, taaki attacker emails guess na kar sake
const ok = await bcrypt.compare(password, user ? user.passwordHash : dummyHash());
if (!user || !ok) throw unauthorized('Incorrect email or password.', 'BAD_CREDENTIALS');
res.json({ token: signToken(user._id, config, user.tokenVersion), profile: toProfile(user, company) });
```

**Har protected request pe kya hota hai** (`middleware/auth.js`):

1. Header se `Bearer <token>` nikalo.
2. `jwt.verify(token, JWT_SECRET)`. Signature galat ya expire → 401.
3. `User.findById(payload.sub)`. User delete ho gaya → 401.
4. `payload.tv !== user.tokenVersion` → 401 (password change / "log out everywhere" ke baad purane tokens band).
5. `req.user = user`. Ab route ko pata hai tum kaun ho, aur **role hamesha database se aata hai**.

**Concepts:**
- **Hashing (bcrypt):** password ka one-way fingerprint. DB leak ho jaye tab bhi asli password nahi milta. "12 rounds" = jaan-boojh kar slow, taaki brute force mehenga pade.
- **JWT:** server ka signed "entry pass". Server ko session yaad nahi rakhna padta; signature se pata chal jata hai pass asli hai.
- **SecureStore vs AsyncStorage:** SecureStore OS keychain me encrypted rakhta hai; AsyncStorage plain text hai. Token SecureStore me hai.

**Kya galat ho sakta hai:**
| Symptom | Reason | Fix |
|---|---|---|
| "Can't reach the PulseCorp server at http://..." | backend band, ya phone alag Wi-Fi pe, ya firewall | `npm run server`, same Wi-Fi, Windows firewall me Node allow |
| "Your session has expired" | token 30 din purana / password badla | dobara login |
| 429 | 15 min me 20 se zyada login attempts | ruko |

---

## 3. Steps tracking aur upload

**Kya karta hai:** Phone ke sensors se live steps ginta hai, Health Connect se baaki data leta
hai, aur din ka total server ko bhejta hai.

**Files:** `src/services/healthService.js` (sab logic), `WellnessContext.js`
(`runNativeStoreSync`, `uploadTodayHealth`), `backend/src/routes/health.js`,
`backend/src/models/DailyHealthMetric.js`.

```mermaid
flowchart TD
  P["Pedometer.watchStepCount"] --> G{"Anti-cheat gate<br/>1.1g–3.0g, 60–210 steps/min"}
  ACC["Accelerometer (150 ms)"] --> G
  G -- "valid" --> R["Aaj ka record<br/>@pulsecorp_steps_YYYY-MM-DD_uid"]
  G -- "shake / bahut tez" --> X["rejectedShakeSteps++"]
  HC["Health Connect<br/>aggregateRecord(COUNT_TOTAL)"] --> M
  R --> M["merge = max(sensor, healthConnect) + manualWorkoutSteps"]
  M --> UI["setMetrics → Home ring update"]
  M --> U{"30 sec ho gaye<br/>last upload se?"}
  U -- "haan" --> PUT["PUT /api/health/daily"]
  U -- "nahi" --> T["ek trailing upload schedule"]
  PUT --> DB[("dailyhealthmetrics<br/>unique (userId, dateKey)")]
```

**Max kyun?** Phone sensor aur Health Connect dono same steps gin sakte hain. Dono ko jodna =
double counting. Isliye bada wala lete hain. Health Connect ke andar bhi phone + watch ke steps hote
hain, isliye **aggregate API** use karte hain (wo khud duplicates hata deta hai):

```js
// healthService.js
nativeSteps = await readHealthConnectTotal(hc, 'Steps', timeRangeFilter,
  (agg) => agg.COUNT_TOTAL,                                     // de-duplicated total
  (records) => records.reduce((sum, r) => sum + r.count, 0));   // fallback only
```

**Upload throttle kyun?** Har step pe request bhejna = battery + server dono pe load. Max 1 request
/ 30 sec:

```js
// WellnessContext.js → uploadTodayHealth
if (!force && elapsed < HEALTH_UPLOAD_MIN_INTERVAL_MS) { /* ek trailing timer lagao */ return; }
await api.putDailyMetrics({ dateKey: today, steps, distanceKm, activeCaloriesKcal, hydrationMl, mindfulMinutes, ... });
healthService.setCloudSyncStatus('SYNCED_TO_SERVER', new Date().toISOString());
```

**Server pe upsert:**

```js
// backend/src/routes/health.js
await DailyHealthMetric.findOneAndUpdate(
  { userId: req.user._id, dateKey },      // is user ka aaj ka row
  { $set, $setOnInsert: { userId, dateKey } },
  { upsert: true, returnDocument: 'after', runValidators: true }, // nahi hai to banao
);
```

**Request example:**

```http
PUT /api/health/daily
Authorization: Bearer eyJ...
{ "dateKey": "2026-11-30", "steps": 4200, "distanceKm": 3.1, "hydrationMl": 750,
  "mindfulMinutes": 2, "currentBpm": null, "restingBpm": null, "sleepMinutes": null }
```

**Honest numbers:** heart rate "resting" ab real `RestingHeartRate` record se aata hai (pehle
"aaj ki sabse kam reading" ko resting bol dete the). Sleep stages (deep/REM) sirf tab dikhte hain jab
device ne record kiye; warna `null` = "measured nahi". Fake "stress score" `(bpm-50)*1.4` hata diya.
"Active minutes" = steps ÷ 100, ek **estimate** hai, isliye UI me "≈ … (est.)" likha hai.

**Debug tips:** Settings → "Show Technical & Sensor Diagnostics": sensor status, Health Connect
status, last server upload status (`SYNCED_TO_SERVER` / `OFFLINE_WILL_RETRY` / `SERVER_REJECTED`).

---

## 4. Leaderboard aur company competition

**Kya karta hai:** Company ke sab logon ke aaj ke steps rank karta hai; ek time-bound challenge chalata hai.

**Files:** `ChallengesScreen.js`, `WellnessContext.js` (`refreshCompanyDataFromServer`, har 15 sec),
`backend/src/routes/companies.js`, `models/Competition.js`.

```mermaid
sequenceDiagram
  participant A as Asha ka phone
  participant B as Bilal ka phone
  participant S as Server
  A->>S: PUT /api/health/daily {steps: 4200}
  B->>S: PUT /api/health/daily {steps: 9100}
  loop har 15 sec
    A->>S: GET /api/companies/mine/leaderboard?date=2026-11-30
    S-->>A: [Bilal 9100, Asha 4200]
  end
```

- `hideFromLeaderboard = true` ("keep my progress private") → dusron ko nahi dikhte, khud ko dikhte ho.
- Competition ka **end time database me fixed** hai; countdown `useCountdown(endTimeIso)` hook se sirf Challenges screen pe tick karta hai (pehle poori app har second re-render hoti thi).
- Sirf verified HR challenge end/restart kar sakta hai (`requireHrAdmin`), aur winner real synced steps se banta hai.
- Team goal card me teammates ke minutes unke real synced steps se estimate hote hain (pehle "64 minutes" fake add hote the).

---

## 5. HR consent aur HR access (privacy ka dil)

**Kya karta hai:** Employee decide karta hai HR uska health data dekh sakta hai ya nahi, aur kaunsi category.

**Kyun:** Workplace health data bahut sensitive hai. Real wellness apps HR ko sirf anonymous aggregate dete hain (research doc dekho).

**Files:** Settings (consent toggles, HR panel), `WellnessContext.js` (`updateHrPrivacyConsent`,
`inspectEmployeeHealthForHr`), `backend/src/routes/me.js` (`PUT /consent`),
`backend/src/routes/hr.js`, `models/ConsentAuditLog.js`.

```mermaid
flowchart TD
  REQ["HR: GET /api/hr/employees/:id/health"] --> A{"requireAuth<br/>valid token?"}
  A -- no --> E401["401"]
  A -- yes --> H{"requireHrAdmin<br/>DB role = HR_ADMIN<br/>& VERIFIED?"}
  H -- no --> E403["403"]
  H -- yes --> C{"target same company?"}
  C -- no --> E404["404 (exist hai ya nahi, ye bhi nahi batate)"]
  C -- yes --> K{"target ne opt-in kiya?"}
  K -- no --> E403b["403 NO_CONSENT"]
  K -- yes --> F["sirf ticked categories bhejo<br/>(steps / heart / sleep)"]
```

```js
// backend/src/routes/hr.js (simplified)
const metrics = {};
if (c.shareSteps)              { metrics.steps = today?.steps || 0; }
if (c.shareHeartRateAndStress) { metrics.bpm = today?.currentBpm || 0; }
if (c.shareSleepAndRecovery && today?.sleepMinutes) { metrics.sleepHours = ...; }
```

**Aggregate (k ≥ 5):** `GET /api/companies/mine/aggregate`. 5 se kam opted-in log → `avgSteps: null`. Chhoti team me average se bhi pata chal sakta hai kisne kitna chala; isliye minimum group size.

**HR kaise banta hai?** App se **kabhi nahi**. Server pe:
```bash
npm --prefix backend run make-hr-admin -- person@company.com
```

**Concept: BOLA (OWASP API1).** URL me id aati hai (`/employees/:id`); har baar check karna hai ki
*ye* user *us* object ko dekh sakta hai. Sirf "logged in hai" kaafi nahi.

---

## 6. Company join + ID card verification

**Flow:** company search/create → join (`POST /api/me/company`) → ID photo choose (expo-image-picker,
base64) → `POST /api/me/id-card` → status `UNDER_REVIEW` → HR: Settings → "ID card review" →
photo dekho → Approve (`VERIFIED`) / Reject.

```mermaid
stateDiagram-v2
  [*] --> PENDING_ID_UPLOAD: company join
  PENDING_ID_UPLOAD --> UNDER_REVIEW: photo upload
  UNDER_REVIEW --> VERIFIED: HR approve
  UNDER_REVIEW --> REJECTED: HR reject
  REJECTED --> UNDER_REVIEW: nayi photo
```

- Photo `idcardimages` collection me (user document chhota rahe isliye alag).
- Sirf is route pe 6 MB body allowed; baaki sab 100 KB (`app.js`).
- HR photo base64 JSON me leta hai (`?format=base64`) kyunki web `<img>` login header nahi bhej sakta.
- Company badalne pe verification reset hota hai.

---

## 7. Community feed (optimistic update ka example)

**Kya karta hai:** Posts, cheers (likes), replies, polls, connections, 1-on-1 messages.

**Files:** `src/lib/communityStore.js` (store + hooks), `features/social/*`, `backend/src/routes/feed.js`, `connections.js`, `moderation.js`.

**Optimistic update** = screen turant update karo, server ka jawab baad me aaye:

```mermaid
sequenceDiagram
  participant UI as FeedScreen
  participant S as communityStore
  participant API as Server
  UI->>S: createPost("Lunch walk done!")
  S->>S: validate (rules accepted? empty? cooldown?)
  S->>S: posts = [tempPost, ...posts]  (id "tmp-post-...")
  S-->>UI: { ok: true } (turant)
  S->>API: POST /api/feed
  alt server ok
    API-->>S: { post } (real id)
    S->>S: tempPost ko real post se replace
  else server ne mana kiya
    API-->>S: 403/429/... { error }
    S->>S: syncError = message, refresh() (change undo)
    S-->>UI: notice banner me error
  end
```

```js
// communityStore.js
runCloud(fn) {
  Promise.resolve().then(fn).then(() => this.notify()).catch((err) => {
    this.setSyncError(err?.message || 'Could not save your change. Please try again.');
    this.refresh();          // server ka sach wapas lao
  });
}
```

**Hooks pattern:** `useFeed()` store ko `subscribe` karta hai; store `notify()` kare to
`setTick(t+1)` se component re-render hota hai. Screens pe store visible hai lekin implementation
chhupa hai.

**Rules:**
- Pehle Community Guidelines accept (`ugcRulesAcceptedAt`); server bhi check karta hai (`requireUgcRules`).
- Block = us user ke posts/comments/messages tumhe nahi dikhte (server filter karta hai).
- Report = item tumse chhup jata hai + `reports` collection me moderators ke liye.
- DM sirf **ACCEPTED** connection me; request sirf **receiver** accept kar sakta hai.

---

## 8. Support board (anonymous posts)

Server decide karta hai kya bhejna hai:

```js
// backend/src/routes/forum.js
const isMine = String(post.authorId) === viewer;
const hideAuthor = post.isAnonymous && !isMine;
authorId:   hideAuthor ? `anonymous-${post._id}` : String(post.authorId),
authorName: post.isAnonymous ? 'Anonymous Colleague' : names.get(...),
upvotedByIds: post.upvotedBy.some((id) => String(id) === viewer) ? [viewer] : [], // sirf "tumne kiya?"
```

**Concept:** privacy **client pe nahi**, server pe enforce hoti hai. Agar server real id bhej deta
aur app sirf "chhupa" deta, to koi bhi network response padh ke author jaan leta.

---

## 9. Reminders aur notifications

**Do tarah:**
1. **Phone notification (daily reminder):** `src/services/reminderService.js`. Settings me "Daily check-in reminders" ON + time choose → `expo-notifications` DAILY trigger. App band ho tab bhi aata hai. OFF / logout / delete → cancel.
2. **In-app notifications (bell icon):** real events se banti hain: step goal reached, water goal reached, nayi team activity, tumhare post pe reply, check-in nudge. Har ek ka `key` hota hai taaki duplicate na bane, aur user ke switches respect hote hain.

```js
// reminderService.js
await Notifications.scheduleNotificationAsync({
  identifier: 'pulsecorp-daily-checkin',
  content: { title: 'Time for a quick wellness check-in', body: '...' },
  trigger: { type: Notifications.SchedulableTriggerInputTypes.DAILY, hour: 12, minute: 30 },
});
```

Settings ab sach batata hai: "Daily reminder is set for 12:30 PM" / "Notifications are blocked" /
"web pe nahi chalta".

---

## 10. Weekly recap (real numbers)

**Pehle:** "Weekly" likha tha par aaj ka paani + all-time counts dikhte the.
**Ab:** `src/utils/weeklySummary.js` → `computeWeeklySummary()`: last 7 dates ki list banata hai,
phone ke records aur server ke rows (`GET /api/health/daily?days=7`) me se har din ka **max** leta
hai, aur sirf un 7 dino ke mindful sessions / walks ginta hai. Pure function hai, isliye suite 9
me exact numbers ke saath test hai.

---

## 11. Account deletion

`Settings → Delete Account & Data → Delete Permanently` → `DELETE /api/me`. Server ek saath delete
karta hai: daily metrics, consent logs, ID image, apne posts, dusron ke posts pe tumhare
likes/comments/votes, connections + DMs, forum posts + replies + upvotes, chat messages,
activities + votes, blocks, reports, phir user. Purana token turant invalid. Phone pe bhi workspace,
password fingerprint, step keys hat jaate hain. **Server fail hua to phone pe kuch delete nahi hota**
(error dikhta hai), taaki adha-delete state na bane.

---

## 12. Error handling (poori app me)

```mermaid
flowchart LR
  E["Route me throw badRequest('...')"] --> H["app.js error handler"]
  H --> J["{ error, code } + status"]
  J --> AC["apiClient: throw ApiError(status, message, code)"]
  AC --> C["Context: catch → { ok:false, error } ya throw"]
  C --> UI["Screen: toast / red banner"]
  H -.->|"500"| LOG["server console me detail,<br/>user ko generic message"]
```

- Server: `HttpError` (400/401/403/404/409/429), Mongoose validation → 400, duplicate key → 409, body too large → 413, unknown → 500 (detail sirf server log me).
- App: pehle ~30 empty `catch {}` the; ab `logWarn(scope, err)` dev console me dikhata hai.
- 401 + invalid token → `authSession.onUnauthorized` → automatic logout.

---

## 13. Database schema

```mermaid
erDiagram
  users ||--o{ dailyhealthmetrics : "1 row per day"
  users ||--o{ consentauditlogs : "every consent change"
  users ||--o| idcardimages : "ID photo"
  companies ||--o{ users : "members"
  companies ||--o{ competitions : ""
  companies ||--o{ forumposts : ""
  companies ||--o{ chatmessages : ""
  companies ||--o{ wellnessactivities : ""
  users ||--o{ feedposts : "author"
  users ||--o{ connections : "sender / receiver"
  connections ||--o{ directmessages : ""
  users ||--o{ blocks : "blocker"
  users ||--o{ reports : "reporter"

  users {
    ObjectId _id
    string email UK
    string passwordHash "bcrypt, select:false"
    string role "EMPLOYEE | HR_ADMIN"
    number tokenVersion
    ObjectId companyId
    string verificationStatus
    object consent "hrHealthConsent + 3 categories"
    object goals
    bool hideFromLeaderboard
    object streak
  }
  dailyhealthmetrics {
    ObjectId userId
    string dateKey "YYYY-MM-DD"
    number steps
    number hydrationMl
    number mindfulMinutes
    number restingBpm
    number sleepMinutes
  }
```

**Indexes (kyun zaroori):**
| Collection | Index | Kaam |
|---|---|---|
| users | `email` unique | ek email = ek account |
| dailyhealthmetrics | `(userId, dateKey)` unique | ek din ka ek hi row; upsert safe |
| dailyhealthmetrics | `(companyId, dateKey)` | leaderboard query fast |
| connections | `pairKey` unique | do logon ke beech ek hi request |
| blocks | `(blockerId, blockedUserId)` unique | duplicate block nahi |
| chatmessages | `(companyId, roomId, createdAt)` | latest messages fast |

**Embedded vs alag collection:** feed comments aur forum replies post ke andar (saath padhe jaate
hain); DMs alag collection (bahut zyada ho sakte hain).

---

## 14. Debugging guide

| Problem | Kahan dekho |
|---|---|
| Server start nahi hota | terminal message: `MONGODB_URI is empty` → `backend/.env`; Atlas me *Network Access* me IP allow |
| App server tak nahi pahunchti | Settings → Diagnostics → "Database: MongoDB via server http://..."; browser me `http://<pc-ip>:4000/api/health-check` |
| Kisi action pe error | Metro / browser console me `[PulseCorp:scope] message` |
| API response dekhna | `curl -H "Authorization: Bearer <token>" http://localhost:4000/api/me` |
| DB me data dekhna | MongoDB Compass / Atlas "Browse Collections" |
| Tests | `npm run test:all` (app 11 suites + API 21 tests + contract check) |

---

## 15. Naya feature kaise add karein (example: "water goal change karna")

1. **Model:** `User.goals.hydrationGoalMl` pehle se hai (min 500, max 10000).
2. **Route:** `PATCH /api/me` already `goals.hydrationGoalMl` accept karta hai (`routes/me.js`). Naya field ho to **whitelist me add** karo + `v.number(...)` validation.
3. **Test:** `backend/test/api.test.js` me test likho (galat value → 400, sahi → saved).
4. **apiClient:** `api.updateMe({ goals: { hydrationGoalMl } })` (existing).
5. **Context:** ek `useCallback` function: state update + `persistWorkspace` + cloud me API call; `{ ok, error }` return.
6. **Screen:** button → function → `res.ok` check → toast.
7. `npm run test:all` + `npx expo start` se haath se check.

> Rule of thumb: **security aur privacy rules hamesha server pe**, UI sirf user ko help karta hai.
