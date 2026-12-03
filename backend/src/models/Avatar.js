const { Schema, model } = require('mongoose');

// profile photo (320x320 JPEG, ~30 KB), kept separate so the user document stays small
const avatarSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    mimeType: { type: String, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: true },
);

module.exports = model('Avatar', avatarSchema);
