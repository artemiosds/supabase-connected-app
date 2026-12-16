import { pathToFileURL } from "node:url";

const DEFAULT_URL = "https://primusgestao.pages.dev";

function validateBase(value) {
  const url = new URL(value);
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== "/"
  ) {
    throw new Error("Provide an HTTPS origin without credentials, path or query.");
  }
  return url.origin;
}

export async function runReleaseSmoke(baseUrl = DEFAULT_URL, request = fetch) {
  const base = validateBase(baseUrl);
  const checks = [];
  const check = async (name, operation) => {
    try {
      const result = await operation();
      checks.push({ name, ...result });
    } catch {
      checks.push({ name, passed: false, status: null });
    }
  };
  const options = () => ({ redirect: "manual", signal: AbortSignal.timeout(15000) });

  for (const [name, path] of [
    ["public_home", "/"],
    ["public_login", "/entrar"],
  ]) {
    await check(name, async () => {
      const response = await request(base + path, options());
      const html = response.headers.get("content-type")?.includes("text/html");
      return { passed: response.status === 200 && html === true, status: response.status };
    });
  }

  await check("storage_denies_unauthenticated", async () => {
    const response = await request(base + "/api/public/r2-storage", {
      ...options(),
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "get_download_url" }),
    });
    const payload = await response.json();
    return {
      passed:
        response.status === 401 &&
        typeof payload?.error === "string" &&
        !payload?.downloadUrl &&
        !payload?.uploadUrl,
      status: response.status,
    };
  });

  return {
    origin: base,
    checked_at: new Date().toISOString(),
    scope: "public_read_only_smoke",
    passed: checks.every((item) => item.passed),
    checks,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runReleaseSmoke(process.env.PRIMUS_SMOKE_URL ?? DEFAULT_URL)
    .then((report) => {
      console.log(JSON.stringify(report, null, 2));
      if (!report.passed) process.exitCode = 1;
    })
    .catch(() => {
      console.error("Release smoke could not run.");
      process.exitCode = 1;
    });
}
