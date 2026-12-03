const { Schema, model } = require('mongoose');

// "Support & Ideas" and "Work Tips" posts, only visible inside the same company
const replySchema = new Schema(
  {
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: { type: String, required: true, trim: true, maxlength: 2000 },
    upvotedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
);

const forumPostSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    kind: {
      type: String,
      enum: ['WORK_DIFFICULTY', 'IDEA', 'PROFESSIONAL_TIP', 'NEED_HELP_QA'],
      required: true,
    },
    category: { type: String, default: 'Work-Life Balance', trim: true, maxlength: 60 },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    body: { type: String, default: '', trim: true, maxlength: 4000 },
    // if true, nobody else gets the author's id or name
    isAnonymous: { type: Boolean, default: false },
    upvotedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    acceptedReplyId: { type: Schema.Types.ObjectId, default: null },
    replies: [replySchema],
  },
  { timestamps: true },
);

module.exports = model('ForumPost', forumPostSchema);
