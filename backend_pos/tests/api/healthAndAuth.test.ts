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
