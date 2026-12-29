import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import {
  deleteFileFromR2,
  downloadBlob,
  getSignedDownloadUrl,
  uploadFileToR2,
} from "@/lib/r2-storage-client";

const TENANT_ID = "11111111-1111-4111-8111-111111111111";

describe("r2-storage-client", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("executa fluxo de upload bem-sucedido via presigned PUT", async () => {
    vi.spyOn(db.auth, "getSession").mockResolvedValue({
      data: { session: { access_token: "jwt-sessao-ativa" } as never },
      error: null,
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            uploadUrl: "https://signed.r2.cloudflarestorage.com/put-object?X-Amz-Signature=ok",
            storagePath: `${TENANT_ID}/certidoes/uuid-1-cndt.pdf`,
            publicUrl: null,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(new Response(null, { status: 200 }));

    vi.stubGlobal("fetch", fetchMock);

    const file = new File(["conteudo-pdf"], "cndt.pdf", { type: "application/pdf" });
    const result = await uploadFileToR2({
      file,
      category: "certidoes",
      tenantId: TENANT_ID,
    });

    expect(result).toEqual({
      storagePath: `${TENANT_ID}/certidoes/uuid-1-cndt.pdf`,
      fileName: "cndt.pdf",
      fileSize: file.size,
      mimeType: "application/pdf",
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/public/r2-storage",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer jwt-sessao-ativa",
        },
        body: JSON.stringify({
          action: "get_upload_url",
          fileName: "cndt.pdf",
          mimeType: "application/pdf",
          category: "certidoes",
          tenantId: TENANT_ID,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://signed.r2.cloudflarestorage.com/put-object?X-Amz-Signature=ok",
      expect.objectContaining({
        method: "PUT",
        headers: { "Content-Type": "application/pdf" },
        body: file,
      }),
    );
  });

  it("rejeita upload sem autenticação ou sem tenantId", async () => {
    const file = new File(["pdf"], "doc.pdf", { type: "application/pdf" });

    await expect(
      uploadFileToR2({
        file,
        category: "certidoes",
        tenantId: "   ",
      }),
    ).rejects.toThrow(/tenantId/i);

    vi.spyOn(db.auth, "getSession").mockResolvedValue({
      data: { session: null },
      error: null,
    });

    await expect(
      uploadFileToR2({
        file,
        category: "certidoes",
        tenantId: TENANT_ID,
      }),
    ).rejects.toThrow(/Sessão não autenticada/i);
  });

  it("obtém download URL assinada para objeto no R2 e baixa Blob", async () => {
    vi.spyOn(db.auth, "getSession").mockResolvedValue({
      data: { session: { access_token: "jwt-sessao-ativa" } as never },
      error: null,
    });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            downloadUrl: "https://signed.r2.cloudflarestorage.com/get-object?X-Amz-Signature=dl",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      )
      .mockResolvedValueOnce(
        new Response("dados-binarios", {
          status: 200,
          headers: { "Content-Type": "application/pdf" },
        }),
      );

    vi.stubGlobal("fetch", fetchMock);

    const blob = await downloadBlob({
      storagePath: `${TENANT_ID}/certidoes/uuid-1-cndt.pdf`,
      tenantId: TENANT_ID,
      storageProvider: "r2",
    });

    // Response.blob() may use Node's Blob constructor rather than jsdom's.
    expect(Object.prototype.toString.call(blob)).toBe("[object Blob]");
    expect(blob.size).toBe(14);
    expect(blob.type).toBe("application/pdf");
    // jsdom's Blob does not implement text(); read the content through FileReader.
    const conteudo = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
    expect(conteudo).toBe("dados-binarios");
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "/api/public/r2-storage",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer jwt-sessao-ativa",
        },
        body: JSON.stringify({
          action: "get_download_url",
          storagePath: `${TENANT_ID}/certidoes/uuid-1-cndt.pdf`,
          tenantId: TENANT_ID,
        }),
      }),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://signed.r2.cloudflarestorage.com/get-object?X-Amz-Signature=dl",
      { signal: expect.any(AbortSignal) },
    );
  });

  it("faz fallback para Supabase Storage legado quando storageProvider é supabase_storage ou caminho não é R2", async () => {
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://rwbbznqtocunzrpcvjvk.supabase.co/storage/v1/object/sign/legacy" },
      error: null,
    });
    const fromSpy = vi.spyOn(db.storage, "from").mockReturnValue({
      createSignedUrl,
    } as never);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const urlExplicit = await getSignedDownloadUrl({
      storagePath: `${TENANT_ID}/antigo/certidao.pdf`,
      tenantId: TENANT_ID,
      storageProvider: "supabase_storage",
    });
    expect(urlExplicit).toBe(
      "https://rwbbznqtocunzrpcvjvk.supabase.co/storage/v1/object/sign/legacy",
    );
    expect(fromSpy).toHaveBeenCalledWith("gfs-private-documents");
    expect(createSignedUrl).toHaveBeenCalledWith(`${TENANT_ID}/antigo/certidao.pdf`, 3600);
    expect(fetchMock).not.toHaveBeenCalled();

    const urlImplicitLegacy = await getSignedDownloadUrl({
      storagePath: "pasta-legada/doc-2025.pdf",
      tenantId: TENANT_ID,
    });
    expect(urlImplicitLegacy).toBe(
      "https://rwbbznqtocunzrpcvjvk.supabase.co/storage/v1/object/sign/legacy",
    );
    expect(createSignedUrl).toHaveBeenCalledWith("pasta-legada/doc-2025.pdf", 3600);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("propaga erro quando o backend retorna HTTP 403", async () => {
    vi.spyOn(db.auth, "getSession").mockResolvedValue({
      data: { session: { access_token: "jwt-sessao-ativa" } as never },
      error: null,
    });

    const fetchMock = vi.fn().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: "Acesso negado: caminho fora do escopo da Secretaria informada.",
        }),
        { status: 403, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      getSignedDownloadUrl({
        storagePath: "22222222-2222-4222-8222-222222222222/certidoes/segredo.pdf",
        tenantId: TENANT_ID,
        storageProvider: "r2",
      }),
    ).rejects.toThrow("Acesso negado: caminho fora do escopo da Secretaria informada.");
  });

  it("faz fallback para Supabase Storage quando R2 retorna 404 com fallbackToLegacyOnMissing=true e remove via delete_object", async () => {
    vi.spyOn(db.auth, "getSession").mockResolvedValue({
      data: { session: { access_token: "jwt-sessao-ativa" } as never },
      error: null,
    });

    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://rwbbznqtocunzrpcvjvk.supabase.co/storage/v1/object/sign/brasao" },
      error: null,
    });
    vi.spyOn(db.storage, "from").mockReturnValue({
      createSignedUrl,
    } as never);

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: "Objeto não encontrado no R2." }), { status: 404 }),
      )
      .mockResolvedValueOnce(new Response(JSON.stringify({ deleted: true }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    const fallbackUrl = await getSignedDownloadUrl({
      storagePath: `${TENANT_ID}/document-branding/brasao.png`,
      tenantId: TENANT_ID,
      fallbackToLegacyOnMissing: true,
    });
    expect(fallbackUrl).toBe(
      "https://rwbbznqtocunzrpcvjvk.supabase.co/storage/v1/object/sign/brasao",
    );

    await deleteFileFromR2({
      storagePath: `${TENANT_ID}/document-branding/brasao.png`,
      tenantId: TENANT_ID,
      storageProvider: "r2",
    });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "/api/public/r2-storage",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          action: "delete_object",
          storagePath: `${TENANT_ID}/document-branding/brasao.png`,
          tenantId: TENANT_ID,
        }),
      }),
    );
  });
});
