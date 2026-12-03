// Community data: feed posts, friend requests and direct messages.
//
// server mode: data is in MongoDB. we update the screen first, then send it to the server.
// if the server says no, we reload from the server and show the error (syncError).
// offline mode: some demo people and posts (marked "Demo") + what you create, saved on this phone.
//
// Screens use the hooks at the bottom of this file.
import { useState, useEffect, useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { api, isServerConfigured } from '../services/apiClient';
import { logWarn } from '../utils/logger';

const LOCAL_STATE_KEY = '@pulsecorp_community_v3';
const MODERATION_STORAGE_KEY = '@pulsecorp_moderation_v2';
const CLOUD_REFRESH_MS = 15000;
const CHAT_REFRESH_MS = 5000;

// demo data for offline mode (fake people and companies, always marked "Demo")
const demoProfile = (id, name, company, role, tier, vibe, streak, interests, online, daysAgo) => ({
  id,
  username: name.toLowerCase().replace(/\s+/g, '.'),
  full_name: name,
  avatar_url: name
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase(),
  company_name: company,
  role_title: role,
  seniority_tier: tier,
  vibe_status: vibe,
  streak_count: streak,
  interests,
  is_online: online,
  is_demo: true,
  created_at: new Date(Date.now() - daysAgo * 86400000).toISOString(),
});

const DEMO_PROFILES = [
  demoProfile('demo-maya', 'Maya Lin', 'Northwind Labs', 'VP of Product Engineering', 'EXEC', 'Open to Coffee Walks ☕', 12, ['Walking Meetings', 'Mentorship', 'Healthy Teams'], true, 60),
  demoProfile('demo-kai', 'Kai Nakamura', 'Brightline Studio', 'Staff Design Engineer', 'SENIOR', 'Afternoon Stretch 🌿', 9, ['Ergonomics', 'Mobile Craft', 'Running'], true, 45),
  demoProfile('demo-zara', 'Zara Patel', 'Cedar Analytics', 'Head of Product UX', 'EXEC', 'Mindful Focus 🧘', 15, ['Calm Design', 'Tea Breaks', 'Mentorship'], true, 80),
  demoProfile('demo-leo', 'Leo Rivera', 'Harbor Cloud', 'Frontend Engineer', 'JUNIOR', '15-min Walk Break 👟', 6, ['Frontend DX', 'Bouldering', 'Hydration'], true, 20),
  demoProfile('demo-sana', 'Sana Khan', 'Maple Design Co.', 'Principal Systems Architect', 'SENIOR', 'Open to Mentorship ☕', 11, ['Design Systems', 'Posture Reset', 'Cycling'], false, 55),
  demoProfile('demo-devon', 'Devon Vance', 'Lumen Data', 'Core Systems Engineer', 'MID', 'Standing Desk Mode 💻', 8, ['Databases', 'Outdoor Walks', 'Team Wellness'], true, 40),
];
const demo = (id) => DEMO_PROFILES.find((p) => p.id === id);

const hoursAgo = (h) => new Date(Date.now() - h * 3600000).toISOString();

const buildDemoPosts = () => [
  {
    id: 'demo-post-101',
    author_id: 'demo-maya',
    author: demo('demo-maya'),
    content: 'Switched two of our afternoon status calls to 15-minute audio walking meetings today. Everyone came back with better energy and clearer decisions.',
    post_type: 'WIN',
    topic_tag: 'Walking Meetings',
    likes_count: 24,
    comments_count: 1,
    shares_count: 3,
    avg_dwell_time_sec: 10,
    is_demo: true,
    comments_preview: [
      { id: 'demo-c-1', author_id: 'demo-kai', author_name: 'Kai Nakamura', author_company: 'Brightline Studio', text: 'Walking 1-on-1s are the easiest way to hit 8,000 steps on busy days.', created_at: hoursAgo(0.3) },
    ],
    created_at: hoursAgo(1.2),
  },
  {
    id: 'demo-post-102',
    author_id: 'demo-kai',
    author: demo('demo-kai'),
    content: 'Quick reminder: if your shoulders are creeping up toward your ears while coding, take 2 minutes for box breathing and a glass of water.',
    post_type: 'UPDATE',
    topic_tag: 'Desk Reset',
    likes_count: 19,
    comments_count: 1,
    shares_count: 2,
    avg_dwell_time_sec: 9,
    is_demo: true,
    comments_preview: [
      { id: 'demo-c-2', author_id: 'demo-devon', author_name: 'Devon Vance', author_company: 'Lumen Data', text: 'Just did the 2-minute breathing timer in the Mindful tab. Helped a lot.', created_at: hoursAgo(0.5) },
    ],
    created_at: hoursAgo(2.1),
  },
  {
    id: 'demo-post-103',
    author_id: 'demo-zara',
    author: demo('demo-zara'),
    content: 'Quick poll for everyone: Which mid-day reset actually helps you feel recharged during a heavy sprint?',
    post_type: 'POLL',
    topic_tag: 'Healthy Habits',
    is_demo: true,
    poll_options: [
      { id: 'opt-1', label: '15-minute outdoor walk with a teammate 👟', votes: 18 },
      { id: 'opt-2', label: '2-minute guided breathing & screen break 🌿', votes: 24 },
      { id: 'opt-3', label: 'Quick hydration & neck stretch at desk 💧', votes: 15 },
    ],
    voted_option_id: null,
    likes_count: 31,
    comments_count: 0,
    shares_count: 4,
    avg_dwell_time_sec: 12,
    comments_preview: [],
    created_at: hoursAgo(2.8),
  },
  {
    id: 'demo-post-104',
    author_id: 'demo-sana',
    author: demo('demo-sana'),
    content: 'Happy to host two 15-minute virtual coffee or walk-and-talk chats this month for junior designers or engineers looking for portfolio or systems feedback.',
    post_type: 'WIN',
    topic_tag: 'Peer Mentorship',
    likes_count: 27,
    comments_count: 0,
    shares_count: 4,
    avg_dwell_time_sec: 11,
    is_demo: true,
    comments_preview: [],
    created_at: hoursAgo(4.2),
  },
];

const DEMO_STORIES = [
  { id: 'story-1', profile: demo('demo-maya'), headline: 'Mid-day Walk Club 👟', media_caption: 'Demo highlight: Taking a 15-minute outdoor loop after lunch instead of scrolling at the desk.', gradient: ['#3B6E4C', '#689F77'], viewed: false, posted_ago: '14m ago', is_demo: true },
  { id: 'story-2', profile: demo('demo-kai'), headline: 'Desk Posture Check 🌿', media_caption: 'Demo highlight: Lowered monitor height and took a 2-minute box breathing pause.', gradient: ['#4A7C59', '#2E5A3C'], viewed: false, posted_ago: '42m ago', is_demo: true },
  { id: 'story-3', profile: demo('demo-zara'), headline: 'Afternoon Tea Reset ☕', media_caption: 'Demo highlight: Stepping away from notifications for 10 minutes with herbal tea.', gradient: ['#5B7A68', '#3B6E4C'], viewed: false, posted_ago: '1h ago', is_demo: true },
  { id: 'story-4', profile: demo('demo-sana'), headline: 'Mentorship Hours 🤝', media_caption: 'Demo highlight: Open for 15-minute peer coffee chats this week.', gradient: ['#7C6A4A', '#5C4D34'], viewed: false, posted_ago: '2h ago', is_demo: true },
];

// demo connections use a placeholder id, replaced with the real user id later
const LOCAL_USER_PLACEHOLDER = 'local-user';
const buildDemoRequests = (me) => [
  { id: 'demo-fr-maya', sender_id: me.id, receiver_id: 'demo-maya', sender: me, receiver: demo('demo-maya'), status: 'ACCEPTED', created_at: hoursAgo(24), updated_at: hoursAgo(1) },
  { id: 'demo-fr-zara', sender_id: 'demo-zara', receiver_id: me.id, sender: demo('demo-zara'), receiver: me, status: 'PENDING', created_at: hoursAgo(0.5), updated_at: hoursAgo(0.5) },
  { id: 'demo-fr-devon', sender_id: 'demo-devon', receiver_id: me.id, sender: demo('demo-devon'), receiver: me, status: 'PENDING', created_at: hoursAgo(0.25), updated_at: hoursAgo(0.25) },
];
const buildDemoMessages = (me) => [
  { id: 'demo-dm-1', friendship_id: 'demo-fr-maya', sender_id: 'demo-maya', receiver_id: me.id, content: 'Hi! Welcome to the community demo. Always happy to share tips on keeping a healthy work rhythm.', reaction: '👏', is_read: true, is_demo: true, created_at: hoursAgo(0.5) },
];

const initialsOf = (name) =>
  (name || 'You')
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'US';

// make a feed "person card" from the logged-in user
function profileToCommunityUser(profile) {
  if (!profile) {
    return { id: LOCAL_USER_PLACEHOLDER, username: 'you', full_name: 'You', avatar_url: 'YO', company_name: '', role_title: 'Employee', seniority_tier: 'MID', vibe_status: 'PulseCorp member', streak_count: 0, interests: [], is_online: true, is_demo: false, created_at: null };
  }
  const name = profile.fullName || (profile.email || '').split('@')[0] || 'You';
  return {
    id: profile.uid,
    username: name.toLowerCase().replace(/\s+/g, '.'),
    full_name: name,
    avatar_url: initialsOf(name),
    photo_url: profile.photoUrl || null,
    company_name: profile.companyName || '',
    role_title: profile.jobTitle || 'Employee',
    seniority_tier: 'MID',
    vibe_status: profile.department ? `${profile.department} team` : 'PulseCorp member',
    streak_count: profile.streak?.current || 0,
    interests: [],
    is_online: true,
    is_demo: false,
    created_at: profile.createdAt || null,
  };
}

const tempId = (prefix) => `tmp-${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

class CommunityStore {
  isCloud = isServerConfigured;
  currentUser = profileToCommunityUser(null);
  signedIn = false;
  profiles = [...DEMO_PROFILES];
  posts = buildDemoPosts();
  stories = isServerConfigured ? [] : [...DEMO_STORIES];
  friendRequests = buildDemoRequests(this.currentUser);
  messages = buildDemoMessages(this.currentUser);
  interactions = new Map(); // postId -> { liked, saved, dwell_time_ms }
  typingByFriendship = new Map();
  listeners = new Set();
  syncError = null;

  ugcRulesAcceptedAt = null;
  blockedUserIds = new Set();
  hiddenTargetIds = new Set();
  contentReports = [];
  lastActionTimestampMs = 0;

  retainCount = 0;
  refreshTimer = null;
  openChats = new Map(); // friendshipId -> open count

  constructor() {
    if (this.isCloud) {
      this.profiles = [];
      this.posts = [];
      this.friendRequests = [];
      this.messages = [];
    }
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.listeners.forEach((l) => {
      try {
        l();
      } catch (err) {
        logWarn('community.listener', err);
      }
    });
  }

  setSyncError(message) {
    this.syncError = message ? { message, at: Date.now() } : null;
    this.notify();
  }

  // send to the server in the background. if it fails, show the error and reload
  runCloud(fn) {
    if (!this.isCloud || !this.signedIn) return;
    Promise.resolve()
      .then(fn)
      .then(() => this.notify())
      .catch((err) => {
        logWarn('community.sync', err);
        this.setSyncError(err?.message || 'Could not save your change. Please try again.');
        this.refresh();
      });
  }

  // called by WellnessContext on login, logout and profile edit
  setCurrentUser(profile) {
    const nextUser = profileToCommunityUser(profile);
    const switched = nextUser.id !== this.currentUser.id;
    this.currentUser = nextUser;
    this.signedIn = Boolean(profile);
    if (profile?.ugcRulesAcceptedAt && this.isCloud) this.ugcRulesAcceptedAt = profile.ugcRulesAcceptedAt;

    if (!this.isCloud) {
      if (switched) {
        // every account has its own saved data
        this.resetToDemoState(nextUser);
        if (profile) this.loadPersistedState(nextUser.id);
      } else {
        // same user, new name: update it on their posts
        this.posts = this.posts.map((p) => (p.author_id === nextUser.id ? { ...p, author: { ...nextUser } } : p));
        this.friendRequests = this.friendRequests.map((fr) => ({
          ...fr,
          sender: fr.sender_id === nextUser.id ? nextUser : fr.sender,
          receiver: fr.receiver_id === nextUser.id ? nextUser : fr.receiver,
        }));
      }
    } else if (switched) {
      this.posts = [];
      this.profiles = [];
      this.friendRequests = [];
      this.messages = [];
      this.interactions = new Map();
      this.blockedUserIds = new Set();
      this.hiddenTargetIds = new Set();
      this.contentReports = [];
      if (!profile?.ugcRulesAcceptedAt) this.ugcRulesAcceptedAt = null;
      if (profile) this.refresh();
    }
    this.notify();
  }

  retain() {
    this.retainCount += 1;
    if (this.isCloud && !this.refreshTimer) {
      this.refresh();
      this.refreshTimer = setInterval(() => this.refresh(), CLOUD_REFRESH_MS);
    }
  }

  release() {
    this.retainCount = Math.max(0, this.retainCount - 1);
    if (this.retainCount === 0 && this.refreshTimer) {
      clearInterval(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  // save / load (offline mode)
  storageKeyFor(uid) {
    return `${LOCAL_STATE_KEY}_${uid}`;
  }

  resetToDemoState(user) {
    this.profiles = [...DEMO_PROFILES];
    this.posts = buildDemoPosts();
    this.friendRequests = buildDemoRequests(user);
    this.messages = buildDemoMessages(user);
    this.interactions = new Map();
    this.typingByFriendship = new Map();
    this.ugcRulesAcceptedAt = null;
    this.blockedUserIds = new Set();
    this.hiddenTargetIds = new Set();
    this.contentReports = [];
  }

  async loadPersistedState(uid) {
    try {
      const raw = await AsyncStorage.getItem(this.storageKeyFor(uid));
      if (!raw || this.currentUser.id !== uid) return; // user changed while loading
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.posts)) this.posts = parsed.posts;
      if (Array.isArray(parsed.friendRequests)) this.friendRequests = parsed.friendRequests;
      if (Array.isArray(parsed.messages)) this.messages = parsed.messages;
      if (Array.isArray(parsed.interactions)) this.interactions = new Map(parsed.interactions);
      if (parsed.ugcRulesAcceptedAt) this.ugcRulesAcceptedAt = parsed.ugcRulesAcceptedAt;
      if (Array.isArray(parsed.blockedUserIds)) this.blockedUserIds = new Set(parsed.blockedUserIds);
      if (Array.isArray(parsed.hiddenTargetIds)) this.hiddenTargetIds = new Set(parsed.hiddenTargetIds);
      if (Array.isArray(parsed.contentReports)) this.contentReports = parsed.contentReports;
      // keep my name up to date on my posts
      this.posts = this.posts.map((p) => (p.author_id === uid ? { ...p, author: { ...this.currentUser } } : p));
      this.notify();
    } catch (err) {
      logWarn('community.load', err);
    }
  }

  persistLocal() {
    // server mode: nothing is saved on the phone
    if (this.isCloud || !this.signedIn) return;
    const payload = {
      posts: this.posts,
      friendRequests: this.friendRequests,
      messages: this.messages,
      interactions: Array.from(this.interactions.entries()),
      ugcRulesAcceptedAt: this.ugcRulesAcceptedAt,
      blockedUserIds: Array.from(this.blockedUserIds),
      hiddenTargetIds: Array.from(this.hiddenTargetIds),
      contentReports: this.contentReports,
    };
    AsyncStorage.setItem(this.storageKeyFor(this.currentUser.id), JSON.stringify(payload)).catch((err) =>
      logWarn('community.save', err),
    );
  }

  persistModerationState() {
    this.persistLocal();
  }

  // load from server
  async refresh() {
    if (!this.isCloud || !this.signedIn) return;
    try {
      const [feed, people, connections, blocks, reports] = await Promise.all([
        api.getFeed(),
        api.getPeople(),
        api.getConnections(),
        api.getBlocks(),
        api.getReports(),
      ]);
      this.posts = feed.posts;
      this.profiles = people.profiles;
      this.friendRequests = connections.connections;
      this.blockedUserIds = new Set(blocks.blockedUsers.map((b) => b.id));
      this.contentReports = reports.reports;
      this.hiddenTargetIds = new Set(reports.reports.map((r) => r.targetId));
      feed.posts.forEach((p) => {
        const existing = this.interactions.get(p.id) || { liked: false, saved: false, dwell_time_ms: 0 };
        this.interactions.set(p.id, { ...existing, liked: Boolean(p.liked_by_me) });
      });
      await Promise.all([...this.openChats.keys()].map((id) => this.loadMessages(id, { quiet: true })));
      if (this.syncError && Date.now() - this.syncError.at > 6000) this.syncError = null;
      this.notify();
    } catch (err) {
      logWarn('community.refresh', err);
      this.setSyncError(err?.message || 'Could not load community updates.');
    }
  }

  async loadMessages(friendshipId, { quiet = false } = {}) {
    if (!this.isCloud || !this.signedIn || !friendshipId || friendshipId.startsWith('tmp-')) return;
    const fr = this.friendRequests.find((f) => f.id === friendshipId);
    if (!fr || fr.status !== 'ACCEPTED') return;
    try {
      const res = await api.getDirectMessages(friendshipId);
      this.messages = [...this.messages.filter((m) => m.friendship_id !== friendshipId), ...res.messages];
      if (!quiet) this.notify();
    } catch (err) {
      logWarn('community.messages', err);
    }
  }

  openChat(friendshipId) {
    this.openChats.set(friendshipId, (this.openChats.get(friendshipId) || 0) + 1);
    this.loadMessages(friendshipId);
    const timer = this.isCloud ? setInterval(() => this.loadMessages(friendshipId), CHAT_REFRESH_MS) : null;
    return () => {
      if (timer) clearInterval(timer);
      const n = (this.openChats.get(friendshipId) || 1) - 1;
      if (n <= 0) this.openChats.delete(friendshipId);
      else this.openChats.set(friendshipId, n);
    };
  }

  replacePost(serverPost, oldId = serverPost.id) {
    this.posts = this.posts.map((p) => (p.id === oldId ? serverPost : p));
    const existing = this.interactions.get(oldId) || { liked: false, saved: false, dwell_time_ms: 0 };
    this.interactions.delete(oldId);
    this.interactions.set(serverPost.id, { ...existing, liked: Boolean(serverPost.liked_by_me) });
  }

  // rules, block, report
  acceptUgcRules() {
    this.ugcRulesAcceptedAt = new Date().toISOString();
    this.persistModerationState();
    this.notify();
    this.runCloud(() => api.acceptUgcRules());
    return this.ugcRulesAcceptedAt;
  }

  checkRateLimit(cooldownMs = 2000) {
    const now = Date.now();
    if (now - this.lastActionTimestampMs < cooldownMs) {
      return { allowed: false, error: 'Please wait a moment before submitting another post or comment.' };
    }
    this.lastActionTimestampMs = now;
    return { allowed: true };
  }

  blockUser(targetUserId) {
    if (!targetUserId || targetUserId === this.currentUser.id) return false;
    this.blockedUserIds.add(targetUserId);
    this.persistModerationState();
    this.notify();
    this.runCloud(() => api.blockUser(targetUserId));
    return true;
  }

  unblockUser(targetUserId) {
    this.blockedUserIds.delete(targetUserId);
    this.persistModerationState();
    this.notify();
    this.runCloud(() => api.unblockUser(targetUserId).then(() => this.refresh()));
    return true;
  }

  reportContent({ targetId, targetType, authorId, authorName, reason, details = '' }) {
    if (!targetId || !reason || !reason.trim()) {
      return { ok: false, error: 'Please select a reason for reporting this content.' };
    }
    const report = {
      id: `rep-${Date.now()}`,
      targetId,
      targetType: targetType || 'POST',
      authorId: authorId || 'unknown',
      authorName: authorName || 'Community Member',
      reason: reason.trim(),
      details: (details || '').trim(),
      status: 'PENDING_REVIEW',
      createdAt: new Date().toISOString(),
    };
    this.contentReports = [report, ...this.contentReports];
    this.hiddenTargetIds.add(targetId);
    this.persistModerationState();
    this.notify();
    this.runCloud(() =>
      api.reportContent({ targetType: report.targetType, targetId, reason: report.reason, details: report.details }),
    );
    return { ok: true, report };
  }

  // account deleted: remove everything this user made on this phone
  purgeUserContent(uid = this.currentUser.id) {
    const anonymous = profileToCommunityUser(null);
    this.resetToDemoState(anonymous);
    this.lastActionTimestampMs = 0;
    this.currentUser = anonymous;
    this.signedIn = false;
    if (this.isCloud) {
      this.profiles = [];
      this.posts = [];
      this.friendRequests = [];
      this.messages = [];
    }
    Promise.all(
      [this.storageKeyFor(uid), MODERATION_STORAGE_KEY, LOCAL_STATE_KEY].map((k) => AsyncStorage.removeItem(k)),
    ).catch((err) => logWarn('community.purge', err));
    this.notify();
  }

  // feed
  // feed ranking. each post gets points for:
  //  1. closeness: you are connected to the author, or work at the same company
  //  2. interest:  the topic is one you liked before
  //  3. freshness: newer posts get more points (half the points after ~12 hours)
  //  4. popularity: cheers and replies (log scale, so one viral post can't take over)
  //  5. already seen: a post you already read for a while drops down
  //  6. your own new post stays on top for 10 minutes, so you can see it
  // The order is only re-worked when the list of posts changes (new post, block, refresh),
  // not when you cheer a post, so the feed doesn't jump under your finger.
  scorePost(post, ctx) {
    const ageHours = Math.max(0, (ctx.now - new Date(post.created_at).getTime()) / 3600000);
    const freshness = 3 / (1 + ageHours / 12);
    const closeness = ctx.friendIds.has(post.author_id)
      ? 2
      : ctx.myCompany && post.author?.company_name === ctx.myCompany
        ? 1
        : 0;
    const interest = Math.min(ctx.likedTopics.get(post.topic_tag) || 0, 3) * 0.5;
    const popularity = Math.log10(1 + (post.likes_count || 0) + 2 * (post.comments_count || 0));
    const seen = (this.getInteraction(post.id).dwell_time_ms || 0) > 4000 ? -1 : 0;
    const myNewPost = post.author_id === ctx.myId && ageHours < 1 / 6 ? 100 : 0;
    return freshness + closeness + interest + popularity + seen + myNewPost;
  }

  getRankedFeed() {
    const visible = this.posts.filter(
      (p) => !this.blockedUserIds.has(p.author_id) && !this.hiddenTargetIds.has(p.id),
    );
    const key = `${this.currentUser?.id}#${visible.map((p) => p.id).sort().join('|')}`;
    if (this.rankCache?.key !== key) {
      const myId = this.currentUser?.id;
      const friendIds = new Set(
        this.friendRequests
          .filter((fr) => fr.status === 'ACCEPTED')
          .map((fr) => (fr.sender_id === myId ? fr.receiver_id : fr.sender_id)),
      );
      const likedTopics = new Map();
      for (const p of this.posts) {
        if (this.getInteraction(p.id).liked && p.topic_tag) {
          likedTopics.set(p.topic_tag, (likedTopics.get(p.topic_tag) || 0) + 1);
        }
      }
      const ctx = { now: Date.now(), myId, myCompany: this.currentUser?.company_name, friendIds, likedTopics };
      const order = visible
        .map((p) => ({ id: p.id, score: this.scorePost(p, ctx), time: new Date(p.created_at).getTime() }))
        .sort((a, b) => b.score - a.score || b.time - a.time)
        .map((s) => s.id);
      this.rankCache = { key, order };
    }
    // same order as last time, but with the latest numbers (cheers, replies)
    const byId = new Map(visible.map((p) => [p.id, p]));
    return this.rankCache.order.map((id) => byId.get(id)).filter(Boolean);
  }

  getInteraction(postId) {
    return this.interactions.get(postId) || { liked: false, saved: false, dwell_time_ms: 0 };
  }

  recordDwellTime(postId, dwellMs) {
    if (dwellMs <= 0) return;
    const existing = this.getInteraction(postId);
    this.interactions.set(postId, { ...existing, dwell_time_ms: existing.dwell_time_ms + dwellMs });
  }

  toggleLikePost(postId, forceLike) {
    const existing = this.getInteraction(postId);
    const nextLiked = forceLike !== undefined ? forceLike : !existing.liked;
    if (nextLiked === existing.liked) return existing.liked;
    this.interactions.set(postId, { ...existing, liked: nextLiked });
    this.posts = this.posts.map((p) =>
      p.id === postId ? { ...p, likes_count: Math.max(0, p.likes_count + (nextLiked ? 1 : -1)) } : p,
    );
    this.persistLocal();
    this.notify();
    if (!postId.startsWith('demo-')) {
      this.runCloud(async () => this.replacePost((await api.likeFeedPost(postId, nextLiked)).post));
    }
    return nextLiked;
  }

  toggleSavePost(postId) {
    const existing = this.getInteraction(postId);
    this.interactions.set(postId, { ...existing, saved: !existing.saved });
    this.persistLocal();
    this.notify();
    return !existing.saved;
  }

  voteOnPoll(postId, optionId) {
    this.posts = this.posts.map((p) => {
      if (p.id !== postId || !p.poll_options) return p;
      return {
        ...p,
        voted_option_id: optionId,
        poll_options: p.poll_options.map((o) => {
          if (o.id === optionId && p.voted_option_id !== optionId) return { ...o, votes: o.votes + 1 };
          if (o.id === p.voted_option_id && o.id !== optionId) return { ...o, votes: Math.max(0, o.votes - 1) };
          return o;
        }),
      };
    });
    this.persistLocal();
    this.notify();
    if (!postId.startsWith('demo-')) {
      this.runCloud(async () => this.replacePost((await api.voteOnPoll(postId, optionId)).post));
    }
  }

  addCommentToPost(postId, text) {
    if (!this.ugcRulesAcceptedAt) {
      return { ok: false, error: 'Please accept the Community Guidelines before posting a reply.', requiresUgcAcceptance: true };
    }
    const trimmed = (text || '').trim();
    if (!trimmed) return { ok: false, error: 'Reply cannot be empty.' };
    if (trimmed.length > 1000) return { ok: false, error: 'Replies can be at most 1000 characters.' };
    const rate = this.checkRateLimit(1500);
    if (!rate.allowed) return { ok: false, error: rate.error };

    this.posts = this.posts.map((p) =>
      p.id === postId
        ? {
            ...p,
            comments_count: p.comments_count + 1,
            comments_preview: [
              ...p.comments_preview,
              {
                id: tempId('c'),
                author_id: this.currentUser.id,
                author_name: this.currentUser.full_name,
                author_company: this.currentUser.company_name,
                text: trimmed,
                created_at: new Date().toISOString(),
              },
            ],
          }
        : p,
    );
    this.persistLocal();
    this.notify();
    if (!postId.startsWith('demo-')) {
      this.runCloud(async () => this.replacePost((await api.commentOnFeedPost(postId, trimmed)).post));
    }
    return { ok: true };
  }

  createPost(content, postType, topicTag) {
    if (!this.ugcRulesAcceptedAt) {
      return { ok: false, error: 'Please accept the Community Guidelines before sharing a post.', requiresUgcAcceptance: true };
    }
    const trimmed = (content || '').trim();
    if (!trimmed) return { ok: false, error: 'Please write a message before publishing.' };
    if (trimmed.length > 2000) return { ok: false, error: 'Posts can be at most 2000 characters.' };
    const rate = this.checkRateLimit(2000);
    if (!rate.allowed) return { ok: false, error: rate.error };

    const newPost = {
      id: tempId('post'),
      author_id: this.currentUser.id,
      author: { ...this.currentUser },
      content: trimmed,
      post_type: postType || 'UPDATE',
      topic_tag: (topicTag || '').trim() || 'Wellness Update',
      likes_count: 0,
      comments_count: 0,
      shares_count: 0,
      avg_dwell_time_sec: 0,
      is_demo: false,
      comments_preview: [],
      created_at: new Date().toISOString(),
    };
    this.posts = [newPost, ...this.posts];
    this.persistLocal();
    this.notify();
    this.runCloud(async () => {
      const res = await api.createFeedPost(newPost.content, newPost.post_type, newPost.topic_tag);
      this.replacePost(res.post, newPost.id);
    });
    return { ok: true, post: newPost };
  }

  // friend requests and messages
  sendFriendRequest(targetProfileId) {
    const me = this.currentUser;
    if (targetProfileId === me.id || this.blockedUserIds.has(targetProfileId)) return null;
    const existing = this.friendRequests.find(
      (fr) =>
        (fr.sender_id === me.id && fr.receiver_id === targetProfileId) ||
        (fr.sender_id === targetProfileId && fr.receiver_id === me.id),
    );
    if (existing && existing.status !== 'DECLINED') return existing;
    const target =
      this.profiles.find((p) => p.id === targetProfileId) ||
      this.posts.find((p) => p.author_id === targetProfileId)?.author;
    if (!target) return null;
    const created = {
      id: tempId('fr'),
      sender_id: me.id,
      receiver_id: targetProfileId,
      sender: me,
      receiver: target,
      status: 'PENDING',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this.friendRequests = [created, ...this.friendRequests.filter((fr) => fr !== existing)];
    this.persistLocal();
    this.notify();
    if (!targetProfileId.startsWith('demo-')) {
      this.runCloud(async () => {
        const res = await api.requestConnection(targetProfileId);
        this.friendRequests = this.friendRequests.map((fr) => (fr.id === created.id ? res.connection : fr));
      });
    }
    return created;
  }

  respondToFriendRequest(requestId, status) {
    let updatedRecord = null;
    this.friendRequests = this.friendRequests.map((fr) => {
      if (fr.id !== requestId) return fr;
      updatedRecord = { ...fr, status, updated_at: new Date().toISOString() };
      return updatedRecord;
    });
    this.persistLocal();
    this.notify();
    if (updatedRecord && !requestId.startsWith('demo-') && !requestId.startsWith('tmp-')) {
      this.runCloud(async () => {
        const res = await api.respondToConnection(requestId, status);
        this.friendRequests = this.friendRequests.map((fr) => (fr.id === requestId ? res.connection : fr));
      });
    }
    return updatedRecord;
  }

  verifyAcceptedFriendshipRls(friendshipId) {
    const friendship = this.friendRequests.find((fr) => fr.id === friendshipId);
    if (!friendship) {
      return { allowed: false, error: 'Connection required: send a connection request before messaging.' };
    }
    const partnerId = friendship.sender_id === this.currentUser.id ? friendship.receiver_id : friendship.sender_id;
    if (this.blockedUserIds.has(partnerId)) {
      return { allowed: false, friendship, error: 'You have blocked this user. Unblock them in Profile & Settings to message.' };
    }
    if (friendship.status !== 'ACCEPTED') {
      return {
        allowed: false,
        friendship,
        error: `Connection status is '${friendship.status}'. Both coworkers must accept the request before direct messaging.`,
      };
    }
    return { allowed: true, friendship };
  }

  sendDirectMessage(friendshipId, content) {
    if (!this.ugcRulesAcceptedAt) {
      return { ok: false, error: 'Please accept the Community Guidelines before sending messages.', requiresUgcAcceptance: true };
    }
    const rlsCheck = this.verifyAcceptedFriendshipRls(friendshipId);
    if (!rlsCheck.allowed || !rlsCheck.friendship) return { ok: false, error: rlsCheck.error };
    const trimmed = (content || '').trim();
    if (!trimmed) return { ok: false, error: 'Please enter a message.' };
    const rate = this.checkRateLimit(1200);
    if (!rate.allowed) return { ok: false, error: rate.error };

    const partner =
      rlsCheck.friendship.sender_id === this.currentUser.id ? rlsCheck.friendship.receiver : rlsCheck.friendship.sender;
    const msg = {
      id: tempId('dm'),
      friendship_id: friendshipId,
      sender_id: this.currentUser.id,
      receiver_id: partner.id,
      content: trimmed,
      reaction: null,
      is_read: true,
      is_demo: false,
      delivery_status: this.isCloud ? 'sending' : 'saved_on_this_device',
      created_at: new Date().toISOString(),
    };
    this.messages = [...this.messages, msg];
    this.typingByFriendship.set(friendshipId, null);
    this.persistLocal();
    this.notify();
    if (!friendshipId.startsWith('demo-')) {
      this.runCloud(async () => {
        const res = await api.sendDirectMessage(friendshipId, trimmed);
        this.messages = this.messages.map((m) => (m.id === msg.id ? res.message : m));
      });
    }
    return { ok: true, message: msg };
  }

  reactToMessage(messageId, emoji) {
    const target = this.messages.find((m) => m.id === messageId);
    this.messages = this.messages.map((m) =>
      m.id === messageId ? { ...m, reaction: m.reaction === emoji ? null : emoji } : m,
    );
    this.persistLocal();
    this.notify();
    if (target && !target.friendship_id.startsWith('demo-') && !messageId.startsWith('tmp-')) {
      this.runCloud(async () => {
        const res = await api.reactToDirectMessage(target.friendship_id, messageId, emoji);
        this.messages = this.messages.map((m) => (m.id === messageId ? res.message : m));
      });
    }
  }
}

