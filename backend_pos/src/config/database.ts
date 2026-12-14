import "dotenv/config";
import { readDatabaseUrl } from "./deployment";

export const databaseUrl = readDatabaseUrl(
  process.env.DATABASE_URL,
  process.env.NODE_ENV ?? "development",
);
