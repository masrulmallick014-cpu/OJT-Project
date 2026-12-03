const { Schema, model } = require('mongoose');

// community feed posts (all companies)
const commentSchema = new Schema(
  {
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
  },
  { timestamps: true },
);

const pollOptionSchema = new Schema({
  label: { type: String, required: true, trim: true, maxlength: 120 },
  voterIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
});

const feedPostSchema = new Schema(
  {
    authorId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    content: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
    postType: { type: String, enum: ['UPDATE', 'POLL', 'HOT_TAKE', 'WIN'], default: 'UPDATE' },
    topicTag: { type: String, default: 'Wellness Update', trim: true, maxlength: 60 },
    likedBy: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    comments: [commentSchema],
    pollOptions: [pollOptionSchema],
  },
  { timestamps: true },
);

feedPostSchema.index({ createdAt: -1 });

module.exports = model('FeedPost', feedPostSchema);