export const communityStore = new CommunityStore();

// hooks for screens
function useStoreSubscription() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const unsubscribe = communityStore.subscribe(() => setTick((t) => t + 1));
    communityStore.retain();
    return () => {
      unsubscribe();
      communityStore.release();
    };
  }, []);
}

export function useFeed() {
  useStoreSubscription();
  const s = communityStore;
  return {
    isCloud: s.isCloud,
    syncError: s.syncError,
    currentUser: s.currentUser,
    posts: s.getRankedFeed(),
    stories: s.stories.filter((st) => !s.blockedUserIds.has(st.profile.id)),
    ugcRulesAccepted: Boolean(s.ugcRulesAcceptedAt),
    ugcRulesAcceptedAt: s.ugcRulesAcceptedAt,
    blockedUserIds: Array.from(s.blockedUserIds),
    contentReports: s.contentReports,
    refresh: useCallback(() => communityStore.refresh(), []),
    recordDwellTime: useCallback((postId, ms) => communityStore.recordDwellTime(postId, ms), []),
    toggleLike: useCallback((postId, force) => communityStore.toggleLikePost(postId, force), []),
    toggleSave: useCallback((postId) => communityStore.toggleSavePost(postId), []),
    votePoll: useCallback((postId, optionId) => communityStore.voteOnPoll(postId, optionId), []),
    addComment: useCallback((postId, text) => communityStore.addCommentToPost(postId, text), []),
    createPost: useCallback((c, t, tag) => communityStore.createPost(c, t, tag), []),
    blockUser: useCallback((id) => communityStore.blockUser(id), []),
    unblockUser: useCallback((id) => communityStore.unblockUser(id), []),
    reportContent: useCallback((params) => communityStore.reportContent(params), []),
    acceptUgcRules: useCallback(() => communityStore.acceptUgcRules(), []),
    isPostLiked: useCallback((postId) => communityStore.getInteraction(postId).liked, []),
    isPostSaved: useCallback((postId) => communityStore.getInteraction(postId).saved, []),
    getPostDwellMs: useCallback((postId) => communityStore.getInteraction(postId).dwell_time_ms, []),
  };
}

