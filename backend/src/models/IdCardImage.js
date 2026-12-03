const { Schema, model } = require('mongoose');

// ID card photo, kept separate so the user document stays small
const idCardImageSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    mimeType: { type: String, required: true },
    data: { type: Buffer, required: true },
  },
  { timestamps: true },
);

module.exports = model('IdCardImage', idCardImageSchema);
