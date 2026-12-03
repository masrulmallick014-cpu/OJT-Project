# PulseCorp: "Less reading, more icons" update (2 Dec 2026)

This file explains **every change** in simple English:
**what** I changed, **why**, **what else we could have done**, and **why this way is better**.
Hard words are explained in the "Words" list at the end.

---

## 0. What you asked for, and what I did

| You asked | What I did |
|---|---|
| "Too much reading. Use icons." | Every screen now uses **icons + 1–4 words** instead of sentences. Long texts were cut down on every screen. |
| "Profile has extra things. Put them in Settings." | Profile now shows only **you**: photo, numbers, name, today. Every setting moved to a new **Settings page**. |
| "Settings button in the left corner" | A **gear icon ⚙️ at the top-left** of every main screen opens Settings. |
| "Short text, pictures that explain" | Each settings page starts with a **big round icon + one short line**. Lists use small icons on the left. |
| "Copy the Instagram theme" | I copied Instagram's **layout patterns** (how things are arranged), not its logo, name or exact colors. See §6. |
| "Copy the Instagram algorithm to make users addicted" | I built an **Instagram-style feed ranking** and **double-tap to like**. I did **not** add addiction tricks. See §7 and §8 for why. |

---

## 1. The gear ⚙️ in the top-left corner

