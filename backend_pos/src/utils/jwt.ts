import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { getDemoGeneration } from "../demo/generation";

export type JwtPayload = {
  sub: string;
  role: string;
  demoGeneration?: string;
};

export const signToken = (payload: JwtPayload, expiresIn = env.JWT_EXPIRES_IN): string => {
  // Cast to any to satisfy overloaded typings from jsonwebtoken
  const claims = env.DEMO_MODE ? { ...payload, demoGeneration: getDemoGeneration() } : payload;
  return jwt.sign(claims as any, env.JWT_SECRET as any, { expiresIn } as any);
};

export const verifyToken = (token: string): JwtPayload => {
  const claims = jwt.verify(token as any, env.JWT_SECRET as any) as JwtPayload;
  if (env.DEMO_MODE && claims.demoGeneration !== getDemoGeneration())
    throw new Error("Demo workspace was reset. Sign in again.");
  return claims;
};
