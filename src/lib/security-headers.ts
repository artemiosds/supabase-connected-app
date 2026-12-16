const PREVIEW_HOST_SUFFIXES = [
  ".lovable.app",
  ".lovable.dev",
  ".lovableproject.com",
  ".gptengineer.app",
] as const;

function normalizeHostname(rawHost: string | null): string {
  if (!rawHost) return "";
  const first = rawHost.split(",")[0]?.trim().toLowerCase() ?? "";
  return first.replace(/:\d+$/, "");
}

export function extractRequestHostname(request: Request): string {
  const host = normalizeHostname(request.headers.get("host"));
  if (host) return host;
  try {
    return new URL(request.url).hostname.toLowerCase();
  } catch {
    return "";
  }
}

export function isLovablePreviewHost(hostname: string): boolean {
  if (!hostname) return false;
  return PREVIEW_HOST_SUFFIXES.some(
    (suffix) => hostname === suffix.slice(1) || hostname.endsWith(suffix),
  );
}

export function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwardedProto) {
    return forwardedProto.toLowerCase() === "https";
  }
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function buildContentSecurityPolicy(hostname: string, allowLocalSupabase = false): string {
  const frameAncestors = isLovablePreviewHost(hostname)
    ? "'self' https://lovable.dev https://*.lovable.dev https://*.lovable.app https://*.lovableproject.com https://*.gptengineer.app"
    : "'none'";

  const localServices =
    allowLocalSupabase && (hostname === "localhost" || hostname === "127.0.0.1")
      ? " http://127.0.0.1:54321 ws://127.0.0.1:54321 http://localhost:54321 ws://localhost:54321 http://127.0.0.1:9000"
      : "";

  const localImages = localServices
    ? " http://127.0.0.1:54321 http://localhost:54321 http://127.0.0.1:9000"
    : "";

  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    `img-src 'self' data: blob: https://*.supabase.co https://*.r2.cloudflarestorage.com${localImages}`,
    `connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.r2.cloudflarestorage.com https://brasilapi.com.br https://minhareceita.org https://viacep.com.br https://servicodados.ibge.gov.br${localServices}`,
    "frame-src 'self' blob:",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    `frame-ancestors ${frameAncestors}`,
  ].join("; ");
}

function shouldSuppressReferrer(request: Request): boolean {
  try {
    const { pathname } = new URL(request.url);
    return pathname.startsWith("/portal-fornecedor") || pathname.startsWith("/redefinir-senha");
  } catch {
    return false;
  }
}

export function buildSecurityHeaders(
  request: Request,
  development = false,
): Record<string, string> {
  const hostname = extractRequestHostname(request);
  const url = new URL(request.url);
  const localDevelopment =
    development &&
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  const headers: Record<string, string> = {
    "Content-Security-Policy": buildContentSecurityPolicy(hostname, localDevelopment),
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": shouldSuppressReferrer(request)
      ? "no-referrer"
      : "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  };

  if (!isLovablePreviewHost(hostname)) {
    headers["X-Frame-Options"] = "DENY";
  }

  if (isHttpsRequest(request)) {
    headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains";
  }

  return headers;
}

export function applySecurityHeaders(
  response: Response,
  request: Request,
  development = false,
): Response {
  const headers = new Headers(response.headers);
  const securityHeaders = buildSecurityHeaders(request, development);

  for (const [key, value] of Object.entries(securityHeaders)) {
    headers.set(key, value);
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
