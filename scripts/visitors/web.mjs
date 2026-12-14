import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { HOME, MANAGER_ORIGIN } from "./config.mjs";
// manager imports this module; these functions run after its module initialization.
import { active, VisitorError } from "./manager.mjs";

const MAX_BODY = 12 * 1024 * 1024;
const headers = (res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("X-Robots-Tag", "noindex, nofollow");
};
const json = (res, code, data) => {
  headers(res);
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
};
const html = (res, content, code = 200) => {
  headers(res);
  res.writeHead(code, { "Content-Type": "text/html; charset=utf-8" });
  res.end(content);
};
const shell = (body) =>
  `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>POS Platform Demo</title><style>body{font:16px system-ui;max-width:640px;margin:10vh auto;padding:24px;background:#f8fafc;color:#172554}button,a{font:inherit}button{padding:12px;cursor:pointer}p{line-height:1.6}</style>${body}</html>`;
export const expiredPage = shell(
  `<h1>Workspace unavailable</h1><p>This temporary workspace has expired or needs a private visitor session.</p><a href="${MANAGER_ORIGIN}">Create a new demo workspace</a>`,
);
const landing =
  shell(`<h1>Open your private demo</h1><p id="status">Checking your private entry link…</p><a href="${MANAGER_ORIGIN}">Create a new workspace</a><script>
const secret=new URLSearchParams(location.hash.slice(1)).get('access');history.replaceState(null,'','/');
if(secret)fetch('/__workspace/claim',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret})}).then(async r=>{if(!r.ok)throw Error();location.replace('/')}).catch(()=>document.querySelector('#status').textContent='This entry link has expired or was already used.');
else document.querySelector('#status').textContent='Use your private entry link in this browser, or create a new workspace.';
</script>`);
function originAllowed(req, origin) {
  return (
    req.headers.host === new URL(origin).host &&
    (!req.headers.origin || req.headers.origin === origin) &&
    req.headers["sec-fetch-site"] !== "cross-site"
  );
}
function mutation(req, origin) {
  if (
    req.headers.origin !== origin ||
    !String(req.headers["content-type"]).startsWith("application/json")
  )
    throw new VisitorError(403, "Same-origin JSON request required.");
}
async function body(req) {
  let bytes = 0;
  const chunks = [];
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 4096) throw new VisitorError(413, "Request too large.");
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString());
  } catch {
    throw new VisitorError(400, "Invalid JSON request.");
  }
}
function ownerCookie(req, record) {
  const cookies = String(req.headers.cookie || "")
    .split(";")
    .map((part) => part.trim());
  const name = `pos_visitor_${record.id}=`;
  return cookies.find((part) => part.startsWith(name))?.slice(name.length) || "";
}
function setOwner(res, record, secret) {
  const seconds = Math.max(0, Math.floor((record.hardExpiresAt - Date.now()) / 1000));
  res.setHeader(
    "Set-Cookie",
    `pos_visitor_${record.id}=${secret}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${seconds}`,
  );
}
export async function listen(server, port) {
  await new Promise((done, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", done);
  });
  return server;
}
function managed(server, connections) {
  return {
    disconnect() {
      for (const socket of connections) socket.destroy();
    },
    async close() {
      for (const socket of connections) socket.destroy();
      if (server.listening)
        await new Promise((done) => {
          server.close(done);
          server.closeAllConnections();
        });
    },
  };
}
export async function launcher(manager) {
  const attempts = new Map();
  const sockets = new Set();
  const server = http.createServer(async (req, res) => {
    try {
      if (!originAllowed(req, MANAGER_ORIGIN))
        throw new VisitorError(403, "Invalid visitor origin.");
      if (req.method === "GET" && req.url === "/") {
        html(
          res,
          shell(`<h1>Try POS Platform</h1><p>Create a private temporary workspace with fictional shop data. Payments are simulated. Use fictional details only.</p><p>Your workspace expires after ${manager.config.idleMs / 60000} minutes without interaction, or ${manager.config.hardMs / 3600000} hours in total. Reset restores its sample data. No real payment is taken.</p><button id="create">Create my demo workspace</button><p id="status" role="status"></p><script>
document.querySelector('#create').onclick=async()=>{const b=document.querySelector('#create'),s=document.querySelector('#status');b.disabled=true;s.textContent='Preparing your private workspace…';try{const r=await fetch('/workspaces',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const data=await r.json();if(!r.ok)throw Error(data.message);location.assign(data.url)}catch(e){s.textContent=e.message;b.disabled=false}};
</script>`),
        );
        return;
      }
      if (req.method === "POST" && req.url === "/workspaces") {
        mutation(req, MANAGER_ORIGIN);
        await body(req);
        const key = req.socket.remoteAddress,
          now = Date.now();
        const recent = (attempts.get(key) || []).filter((time) => now - time < 60000);
        if (recent.length >= 4)
          throw new VisitorError(429, "Please wait a minute before creating another workspace.");
        attempts.set(key, [...recent, now]);
        if (manager.admitting)
          throw new VisitorError(429, "A workspace is being prepared. Try again shortly.");
        manager.admitting = true;
        try {
          json(res, 201, await manager.create());
        } finally {
          manager.admitting = false;
        }
        return;
      }
      json(res, 404, { message: "Not found." });
    } catch (error) {
      if (!res.headersSent)
        json(res, error.status || 503, {
          message: error instanceof VisitorError ? error.message : "Visitor service unavailable.",
        });
    }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  await listen(server, 5180);
  return managed(server, sockets);
}
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".txt": "text/plain",
  ".xml": "application/xml",
};
export async function workspaceGateway(manager, record) {
  const origin = `http://127.0.0.1:${5200 + record.slot}`;
  const connections = new Set();
  const authorize = (req) =>
    originAllowed(req, origin) &&
    record.claimed &&
    manager.authorized(record, ownerCookie(req, record));
  const proxyHeaders = (req) => ({
    ...req.headers,
    host: `127.0.0.1:${4200 + record.slot}`,
    cookie: "",
    "x-forwarded-for": "",
    "x-forwarded-host": "",
    "x-forwarded-proto": "",
    "x-pos-workspace-gateway": record.gatewaySecret,
  });
  const server = http.createServer(async (req, res) => {
    headers(res);
    try {
      if (!originAllowed(req, origin)) throw new VisitorError(403, "Invalid workspace origin.");
      if (!active(record)) {
        html(res, expiredPage, 410);
        return;
      }
      if (req.method === "POST" && req.url === "/__workspace/claim") {
        mutation(req, origin);
        const data = await body(req);
        await manager.claim(record, data.secret);
        setOwner(res, record, data.secret);
        json(res, 200, { ok: true });
        return;
      }
      if (!authorize(req)) {
        if (req.method === "GET" && req.url === "/") html(res, landing);
        else json(res, 403, { message: "Private workspace session required." });
        return;
      }
      if (req.url?.startsWith("/__workspace/")) {
        mutation(req, origin);
        if (req.method !== "POST") throw new VisitorError(405, "Use POST.");
        const data = await body(req),
          secret = ownerCookie(req, record);
        if (req.url === "/__workspace/activity") {
          await manager.activity(record, secret);
          json(res, 200, { ok: true });
          return;
        }
        if (req.url === "/__workspace/end") {
          if (data.confirm !== "end") throw new VisitorError(400, "Confirm ending this workspace.");
          // Reply before cleanup closes this private origin. Lifecycle authorization is checked again in the queue.
          json(res, 202, { ok: true });
          void manager.end(record, secret).catch(() => {});
          return;
        }
        if (req.url === "/__workspace/reset") {
          if (data.confirm !== "reset") throw new VisitorError(400, "Confirm workspace reset.");
          // Keep this reset response alive while all other HTTP/WebSocket connections are revoked.
          connections.delete(req.socket);
          try {
            const next = await manager.reset(record, secret);
            setOwner(res, record, next);
            json(res, 200, { ok: true });
          } finally {
            if (!req.socket.destroyed) connections.add(req.socket);
          }
          return;
        }
        throw new VisitorError(404, "Not found.");
      }
      if (/^\/(api\/|uploads\/|socket\.io\/)/.test(req.url || "")) {
        if (Number(req.headers["content-length"] || 0) > MAX_BODY)
          throw new VisitorError(413, "Request too large.");
        const upstream = http.request(
          {
            hostname: "127.0.0.1",
            port: 4200 + record.slot,
            method: req.method,
            path: req.url,
            headers: proxyHeaders(req),
            timeout: 30000,
          },
          (incoming) => {
            const responseHeaders = { ...incoming.headers, "cache-control": "no-store" };
            delete responseHeaders["set-cookie"];
            delete responseHeaders["access-control-allow-origin"];
            delete responseHeaders["access-control-allow-credentials"];
            res.writeHead(incoming.statusCode, responseHeaders);
            incoming.pipe(res);
          },
        );
        upstream.on("error", () => {
          if (!res.headersSent) json(res, 502, { message: "Workspace API unavailable." });
          else res.destroy();
        });
        upstream.on("timeout", () => upstream.destroy());
        req.once("aborted", () => upstream.destroy());
        res.once("close", () => upstream.destroy());
        let bytes = 0;
        req.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > MAX_BODY) {
            upstream.destroy();
            res.destroy();
          }
        });
        req.pipe(upstream);
        return;
      }
      if (!["GET", "HEAD"].includes(req.method)) throw new VisitorError(405, "Method unavailable.");
      const path = decodeURIComponent(new URL(req.url, origin).pathname);
      const web = join(HOME, "web"),
        file = resolve(web, `.${path}`);
      if (!file.startsWith(web + "/") || path.includes("\0")) {
        if (path !== "/") throw new VisitorError(404, "Not found.");
      }
      if (
        path.startsWith("/assets/") ||
        ["/product-placeholder.svg", "/showcase-placeholder.svg"].includes(path) ||
        path.startsWith("/fonts/") ||
        path.startsWith("/showcase/icons/")
      ) {
        const content = await readFile(file);
        res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" });
        res.end(req.method === "HEAD" ? undefined : content);
        return;
      }
      const values = {
        VITE_DEPLOYMENT_MODE: "local",
        VITE_DEMO_MODE: "true",
        VITE_DEMO_WORKSPACE_ID: record.id,
        VITE_DEPLOYMENT_ID: `visitor-${record.id}`,
        VITE_API_BASE_URL: origin,
        VITE_SOCKET_URL: origin,
        VITE_CUSTOMER_BASE_URL: origin,
        VITE_ADMIN_HOST: "",
        VITE_PUBLIC_INDEXING: "false",
        VITE_PUBLIC_SHOPS: "",
        VITE_PUBLIC_DEFAULT_SHOP: "",
      };
      const configuration = `<script id="pos-visitor-deployment" type="application/json">${JSON.stringify(values).replaceAll("<", "\\u003c")}</script>`;
      let content = await readFile(join(web, "index.html"), "utf8");
      content = content
        .replace("</head>", configuration + "</head>")
        .replaceAll("http://127.0.0.1:5175", origin);
      html(res, req.method === "HEAD" ? "" : content);
    } catch (error) {
      if (!res.headersSent)
        json(res, error.status || 503, {
          message: error instanceof VisitorError ? error.message : "Workspace unavailable.",
        });
    }
  });
  server.requestTimeout = 120000;
  server.headersTimeout = 10000;
  server.on("connection", (socket) => {
    connections.add(socket);
    socket.once("close", () => connections.delete(socket));
  });
  server.on("upgrade", (req, socket, head) => {
    if (!authorize(req) || !req.url?.startsWith("/socket.io/")) {
      socket.destroy();
      return;
    }
    const upstream = http.request({
      hostname: "127.0.0.1",
      port: 4200 + record.slot,
      path: req.url,
      headers: proxyHeaders(req),
      timeout: 10000,
    });
    upstream.on("upgrade", (response, peer, first) => {
      if (!authorize(req)) {
        peer.destroy();
        socket.destroy();
        return;
      }
      socket.write(
        `HTTP/1.1 101 Switching Protocols\r\n${Object.entries(response.headers)
          .map(([key, value]) => `${key}: ${value}\r\n`)
          .join("")}\r\n`,
      );
      if (head.length) peer.write(head);
      if (first.length) socket.write(first);
      peer.on("error", () => socket.destroy());
      socket.on("error", () => peer.destroy());
      socket.once("close", () => peer.destroy());
      peer.once("close", () => socket.destroy());
      peer.pipe(socket);
      socket.pipe(peer);
    });
    upstream.on("response", () => {
      upstream.destroy();
      socket.destroy();
    });
    upstream.on("error", () => socket.destroy());
    upstream.on("timeout", () => {
      upstream.destroy();
      socket.destroy();
    });
    upstream.end();
  });
  await listen(server, 5200 + record.slot);
  return managed(server, connections);
}
