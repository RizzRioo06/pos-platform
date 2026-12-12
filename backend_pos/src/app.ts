import express from "express";
import path from "path";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import routes from "./routes";
import { env } from "./config/env";
import { errorHandler } from "./middleware/error.middleware";
import { successResponse } from "./utils/response";

const app = express();
const trustProxy =
  env.TRUST_PROXY === "true"
    ? true
    : env.TRUST_PROXY === "false"
      ? false
      : Number.isFinite(Number(env.TRUST_PROXY))
        ? Number(env.TRUST_PROXY)
        : env.TRUST_PROXY;
app.set("trust proxy", trustProxy);

const corsOrigins =
  env.CORS_ORIGIN === "*"
    ? "*"
    : env.CORS_ORIGIN
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean);

app.use(
  helmet({
    // Uploaded images are intentionally served to the separate admin/customer domains.
    crossOriginResourcePolicy: false,
  }),
);
app.use(
  cors({
    origin: corsOrigins,
    credentials: env.CORS_ORIGIN !== "*",
  }),
);
app.use(express.json({ limit: "2mb" }));

const shouldSkipAccessLog = (req: express.Request, res: express.Response) => {
  if (req.path === "/health") return true;
  if (req.path.startsWith("/uploads/") && res.statusCode < 400) return true;

  if (env.NODE_ENV !== "production") {
    return false;
  }

  return res.statusCode < 400;
};

app.use(
  morgan(env.NODE_ENV === "production" ? "combined" : "dev", {
    skip: shouldSkipAccessLog,
  }),
);

app.use(
  "/uploads",
  express.static(path.join(process.cwd(), "public/uploads"), {
    setHeaders: (res) => {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
    },
  }),
);

app.get("/health", (_req, res) => {
  successResponse(res, "OK", { status: "healthy" });
});

app.use("/api/v1", routes);

app.use(errorHandler);

export default app;
