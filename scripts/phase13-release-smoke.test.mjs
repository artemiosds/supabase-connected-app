import assert from "node:assert/strict";
import { test } from "node:test";
import { runReleaseSmoke } from "./phase13-release-smoke.mjs";

const html = () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } });

test("release smoke checks public pages and rejects unauthorized storage access", async () => {
  const requests = [];
  const result = await runReleaseSmoke("https://example.invalid", async (url, options) => {
    requests.push({ url, options });
    if (url.endsWith("/r2-storage")) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }
    return html();
  });
  assert.equal(result.passed, true);
  assert.equal(requests.length, 3);
  assert.equal(requests[2].options.method, "POST");
  assert.equal(requests[2].options.headers.Authorization, undefined);
  assert.equal(requests[2].options.redirect, "manual");
});

test("fails closed when a route fails or storage returns a signed URL", async () => {
  const result = await runReleaseSmoke("https://example.invalid", async (url) => {
    if (url.endsWith("/r2-storage")) {
      return Response.json(
        { error: "Unauthorized", downloadUrl: "https://example.invalid/object" },
        {
          status: 401,
        },
      );
    }
    return new Response("bad", { status: 503 });
  });
  assert.equal(result.passed, false);
  assert.equal(result.checks.filter((item) => item.passed).length, 0);
});

test("does not accept non-HTTPS or credential-bearing origins", async () => {
  await assert.rejects(runReleaseSmoke("http://example.invalid"));
  await assert.rejects(runReleaseSmoke("https://user:password@example.invalid"));
});
