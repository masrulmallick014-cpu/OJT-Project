const mongoose = require('mongoose');
require('./models');

// only allow fields that exist in the schema in queries
mongoose.set('strictQuery', true);
// every value from the app goes through utils/validate.js first and becomes a plain
// string/number, so nobody can send something like {"$ne": null} into a query

async function connectDatabase(uri) {
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  });
  // create unique indexes (one account per email, one row per user per day...)
  await Promise.all(Object.values(mongoose.models).map((model) => model.createIndexes()));
  return mongoose.connection;
}

async function disconnectDatabase() {
  await mongoose.disconnect();
}

module.exports = { connectDatabase, disconnectDatabase };
