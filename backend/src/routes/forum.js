// company forum ("Support & Ideas", "Work Tips").
// anonymous posts never show the author to anyone but the author.
const express = require('express');
const { ForumPost, User, Company } = require('../models');
const { requireCompany } = require('../middleware/auth');
const { displayName } = require('../utils/serialize');
const { avatarUrlFor } = require('../utils/avatarUrl');
const { getModerationFilter, requireUgcRules, enforceCooldown } = require('../utils/moderation');
const v = require('../utils/validate');
const { notFound, forbidden, badRequest } = require('../utils/httpError');

const KINDS = ['WORK_DIFFICULTY', 'IDEA', 'PROFESSIONAL_TIP', 'NEED_HELP_QA'];

function serializeForumPost(post, viewerId, names, photos, companyName, filter) {
  const viewer = String(viewerId);
  const isMine = String(post.authorId) === viewer;
  const hideAuthor = post.isAnonymous && !isMine;
  const replies = post.replies.filter(
    (r) => !filter.blockedIds.has(String(r.authorId)) && !filter.hiddenIds.has(String(r._id)),
  );
  return {
    id: String(post._id),
    kind: post.kind,
    category: post.category,
    title: post.title,
    body: post.body,
    authorId: hideAuthor ? `anonymous-${post._id}` : String(post.authorId),
    authorName: post.isAnonymous ? 'Anonymous Colleague' : names.get(String(post.authorId)) || 'Former member',
    authorOffice: companyName,
    // anonymous posts never send the photo either
    authorPhotoUrl: post.isAnonymous ? null : photos.get(String(post.authorId)) || null,
    isAnonymous: post.isAnonymous,
    isMine,
    upvotes: post.upvotedBy.length,
    // only says if I upvoted, not who else did
    upvotedByIds: post.upvotedBy.some((id) => String(id) === viewer) ? [viewer] : [],
    acceptedReplyId: post.acceptedReplyId ? String(post.acceptedReplyId) : null,
    replies: replies.map((r) => ({
      id: String(r._id),
      postId: String(post._id),
      authorId: String(r.authorId),
      authorName: names.get(String(r.authorId)) || 'Former member',
      authorPhotoUrl: photos.get(String(r.authorId)) || null,
      authorOffice: companyName,
      content: r.content,
      upvotes: r.upvotedBy.length,
      upvotedByIds: r.upvotedBy.some((id) => String(id) === viewer) ? [viewer] : [],
      isAcceptedSolution: post.acceptedReplyId ? String(post.acceptedReplyId) === String(r._id) : false,
      createdAt: r.createdAt,
    })),
    createdAt: post.createdAt,
  };
}

async function loadMyCompanyPost(req, id) {
  const post = await ForumPost.findById(v.objectId(id, 'post'));
  if (!post || String(post.companyId) !== String(req.user.companyId)) throw notFound('Post not found.');
  return post;
}

async function respond(res, req, postIds) {
  const filter = await getModerationFilter(req.user._id);
  const posts = await ForumPost.find(postIds ? { _id: { $in: postIds } } : { companyId: req.user.companyId })
    .sort({ createdAt: -1 })
    .limit(100)
    .lean();
  const visible = posts.filter(
    (p) =>
      !filter.hiddenIds.has(String(p._id)) &&
      (p.isAnonymous || !filter.blockedIds.has(String(p.authorId))),
  );
  const userIds = [...new Set(visible.flatMap((p) => [p.authorId, ...p.replies.map((r) => r.authorId)]).map(String))];
  const [users, company] = await Promise.all([
    User.find({ _id: { $in: userIds } }).select('fullName email hasAvatar avatarVersion').lean(),
    Company.findById(req.user.companyId).select('name').lean(),
  ]);
  const names = new Map(users.map((u) => [String(u._id), displayName(u)]));
  const photos = new Map(users.map((u) => [String(u._id), avatarUrlFor(u)]));
  const serialized = visible.map((p) => serializeForumPost(p, req.user._id, names, photos, company?.name || '', filter));
  return postIds ? res.json({ post: serialized[0] || null }) : res.json({ posts: serialized });
}

module.exports = function forumRoutes() {
  const router = express.Router();
  router.use(requireCompany);

  router.get('/', (req, res) => respond(res, req));

  router.post('/', async (req, res) => {
    requireUgcRules(req.user);
    const post = {
      companyId: req.user.companyId,
      authorId: req.user._id,
      kind: v.oneOf(req.body?.kind, KINDS, { field: 'Post kind' }),
      category: v.text(req.body?.category, { field: 'Category', max: 60 }) || 'Work-Life Balance',
      title: v.text(req.body?.title, { field: 'Title', required: true, max: 160 }),
      body: v.text(req.body?.body, { field: 'Details', max: 4000 }),
      isAnonymous: v.bool(req.body?.isAnonymous, { field: 'isAnonymous' }),
    };
    enforceCooldown(req.user._id, 'forum-post', 2000);
    const created = await ForumPost.create({ ...post, upvotedBy: [req.user._id] });
    res.status(201);
    return respond(res, req, [created._id]);
  });

  router.post('/:id/upvote', async (req, res) => {
    const post = await loadMyCompanyPost(req, req.params.id);
    if (post.upvotedBy.some((id) => String(id) === String(req.user._id))) post.upvotedBy.pull(req.user._id);
    else post.upvotedBy.addToSet(req.user._id);
    await post.save();
    return respond(res, req, [post._id]);
  });

  router.post('/:id/replies', async (req, res) => {
    requireUgcRules(req.user);
    const post = await loadMyCompanyPost(req, req.params.id);
    const content = v.text(req.body?.content, { field: 'Reply', required: true, max: 2000 });
    enforceCooldown(req.user._id, 'forum-reply', 1500);
    post.replies.push({ authorId: req.user._id, content, upvotedBy: [req.user._id] });
    await post.save();
    res.status(201);
    return respond(res, req, [post._id]);
  });

  router.post('/:id/replies/:replyId/upvote', async (req, res) => {
    const post = await loadMyCompanyPost(req, req.params.id);
    const reply = post.replies.id(v.objectId(req.params.replyId, 'reply'));
    if (!reply) throw notFound('Reply not found.');
    if (reply.upvotedBy.some((id) => String(id) === String(req.user._id))) reply.upvotedBy.pull(req.user._id);
    else reply.upvotedBy.addToSet(req.user._id);
    await post.save();
    return respond(res, req, [post._id]);
  });

  // only the person who asked can pick the helpful answer
  router.post('/:id/accepted-reply', async (req, res) => {
    const post = await loadMyCompanyPost(req, req.params.id);
    if (String(post.authorId) !== String(req.user._id)) {
      throw forbidden('Only the author of the question can mark the accepted answer.');
    }
    const replyId = req.body?.replyId;
    if (replyId === null || replyId === undefined) {
      post.acceptedReplyId = null;
    } else {
      const reply = post.replies.id(v.objectId(replyId, 'reply'));
      if (!reply) throw badRequest('Reply not found on this post.');
      post.acceptedReplyId = String(post.acceptedReplyId) === String(reply._id) ? null : reply._id;
    }
    await post.save();
    return respond(res, req, [post._id]);
  });

  return router;
};
