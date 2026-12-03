const { Schema, model } = require('mongoose');

const companySchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    corporateDomain: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 120 },
    industry: { type: String, default: 'Technology & Enterprise', trim: true, maxlength: 80 },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true },
);

module.exports = model('Company', companySchema);
