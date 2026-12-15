import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export const R2_PRESIGNED_EXPIRES_IN_SECONDS = 600;

export const ALLOWED_R2_MIME_TYPES = new Set<string>([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
  "application/xml",
  "text/xml",
]);

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CATEGORY_REGEX = /^[a-z0-9][a-z0-9_-]{0,47}$/;
const ACCOUNT_ID_REGEX = /^[a-z0-9_-]{6,64}$/i;
const CANONICAL_OBJECT_PATH_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z0-9][a-z0-9_-]{0,47}(?:\/[a-zA-Z0-9._-]+)+$/i;

export type R2EnvReader = (key: string) => string | undefined;

export type R2ServerConfig = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpoint: string;
  publicBaseUrl: string | null;
};

export type PresignCommandFn = (
  client: S3Client,
  command: PutObjectCommand | GetObjectCommand,
  options: { expiresIn: number },
) => Promise<string>;

export type TenantAccessVerifier = (
  bearerToken: string,
  tenantId: string,
) => Promise<{ ok: true; userId: string } | { ok: false; status: 401 | 403; error: string }>;

export type HeadObjectFn = (client: S3Client, bucket: string, key: string) => Promise<boolean>;

export type DeleteObjectFn = (client: S3Client, bucket: string, key: string) => Promise<void>;

export type R2HandlerDependencies = {
  readEnv?: R2EnvReader;
  createS3Client?: (config: R2ServerConfig) => S3Client;
  presignUrl?: PresignCommandFn;
  headObject?: HeadObjectFn;
  deleteObject?: DeleteObjectFn;
  verifyTenantAccess?: TenantAccessVerifier;
  generateId?: () => string;
};

function defaultReadEnv(key: string): string | undefined {
  if (typeof process !== "undefined" && process.env && key in process.env) {
    return process.env[key];
  }
  return undefined;
}

export function isUuid(value: string): boolean {
  return UUID_REGEX.test(value.trim());
}

export function sanitizeR2Category(category: string): string | null {
  const normalized = category.trim().toLowerCase();
  if (!CATEGORY_REGEX.test(normalized)) return null;
  return normalized;
}

export function sanitizeR2FileName(fileName: string): string {
  const rawBase = fileName.trim().split(/[\\/]/).pop() ?? "";
  const ascii = rawBase
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/\.{2,}/g, ".")
    .replace(/-{2,}/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "");

  if (!ascii) return "arquivo";
  if (ascii.length <= 120) return ascii;

  const dotIdx = ascii.lastIndexOf(".");
  if (dotIdx > 0 && ascii.length - dotIdx <= 12) {
    const ext = ascii.slice(dotIdx);
    const stem = ascii.slice(0, 120 - ext.length).replace(/[.-]+$/g, "");
    return `${stem || "arquivo"}${ext}`;
  }
  return ascii.slice(0, 120);
}

export function isValidR2MimeType(mimeType: string): boolean {
  const normalized = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return ALLOWED_R2_MIME_TYPES.has(normalized);
}

export function normalizeR2MimeType(mimeType: string): string {
  return mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
}

export function buildTenantStoragePath(params: {
  tenantId: string;
  category: string;
  fileName: string;
  randomId?: string;
}): string {
  const tenantId = params.tenantId.trim();
  if (!isUuid(tenantId)) {
    throw new Error("Identificador da Secretaria (tenantId) inválido.");
  }

  const safeCategory = sanitizeR2Category(params.category);
  if (!safeCategory) {
    throw new Error("Categoria de arquivo inválida.");
  }

  const safeFileName = sanitizeR2FileName(params.fileName);
  const id = (params.randomId ?? crypto.randomUUID()).trim();
  if (!id || id.includes("/") || id.includes("..")) {
    throw new Error("Identificador do objeto inválido.");
  }

  return `${tenantId}/${safeCategory}/${id}-${safeFileName}`;
}

