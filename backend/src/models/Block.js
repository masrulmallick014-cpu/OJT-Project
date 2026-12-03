const { Schema, model } = require('mongoose');

// blocked user: their posts, comments and messages are hidden from me
const blockSchema = new Schema(
  {
    blockerId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    blockedUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    blockedUserName: { type: String, default: 'User', maxlength: 120 },
  },
  { timestamps: true },
);

blockSchema.index({ blockerId: 1, blockedUserId: 1 }, { unique: true });

module.exports = model('Block', blockSchema);
