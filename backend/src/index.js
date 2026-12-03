// Starts the server: npm start (or npm run dev to restart on changes)
// reads .env -> connects to MongoDB -> listens on PORT (default 4000)
const os = require('os');
const { readConfig, assertConfigReady } = require('./config');
const { connectDatabase, disconnectDatabase } = require('./db');
const { createApp } = require('./app');

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

async function main() {
  const config = readConfig();
  try {
    assertConfigReady(config);
  } catch (err) {
    console.error(`\n${err.message}\n`);
    process.exit(1);
  }

  try {
    await connectDatabase(config.mongodbUri);
  } catch (err) {
    console.error('\nCould not connect to MongoDB. Check MONGODB_URI in backend/.env.');
    console.error('If you use MongoDB Atlas: Network Access must allow your IP, and the username/password must be correct.');
    console.error(`Details: ${err.message}\n`);
    process.exit(1);
  }
  console.log('Connected to MongoDB.');

  const app = createApp(config);
  const server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`PulseCorp API listening on port ${config.port}`);
    console.log(`  This computer:   http://localhost:${config.port}/api/health-check`);
    lanAddresses().forEach((ip) => console.log(`  Phone on Wi-Fi:  http://${ip}:${config.port}/api/health-check`));
  });

  const shutdown = async () => {
    server.close();
    await disconnectDatabase();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main();
