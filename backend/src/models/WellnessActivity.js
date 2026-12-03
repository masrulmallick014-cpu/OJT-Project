const { Schema, model } = require('mongoose');

// team activities that coworkers suggest and vote on
const wellnessActivitySchema = new Schema(
  {
    companyId: { type: Schema.Types.ObjectId, ref: 'Company', required: true, index: true },
    proposedById: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: 'Proposed team wellness session.', trim: true, maxlength: 1000 },
    suggestedTime: { type: String, default: 'Fri · 4:00 PM', trim: true, maxlength: 60 },
    location: { type: String, default: 'Company Courtyard', trim: true, maxlength: 120 },
    category: { type: String, default: 'Group Activity', trim: true, maxlength: 60 },
    voterIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
    joinedIds: [{ type: Schema.Types.ObjectId, ref: 'User' }],
  },
  { timestamps: true },
);

module.exports = model('WellnessActivity', wellnessActivitySchema);
