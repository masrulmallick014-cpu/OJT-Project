// Make someone an HR admin (the app can't do this).
//
// run inside backend/:
//   npm run make-hr-admin -- someone@company.com           -> make HR admin (and verify their ID)
//   npm run make-hr-admin -- someone@company.com --remove  -> back to normal employee
const { readConfig, assertConfigReady } = require('../src/config');
const { connectDatabase, disconnectDatabase } = require('../src/db');
const { User } = require('../src/models');

async function main() {
  const [emailArg, flag] = process.argv.slice(2);
  if (!emailArg) {
    console.error('Usage: npm run make-hr-admin -- someone@company.com [--remove]');
    process.exit(1);
  }
  const config = readConfig();
  assertConfigReady(config);
  await connectDatabase(config.mongodbUri);

  const user = await User.findOne({ email: emailArg.trim().toLowerCase() });
  if (!user) {
    console.error(`No account found for ${emailArg}. They must sign up in the app first.`);
    await disconnectDatabase();
    process.exit(1);
  }
  if (!user.companyId) {
    console.error(`${user.email} has not joined a company yet. HR Admins must belong to a company.`);
    await disconnectDatabase();
    process.exit(1);
  }

  if (flag === '--remove') {
    user.role = 'EMPLOYEE';
  } else {
    user.role = 'HR_ADMIN';
    user.verificationStatus = 'VERIFIED';
    user.idCard.reviewedAt = new Date();
    user.idCard.reviewNote = 'Verified by an administrator when granting the HR Admin role.';
    user.companyOnboardingCompleted = true;
  }
  await user.save();
  console.log(`${user.email} is now ${user.role}.`);
  await disconnectDatabase();
}

main().catch(async (err) => {
  console.error(err.message);
  await disconnectDatabase().catch(() => {});
  process.exit(1);
});
