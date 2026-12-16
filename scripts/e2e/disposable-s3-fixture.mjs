// Disposable S3 protocol fixture for browser CI only. It does not simulate
// Cloudflare availability, and must never be used by the deployed application.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const endpoint = "http://127.0.0.1:9000";
const access = "primus-e2e-local";
const secret = "primus-e2e-local-disposable-secret";
const bucket = "primus-docs-e2e";
const origin = "http://127.0.0.1:4173";

if (
  process.env.CI !== "true" ||
  process.env.SUPABASE_URL !== "http://127.0.0.1:54321" ||
  process.env.R2_E2E_ENDPOINT !== endpoint ||
  process.env.R2_ACCESS_KEY_ID !== access ||
  process.env.R2_SECRET_ACCESS_KEY !== secret ||
  process.env.R2_BUCKET_NAME !== bucket
) {
  throw new Error("Refusing to run disposable S3 outside isolated CI.");
}

const hash = (value) => createHash("sha256").update(value).digest("hex");
const hmac = (key, value) => createHmac("sha256", key).update(value).digest();
const encode = (value) =>
  encodeURIComponent(value).replace(
    /[!'()*]/g,
    (character) => "%" + character.charCodeAt(0).toString(16).toUpperCase(),
  );
const normalizedHeader = (value) =>
  String(value ?? "")
    .trim()
    .replace(/\s+/g, " ");
const objects = new Map();

function verify(req, url, body) {
  const q = url.searchParams;
  const presigned = q.has("X-Amz-Signature");
  let credential, signedHeaders, signature, date, payloadHash;
  if (presigned) {
    if (q.get("X-Amz-Algorithm") !== "AWS4-HMAC-SHA256" || req.headers.authorization) {
      return false;
    }
    credential = q.get("X-Amz-Credential");
    signedHeaders = q.get("X-Amz-SignedHeaders");
    signature = q.get("X-Amz-Signature");
    date = q.get("X-Amz-Date");
    payloadHash = q.get("X-Amz-Content-Sha256") ?? "UNSIGNED-PAYLOAD";
  } else {
    const match =
      /^AWS4-HMAC-SHA256 Credential=([^,]+),\s*SignedHeaders=([^,]+),\s*Signature=([a-f0-9]{64})$/.exec(
        req.headers.authorization ?? "",
      );
    if (!match) return false;
    [, credential, signedHeaders, signature] = match;
    date = req.headers["x-amz-date"];
    payloadHash = req.headers["x-amz-content-sha256"];
  }
  if (
    !/^\d{8}T\d{6}Z$/.test(date ?? "") ||
    !/^[a-f0-9]{64}$/.test(signature ?? "") ||
    !signedHeaders
  ) {
    return false;
  }
  const scope = date.slice(0, 8) + "/us-east-1/s3/aws4_request";
  if (credential !== access + "/" + scope) return false;
  const timestamp = Date.parse(
    `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${date.slice(9, 11)}:${date.slice(11, 13)}:${date.slice(13, 15)}Z`,
  );
  const age = (Date.now() - timestamp) / 1000;
  const expiry = presigned ? Number(q.get("X-Amz-Expires")) : 900;
  if (!Number.isFinite(age) || !Number.isInteger(expiry) || expiry < 1 || expiry > 900) {
    return false;
  }
  if (age < -60 || age > expiry) return false;
  if (payloadHash !== "UNSIGNED-PAYLOAD" && payloadHash !== hash(body)) return false;

  const headers = signedHeaders.split(";");
  if (!headers.includes("host") || headers.some((name) => req.headers[name] === undefined)) {
    return false;
  }
  const canonicalHeaders = headers
    .map((name) => name + ":" + normalizedHeader(req.headers[name]) + "\n")
    .join("");
  const query = [...q.entries()]
    .filter(([key]) => key !== "X-Amz-Signature")
    .map(([key, value]) => encode(key) + "=" + encode(value))
    .sort()
    .join("&");
  const path = url.pathname
    .split("/")
    .map((part) => encode(decodeURIComponent(part)))
    .join("/");
  const canonical = [req.method, path, query, canonicalHeaders, signedHeaders, payloadHash].join(
    "\n",
  );
  const dateKey = hmac("AWS4" + secret, date.slice(0, 8));
  const regionKey = hmac(dateKey, "us-east-1");
  const serviceKey = hmac(regionKey, "s3");
  const key = hmac(serviceKey, "aws4_request");
  const expected = hmac(key, ["AWS4-HMAC-SHA256", date, scope, hash(canonical)].join("\n"));
  return timingSafeEqual(expected, Buffer.from(signature, "hex"));
}

const server = createServer(async (req, res) => {
  res.setHeader("Access-Control-Allow-Origin", origin);
  res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, PUT, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Expose-Headers", "ETag, Content-Length");
  res.setHeader("Cache-Control", "no-store");
  try {
    const url = new URL(req.url, endpoint);
    if (url.pathname === "/health" && req.method === "GET") {
      res.writeHead(200).end("ok");
      return;
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204).end();
      return;
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 20 * 1024 * 1024) {
        res.writeHead(413).end();
        return;
      }
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (!verify(req, url, body)) {
      res.writeHead(403, { "Content-Type": "application/xml" });
      res.end("<Error><Code>AccessDenied</Code></Error>");
      return;
    }
    const prefix = "/" + bucket + "/";
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    if (!url.pathname.startsWith(prefix) || !key || key.split("/").some((p) => !p || p === "..")) {
      res.writeHead(404).end();
      return;
    }
    if (req.method === "PUT") {
      const etag = '"' + hash(body) + '"';
      objects.set(key, {
        body,
        etag,
        type: req.headers["content-type"] ?? "application/octet-stream",
      });
      res.writeHead(200, { ETag: etag }).end();
      return;
    }
    if (req.method === "DELETE") {
      objects.delete(key);
      res.writeHead(204).end();
      return;
    }
    const object = objects.get(key);
    if (!object || !["HEAD", "GET"].includes(req.method)) {
      res.writeHead(404, { "Content-Type": "application/xml" });
      res.end("<Error><Code>NoSuchKey</Code></Error>");
      return;
    }
    res.writeHead(200, {
      ETag: object.etag,
      "Content-Type": object.type,
      "Content-Length": object.body.length,
      ...(url.searchParams.has("response-content-disposition")
        ? { "Content-Disposition": url.searchParams.get("response-content-disposition") }
        : {}),
    });
    res.end(req.method === "HEAD" ? undefined : object.body);
  } catch {
    res.writeHead(400).end();
  }
});
server.listen(9000, "127.0.0.1", () => console.log("Disposable S3 fixture ready."));
