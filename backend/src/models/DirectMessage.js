const { Schema, model } = require('mongoose');

// direct messages, only between accepted friends (checked in routes/connections.js)
const directMessageSchema = new Schema(
  {
    connectionId: { type: Schema.Types.ObjectId, ref: 'Connection', required: true },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    receiverId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    content: { type: String, required: true, trim: true, maxlength: 2000 },
    reaction: { type: String, default: null, maxlength: 8 },
  },
  { timestamps: true },
);

directMessageSchema.index({ connectionId: 1, createdAt: 1 });

module.exports = model('DirectMessage', directMessageSchema);
