// All calls to our backend server go through this file.
//
// Which server is used depends on EXPO_PUBLIC_API_URL in .env:
//   auto                     -> the computer running "npx expo start", port 4000
//   https://api.example.com  -> a deployed server
//   (empty)                  -> no server, offline mode
//
// The login token is saved in SecureStore and sent as "Authorization: Bearer <token>".
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { getSecret, setSecret, deleteSecret } from '../lib/secureStorage';

const DEV_SERVER_PORT = 4000;
const REQUEST_TIMEOUT_MS = 15000;
const TOKEN_KEY = 'pulsecorp_api_token';

// must be written exactly like this so Expo can put the value in at build time
const RAW_API_URL = (process.env.EXPO_PUBLIC_API_URL || '').trim();

function resolveApiBaseUrl() {
  if (!RAW_API_URL) return '';
  if (RAW_API_URL.toLowerCase() !== 'auto') return RAW_API_URL.replace(/\/+$/, '');

  let host = '';
  if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location) {
    host = window.location.hostname;
  } else {
    // in dev, Expo gives us the IP of the computer running Metro (like "192.168.1.5:8081")
    const hostUri = Constants?.expoConfig?.hostUri || Constants?.expoGoConfig?.debuggerHost || '';
    host = hostUri.split(':')[0];
  }
  if (!host) return '';
  // the Android emulator reaches your computer at 10.0.2.2
  if (Platform.OS === 'android' && (host === 'localhost' || host === '127.0.0.1')) host = '10.0.2.2';
  return `http://${host}:${DEV_SERVER_PORT}`;
}

// true = server mode, false = offline mode
export const isServerConfigured = Boolean(RAW_API_URL);
export const API_BASE_URL = resolveApiBaseUrl();

export class ApiError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let cachedToken = null;
let unauthorizedHandler = null;

export const authSession = {
  async load() {
    if (!cachedToken) cachedToken = await getSecret(TOKEN_KEY);
    return cachedToken;
  },
  async save(token) {
    cachedToken = token;
    await setSecret(TOKEN_KEY, token);
  },
  async clear() {
    cachedToken = null;
    await deleteSecret(TOKEN_KEY);
  },
  // runs when the server says the token is not valid (so we can log out)
  onUnauthorized(handler) {
    unauthorizedHandler = handler;
  },
};

async function request(method, path, body, { auth = true } = {}) {
  if (!isServerConfigured) {
    throw new ApiError(0, 'No server configured (EXPO_PUBLIC_API_URL is empty).', 'NO_SERVER');
  }
  if (!API_BASE_URL) {
    throw new ApiError(
      0,
      'Could not work out the server address. Set EXPO_PUBLIC_API_URL in .env to http://<your-computer-ip>:4000',
      'NO_SERVER_ADDRESS',
    );
  }

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth) {
    const token = await authSession.load();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller?.signal,
    });
  } catch {
    throw new ApiError(
      0,
      `Can't reach the PulseCorp server at ${API_BASE_URL}. Is the backend running (cd backend, npm start) and is this device on the same Wi-Fi?`,
      'NETWORK',
    );
  } finally {
    if (timer) clearTimeout(timer);
  }

  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const code = data?.code || 'ERROR';
    if (res.status === 401 && auth && ['TOKEN_INVALID', 'ACCOUNT_GONE', 'UNAUTHORIZED'].includes(code)) {
      await authSession.clear();
      if (unauthorizedHandler) unauthorizedHandler();
    }
    throw new ApiError(res.status, data?.error || `Request failed (${res.status}).`, code);
  }
  return data;
}

const get = (path) => request('GET', path);
const post = (path, body = {}) => request('POST', path, body);
const put = (path, body) => request('PUT', path, body);
const patch = (path, body) => request('PATCH', path, body);
const del = (path) => request('DELETE', path);
const q = encodeURIComponent;

