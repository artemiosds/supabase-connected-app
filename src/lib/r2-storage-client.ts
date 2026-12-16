import { db } from "@/lib/db";
import { normalizeExternalDocumentUrl } from "@/lib/external-document-url";

const LEGACY_SUPABASE_BUCKET = "gfs-private-documents";
const R2_API_ENDPOINT = "/api/public/r2-storage";
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type UploadFileToR2Params = {
  file: File | Blob;
  fileName?: string | undefined;
  category: string;
  tenantId: string;
  objectPath?: string | undefined;
};

export type UploadFileToR2Result = {
  storagePath: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
};

export type GetSignedDownloadUrlParams = {
  storagePath: string;
  tenantId: string;
  storageProvider?: string | undefined;
  fallbackToLegacyOnMissing?: boolean | undefined;
  downloadFileName?: string | undefined;
};

export type DownloadBlobParams = GetSignedDownloadUrlParams;

export type DeleteFileFromR2Params = {
  storagePath: string;
  tenantId: string;
  storageProvider?: string | undefined;
};

type PresignUploadResponse = {
  uploadUrl?: unknown;
  storagePath?: unknown;
  publicUrl?: unknown;
  error?: unknown;
};

type PresignDownloadResponse = {
  downloadUrl?: unknown;
  error?: unknown;
};

async function storageRequest(url: string, init?: RequestInit) {
  const controller = new AbortController();
  const timeout = url === R2_API_ENDPOINT ? 30_000 : 300_000;
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    throw new Error(
      controller.signal.aborted
        ? "O armazenamento demorou a responder. Confira o arquivo antes de repetir a operação."
        : "Falha de conexão com o armazenamento. Confira a conexão e o estado do arquivo.",
    );
  } finally {
    clearTimeout(timer);
  }
}

async function readAuthorization(
  response: Response,
): Promise<PresignUploadResponse & PresignDownloadResponse> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return data as PresignUploadResponse & PresignDownloadResponse;
    }
  } catch {
    // Uma página de erro do provedor não deve aparecer como resposta da aplicação.
  }
  throw new Error("Resposta inválida do serviço de armazenamento. Tente novamente.");
}

async function resolveAccessToken(): Promise<string> {
  const { data, error } = await db.auth.getSession();
  const accessToken = data.session?.access_token?.trim();
  if (error || !accessToken) {
    throw new Error("Sessão não autenticada ou expirada. Faça login novamente.");
  }
  return accessToken;
}

async function readErrorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const payload = (await response.json()) as { error?: unknown };
    if (typeof payload.error === "string" && payload.error.trim().length > 0) {
      return payload.error.trim();
    }
  } catch {
    // Resposta não-JSON: utiliza mensagem padrão com código HTTP.
  }
  return `${fallback} (HTTP ${response.status}).`;
}

function assertSafePresignedUrl(rawUrl: unknown, actionLabel: string): string {
  if (typeof rawUrl !== "string") {
    throw new Error(`Resposta inválida ao obter URL de ${actionLabel}.`);
  }
  const safeUrl = normalizeExternalDocumentUrl(rawUrl);
  if (!safeUrl) {
    throw new Error(`URL assinada de ${actionLabel} inválida.`);
  }
  return safeUrl;
}

function shouldUseLegacySupabaseStorage(
  storagePath: string,
  tenantId: string,
  storageProvider?: string,
): boolean {
  if (storageProvider === "supabase_storage") return true;
  if (storageProvider === "r2") return false;

  const cleanTenant = tenantId.trim();
  if (!UUID_REGEX.test(cleanTenant)) return true;
  return !storagePath.startsWith(`${cleanTenant}/`);
}

async function createLegacySignedUrl(
  storagePath: string,
  downloadFileName?: string,
): Promise<string> {
  const bucket = db.storage.from(LEGACY_SUPABASE_BUCKET);
  const { data, error } = downloadFileName
    ? await bucket.createSignedUrl(storagePath, 3600, { download: downloadFileName })
    : await bucket.createSignedUrl(storagePath, 3600);

  if (error || !data?.signedUrl) {
    throw new Error(
      error?.message || "Não foi possível gerar URL assinada no armazenamento legado.",
    );
  }
  return data.signedUrl;
}

/**
 * Versioned Word originals must use the private GED bucket: the database
 * requires a real storage.objects row before accepting immutable metadata.
 * Other attachments continue to use R2.
 */
export async function uploadDocumentTemplateSource(
  storagePath: string,
  file: File,
): Promise<{ error: { message: string } | null }> {
  const { error } = await db.storage.from(LEGACY_SUPABASE_BUCKET).upload(storagePath, file, {
    contentType: file.type,
    upsert: false,
  });
  return { error };
}