export function useFriendRequests() {
  useStoreSubscription();
  const s = communityStore;
  const me = s.currentUser.id;
  const getRelationshipWith = useCallback(
    (targetUserId) => {
      if (communityStore.blockedUserIds.has(targetUserId)) return { status: 'BLOCKED' };
      const myId = communityStore.currentUser.id;
      const found = communityStore.friendRequests.find(
        (fr) =>
          (fr.sender_id === myId && fr.receiver_id === targetUserId) ||
          (fr.sender_id === targetUserId && fr.receiver_id === myId),
      );
      if (!found || found.status === 'DECLINED') return { status: 'NONE' };
      if (found.status === 'ACCEPTED') return { status: 'ACCEPTED', record: found };
      if (found.sender_id === myId) return { status: 'PENDING_OUTGOING', record: found };
      return { status: 'PENDING_INCOMING', record: found };
    },
    [],
  );
  return {
    isCloud: s.isCloud,
    syncError: s.syncError,
    currentUser: s.currentUser,
    profiles: s.profiles.filter((p) => p.id !== me && !s.blockedUserIds.has(p.id)),
    allRequests: s.friendRequests,
    incomingPending: s.friendRequests.filter(
      (fr) => fr.receiver_id === me && fr.status === 'PENDING' && !s.blockedUserIds.has(fr.sender_id),
    ),
    acceptedFriendships: s.friendRequests.filter(
      (fr) =>
        (fr.sender_id === me || fr.receiver_id === me) &&
        fr.status === 'ACCEPTED' &&
        !s.blockedUserIds.has(fr.sender_id === me ? fr.receiver_id : fr.sender_id),
    ),
    getRelationshipWith,
    sendRequest: useCallback((id) => communityStore.sendFriendRequest(id), []),
    acceptRequest: useCallback((id) => communityStore.respondToFriendRequest(id, 'ACCEPTED'), []),
    declineRequest: useCallback((id) => communityStore.respondToFriendRequest(id, 'DECLINED'), []),
  };
}