export function isTenantScopedStoragePath(storagePath: string, tenantId: string): boolean {
  const normalizedTenantId = tenantId.trim();
  if (!isUuid(normalizedTenantId)) return false;
  if (typeof storagePath !== "string") return false;

  const trimmed = storagePath.trim();
  if (!trimmed || trimmed !== storagePath) return false;
  if (trimmed.includes("\0") || trimmed.includes("\\") || trimmed.includes("..")) return false;
  if (/^[a-zA-Z]+:/.test(trimmed)) return false;

  const expectedPrefix = `${normalizedTenantId}/`;
  if (!trimmed.startsWith(expectedPrefix)) return false;

  const relative = trimmed.slice(expectedPrefix.length);
  if (!relative || relative.startsWith("/") || relative.endsWith("/") || relative.includes("//")) {
    return false;
  }

  return true;
}

function normalizeOptionalPublicBaseUrl(rawUrl: string | undefined): string | null {
  const trimmed = rawUrl?.trim() ?? "";
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) return null;
    return parsed.origin + parsed.pathname.replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function getR2Config(readEnv: R2EnvReader = defaultReadEnv): R2ServerConfig {
  const accountId = readEnv("R2_ACCOUNT_ID")?.trim() ?? "";
  const accessKeyId = readEnv("R2_ACCESS_KEY_ID")?.trim() ?? "";
  const secretAccessKey = readEnv("R2_SECRET_ACCESS_KEY")?.trim() ?? "";
  const bucketName = readEnv("R2_BUCKET_NAME")?.trim() || "primus-docs";
  const publicBaseUrl = normalizeOptionalPublicBaseUrl(readEnv("R2_PUBLIC_URL"));

  const missing = [
    ...(!accountId ? ["R2_ACCOUNT_ID"] : []),
    ...(!accessKeyId ? ["R2_ACCESS_KEY_ID"] : []),
    ...(!secretAccessKey ? ["R2_SECRET_ACCESS_KEY"] : []),
  ];
  if (missing.length > 0) {
    throw new Error(`Configuração R2 incompleta no servidor: ${missing.join(", ")}.`);
  }

  if (!ACCOUNT_ID_REGEX.test(accountId)) {
    throw new Error("R2_ACCOUNT_ID inválido.");
  }

  // Disposable browser CI uses a real S3-compatible service on loopback.
  // Never permit this override in a production build or against a remote database.
  const localCi = readEnv("CI") === "true" && readEnv("NODE_ENV") !== "production";
  const localSupabase = readEnv("SUPABASE_URL") === "http://127.0.0.1:54321";
  const localEndpoint = readEnv("R2_E2E_ENDPOINT");
  if (
    localEndpoint &&
    (!localCi || !localSupabase || localEndpoint !== "http://127.0.0.1:54321/storage/v1/s3")
  ) {
    throw new Error("Endpoint de armazenamento de teste não autorizado.");
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucketName,
    endpoint: localEndpoint || `https://${accountId}.r2.cloudflarestorage.com`,
    publicBaseUrl,
  };
}

export function createR2S3Client(config: R2ServerConfig): S3Client {
  return new S3Client({
    region: config.endpoint === "http://127.0.0.1:54321/storage/v1/s3" ? "local" : "auto",
    endpoint: config.endpoint,
    forcePathStyle: config.endpoint === "http://127.0.0.1:54321/storage/v1/s3",
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });
}

function isTenantStandingValid(tenant: {
  status: string;
  commercial_status: string;
  trial_starts_at: string | null;
  trial_ends_at: string | null;
}): boolean {
  if (tenant.status !== "active") return false;
  if (tenant.commercial_status === "active") return true;
  if (tenant.commercial_status !== "trial") return false;

  const now = new Date();
  const startsAt = tenant.trial_starts_at ? new Date(tenant.trial_starts_at) : null;
  const endsAt = tenant.trial_ends_at ? new Date(tenant.trial_ends_at) : null;
  if (!startsAt || Number.isNaN(startsAt.getTime()) || now < startsAt) return false;
  if (!endsAt || Number.isNaN(endsAt.getTime()) || now >= endsAt) return false;
  return true;
}

function isNewSupabaseApiKey(value: string): boolean {
  return value.startsWith("sb_publishable_") || value.startsWith("sb_secret_");
}

