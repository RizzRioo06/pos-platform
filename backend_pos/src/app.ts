import { demoCatalogRouter } from "./routes/demoCatalog.routes";
import { stripeWebhook } from "./routes/stripe.routes";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import morgan from "morgan";
import routes from "./routes";
import { env } from "./config/env";
import { errorHandler } from "./middleware/error.middleware";
import { successResponse } from "./utils/response";
import { publicRuntimeInfo } from "./demo/runtime";
import { workspaceGatewayAllowed } from "./demo/workspaceLease";

const app = express();
app.use((req, res, next) => {
  if (!workspaceGatewayAllowed(req.headers["x-pos-workspace-gateway"])) {
    res.setHeader("Cache-Control", "no-store");
    res.status(410).json({ message: "Workspace session is unavailable or expired." });
    return;
  }
  next();
});
const trustProxy = env.TRUST_PROXY === "false" ? false : Number(env.TRUST_PROXY);
app.set("trust proxy", trustProxy);

const corsOrigins = env.CORS_ORIGIN.split(",");

app.use(
  helmet({
    // Uploaded images are intentionally served to the separate admin/customer domains.
    crossOriginResourcePolicy: false,
  }),
);
app.use(
  cors({
    origin: corsOrigins,
    credentials: true,
  }),
);
app.post(
  "/api/v1/stripe/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  stripeWebhook,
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
  // Never log the raw URL, query, referrer, cookies or customer identifiers.
  morgan<express.Request, express.Response>(
    (tokens, req, res) => {
      const route = typeof req.route?.path === "string" ? req.route.path : "[unmatched]";
      return [req.method, route, res.statusCode, tokens["response-time"]?.(req, res), "ms"].join(
        " ",
      );
    },
    {
      skip: shouldSkipAccessLog,
    },
  ),
);

if (env.DEMO_MODE) app.use(demoCatalogRouter);
app.use(
  "/uploads",
  express.static(env.UPLOAD_DIR, {
    setHeaders: (res) => {
      res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
      res.setHeader("Cache-Control", "public, max-age=604800, stale-while-revalidate=86400");
    },
  }),
);

app.get("/health", (_req, res) => {
  successResponse(res, "OK", { status: "healthy" });
});

app.get("/api/v1/runtime", (_req, res, next) => {
  try {
    res.setHeader("Cache-Control", "no-store");
    successResponse(res, "Runtime information", publicRuntimeInfo());
  } catch (error) {
    next(error);
  }
});

app.use("/api/v1", routes);

app.use(errorHandler);

export default app;
