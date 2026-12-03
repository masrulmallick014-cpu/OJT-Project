// community feed: posts, cheers, replies, poll votes.
// posts from people you blocked or posts you reported are not sent to you.
const express = require('express');
const { FeedPost, User, Company } = require('../models');
const { toPublicCard, displayName } = require('../utils/serialize');
const { avatarUrlFor } = require('../utils/avatarUrl');
const { getModerationFilter, requireUgcRules, enforceCooldown } = require('../utils/moderation');
const v = require('../utils/validate');
const { notFound, badRequest } = require('../utils/httpError');

// load authors (and company names) for a list of posts
async function loadAuthors(userIds) {
  const users = await User.find({ _id: { $in: [...new Set(userIds.map(String))] } }).lean();
  const companyIds = [...new Set(users.map((u) => u.companyId).filter(Boolean).map(String))];
  const companies = await Company.find({ _id: { $in: companyIds } }).select('name').lean();
  const companyName = new Map(companies.map((c) => [String(c._id), c.name]));
  return new Map(users.map((u) => [String(u._id), { user: u, companyName: companyName.get(String(u.companyId)) || '' }]));
}

function serializePost(post, viewerId, authors, filter) {
  const viewer = String(viewerId);
  const author = authors.get(String(post.authorId));
  const comments = (post.comments || []).filter(
    (c) => !filter.blockedIds.has(String(c.authorId)) && !filter.hiddenIds.has(String(c._id)),
  );
  const votedOption = (post.pollOptions || []).find((o) => o.voterIds.some((id) => String(id) === viewer));
  return {
    id: String(post._id),
    author_id: String(post.authorId),
    author: toPublicCard(author?.user, author?.companyName),
    content: post.content,
    post_type: post.postType,
    topic_tag: post.topicTag,
    likes_count: post.likedBy.length,
    liked_by_me: post.likedBy.some((id) => String(id) === viewer),
    comments_count: comments.length,
    shares_count: 0,
    avg_dwell_time_sec: 0,
    is_demo: false,
    comments_preview: comments.slice(-20).map((c) => {
      const a = authors.get(String(c.authorId));
      return {
        id: String(c._id),
        author_id: String(c.authorId),
        author_name: displayName(a?.user),
        author_photo_url: avatarUrlFor(a?.user),
        author_company: a?.companyName || '',
        text: c.text,
        created_at: c.createdAt,
      };
    }),
    poll_options: post.pollOptions?.length
      ? post.pollOptions.map((o) => ({ id: String(o._id), label: o.label, votes: o.voterIds.length }))
      : undefined,
    voted_option_id: votedOption ? String(votedOption._id) : null,
    created_at: post.createdAt,
  };
}

async function respondWithPost(res, postId, viewerId) {
  const post = await FeedPost.findById(postId).lean();
  if (!post) throw notFound('Post not found.');
  const filter = await getModerationFilter(viewerId);
  const authors = await loadAuthors([post.authorId, ...post.comments.map((c) => c.authorId)]);
  res.json({ post: serializePost(post, viewerId, authors, filter) });
}

module.exports = function feedRoutes() {
  const router = express.Router();

  router.get('/', async (req, res) => {
    const filter = await getModerationFilter(req.user._id);
    const posts = await FeedPost.find({ authorId: { $nin: [...filter.blockedIds] } })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const visible = posts.filter((p) => !filter.hiddenIds.has(String(p._id)));
    const authorIds = visible.flatMap((p) => [p.authorId, ...p.comments.map((c) => c.authorId)]);
    const authors = await loadAuthors(authorIds);
    res.json({ posts: visible.map((p) => serializePost(p, req.user._id, authors, filter)) });
  });

  router.post('/', async (req, res) => {
    requireUgcRules(req.user);
    const content = v.text(req.body?.content, { field: 'Post', required: true, max: 2000 });
    const postType = v.oneOf(req.body?.postType, ['UPDATE', 'POLL', 'HOT_TAKE', 'WIN'], { field: 'Post type', fallback: 'UPDATE' });
    const topicTag = v.text(req.body?.topicTag, { field: 'Topic', max: 60 }) || 'Wellness Update';
    let pollOptions = [];
    if (postType === 'POLL' && Array.isArray(req.body?.pollOptions)) {
      pollOptions = req.body.pollOptions
        .slice(0, 6)
        .map((label) => ({ label: v.text(label, { field: 'Poll option', required: true, max: 120 }), voterIds: [] }));
    }
    enforceCooldown(req.user._id, 'feed-post', 2000);
    const post = await FeedPost.create({ authorId: req.user._id, content, postType, topicTag, pollOptions });
    res.status(201);
    await respondWithPost(res, post._id, req.user._id);
  });

  // cheer / un-cheer. send { liked: true/false } or nothing to toggle
  router.post('/:id/like', async (req, res) => {
    const id = v.objectId(req.params.id, 'post');
    const post = await FeedPost.findById(id).select('likedBy').lean();
    if (!post) throw notFound('Post not found.');
    const already = post.likedBy.some((u) => String(u) === String(req.user._id));
    const wantLiked = req.body?.liked === undefined ? !already : v.bool(req.body.liked, { field: 'liked' });
    await FeedPost.updateOne(
      { _id: id },
      wantLiked ? { $addToSet: { likedBy: req.user._id } } : { $pull: { likedBy: req.user._id } },
    );
    await respondWithPost(res, id, req.user._id);
  });

  router.post('/:id/comments', async (req, res) => {
    requireUgcRules(req.user);
    const id = v.objectId(req.params.id, 'post');
    const text = v.text(req.body?.text, { field: 'Reply', required: true, max: 1000 });
    enforceCooldown(req.user._id, 'feed-comment', 1500);
    const result = await FeedPost.updateOne({ _id: id }, { $push: { comments: { authorId: req.user._id, text } } });
    if (result.matchedCount === 0) throw notFound('Post not found.');
    res.status(201);
    await respondWithPost(res, id, req.user._id);
  });

  // one vote per person (voting again moves your vote)
  router.post('/:id/vote', async (req, res) => {
    const id = v.objectId(req.params.id, 'post');
    const optionId = v.objectId(req.body?.optionId, 'poll option');
    const post = await FeedPost.findById(id);
    if (!post) throw notFound('Post not found.');
    const option = post.pollOptions.id(optionId);
    if (!option) throw badRequest('That poll option does not exist.');
    post.pollOptions.forEach((o) => o.voterIds.pull(req.user._id));
    option.voterIds.addToSet(req.user._id);
    await post.save();
    await respondWithPost(res, id, req.user._id);
  });

  return router;
};
