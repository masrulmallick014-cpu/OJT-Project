const { Schema, model } = require('mongoose');

// company group chat messages (room like "room-my-office")
const chatMessageSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true },
    roomId: { type: String, required: true, trim: true, maxlength: 60 },
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    text: { type: String, required: true, trim: true, maxlength: 2000 },
  },
  { timestamps: true },
);

chatMessageSchema.index({ companyId: 1, roomId: 1, createdAt: -1 });

module.exports = model('ChatMessage', chatMessageSchema);
