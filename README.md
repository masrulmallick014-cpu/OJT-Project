# PulseCorp — Workplace Wellness App

PulseCorp helps employees build small daily wellness habits (steps, water, 2-minute breathing,
team walking challenges) with **privacy first**: health data is never shared with HR unless the
employee opts in.

| Part | Tech | Folder |
|---|---|---|
| Mobile + web app | React Native, Expo SDK 58, JavaScript | `src/`, `App.js` |
| API server | Node.js, Express 5 | `backend/` |
| Database | MongoDB (via Mongoose) | configured in `backend/.env` |

```
 Phone / browser                      Your computer or a cloud server              MongoDB
┌─────────────────┐  HTTPS + login   ┌──────────────────────────────┐   driver   ┌──────────┐
│  Expo app       │ ───────────────▶ │  backend (Express)           │ ─────────▶ │ Atlas or │
│  src/services/  │   token (JWT)    │  checks password, role,      │            │ local DB │
│  apiClient.js   │ ◀─────────────── │  company and consent rules   │ ◀───────── │          │
└─────────────────┘      JSON        └──────────────────────────────┘            └──────────┘
```

The app never talks to MongoDB directly. If it did, the database password would be inside the
app and anyone could extract it. Only the server knows `MONGODB_URI`.

---

## 1. Run the backend (database server)

1. Get a MongoDB connection URL:
   - **MongoDB Atlas (free, recommended):** create a free cluster at mongodb.com/atlas, create a
     database user, allow your IP under *Network Access*, then copy the
     `mongodb+srv://...` connection string.
   - **Or local MongoDB:** install MongoDB Community Server and use
     `mongodb://127.0.0.1:27017/pulsecorp`.
2. Open `backend/.env` and paste the URL after `MONGODB_URI=` (a random `JWT_SECRET` is already there).
3. Install and start:

   ```bash
   npm run server:install     # first time only
   npm run server             # starts http://localhost:4000
   ```

   You should see `Connected to MongoDB.` and the address for phones on your Wi-Fi.
   Check it in a browser: `http://localhost:4000/api/health-check`

## 2. Run the app

```bash
npm install
npx expo start             # press "w" for web, or scan the QR code with your phone
```

`.env` contains `EXPO_PUBLIC_API_URL=auto`, which means "use the backend on the computer that runs
`npx expo start`". Your phone must be on the **same Wi-Fi**, and Windows Firewall must allow Node.js
on port 4000. You can also set a fixed address, e.g. `EXPO_PUBLIC_API_URL=http://192.168.1.5:4000`.

**Offline demo mode:** leave `EXPO_PUBLIC_API_URL=` empty. The app then works without any server;
data is saved on the device only and the community shows clearly labeled *Demo* people.

> Health Connect (Android) and HealthKit (iPhone) need a **development build**
> (`npx expo run:android`). They do not work inside the Expo Go app.

## 3. Make someone an HR Admin

Roles can **only** be given on the server (the app has no way to change its own role):

```bash
npm --prefix backend run make-hr-admin -- person@company.com           # grant (and mark ID verified)
npm --prefix backend run make-hr-admin -- person@company.com --remove  # take it away
```

A verified HR Admin can then see an employee's shared health summary **only** if that employee
works in the same company **and** turned on *Share Health Data with HR*, and only the categories
they ticked. Company averages are hidden until at least **5** people opt in.

## 4. Tests

```bash
npm test                   # app checks: 11 suites (compile, onboarding, health math, privacy, reminders...)
npm run server:test        # API tests against a real temporary MongoDB (21 tests)
npm run test:contract      # the app's own client code against the real server
npm run test:all           # all three
```

## 5. Documentation

| File | What's inside |
|---|---|
| `LEARNING_GUIDE.md` | Hinglish walkthrough of every feature with diagrams, code and API examples |
| `CODEBASE_ANALYSIS.md` | Architecture, folders, data flow, tech debt, security notes |
| `REAL_WORLD_RESEARCH.md` | How production apps / official docs solve the same problems, with sources |
| `FINAL_REPORT.md` | Everything that was changed, tested and what is still pending |

---

## How the app works (short version)

```
index.js → App.js → WellnessProvider (src/context/WellnessContext.js) → RootNavigator → screen
```

1. **Start-up:** `WellnessProvider` loads the saved login token (encrypted SecureStore) and asks the
   server `GET /api/me` who you are. No token → login screen.
2. **Onboarding (3 steps):** health permissions → body info (height/weight for stride and calories)
   → join a company workspace (optional ID photo, reviewed by HR).
3. **Steps:** `src/services/healthService.js` reads the phone pedometer + accelerometer (with an
   anti-shake filter) and Health Connect / HealthKit, merges them, saves today's record on the
   phone and uploads the day's totals to the server at most every 30 seconds.
4. **Shared things** (leaderboard, competition, coworker directory, support board, office chat,
   team activities, feed, connections, direct messages) live in MongoDB and refresh every 15 seconds.

### Folder map

| Path | What it is |
|---|---|
| `src/context/WellnessContext.js` | App state and every action screens can call |
| `src/services/apiClient.js` | All calls to the backend (`api.login`, `api.getLeaderboard`, ...) |
| `src/lib/communityStore.js` | Feed, connections and direct messages (server or offline demo) |
| `src/lib/secureStorage.js` | Encrypted storage for the login token |
| `src/services/healthService.js` | Step sensors, Health Connect / HealthKit, health maths |
| `src/features/*` | Screens |
| `backend/src/routes/*` | API endpoints (auth, me, companies, health, hr, feed, forum, chat...) |
| `backend/src/models/*` | MongoDB collections (one file each) |
| `backend/test/api.test.js` | API tests |

### MongoDB collections

`users`, `companies`, `dailyhealthmetrics` (one row per user per day), `consentauditlogs`,
`idcardimages`, `feedposts`, `connections`, `directmessages`, `forumposts`, `chatmessages`,
`wellnessactivities`, `blocks`, `reports`, `competitions`.

## Security notes

- Passwords: hashed with **bcrypt** on the server. In offline demo mode, a salted SHA-256
  fingerprint is kept in encrypted SecureStore (never in AsyncStorage).
- Login: signed **JWT** (30 days), sent as `Authorization: Bearer`. Stored in SecureStore.
- Roles, verification status and HR access are decided by the **server**, never by the app.
- Rate limits: 20 login/sign-up attempts per 15 min per IP; posting cooldowns per user.
- Never put `MONGODB_URI` or `JWT_SECRET` in the app's `.env`. Anything named `EXPO_PUBLIC_...`
  is visible inside the app.
- Known limitation: today's step/water cache on the phone is in AsyncStorage (not encrypted;
  Android backup is disabled). Moving it to encrypted storage is a future improvement.

## Deploying (later)

- Backend: any Node host (Render, Railway, Fly.io, a VPS) with `MONGODB_URI`, `JWT_SECRET`,
  `PORT` and `CORS_ORIGINS` set as environment variables. Use **HTTPS**.
- App: set `EXPO_PUBLIC_API_URL=https://your-api-domain` and build with EAS.
- Web: `vercel.json` builds the web version (`npm run build:web`).
