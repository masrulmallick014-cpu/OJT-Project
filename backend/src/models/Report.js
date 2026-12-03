const { Schema, model } = require('mongoose');

// reported post/comment/message. hidden from the person who reported it
const reportSchema = new Schema(
  {
    reporterId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    targetType: {
      type: String,
      enum: ['POST', 'FORUM_POST', 'REPLY', 'CHAT_MESSAGE', 'DIRECT_MESSAGE', 'USER'],
      required: true,
    },
    targetId: { type: String, required: true, maxlength: 64 },
    reportedAuthorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    reason: { type: String, required: true, trim: true, minlength: 3, maxlength: 200 },
    details: { type: String, default: '', trim: true, maxlength: 1000 },
    status: { type: String, enum: ['PENDING_REVIEW', 'RESOLVED_REMOVED', 'DISMISSED'], default: 'PENDING_REVIEW' },
  },
  { timestamps: true },
);

module.exports = model('Report', reportSchema);