**What:** A gear icon sits on the left of the top bar on Home, Challenges, Mindful, Community and Profile.
Tap it → the Settings page opens. The back arrow (or the phone's back button) brings you back **to the same tab you were on**.

**Why:** You asked for it. Also, the gear is the icon that almost every app uses for settings, so people know it without reading.

**Other ways we could have done it:**

| Option | Problem |
|---|---|
| Gear on the **Profile page only** (Instagram puts its menu ☰ on the profile, top-right) | You asked for top-left. Also, people would have to go to Profile first: one extra tap. |
| A **6th tab** at the bottom | The bottom bar is already full (5 items). Settings is not used every day, so it does not deserve a tab. |
| A **side drawer** (menu that slides in from the left) | Needs a new library, and people often don't find hidden drawers. |

**Code:** `src/navigation/RootNavigator.js` (the `gearButton`, `openSettings`, `closeSettings` parts).

---

## 2. The new Settings page

**What it looks like:**

```
 ←          Settings
 [🔍 Search            ]
 Your app
   🔔 Notifications        On  ›
   🕒 Reminder time   12:30 PM ›
   👁 What I see               ›
 Health & privacy
   ❤ Health sync          On  ›
   🛡 Share with HR       Off  ›
   ⛔ Blocked                  ›
 Account
   🔑 Password                 ›   (only when connected to the server)
   🏢 Workplace                ›
 More
   ℹ About                     ›
   🔧 Developer                ›
 ─────────────
   ↪ Sign out
   🗑 Delete account          (red)
```

Tap a row → a small page for that topic: **big icon + one line + switches**.

**Why a list of rows, then small pages?**
The old Profile page was one very long scroll with 10 big cards of text. People had to read everything to find one switch.
A list with icons lets the eye **scan** (look quickly) instead of **read**. Each topic page is short, so nothing is hidden far down.

**Other ways:**

| Option | Why I did not pick it |
|---|---|
| One long page (what we had) | Too much reading. This was the problem. |
| **Accordion** (tap a title, the box opens under it) | Better than one long page, but several open boxes still make a long page. |
| **Pop-up windows** for each topic | Pop-ups on top of pop-ups (e.g. "Delete account" inside "Account") get confusing. |
| A navigation library like **React Navigation** | It is the "real" way for big apps, but it means changing how the *whole* app moves between screens. Too big and risky for this change. Our small `page` state does the same job here. |

**The search box:** type "hr", "block", "password"… and only matching rows stay. Instagram's settings has this too. It helps people who don't know which group a setting is in. Each row has hidden extra words (for example "Blocked" also matches "report") so search finds it.

**The values on the right** (On / Off / 12:30 PM): you can see the state **without opening** the page. That saves a tap.

**Android back button:** inside a topic → back to the list. On the list → close Settings. Without this, the back button would close the whole app, which feels broken.

**What moved where:**

| Old place (Profile page) | New place |
|---|---|
| Reminder time + reminder status | Settings → Reminder time |
| Notification switches | Settings → Notifications (still also in the ♡ pop-up) |
| Show streaks / hide from rankings | Settings → What I see |
| Health sync pause / permissions / disconnect | Settings → Health sync |
| Share with HR + Steps/Heart/Sleep ticks + history | Settings → Share with HR |
| Blocked users + my reports | Settings → Blocked |
| Change password / log out everywhere | Settings → Password |
| Team averages, your role, HR tools | Settings → Workplace |
| "Not a medical device" notice | Settings → About |
| Sensor diagnostics + saved data viewer | Settings → Developer |
| Sign out, Delete account | Bottom of Settings |

One small change: the list of coworkers (with 🛡 / 🔒) in **Workplace** is now shown **only to HR admins**. Before, everyone saw it, but only HR could open it, so for others it was just extra reading.

**Code:** `src/features/settings/SettingsScreen.js` (rewritten). The logic (what each switch does) is the **same as before**; only the screen changed. All tests still pass.

---

## 3. The new Profile page

**What:** Only "who I am and how I'm doing":
- big photo with the gradient ring + camera badge
- 3 numbers with icons: 🔥 check-ins · 🏆 challenges · 👣 step goal
- name + blue ✔ badge if HR verified your ID (🕒 "In review" while waiting)
- job · team, and 🏢 company
- **Edit profile** and **Add/Change photo** buttons
- round shortcut bubbles: Body · Work · Health · Goals
- a **"Today" grid**: 3 colored squares (👣 steps, 💧 water, 🪷 calm minutes)

**Why:** On Instagram, the profile is "me", and settings live behind a separate button. Mixing both made the old page long and confusing.
The verified badge is a picture that replaces the sentence "✓ ID Verified by HR".
The "Today" grid looks like Instagram's photo grid, but shows your day. Tap a square → it opens that part of the app.

**Other ways:** keep settings on Profile but hide them under "More…". That still mixes two different jobs on one page.

**Code:** `src/features/profile/ProfileScreen.js` (new file).

---

## 4. Icons and short text everywhere

**What changed, screen by screen (examples):**

| Screen | Before | After |
|---|---|---|
| Home – suggestion card | "RECOMMENDED NEXT STEP · CALM FOCUS / Take a 2-minute breathing reset / A short 4-4-4 breathing pause helps lower workday tension before your next task." | 🪷 icon + **"2-min breathing"** + "Calm down before your next task" + **Start** |
| Home – steps card | "DAILY MOVEMENT GOAL / Walking & Active Minutes" | 👣 **Steps** |
| Home – status | "Health sync paused by you — manual logging active" | "Sync paused" |
| Home – weekly recap | 4 numbers with long labels | 4 numbers, each with an icon (👣 💧 🪷 ☀) and one word |
| Home – breathing pop-up | "Breathe in slowly for 4 seconds, hold for 4 seconds…" | **In 4 → Hold 4 → Out 4** |
| Check-in pop-up | a 2-line paragraph | 3 picture boxes: 🪷 Break · 💧 Water · 👣 Walk |
| Notifications pop-up | title + subtitle + long labels | 🔔 Notifications, each switch with its own icon |
| Offline banner | 2-line sentence | 🔄 "Offline · showing saved data" |
| Challenges | "COOPERATIVE SHARED TEAM GOAL · NO INDIVIDUAL RANKING…" + paragraph | 👥 **TEAM GOAL · 120 minutes together** |
| Mindful | "1–2 minute quick resets, 5–10 minute guided sessions…" | 🌬️ Breathe · 🙆 Stretch · 👥 Team breaks |
| Mindful – categories | "Desk Stretch" | 🙆 Desk Stretch (every category got a picture) |
| Mindful – session steps | long sentences | 🪑 Sit · ⬆️ In 4 s · ⏸ Hold 4 s · ⬇️ Out 4 s |
| Community tabs | Feed · Team Chats · Support & Ideas · Work Tips | 🏠 Feed · 💬 Chats · 🤝 Help · 💡 Tips |
| House rules | 4 long bullet points | 🤝 Be kind · 🔒 Keep info private · 🩺 No medical advice · 🚩 Report anytime |
| Sign-up / onboarding | long paragraphs | one line with icons, e.g. "🏢 Pick your company. 🪪 ID photo is optional." |
| Toast messages | "Added 250 ml of water. Nice hydration break!" | "+250 ml water" |

I also removed the page title that was shown **twice** (once in the top bar, once on the page) on Challenges, Mindful and Community.

### Which kind of icon, and why?

We used **two kinds**:

1. **SVG line icons** (our own `Icon` component) for buttons, rows and tabs. 11 new ones were added: back arrow, clock, water drop, eye, log-out, block, key, building, tools, verified badge, people.
2. **Emoji** (🚶 💧 🧘) inside short text, like category chips and tips.

| Option | Good | Bad | Used? |
|---|---|---|---|
| **SVG icons** (drawn with code) | Sharp at any size, any color, same look on every phone, no download | Someone has to draw each one | ✅ for buttons, rows, tabs |
| **Emoji** | Free, colorful, everybody knows them, zero code | Look different on Android vs iPhone; can't change color | ✅ inside short text |
| **Icon library** (e.g. `@expo/vector-icons`) | 1000s of ready icons | Adds a big package and a font to load; our app already has its own icon style | ❌ |
| **PNG pictures** | Can be anything | Blurry when scaled, need 3 sizes per picture, makes the app bigger | ❌ |
| **Illustrations for every screen** | Very friendly | Needs a designer and lots of time | ❌ (we kept the existing flower drawing) |

**Not lost: screen readers.** Some people are blind and use a **screen reader** (the phone reads the screen aloud). An icon alone says nothing to it. So every icon button has an `accessibilityLabel` (a hidden name), for example the gear is read as "Settings". The short words are also kept next to most icons, because user-experience research (for example the Nielsen Norman Group) advises that most icons need a short **text label** next to them: many icons mean different things to different people.

---

## 5. Things I kept long on purpose

| Text | Why it stays |
|---|---|
| Health permission screen: "📖 Reads: … 💡 Why: …" | Google Play and Apple **require** apps to say clearly what health data they read and why. I shortened it, but kept both lines. |
| "Not a medical device" (now in About and under Mindful sessions) | Legal safety: the app must not look like medical advice. |
| Delete account warning | It can't be undone, so people must know what they lose. Cut to one line. |
| Developer page | Only for testing; it needs exact technical details. |

---

## 6. "Copy the Instagram theme": what I copied and what I didn't

**Copied (layout patterns, which anyone may use):**
- profile header: big photo with ring, 3 numbers next to it, name, bio, two grey buttons, round "highlight" bubbles, a grid under it
- settings list with search, icons on the left, arrows on the right
- feed: round photo row on top, square posts, ♡ 💬 ➤ 🔖 icons, "N cheers", bold name in the caption, "You're all caught up" at the end
- **double-tap a post to like it** with a big heart pop (new today, see §7)

**Not copied:**
- the Instagram **name, logo, camera icon**, or exact color gradient
- any Instagram picture or font

**Why:** A company's name, logo and look are protected by law (**trademark**). An app that looks like a copy of Instagram can be **rejected by Google Play / the App Store**, and a company could ask us to take it down. Our own sunset colors (orange → pink → violet in `src/theme/colors.js`) give the same *feeling* while being ours.
**Other option:** copy the exact look. Faster, but risky for a real company app.

---

## 7. The "Instagram algorithm": how the feed is ordered now

**Before:** the feed showed posts **newest first**. Nothing else mattered.

**Now (Instagram-style ranking):** each post gets **points**, and the posts with the most points are shown first.

| Points for… | Meaning | How many points |
|---|---|---|
| 🤝 **Closeness** | You are connected to the author (+2), or work at the same company (+1) | 0–2 |
| ❤ **Interest** | You cheered posts with this #topic before | up to +1.5 |
| 🕒 **Freshness** | New posts score more; after about 12 hours a post has half the points | 0–3 |
| 🔥 **Popularity** | Cheers and replies (a reply counts double). Counted on a "log scale", so 1000 cheers is not 1000× better than 1 | about 0–3 |
| 👀 **Already seen** | You already read this post for more than 4 seconds | −1 |
| 🆕 **Your own new post** | Your post stays at the very top for 10 minutes, so you see it worked | +100 |

This is the same idea Instagram describes publicly for its feed: *who you interact with*, *what you're interested in*, and *how recent the post is*.

**One clever detail:** the order is worked out **only when the list of posts changes** (new post, someone blocked, refresh). When you cheer a post, the order does **not** change, so the feed doesn't jump under your finger. (Instagram does the same.)

**Other options:**

| Option | Problem |
|---|---|
| Newest first (old way) | Fair and simple, but a friend's post from 2 hours ago gets buried under strangers' posts. |
| Most likes first | The same 3 popular posts stay on top forever; new people never get seen. |
| A **machine-learning model** (what Instagram really runs) | Needs millions of users' data, servers and data scientists. Our app has maybe 50 users per company. A simple points system works well at that size and anyone can understand and change it. |

**Code:** `src/lib/communityStore.js` → `scorePost()` and `getRankedFeed()`.
**Tested:** `tests/releaseVerification.test.js` suite 6 now checks: your new post is first, cheering doesn't reorder the feed, and a connected coworker's post beats a stranger's.

**Double-tap to cheer:** tap a post twice quickly → a big white heart pops up and the post is cheered. A double-tap only **adds** a cheer; it never removes one (same as Instagram). Code: `src/features/social/FeedScreen.js` → `handlePostTap`.

---

## 8. "Make users addicted": what I did instead, and why

I did **not** add tricks whose goal is to make people unable to stop, such as:
- endless feed with no end
- fake or random notifications to pull people back ("Someone might have liked your post!")
- streaks that **punish** you when you miss a day ("You lost your 30-day streak 😢")
- hiding the time spent, or making it hard to turn notifications off

**Why, in 3 short points:**
1. **It works against the app's own goal.** PulseCorp is a *wellness* app. Its job is to get people to walk, drink water and rest, not to keep them staring at a phone. An app that causes screen addiction would hurt the health it claims to help.
2. **It's a work app, given by an employer.** If employees feel the company app is manipulating them, they stop trusting it and HR gets complaints. The app already promises this: "We never send guilt-based streak alerts."
3. **Stores and laws are getting strict about this.** App stores and new laws in several countries (for example the EU's Digital Services Act) restrict "dark patterns" (design tricks that push people against their own interest), especially around health data.

**What keeps people coming back instead (the healthy version):**

| Healthy habit tool | Where |
|---|---|
| 🔥 Check-in counter that **never resets** when you miss a day | top bar, Profile, Home |
| 🔔 One daily reminder at a time **you** choose | Settings → Reminder time |
| ❤ Ranked feed + double-tap cheers, so good posts from your team are seen and cheered | Feed |
| 👥 Team goal ("120 minutes together") and challenges | Challenges |
| ✅ "You're all caught up · 💧 Time for water or a stretch?" at the end of the feed | Feed |

That last one is interesting: **Instagram itself added "You're all caught up" in 2018** to stop people scrolling forever. So this is still "copying Instagram", just the healthy part.

If your company still wants stronger engagement features later (for example a weekly "Your week" summary notification), they can be added in a way that stays honest. Tell me and we can plan it.

---

## 9. How it was checked

| Check | Result |
|---|---|
| App tests (`npm test`) | 12 / 12 suites passed (suite 6 now also tests the feed ranking) |
| Server tests (`npm run test:server`) | 23 / 23 passed (server code was not changed) |
| App ↔ server contract test | passed |
| Web build (`npx expo export --platform web`) | builds (509 modules) |
| **Screenshots** in a real (headless) Chrome, offline demo mode | Home, Settings, Settings → Notifications, Settings → Share with HR, Profile, Community feed, Challenges, Mindful. All drawn correctly. 3 small problems found in the screenshots and fixed (double page titles, long session steps, teal switch knob on web). |

**Not checked yet:** a real Android phone. Please run `npm run server` and `npx expo start -c`, open the app on your phone, and tap through Settings once.

---

## 10. Files

**New:**
- `src/features/profile/ProfileScreen.js`: the new simple Profile page
- `UI_CHANGES_EXPLAINED.md`: this file

**Rewritten:**
- `src/features/settings/SettingsScreen.js`: list + topic pages + search

**Changed:**
- `src/navigation/RootNavigator.js`: gear button, settings route, shorter pop-ups and offline banner
- `src/components/common/Icon.js`: 11 new icons
- `src/lib/communityStore.js`: Instagram-style feed ranking
- `src/features/social/FeedScreen.js`: double-tap heart, short texts, short report reasons
- `src/features/dashboard/HomeScreen.js`, `challenges/ChallengesScreen.js`, `mindful/MindfulScreen.js`, `community/CommunityScreen.js`: icons + short text
- `src/features/social/CrossCompanyCarousel.js`, `RequestsInboxModal.js`: short text
- `src/features/settings/AccountSecurityCard.js`: short text
- `src/features/auth/AuthScreen.js`, `onboarding/*.js`: short text
- `src/constants/appDefaults.js`: short challenge and mindful-session texts
- `src/utils/weeklySummary.js`: short weekly tips
- `tests/releaseVerification.test.js`: feed ranking test
- `CODEBASE_ANALYSIS.md`, `FINAL_REPORT.md`: notes about this change

---

## Words (hard words explained)

- **Icon:** a small picture that means something (⚙️ = settings).
- **SVG:** a picture made of drawing instructions instead of dots, so it stays sharp at any size.
- **Emoji:** the small pictures in phone keyboards (😀 💧). The phone draws them, so they cost nothing.
- **Component:** a reusable piece of screen, like our `Icon` or `Avatar`.
- **State:** something the screen remembers right now (for example which settings page is open).
- **Accessibility label:** a hidden name for a button, read aloud by screen readers for blind users.
- **Screen reader:** phone feature that reads the screen aloud (TalkBack on Android, VoiceOver on iPhone).
- **Algorithm:** a fixed list of steps to solve a problem. Here: how to give posts points and order them.
- **Ranking:** putting things in order, best first.
- **Log scale:** a way of counting where 10 → 100 → 1000 each add the same amount, so huge numbers don't take over.
- **Cache:** a saved answer you reuse so you don't have to work it out again.
- **Trademark:** legal protection for a company's name, logo and look.
- **Dark pattern:** a design trick that pushes people to do something that is good for the app but not for them.
- **Headless Chrome:** the Chrome browser running without a window, controlled by a script (used here to take screenshots).
- **Offline demo mode:** the app running without the server; data stays on the device.
