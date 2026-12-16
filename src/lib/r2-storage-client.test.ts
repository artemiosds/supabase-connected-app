import { afterEach, describe, expect, it, vi } from "vitest";
import { getSignedDownloadUrl } from "./r2-storage-client";

vi.mock("@/lib/db", () => ({
  db: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "synthetic" } } }),
    },
  },
}));

const request = () =>
  getSignedDownloadUrl({ storageProvider: "r2", tenantId: "tenant", storagePath: "tenant/file" });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Autorização do armazenamento", () => {
  it("limita o tempo de espera sem reenviar a operação", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(new Error("abort")));
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = expect(request()).rejects.toThrow(/demorou a responder/);
    await vi.advanceTimersByTimeAsync(30_000);
    await result;
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each(["<html>erro</html>", "[]", "null"])("rejeita resposta inválida %s", async (body) => {
    vi.stubGlobal("fetch", async () => new Response(body));
    await expect(request()).rejects.toThrow(/Resposta inválida/);
  });

  it("preserva o código de indisponibilidade", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));
    await expect(request()).rejects.toThrow(/503/);
  });

  it("não expõe detalhes da conexão", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("interno")));
    await expect(request()).rejects.toThrow(/Falha de conexão com o armazenamento/);
  });
});