export function useRealtimeChat(friendshipId) {
  useStoreSubscription();
  useEffect(() => (friendshipId ? communityStore.openChat(friendshipId) : undefined), [friendshipId]);
  const s = communityStore;
  const rlsStatus = friendshipId
    ? s.verifyAcceptedFriendshipRls(friendshipId)
    : { allowed: false, error: 'Select a connection to start chatting.' };
  const messages =
    friendshipId && rlsStatus.allowed
      ? s.messages.filter(
          (m) =>
            m.friendship_id === friendshipId &&
            !s.blockedUserIds.has(m.sender_id) &&
            !s.hiddenTargetIds.has(m.id),
        )
      : [];
  return {
    isCloud: s.isCloud,
    syncError: s.syncError,
    currentUser: s.currentUser,
    rlsAllowed: rlsStatus.allowed,
    rlsError: rlsStatus.error,
    friendship: rlsStatus.friendship,
    messages,
    typingUser: friendshipId ? s.typingByFriendship.get(friendshipId) || null : null,
    sendMessage: useCallback(
      (content) =>
        friendshipId
          ? communityStore.sendDirectMessage(friendshipId, content)
          : { ok: false, error: 'No active connection selected.' },
      [friendshipId],
    ),
    reactToMessage: useCallback((messageId, emoji) => communityStore.reactToMessage(messageId, emoji), []),
  };
}
