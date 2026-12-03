const { Schema, model } = require('mongoose');

// friend request between two users.
// pairKey = both user ids sorted and joined, so there is only one record per pair
const connectionSchema = new Schema(
  {
    senderId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    receiverId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ['PENDING', 'ACCEPTED', 'DECLINED'], default: 'PENDING' },
    pairKey: { type: String, required: true, unique: true },
  },
  { timestamps: true },
);

connectionSchema.statics.pairKeyFor = (a, b) => [String(a), String(b)].sort().join(':');

module.exports = model('Connection', connectionSchema);
