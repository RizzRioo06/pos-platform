const databaseUrl = process.env.DATABASE_URL ?? "";
const redisUrl = process.env.REDIS_URL ?? "";
const nodeEnv = process.env.NODE_ENV ?? "";

const fail = (message: string): never => {
  console.error(message);
  process.exit(1);
};

if (nodeEnv !== "test") {
  fail("Refusing to run integration tests unless NODE_ENV=test.");
}

if (!databaseUrl) {
  fail("DATABASE_URL is required for integration tests.");
}

if (!/test/i.test(databaseUrl)) {
  fail("Refusing to run integration tests because DATABASE_URL does not look like a test database.");
}

if (redisUrl && !/(6380|test)/i.test(redisUrl)) {
  fail("Refusing to run integration tests because REDIS_URL does not look like a test Redis instance.");
}

console.log("Test environment safety check passed.");
