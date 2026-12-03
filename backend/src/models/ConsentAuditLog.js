const { Schema, model } = require('mongoose');

// log of every time a user turned HR health sharing on or off
const consentAuditLogSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    action: { type: String, enum: ['GRANTED_HR_CONSENT', 'REVOKED_HR_CONSENT'], required: true },
    details: { type: String, default: '' },
  },
  { timestamps: true },
);

module.exports = model('ConsentAuditLog', consentAuditLogSchema);
