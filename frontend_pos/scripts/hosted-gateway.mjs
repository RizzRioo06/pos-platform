// Protected hosted-demo ingress. Uses a host-only session cookie so POS bearer tokens remain intact.
import http from "node:http";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat, readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const hash = (value) => createHash("sha256").update(value).digest();
const equal = (a, b) => timingSafeEqual(hash(a), hash(b));
const sign = (value, secret) => createHmac("sha256", secret).update(value).digest("base64url");
const COOKIE = "__Host-pos_demo_access";
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
  ".xml": "application/xml",
};
const accessPage = (publicEntry) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>POS Demo Access</title><style>body{font:16px system-ui;background:#f6f5f1;color:#282b25;max-width:28rem;margin:12vh auto;padding:24px}form{display:grid;gap:16px}input,button{font:inherit;padding:12px}button{background:#364b35;color:white;border:0;border-radius:6px}</style><h1>POS Platform Demo</h1><p>A shared demonstration with fictional data and simulated payments. Visitors can see each other's changes. Use fictional details only.</p>${publicEntry ? "<p>No access password needed. Public demo logins are shown on the next page.</p>" : ""}<form method="post" action="/_demo/access">${publicEntry ? '<input type="hidden" name="action" value="enter"><button>Enter demo</button>' : '<label for="password">Demo access password</label><input id="password" name="password" type="password" required autocomplete="current-password" maxlength="128"><button>Open demo</button>'}</form></html>`;

export function createGateway({
  origin,
  password,
  secret,
  upstream = "http://api:4000",
  webRoot = "/app/web",
  now = Date.now,
  healthCheck,
  transformIndex,
  publicEntry = false,
}) {
  const publicUrl = new URL(origin);
  if (
    publicUrl.protocol !== "https:" ||
    publicUrl.origin !== origin ||
    typeof publicEntry !== "boolean" ||
    (publicEntry && !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.onrender\.com$/.test(publicUrl.hostname)) ||
    password.length < 24 ||
    secret.length < 64
  )
    throw new Error("Invalid hosted gateway configuration.");
  const target = new URL(upstream);
  const limits = new Map();
  let lastSweep = 0;
  function limited(req, category, max) {
    const time = now();
    if (time - lastSweep > 60000) {
      for (const [key, item] of limits) if (time >= item.until) limits.delete(key);
      lastSweep = time;
    }
    const address = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    const key = `${address}:${category}`;
    let entry = limits.get(key);
    if (!entry || time >= entry.until) {
      if (limits.size >= 10000) return true;
      entry = { count: 0, until: time + 60000 };
      limits.set(key, entry);
    }
    return ++entry.count > max;
  }
  const isHost = (req) =>
    req.headers.host === publicUrl.host && req.headers["x-forwarded-proto"] === "https";
  function session(req) {
    const value =
      (req.headers.cookie || "")
        .split(";")
        .map((x) => x.trim())
        .find((x) => x.startsWith(`${COOKIE}=`))
        ?.slice(COOKIE.length + 1) || "";
    const [expiry, nonce, signature, extra] = value.split(".");
    const deadline = Number(expiry);
    return !extra &&
      /^\d{13}$/.test(expiry || "") &&
      /^[a-f0-9]{32}$/.test(nonce || "") &&
      deadline > now() &&
      deadline <= now() + 43200000 &&
      typeof signature === "string" &&
      equal(signature, sign(`${expiry}.${nonce}`, secret))
      ? deadline
      : 0;
  }
  const headers = {
    "x-robots-tag": "noindex, nofollow, noarchive",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "cache-control": "no-store",
    "x-frame-options": "SAMEORIGIN",
  };
  function reply(res, status, body, extra = {}) {
    res.writeHead(status, { ...headers, "Content-Type": "text/plain; charset=utf-8", ...extra });
    res.end(body);
  }
  function forwarded(req) {
    const values = {
      ...req.headers,
      host: publicUrl.host,
      "x-forwarded-for": String(req.headers["x-forwarded-for"] || req.socket.remoteAddress),
      "x-forwarded-proto": "https",
    };
    // Never forward the access cookie or user-supplied internal capability headers to the app.
    delete values.cookie;
    delete values["x-pos-workspace-gateway"];
    delete values["proxy-authorization"];
    delete values["proxy-connection"];
    return values;
  }
  const server = http.createServer(async (req, res) => {
    try {
      if (healthCheck && req.url === "/health" && ["GET", "HEAD"].includes(req.method)) {
        const healthy = await healthCheck().catch(() => false);
        return reply(
          res,
          healthy ? 200 : 503,
          req.method === "HEAD" ? "" : healthy ? "OK" : "Unavailable",
        );
      }
      if (req.url === "/_demo/health" && req.method === "GET") return reply(res, 200, "OK");
      if (!isHost(req)) return reply(res, 421, "Use the configured HTTPS demo hostname.");
      if (limited(req, "all", 600))
        return reply(res, 429, "Too many requests. Try again shortly.", { "Retry-After": "60" });
      const pathname = new URL(req.url, origin).pathname;
      if (pathname === "/_demo/access") {
        if (req.method === "GET")
          return reply(res, 200, accessPage(publicEntry), {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Security-Policy":
              "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
          });
        if (req.method !== "POST") return reply(res, 405, "Method not allowed");
        if (req.headers.origin !== origin) return reply(res, 403, "Invalid request origin.");
        if (limited(req, "login", 10))
          return reply(res, 429, "Too many access attempts.", { "Retry-After": "60" });
        if (!String(req.headers["content-type"]).startsWith("application/x-www-form-urlencoded"))
          return reply(res, 415, "Invalid form.");
        let body = "";
        for await (const chunk of req) {
          body += chunk;
          if (Buffer.byteLength(body) > 1024) return reply(res, 413, "Form too large.");
        }
        const form = new URLSearchParams(body);
        if (publicEntry && form.get("action") !== "enter")
          return reply(res, 400, "Use Enter demo on the demo access page.");
        if (!publicEntry && !equal(form.get("password") || "", password))
          return reply(
            res,
            401,
            "Incorrect demo access password. Return to the access page to retry.",
          );
        const value = `${now() + 43200000}.${randomBytes(16).toString("hex")}`;
        return reply(res, 303, "", {
          Location: publicEntry ? "/login" : "/",
          "Set-Cookie": `${COOKIE}=${value}.${sign(value, secret)}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=43200`,
        });
      }
      if (!session(req)) {
        if (
          pathname.startsWith("/api/") ||
          pathname.startsWith("/socket.io/") ||
          pathname.startsWith("/uploads/")
        )
          return reply(res, 401, "Demo access session required.");
        return reply(res, 303, "", { Location: "/_demo/access" });
      }
      if (pathname === "/_demo/logout" && req.method === "POST") {
        if (req.headers.origin !== origin) return reply(res, 403, "Invalid request origin.");
        return reply(res, 303, "", {
          Location: "/_demo/access",
          "Set-Cookie": `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0`,
        });
      }
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin !== origin)
        return reply(res, 403, "Invalid request origin.");
      // Hidden files, backups and source maps must never fall through to the SPA or uploads.
      const decoded = decodeURIComponent(pathname);
      if (
        decoded.split("/").some((part) => part.startsWith(".")) ||
        /\.(?:map|env|sql|bak|log)$/i.test(decoded)
      )
        return reply(res, 404, "Not found");
      if (
        pathname.startsWith("/api/") ||
        pathname.startsWith("/socket.io/") ||
        pathname.startsWith("/uploads/")
      ) {
        if (Number(req.headers["content-length"] || 0) > 6 * 1024 * 1024)
          return reply(res, 413, "Request too large.");
        if (req.headers["transfer-encoding"]) return reply(res, 411, "Content-Length required.");
        const proxy = http.request(
          target,
          { path: req.url, method: req.method, headers: forwarded(req), timeout: 30000 },
          (response) => {
            const responseHeaders = { ...response.headers, ...headers };
            delete responseHeaders["set-cookie"];
            res.writeHead(response.statusCode || 502, responseHeaders);
            response.pipe(res);
          },
        );
        proxy.on("timeout", () => proxy.destroy());
        proxy.on("error", () => {
          if (!res.headersSent) reply(res, 502, "Demo service unavailable.");
          else res.destroy();
        });
        req.on("aborted", () => proxy.destroy());
        res.on("close", () => proxy.destroy());
        req.pipe(proxy);
        return;
      }
      if (!["GET", "HEAD"].includes(req.method)) return reply(res, 405, "Method not allowed");
      let file = path.resolve(webRoot, `.${decoded}`);
      if (!file.startsWith(path.resolve(webRoot) + path.sep) && file !== path.resolve(webRoot))
        return reply(res, 404, "Not found");
      let info = await stat(file).catch(() => null);
      if (!info?.isFile()) {
        if (path.extname(file)) return reply(res, 404, "Not found");
        file = path.join(webRoot, "index.html");
        info = await stat(file);
      }
      const ext = path.extname(file);
      if (!TYPES[ext]) return reply(res, 404, "Not found");
      if (ext === ".html" && transformIndex) {
        const html = transformIndex(await readFile(file, "utf8"));
        res.writeHead(200, {
          ...headers,
          "Content-Type": TYPES[ext],
          "Content-Length": Buffer.byteLength(html),
        });
        return res.end(req.method === "HEAD" ? "" : html);
      }
      res.writeHead(200, { ...headers, "Content-Type": TYPES[ext], "Content-Length": info.size });
      if (req.method === "HEAD") return res.end();
      createReadStream(file)
        .on("error", () => res.destroy())
        .pipe(res);
    } catch {
      if (!res.headersSent) reply(res, 400, "Invalid demo request.");
      else res.destroy();
    }
  });
  const sockets = new Set();
  server.on("upgrade", (req, socket, head) => {
    if (
      sockets.size >= 64 ||
      !isHost(req) ||
      req.headers.origin !== origin ||
      !req.url.startsWith("/socket.io/") ||
      !session(req) ||
      limited(req, "socket", 30)
    ) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    sockets.add(socket);
    socket.on("close", () => sockets.delete(socket));
    const proxy = http.request(target, { path: req.url, headers: forwarded(req), timeout: 10000 });
    proxy.on("upgrade", (response, peer, peerHead) => {
      proxy.setTimeout(0);
      peer.setTimeout(0);
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\n${Object.entries(response.headers)
          .map(([k, v]) => `${k}: ${v}`)
          .join("\r\n")}\r\n\r\n`,
      );
      if (peerHead.length) socket.write(peerHead);
      if (head.length) peer.write(head);
      peer.pipe(socket);
      socket.pipe(peer);
      const timer = setTimeout(
        () => {
          peer.destroy();
          socket.destroy();
        },
        Math.max(1, session(req) - now()),
      );
      timer.unref();
      socket.on("close", () => {
        clearTimeout(timer);
        peer.destroy();
      });
      peer.on("error", () => socket.destroy());
      socket.on("error", () => peer.destroy());
    });
    proxy.on("response", (response) => {
      response.resume();
      socket.end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n");
    });
    proxy.on("timeout", () => proxy.destroy());
    proxy.on("error", () => socket.destroy());
    socket.on("error", () => proxy.destroy());
    proxy.end();
  });
  server.on("close", () => {
    for (const socket of sockets) socket.destroy();
  });
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  server.maxHeadersCount = 60;
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const server = createGateway({
      origin: process.env.DEMO_ORIGIN || "",
      password: process.env.DEMO_ACCESS_PASSWORD || "",
      secret: process.env.DEMO_COOKIE_SECRET || "",
    });
    server.listen(8080, "0.0.0.0", () => console.log("Protected demo gateway listening on 8080."));
    for (const signal of ["SIGINT", "SIGTERM"])
      process.on(signal, () => {
        server.close();
        server.closeAllConnections();
        setTimeout(() => process.exit(0), 1000).unref();
      });
  } catch {
    console.error("Gateway startup refused: check generated hosted demo configuration.");
    process.exitCode = 1;
  }
}
