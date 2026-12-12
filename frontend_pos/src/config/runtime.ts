import { readFrontendDeployment } from "./deployment";

export const deployment = readFrontendDeployment(import.meta.env);
