import { describe, expect, it } from "vitest";
import {
  applySecurityHeaders,
  buildContentSecurityPolicy,
  buildSecurityHeaders,
} from "./security-headers";

describe("security-headers", () => {
  it("aplica anti-clickjacking estrito e HSTS em produção HTTPS", () => {
    const request = new Request("https://app.saude.gov.br/painel", {
      headers: { host: "app.saude.gov.br" },
    });
    const headers = buildSecurityHeaders(request);

    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    expect(headers["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
    expect(headers["Permissions-Policy"]).toContain("camera=()");
    expect(headers["Strict-Transport-Security"]).toBe("max-age=31536000; includeSubDomains");
    expect(headers["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
    expect(headers["Content-Security-Policy"]).toContain("object-src 'none'");
    expect(headers["Content-Security-Policy"]).not.toContain("unsafe-eval");
  });

  it("permite preview em iframe do editor Lovable sem bloquear a plataforma", () => {
    const request = new Request("https://meu-projeto.lovable.app/", {
      headers: { "x-forwarded-host": "meu-projeto.lovable.app", "x-forwarded-proto": "https" },
    });
    const headers = buildSecurityHeaders(request);

    expect(headers["X-Frame-Options"]).toBeUndefined();
    expect(headers["Content-Security-Policy"]).toContain(
      "frame-ancestors 'self' https://lovable.dev",
    );
  });

  it("não envia HSTS em HTTP local de desenvolvimento e libera APIs públicas de CEP/IBGE", () => {
    const request = new Request("http://localhost:3000/entrar");
    const headers = buildSecurityHeaders(request);

    expect(headers["Strict-Transport-Security"]).toBeUndefined();
    const csp = buildContentSecurityPolicy("localhost");
    expect(csp).toContain(
      "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://*.r2.cloudflarestorage.com https://brasilapi.com.br https://minhareceita.org https://viacep.com.br https://servicodados.ibge.gov.br",
    );
  });

  it("libera Supabase e S3 descartáveis somente em desenvolvimento local", () => {
    const local = new Request("http://127.0.0.1:4173/entrar");
    expect(buildSecurityHeaders(local, true)["Content-Security-Policy"]).toContain(
      "http://127.0.0.1:54321",
    );
    expect(buildSecurityHeaders(local)["Content-Security-Policy"]).not.toContain(
      "http://127.0.0.1:54321",
    );
    expect(buildSecurityHeaders(local, true)["Content-Security-Policy"]).toContain(
      "http://127.0.0.1:9000",
    );
    expect(buildSecurityHeaders(local, true)["Content-Security-Policy"]).toContain(
      "img-src 'self' data: blob: https://*.supabase.co https://*.r2.cloudflarestorage.com http://127.0.0.1:54321 http://localhost:54321 http://127.0.0.1:9000",
    );
    expect(buildSecurityHeaders(local)["Content-Security-Policy"]).not.toContain(
      "http://127.0.0.1:9000",
    );
    const remote = new Request("https://primusgestao.pages.dev/entrar", {
      headers: { host: "127.0.0.1" },
    });
    expect(buildSecurityHeaders(remote, true)["Content-Security-Policy"]).not.toContain(
      "http://127.0.0.1:54321",
    );
    expect(buildSecurityHeaders(remote, true)["Content-Security-Policy"]).not.toContain(
      "http://127.0.0.1:9000",
    );
  });

  it("ignora X-Forwarded-Host forjado e protege rotas com token com Referrer-Policy: no-referrer", () => {
    const spoofed = new Request("https://primusgestao.pages.dev/painel", {
      headers: {
        host: "primusgestao.pages.dev",
        "x-forwarded-host": "evil.lovable.app",
      },
    });
    const spoofedHeaders = buildSecurityHeaders(spoofed);
    expect(spoofedHeaders["X-Frame-Options"]).toBe("DENY");
    expect(spoofedHeaders["Content-Security-Policy"]).toContain("frame-ancestors 'none'");

    const portalReq = new Request("https://primusgestao.pages.dev/portal-fornecedor?cotacao=abc");
    const portalHeaders = buildSecurityHeaders(portalReq);
    expect(portalHeaders["Referrer-Policy"]).toBe("no-referrer");
  });

  it("preserva body, status e content-type da resposta original", async () => {
    const request = new Request("https://app.saude.gov.br/");
    const original = new Response("<h1>Olá</h1>", {
      status: 201,
      headers: { "content-type": "text/html; charset=utf-8" },
    });

    const secured = applySecurityHeaders(original, request);
    expect(secured.status).toBe(201);
    expect(secured.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(secured.headers.get("X-Frame-Options")).toBe("DENY");
    expect(await secured.text()).toBe("<h1>Olá</h1>");
  });
});