export async function uploadFileToR2(params: UploadFileToR2Params): Promise<UploadFileToR2Result> {
  const tenantId = params.tenantId.trim();
  if (!tenantId) {
    throw new Error("Identificador da Secretaria (tenantId) é obrigatório para envio.");
  }

  const category = params.category.trim();
  if (!category) {
    throw new Error("Categoria do arquivo é obrigatória para envio.");
  }

  const resolvedFileName =
    params.fileName?.trim() ||
    (params.file instanceof File ? params.file.name.trim() : "") ||
    "arquivo";
  const mimeType = params.file.type?.trim() || "application/octet-stream";

  const accessToken = await resolveAccessToken();

  const presignResponse = await storageRequest(R2_API_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      action: "get_upload_url",
      fileName: resolvedFileName,
      mimeType,
      category,
      tenantId,
      ...(params.objectPath ? { objectPath: params.objectPath } : {}),
    }),
  });

  if (!presignResponse.ok) {
    const message = await readErrorMessage(presignResponse, "Falha ao autorizar envio no R2");
    throw new Error(message);
  }

  const presignPayload = await readAuthorization(presignResponse);
  const uploadUrl = assertSafePresignedUrl(presignPayload.uploadUrl, "upload");
  const storagePath =
    typeof presignPayload.storagePath === "string" ? presignPayload.storagePath.trim() : "";
  if (!storagePath) {
    throw new Error("Caminho de destino não retornado pelo servidor de armazenamento.");
  }

  const putResponse = await storageRequest(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": mimeType,
    },
    body: params.file,
  });

  if (!putResponse.ok) {
    throw new Error(`Falha ao enviar o arquivo para o armazenamento (HTTP ${putResponse.status}).`);
  }

  return {
    storagePath,
    fileName: resolvedFileName,
    fileSize: params.file.size,
    mimeType,
  };
}

export async function getSignedDownloadUrl(params: GetSignedDownloadUrlParams): Promise<string> {
  const storagePath = params.storagePath.trim();
  if (!storagePath) {
    throw new Error("Caminho do arquivo (storagePath) é obrigatório.");
  }

  const tenantId = params.tenantId.trim();
  if (!tenantId) {
    throw new Error("Identificador da Secretaria (tenantId) é obrigatório.");
  }

  if (shouldUseLegacySupabaseStorage(storagePath, tenantId, params.storageProvider)) {
    return createLegacySignedUrl(storagePath, params.downloadFileName);
  }

  const accessToken = await resolveAccessToken();

  const presignResponse = await storageRequest(R2_API_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      action: "get_download_url",
      storagePath,
      tenantId,
      ...(params.fallbackToLegacyOnMissing ? { checkExists: true } : {}),
      ...(params.downloadFileName ? { downloadFileName: params.downloadFileName } : {}),
    }),
  });

  if (presignResponse.status === 404 && params.fallbackToLegacyOnMissing) {
    return createLegacySignedUrl(storagePath, params.downloadFileName);
  }

  if (!presignResponse.ok) {
    const message = await readErrorMessage(presignResponse, "Falha ao autorizar download no R2");
    throw new Error(message);
  }

  const presignPayload = await readAuthorization(presignResponse);
  return assertSafePresignedUrl(presignPayload.downloadUrl, "download");
}

export async function downloadBlob(params: DownloadBlobParams): Promise<Blob> {
  const storagePath = params.storagePath.trim();
  const tenantId = params.tenantId.trim();
  const allowLegacyFallback =
    params.fallbackToLegacyOnMissing ??
    (params.storageProvider !== "r2" && params.storageProvider !== "supabase_storage");

  if (shouldUseLegacySupabaseStorage(storagePath, tenantId, params.storageProvider)) {
    const { data, error } = await db.storage.from(LEGACY_SUPABASE_BUCKET).download(storagePath);
    if (error || !data) {
      throw new Error(error?.message || "Arquivo indisponível no armazenamento legado.");
    }
    return data;
  }

  const signedUrl = await getSignedDownloadUrl({
    ...params,
    ...(allowLegacyFallback ? { fallbackToLegacyOnMissing: true } : {}),
  });
  const response = await storageRequest(signedUrl);
  if (response.status === 404 && allowLegacyFallback) {
    const { data, error } = await db.storage.from(LEGACY_SUPABASE_BUCKET).download(storagePath);
    if (error || !data) {
      throw new Error(error?.message || "Arquivo indisponível no armazenamento.");
    }
    return data;
  }
  if (!response.ok) {
    throw new Error(`Falha ao baixar arquivo (HTTP ${response.status}).`);
  }
  try {
    return await response.blob();
  } catch {
    throw new Error("A transferência foi interrompida. Baixe o arquivo novamente.");
  }
}

export async function deleteFileFromR2(params: DeleteFileFromR2Params): Promise<void> {
  const storagePath = params.storagePath.trim();
  if (!storagePath) return;

  const tenantId = params.tenantId.trim();
  if (!tenantId) {
    throw new Error("Identificador da Secretaria (tenantId) é obrigatório para remoção.");
  }

  if (shouldUseLegacySupabaseStorage(storagePath, tenantId, params.storageProvider)) {
    const { error } = await db.storage.from(LEGACY_SUPABASE_BUCKET).remove([storagePath]);
    if (error) throw new Error(error.message);
    return;
  }

  const accessToken = await resolveAccessToken();
  const response = await storageRequest(R2_API_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      action: "delete_object",
      storagePath,
      tenantId,
    }),
  });

  if (!response.ok) {
    const message = await readErrorMessage(response, "Falha ao remover arquivo do R2");
    throw new Error(message);
  }
}