function createScopedSupabaseClient(supabaseUrl: string, publishableKey: string, token: string) {
  return createClient<Database>(supabaseUrl, publishableKey, {
    global: {
      fetch: (input, init) => {
        const headers = new Headers(
          typeof Request !== "undefined" && input instanceof Request ? input.headers : undefined,
        );
        if (init?.headers) {
          new Headers(init.headers).forEach((value, key) => headers.set(key, value));
        }
        headers.set("apikey", publishableKey);
        if (!isNewSupabaseApiKey(token)) {
          headers.set("Authorization", `Bearer ${token}`);
        }
        return fetch(input, { ...init, headers });
      },
    },
    auth: {
      storage: undefined,
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function createSupabaseTenantVerifier(
  readEnv: R2EnvReader = defaultReadEnv,
): TenantAccessVerifier {
  return async (bearerToken, tenantId) => {
    const supabaseUrl =
      readEnv("SUPABASE_URL")?.trim() || import.meta.env["VITE_SUPABASE_URL"]?.trim() || "";
    const publishableKey =
      readEnv("SUPABASE_PUBLISHABLE_KEY")?.trim() ||
      import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"]?.trim() ||
      "";

    if (!supabaseUrl || !publishableKey) {
      return {
        ok: false,
        status: 401,
        error: "Configuração do provedor de autenticação ausente.",
      };
    }

    const supabase = createScopedSupabaseClient(supabaseUrl, publishableKey, bearerToken);
    const { data: userData, error: authError } = await supabase.auth.getUser(bearerToken);
    if (authError || !userData.user) {
      return { ok: false, status: 401, error: "Sessão inválida ou expirada." };
    }

    const user = userData.user;
    if (user.is_anonymous || !user.email_confirmed_at) {
      return { ok: false, status: 403, error: "Conta não autorizada para acessar anexos." };
    }

    const { data: tenant, error: tenantError } = await supabase
      .from("tenants")
      .select("id, status, commercial_status, trial_starts_at, trial_ends_at")
      .eq("id", tenantId)
      .maybeSingle();

    if (tenantError || !tenant || !isTenantStandingValid(tenant)) {
      return {
        ok: false,
        status: 403,
        error: "Acesso negado para a Secretaria selecionada ou assinatura inativa.",
      };
    }

    const [{ data: membership }, { data: adminRow }, { data: supportSession }] = await Promise.all([
      supabase
        .from("tenant_memberships")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle(),
      supabase
        .from("platform_admins")
        .select("user_id")
        .eq("user_id", user.id)
        .eq("is_active", true)
        .maybeSingle(),
      supabase
        .from("platform_support_sessions")
        .select("id")
        .eq("actor_id", user.id)
        .eq("tenant_id", tenantId)
        .is("ended_at", null)
        .gt("expires_at", new Date().toISOString())
        .maybeSingle(),
    ]);

    if (!membership && !adminRow && !supportSession) {
      return {
        ok: false,
        status: 403,
        error: "Usuário sem vínculo ativo nesta Secretaria.",
      };
    }

    return { ok: true, userId: user.id };
  };
}

function isR2NotFoundError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const record = error as { name?: unknown; $metadata?: { httpStatusCode?: unknown } };
  return (
    record.$metadata?.httpStatusCode === 404 ||
    record.name === "NotFound" ||
    record.name === "NoSuchKey"
  );
}

async function defaultHeadObject(client: S3Client, bucket: string, key: string): Promise<boolean> {
  try {
    await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
    return true;
  } catch (error) {
    if (isR2NotFoundError(error)) return false;
    throw error;
  }
}

async function defaultDeleteObject(client: S3Client, bucket: string, key: string): Promise<void> {
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

export async function generateR2UploadUrl(params: {
  tenantId: string;
  category: string;
  fileName: string;
  mimeType: string;
  objectPath?: string | undefined;
  config: R2ServerConfig;
  s3Client: S3Client;
  presignUrl?: PresignCommandFn;
  generateId?: () => string;
}): Promise<{ uploadUrl: string; storagePath: string; publicUrl: string | null }> {
  const normalizedMime = normalizeR2MimeType(params.mimeType);
  if (!isValidR2MimeType(normalizedMime)) {
    throw new Error("Tipo de arquivo (MIME) não permitido.");
  }

  let storagePath: string;
  if (params.objectPath !== undefined) {
    const requestedPath = params.objectPath.trim();
    if (
      !isTenantScopedStoragePath(requestedPath, params.tenantId) ||
      !CANONICAL_OBJECT_PATH_REGEX.test(requestedPath)
    ) {
      throw new Error("Caminho de destino fora do padrão permitido para a Secretaria.");
    }
    storagePath = requestedPath;
  } else {
    storagePath = buildTenantStoragePath({
      tenantId: params.tenantId,
      category: params.category,
      fileName: params.fileName,
      ...(params.generateId ? { randomId: params.generateId() } : {}),
    });
  }

  const command = new PutObjectCommand({
    Bucket: params.config.bucketName,
    Key: storagePath,
    ContentType: normalizedMime,
  });

  const sign = params.presignUrl ?? getSignedUrl;
  const uploadUrl = await sign(params.s3Client, command, {
    expiresIn: R2_PRESIGNED_EXPIRES_IN_SECONDS,
  });

  const publicUrl = params.config.publicBaseUrl
    ? `${params.config.publicBaseUrl}/${storagePath}`
    : null;

  return { uploadUrl, storagePath, publicUrl };
}

export async function generateR2DownloadUrl(params: {
  tenantId: string;
  storagePath: string;
  downloadFileName?: string | undefined;
  config: R2ServerConfig;
  s3Client: S3Client;
  presignUrl?: PresignCommandFn;
}): Promise<{ downloadUrl: string }> {
  if (!isTenantScopedStoragePath(params.storagePath, params.tenantId)) {
    throw new Error("Acesso negado: o caminho do arquivo não pertence à Secretaria informada.");
  }

  const safeDownloadName = params.downloadFileName
    ? sanitizeR2FileName(params.downloadFileName)
    : undefined;
  const command = new GetObjectCommand({
    Bucket: params.config.bucketName,
    Key: params.storagePath,
    ...(safeDownloadName
      ? { ResponseContentDisposition: `attachment; filename="${safeDownloadName}"` }
      : {}),
  });

  const sign = params.presignUrl ?? getSignedUrl;
  const downloadUrl = await sign(params.s3Client, command, {
    expiresIn: R2_PRESIGNED_EXPIRES_IN_SECONDS,
  });

  return { downloadUrl };
}

function jsonResponse(payload: Record<string, unknown>, status: number): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function extractBearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization")?.trim() ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  return match?.[1] ?? null;
}

export async function handleR2StorageRequest(
  request: Request,
  deps: R2HandlerDependencies = {},
): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "Método não permitido." }, 405);
  }

  const bearerToken = extractBearerToken(request);
  if (!bearerToken) {
    return jsonResponse({ error: "Token de autenticação Bearer obrigatório." }, 401);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "Requisição inválida." }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "Corpo JSON inválido." }, 400);
  }

  const readEnv = deps.readEnv ?? defaultReadEnv;
  const verifyTenantAccess = deps.verifyTenantAccess ?? createSupabaseTenantVerifier(readEnv);
  const presignUrl = deps.presignUrl ?? getSignedUrl;
  const makeS3Client = deps.createS3Client ?? createR2S3Client;
  const action = body["action"];

  if (action === "get_upload_url") {
    const tenantId = typeof body["tenantId"] === "string" ? body["tenantId"].trim() : "";
    const category = typeof body["category"] === "string" ? body["category"].trim() : "";
    const fileName = typeof body["fileName"] === "string" ? body["fileName"].trim() : "";
    const mimeType = typeof body["mimeType"] === "string" ? body["mimeType"].trim() : "";
    const objectPath =
      typeof body["objectPath"] === "string" ? body["objectPath"].trim() : undefined;

    if (!isUuid(tenantId)) {
      return jsonResponse({ error: "tenantId inválido." }, 400);
    }
    if (!sanitizeR2Category(category)) {
      return jsonResponse({ error: "category inválida." }, 400);
    }
    if (!fileName) {
      return jsonResponse({ error: "fileName obrigatório." }, 400);
    }
    if (!isValidR2MimeType(mimeType)) {
      return jsonResponse({ error: "mimeType não suportado." }, 400);
    }
    if (objectPath !== undefined) {
      if (!isTenantScopedStoragePath(objectPath, tenantId)) {
        return jsonResponse(
          { error: "Acesso negado: objectPath fora do escopo da Secretaria." },
          403,
        );
      }
      if (!CANONICAL_OBJECT_PATH_REGEX.test(objectPath)) {
        return jsonResponse({ error: "objectPath inválido." }, 400);
      }
    }

    const auth = await verifyTenantAccess(bearerToken, tenantId);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, auth.status);
    }

    try {
      const config = getR2Config(readEnv);
      const s3Client = makeS3Client(config);
      const result = await generateR2UploadUrl({
        tenantId,
        category,
        fileName,
        mimeType,
        ...(objectPath !== undefined ? { objectPath } : {}),
        config,
        s3Client,
        presignUrl,
        ...(deps.generateId ? { generateId: deps.generateId } : {}),
      });
      return jsonResponse(result, 200);
    } catch (err) {
      console.error("[R2] Erro ao gerar URL de upload:", err instanceof Error ? err.message : err);
      return jsonResponse({ error: "Falha ao preparar URL segura de upload." }, 500);
    }
  }

  if (action === "get_download_url") {
    const tenantId = typeof body["tenantId"] === "string" ? body["tenantId"].trim() : "";
    const storagePath = typeof body["storagePath"] === "string" ? body["storagePath"] : "";
    const checkExists = body["checkExists"] === true;
    const downloadFileName =
      typeof body["downloadFileName"] === "string" && body["downloadFileName"].trim()
        ? body["downloadFileName"].trim()
        : undefined;

    if (!isUuid(tenantId)) {
      return jsonResponse({ error: "tenantId inválido." }, 400);
    }
    if (!isTenantScopedStoragePath(storagePath, tenantId)) {
      return jsonResponse(
        { error: "Acesso negado: caminho fora do escopo da Secretaria informada." },
        403,
      );
    }

    const auth = await verifyTenantAccess(bearerToken, tenantId);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, auth.status);
    }

    try {
      const config = getR2Config(readEnv);
      const s3Client = makeS3Client(config);
      if (checkExists) {
        const headFn = deps.headObject ?? defaultHeadObject;
        const exists = await headFn(s3Client, config.bucketName, storagePath);
        if (!exists) {
          return jsonResponse(
            { error: "Objeto não encontrado no R2.", code: "R2_OBJECT_NOT_FOUND" },
            404,
          );
        }
      }
      const result = await generateR2DownloadUrl({
        tenantId,
        storagePath,
        ...(downloadFileName ? { downloadFileName } : {}),
        config,
        s3Client,
        presignUrl,
      });
      return jsonResponse(result, 200);
    } catch (err) {
      console.error(
        "[R2] Erro ao gerar URL de download:",
        err instanceof Error ? err.message : err,
      );
      return jsonResponse({ error: "Falha ao preparar URL segura de download." }, 500);
    }
  }

  if (action === "delete_object") {
    const tenantId = typeof body["tenantId"] === "string" ? body["tenantId"].trim() : "";
    const storagePath = typeof body["storagePath"] === "string" ? body["storagePath"] : "";

    if (!isUuid(tenantId)) {
      return jsonResponse({ error: "tenantId inválido." }, 400);
    }
    if (!isTenantScopedStoragePath(storagePath, tenantId)) {
      return jsonResponse(
        { error: "Acesso negado: caminho fora do escopo da Secretaria informada." },
        403,
      );
    }

    const auth = await verifyTenantAccess(bearerToken, tenantId);
    if (!auth.ok) {
      return jsonResponse({ error: auth.error }, auth.status);
    }

    try {
      const config = getR2Config(readEnv);
      const s3Client = makeS3Client(config);
      const deleteFn = deps.deleteObject ?? defaultDeleteObject;
      await deleteFn(s3Client, config.bucketName, storagePath);
      return jsonResponse({ deleted: true }, 200);
    } catch (err) {
      console.error("[R2] Erro ao remover objeto:", err instanceof Error ? err.message : err);
      return jsonResponse({ error: "Falha ao remover objeto do armazenamento." }, 500);
    }
  }

  return jsonResponse(
    { error: "Ação inválida. Utilize get_upload_url, get_download_url ou delete_object." },
    400,
  );
}
