const { Schema, model } = require('mongoose');

// company step challenge with a fixed end time
const competitionSchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    title: { type: String, default: 'Team Walking Sprint', trim: true, maxlength: 120 },
    subtitle: {
      type: String,
      default: 'Opt-in team step challenge. Every step at your own pace counts.',
      maxlength: 200,
    },
    prizeBadge: { type: String, default: 'Team Pacesetter Badge', trim: true, maxlength: 80 },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    isEnded: { type: Boolean, default: false },
    winnerUserId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    winnerName: { type: String, default: null },
    winnerSteps: { type: Number, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

module.exports = model('Competition', competitionSchema);
