import jwt from "jsonwebtoken";
import { env } from "../config/env";

export type JwtPayload = {
  sub: string;
  role: string;
};

export const signToken = (payload: JwtPayload, expiresIn = env.JWT_EXPIRES_IN): string => {
  // Cast to any to satisfy overloaded typings from jsonwebtoken
  return jwt.sign(payload as any, env.JWT_SECRET as any, { expiresIn } as any);
};

export const verifyToken = (token: string): JwtPayload => {
  return jwt.verify(token as any, env.JWT_SECRET as any) as JwtPayload;
};
