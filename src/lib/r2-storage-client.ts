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
};

export type DownloadBlobParams = GetSignedDownloadUrlParams;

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

  const presignResponse = await fetch(R2_API_ENDPOINT, {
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
    }),
  });

  if (!presignResponse.ok) {
    const message = await readErrorMessage(presignResponse, "Falha ao autorizar envio no R2");
    throw new Error(message);
  }

  const presignPayload = (await presignResponse.json()) as PresignUploadResponse;
  const uploadUrl = assertSafePresignedUrl(presignPayload.uploadUrl, "upload");
  const storagePath =
    typeof presignPayload.storagePath === "string" ? presignPayload.storagePath.trim() : "";
  if (!storagePath) {
    throw new Error("Caminho de destino não retornado pelo servidor de armazenamento.");
  }

  const putResponse = await fetch(uploadUrl, {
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
    const { data, error } = await db.storage
      .from(LEGACY_SUPABASE_BUCKET)
      .createSignedUrl(storagePath, 3600);

    if (error || !data?.signedUrl) {
      throw new Error(
        error?.message || "Não foi possível gerar URL assinada no armazenamento legado.",
      );
    }
    return data.signedUrl;
  }

  const accessToken = await resolveAccessToken();

  const presignResponse = await fetch(R2_API_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({
      action: "get_download_url",
      storagePath,
      tenantId,
    }),
  });

  if (!presignResponse.ok) {
    const message = await readErrorMessage(presignResponse, "Falha ao autorizar download no R2");
    throw new Error(message);
  }

  const presignPayload = (await presignResponse.json()) as PresignDownloadResponse;
  return assertSafePresignedUrl(presignPayload.downloadUrl, "download");
}

export async function downloadBlob(params: DownloadBlobParams): Promise<Blob> {
  const signedUrl = await getSignedDownloadUrl(params);
  const response = await fetch(signedUrl);
  if (!response.ok) {
    throw new Error(`Falha ao baixar arquivo (HTTP ${response.status}).`);
  }
  return await response.blob();
}
