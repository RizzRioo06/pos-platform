import assert from "node:assert/strict";
import test from "node:test";
import { startTestServer } from "../helpers/httpTestServer";

test("health endpoint returns a lightweight success response", async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.baseUrl}/health`);
    const body = await response.json();

    assert.equal(response.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.status, "healthy");
  } finally {
    await server.close();
  }
});

test("protected print-job endpoint rejects unauthenticated requests before database work", async () => {
  const server = await startTestServer();
  try {
    const response = await fetch(`${server.baseUrl}/api/v1/print-jobs?printerId=kitchen`);
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.success, false);
  } finally {
    await server.close();
  }
});

test("private routes reject anonymous reads without caching or logging request values", async () => {
  const server = await startTestServer();
  const logs: string[] = [];
  const original = process.stdout.write;
  try {
    process.stdout.write = ((chunk: string | Uint8Array, ...args: unknown[]) => {
      logs.push(String(chunk));
      return Reflect.apply(original, process.stdout, [chunk, ...args]);
    }) as typeof process.stdout.write;
    const res = await fetch(
      server.baseUrl + "/api/v1/reports/insights?period=custom&start=private-marker",
      {
        headers: { referer: "https://shop.example.test/private-marker" },
      },
    );
    assert.equal(res.status, 401);
    assert.match(res.headers.get("cache-control") ?? "", /no-store/);
    await res.text();
    assert.ok(logs.some((s) => s.includes("401")));
    assert.ok(!logs.some((s) => s.includes("private-marker")));
  } finally {
    process.stdout.write = original;
    await server.close();
  }
});
