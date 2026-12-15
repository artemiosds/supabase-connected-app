import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import {
  buildTenantStoragePath,
  getR2Config,
  handleR2StorageRequest,
  isTenantScopedStoragePath,
  R2_PRESIGNED_EXPIRES_IN_SECONDS,
  sanitizeR2FileName,
} from "@/lib/r2-client.server";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";

const TEST_ENV: Record<string, string> = {
  R2_ACCOUNT_ID: "abc123account456",
  R2_ACCESS_KEY_ID: "test-access-key",
  R2_SECRET_ACCESS_KEY: "test-secret-key",
  R2_BUCKET_NAME: "primus-docs",
};

function readTestEnv(key: string): string | undefined {
  return TEST_ENV[key];
}

describe("Cloudflare R2 presigned URLs (r2-client.server)", () => {
  it("sanitiza nomes de arquivo removendo traversal, acentos e espaços", () => {
    expect(sanitizeR2FileName("../../Contrato Saúde & Medicação (Final)#1!.pdf")).toBe(
      "Contrato-Saude-Medicacao-Final-1-.pdf",
    );
    expect(sanitizeR2FileName("../../../..")).toBe("arquivo");
    expect(sanitizeR2FileName("   ")).toBe("arquivo");
    expect(sanitizeR2FileName("c:\\fakepath\\certidão cndt.pdf")).toBe("certidao-cndt.pdf");
  });

  it("valida estritamente o prefixo multi-tenant nos caminhos R2", () => {
    expect(isTenantScopedStoragePath(`${TENANT_A}/certidoes/123-cndt.pdf`, TENANT_A)).toBe(true);
    expect(isTenantScopedStoragePath(`${TENANT_B}/certidoes/123-cndt.pdf`, TENANT_A)).toBe(false);
    expect(isTenantScopedStoragePath(`certidoes/123-cndt.pdf`, TENANT_A)).toBe(false);
    expect(isTenantScopedStoragePath(`${TENANT_A}/../${TENANT_B}/doc.pdf`, TENANT_A)).toBe(false);
    expect(isTenantScopedStoragePath(`${TENANT_A}/`, TENANT_A)).toBe(false);
    expect(isTenantScopedStoragePath(`${TENANT_A}//doc.pdf`, TENANT_A)).toBe(false);
    expect(isTenantScopedStoragePath(`https://evil.example/${TENANT_A}/doc.pdf`, TENANT_A)).toBe(
      false,
    );
  });

  it("monta o caminho prefixado pelo tenantId e valida configuração S3 do R2", () => {
    const config = getR2Config(readTestEnv);
    expect(config.endpoint).toBe("https://abc123account456.r2.cloudflarestorage.com");
    expect(config.bucketName).toBe("primus-docs");

    const path = buildTenantStoragePath({
      tenantId: TENANT_A,
      category: "Certidoes",
      fileName: "CNDT Atualizada 2026.pdf",
      randomId: "fixed-uuid-1",
    });
    expect(path).toBe(`${TENANT_A}/certidoes/fixed-uuid-1-CNDT-Atualizada-2026.pdf`);

    expect(() => getR2Config(() => undefined)).toThrow(
      /R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY/,
    );
  });

  it("permite o endpoint S3 local exclusivamente no CI descartável", () => {
    const env: Record<string, string> = {
      ...TEST_ENV,
      CI: "true",
      NODE_ENV: "development",
      SUPABASE_URL: "http://127.0.0.1:54321",
      R2_E2E_ENDPOINT: "http://127.0.0.1:54321/storage/v1/s3",
    };
    expect(getR2Config((key) => env[key]).endpoint).toBe(env["R2_E2E_ENDPOINT"]);

    for (const invalid of [
      { NODE_ENV: "production" },
      { CI: "false" },
      { SUPABASE_URL: "https://remote.example.invalid" },
      { R2_E2E_ENDPOINT: "https://remote.example.invalid" },
    ]) {
      const rejected: Record<string, string> = { ...env, ...invalid };
      expect(() => getR2Config((key) => rejected[key])).toThrow(
        "Endpoint de armazenamento de teste não autorizado.",
      );
    }
  });

  it("rejeita chamadas sem token Bearer válido e sem vínculo no tenant", async () => {
    const unauthReq = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "get_upload_url",
        tenantId: TENANT_A,
        category: "certidoes",
        fileName: "doc.pdf",
        mimeType: "application/pdf",
      }),
    });
    const unauthRes = await handleR2StorageRequest(unauthReq);
    expect(unauthRes.status).toBe(401);

    const verifyTenantAccess = vi.fn().mockResolvedValue({
      ok: false,
      status: 403,
      error: "Usuário sem vínculo ativo nesta Secretaria.",
    });
    const forbiddenReq = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer token-user-b",
      },
      body: JSON.stringify({
        action: "get_upload_url",
        tenantId: TENANT_A,
        category: "certidoes",
        fileName: "doc.pdf",
        mimeType: "application/pdf",
      }),
    });
    const forbiddenRes = await handleR2StorageRequest(forbiddenReq, {
      readEnv: readTestEnv,
      verifyTenantAccess,
    });
    expect(forbiddenRes.status).toBe(403);
    expect(verifyTenantAccess).toHaveBeenCalledWith("token-user-b", TENANT_A);
  });

  it("gera PutObjectCommand e URL assinada de 10 minutos para upload isolado por tenant", async () => {
    const captured: Array<{ command: PutObjectCommand | GetObjectCommand; expiresIn: number }> = [];
    const presignUrl = vi.fn(
      async (
        _client: S3Client,
        command: PutObjectCommand | GetObjectCommand,
        options: { expiresIn: number },
      ) => {
        captured.push({ command, expiresIn: options.expiresIn });
        return "https://signed.r2.example/upload";
      },
    );
    const verifyTenantAccess = vi.fn().mockResolvedValue({ ok: true, userId: "user-1" });

    const req = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt",
      },
      body: JSON.stringify({
        action: "get_upload_url",
        tenantId: TENANT_A,
        category: "certidoes",
        fileName: "Certidão Municipal 2026.pdf",
        mimeType: "application/pdf",
      }),
    });

    const res = await handleR2StorageRequest(req, {
      readEnv: readTestEnv,
      verifyTenantAccess,
      presignUrl,
      generateId: () => "uuid-123",
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      uploadUrl: string;
      storagePath: string;
      publicUrl: string | null;
    };
    expect(body).toEqual({
      uploadUrl: "https://signed.r2.example/upload",
      storagePath: `${TENANT_A}/certidoes/uuid-123-Certidao-Municipal-2026.pdf`,
      publicUrl: null,
    });
    expect(captured).toHaveLength(1);
    const call = captured[0]!;
    expect(call.expiresIn).toBe(R2_PRESIGNED_EXPIRES_IN_SECONDS);
    expect(call.command).toBeInstanceOf(PutObjectCommand);
    expect((call.command as PutObjectCommand).input).toEqual({
      Bucket: "primus-docs",
      Key: `${TENANT_A}/certidoes/uuid-123-Certidao-Municipal-2026.pdf`,
      ContentType: "application/pdf",
    });
  });

  it("rejeita get_download_url fora do prefixo da Secretaria com HTTP 403 antes de assinar", async () => {
    const presignUrl = vi.fn();
    const verifyTenantAccess = vi.fn().mockResolvedValue({ ok: true, userId: "user-1" });

    const req = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt",
      },
      body: JSON.stringify({
        action: "get_download_url",
        tenantId: TENANT_A,
        storagePath: `${TENANT_B}/certidoes/segredo.pdf`,
      }),
    });

    const res = await handleR2StorageRequest(req, {
      readEnv: readTestEnv,
      verifyTenantAccess,
      presignUrl,
    });

    expect(res.status).toBe(403);
    expect(presignUrl).not.toHaveBeenCalled();
  });

  it("gera GetObjectCommand e URL assinada de 10 minutos quando o caminho pertence ao tenant", async () => {
    const captured: Array<{ command: PutObjectCommand | GetObjectCommand; expiresIn: number }> = [];
    const presignUrl = vi.fn(
      async (
        _client: S3Client,
        command: PutObjectCommand | GetObjectCommand,
        options: { expiresIn: number },
      ) => {
        captured.push({ command, expiresIn: options.expiresIn });
        return "https://signed.r2.example/download";
      },
    );
    const verifyTenantAccess = vi.fn().mockResolvedValue({ ok: true, userId: "user-1" });

    const targetPath = `${TENANT_A}/timbrados/uuid-999-brasao.png`;
    const req = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt",
      },
      body: JSON.stringify({
        action: "get_download_url",
        tenantId: TENANT_A,
        storagePath: targetPath,
      }),
    });

    const res = await handleR2StorageRequest(req, {
      readEnv: readTestEnv,
      verifyTenantAccess,
      presignUrl,
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { downloadUrl: string };
    expect(body).toEqual({ downloadUrl: "https://signed.r2.example/download" });
    expect(captured).toHaveLength(1);
    const call = captured[0]!;
    expect(call.expiresIn).toBe(R2_PRESIGNED_EXPIRES_IN_SECONDS);
    expect(call.command).toBeInstanceOf(GetObjectCommand);
    expect((call.command as GetObjectCommand).input).toEqual({
      Bucket: "primus-docs",
      Key: targetPath,
    });
  });

  it("rejeita mimeType potencialmente perigoso (HTML/SVG) no upload", async () => {
    const verifyTenantAccess = vi.fn().mockResolvedValue({ ok: true, userId: "user-1" });

    const req = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt",
      },
      body: JSON.stringify({
        action: "get_upload_url",
        tenantId: TENANT_A,
        category: "certidoes",
        fileName: "payload.svg",
        mimeType: "image/svg+xml",
      }),
    });

    const res = await handleR2StorageRequest(req, {
      readEnv: readTestEnv,
      verifyTenantAccess,
    });
    expect(res.status).toBe(400);
  });

  it("aceita objectPath canônico do próprio tenant no upload e rejeita objectPath cross-tenant", async () => {
    const presignUrl = vi.fn().mockResolvedValue("https://signed.r2.example/put");
    const verifyTenantAccess = vi.fn().mockResolvedValue({ ok: true, userId: "user-1" });
    const canonicalPath = `${TENANT_A}/document-branding/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png`;

    const okReq = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt",
      },
      body: JSON.stringify({
        action: "get_upload_url",
        tenantId: TENANT_A,
        category: "document-branding",
        fileName: "brasao.png",
        mimeType: "image/png",
        objectPath: canonicalPath,
      }),
    });
    const okRes = await handleR2StorageRequest(okReq, {
      readEnv: readTestEnv,
      verifyTenantAccess,
      presignUrl,
    });
    expect(okRes.status).toBe(200);
    const okBody = (await okRes.json()) as { storagePath: string };
    expect(okBody.storagePath).toBe(canonicalPath);

    const crossReq = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt",
      },
      body: JSON.stringify({
        action: "get_upload_url",
        tenantId: TENANT_A,
        category: "document-branding",
        fileName: "brasao.png",
        mimeType: "image/png",
        objectPath: `${TENANT_B}/document-branding/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png`,
      }),
    });
    const crossRes = await handleR2StorageRequest(crossReq, {
      readEnv: readTestEnv,
      verifyTenantAccess,
      presignUrl,
    });
    expect(crossRes.status).toBe(403);
  });

  it("retorna 404 quando checkExists=true e objeto ainda não está no R2, e executa delete_object", async () => {
    const verifyTenantAccess = vi.fn().mockResolvedValue({ ok: true, userId: "user-1" });
    const headObject = vi.fn().mockResolvedValue(false);
    const deleteObject = vi.fn().mockResolvedValue(undefined);
    const targetPath = `${TENANT_A}/document-branding/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png`;

    const downloadReq = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt",
      },
      body: JSON.stringify({
        action: "get_download_url",
        tenantId: TENANT_A,
        storagePath: targetPath,
        checkExists: true,
      }),
    });
    const downloadRes = await handleR2StorageRequest(downloadReq, {
      readEnv: readTestEnv,
      verifyTenantAccess,
      headObject,
    });
    expect(downloadRes.status).toBe(404);
    expect(headObject).toHaveBeenCalledWith(expect.anything(), "primus-docs", targetPath);

    const deleteReq = new Request("https://primusgestao.pages.dev/api/public/r2-storage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer valid-jwt",
      },
      body: JSON.stringify({
        action: "delete_object",
        tenantId: TENANT_A,
        storagePath: targetPath,
      }),
    });
    const deleteRes = await handleR2StorageRequest(deleteReq, {
      readEnv: readTestEnv,
      verifyTenantAccess,
      deleteObject,
    });
    expect(deleteRes.status).toBe(200);
    expect(deleteObject).toHaveBeenCalledWith(expect.anything(), "primus-docs", targetPath);
  });
});