export const api = {

  // account
  signup: (email, password) => request('POST', '/api/auth/signup', { email, password }, { auth: false }),
  login: (email, password) => request('POST', '/api/auth/login', { email, password }, { auth: false }),
  getMe: () => get('/api/me'),
  changePassword: (currentPassword, newPassword) => post('/api/me/password', { currentPassword, newPassword }),
  logoutEverywhere: () => post('/api/me/logout-all'),
  updateMe: (changes) => patch('/api/me', changes),
  deleteMe: () => del('/api/me'),
  updateConsent: (hrHealthConsent, granularConsent) => put('/api/me/consent', { hrHealthConsent, granularConsent }),
  acceptUgcRules: () => post('/api/me/ugc-rules'),
  checkIn: (dateKey) => post('/api/me/check-in', { dateKey }),
  joinCompany: (companyId) => post('/api/me/company', { companyId }),
  uploadIdCard: (payload) => post('/api/me/id-card', payload),
  uploadAvatar: (mimeType, imageBase64) => put('/api/me/avatar', { mimeType, imageBase64 }),
  deleteAvatar: () => del('/api/me/avatar'),

  // companies
  listCompanies: () => get('/api/companies'),
  createCompany: (name, corporateDomain, industry) => post('/api/companies', { name, corporateDomain, industry }),
  getLeaderboard: (dateKey) => get(`/api/companies/mine/leaderboard?date=${q(dateKey)}`),
  getMembers: () => get('/api/companies/mine/members'),
  getAggregate: (dateKey) => get(`/api/companies/mine/aggregate?date=${q(dateKey)}`),
  getCompetition: () => get('/api/companies/mine/competition'),
  startCompetition: (title, durationHours, prizeBadge) =>
    post('/api/companies/mine/competition', { title, durationHours, prizeBadge }),
  endCompetition: (dateKey) => post('/api/companies/mine/competition/end', { dateKey }),

  // health
  putDailyMetrics: (metrics) => put('/api/health/daily', metrics),
  getDailyMetrics: (endDateKey, days = 7) => get(`/api/health/daily?end=${q(endDateKey)}&days=${days}`),
  hrGetEmployeeHealth: (employeeId, dateKey) => get(`/api/hr/employees/${q(employeeId)}/health?date=${q(dateKey)}`),
  hrListIdCards: () => get('/api/hr/id-cards'),
  hrGetIdCardImage: (userId) => get(`/api/hr/id-cards/${q(userId)}/image?format=base64`),
  hrReviewIdCard: (userId, status, note) => patch(`/api/hr/id-cards/${q(userId)}`, { status, note }),

  // feed
  getFeed: () => get('/api/feed'),
  createFeedPost: (content, postType, topicTag) => post('/api/feed', { content, postType, topicTag }),
  likeFeedPost: (postId, liked) => post(`/api/feed/${q(postId)}/like`, liked === undefined ? {} : { liked }),
  commentOnFeedPost: (postId, text) => post(`/api/feed/${q(postId)}/comments`, { text }),
  voteOnPoll: (postId, optionId) => post(`/api/feed/${q(postId)}/vote`, { optionId }),

  // friends and direct messages
  getPeople: () => get('/api/connections/people'),
  getConnections: () => get('/api/connections'),
  requestConnection: (userId) => post('/api/connections', { userId }),
  respondToConnection: (connectionId, status) => patch(`/api/connections/${q(connectionId)}`, { status }),
  getDirectMessages: (connectionId) => get(`/api/connections/${q(connectionId)}/messages`),
  sendDirectMessage: (connectionId, content) => post(`/api/connections/${q(connectionId)}/messages`, { content }),
  reactToDirectMessage: (connectionId, messageId, reaction) =>
    patch(`/api/connections/${q(connectionId)}/messages/${q(messageId)}`, { reaction }),

  // company forum
  getForumPosts: () => get('/api/forum'),
  createForumPost: (input) => post('/api/forum', input),
  upvoteForumPost: (postId) => post(`/api/forum/${q(postId)}/upvote`),
  replyToForumPost: (postId, content) => post(`/api/forum/${q(postId)}/replies`, { content }),
  upvoteForumReply: (postId, replyId) => post(`/api/forum/${q(postId)}/replies/${q(replyId)}/upvote`),
  setAcceptedReply: (postId, replyId) => post(`/api/forum/${q(postId)}/accepted-reply`, { replyId }),

  // company chat
  getChatMessages: (roomId) => get(`/api/chat/${q(roomId)}/messages`),
  sendChatMessage: (roomId, text) => post(`/api/chat/${q(roomId)}/messages`, { text }),

  // team activities
  getActivities: () => get('/api/activities'),
  proposeActivity: (input) => post('/api/activities', input),
  voteActivity: (id) => post(`/api/activities/${q(id)}/vote`),
  joinActivity: (id) => post(`/api/activities/${q(id)}/join`),

  // reports
  getBlocks: () => get('/api/moderation/blocks'),
  blockUser: (userId) => post('/api/moderation/blocks', { userId }),
  unblockUser: (userId) => del(`/api/moderation/blocks/${q(userId)}`),
  reportContent: (report) => post('/api/moderation/reports', report),
  getReports: () => get('/api/moderation/reports'),
};

// photo links from the server start with "/api/...": add the server address in front.
// data: links (offline mode) and full http links are used as they are.
export function resolvePhotoUrl(photoUrl) {
  if (!photoUrl || typeof photoUrl !== 'string') return null;
  if (photoUrl.startsWith('/')) return API_BASE_URL ? `${API_BASE_URL}${photoUrl}` : null;
  return photoUrl;
}

// HR access check for offline mode only.
// in server mode the backend does this check (routes/hr.js), never trust the phone for this
export function checkHrAccessOffline({ requesterRole, targetEmployeeName, targetHrConsent }) {
  if (requesterRole !== 'HR_ADMIN') {
    return {
      allowed: false,
      status: 403,
      message: 'Access blocked: only a verified HR Admin can inspect shared employee health records.',
    };
  }
  if (!targetHrConsent) {
    return {
      allowed: false,
      status: 403,
      message: `Access blocked: ${targetEmployeeName} has not opted in to share health data with HR.`,
    };
  }
  return { allowed: true, status: 200, message: 'Access allowed: employee has explicitly opted in.' };
}
