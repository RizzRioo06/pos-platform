import "dotenv/config";
import { readDeployment } from "./deployment";

// Validation errors name variables, never potentially sensitive values.
export const env = readDeployment(process.env);
