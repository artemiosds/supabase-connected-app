import { describe, expect, it } from "vitest";
import {
  constantTimeEquals,
  hasAnyEnabledModule,
  hasJwtAal2,
  isTenantInGoodStanding,
  normalizeAppOrigin,
} from "../../supabase/functions/_shared/tenant-access.ts";

function buildJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature`;
}

describe("supabase/functions/_shared/tenant-access", () => {
  it("valida situação operacional e comercial do tenant (ativo vs trial expirado vs suspenso)", () => {
    const now = new Date("2026-12-07T12:00:00Z");

    expect(
      isTenantInGoodStanding(
        {
          status: "active",
          commercial_status: "active",
          trial_starts_at: null,
          trial_ends_at: null,
        },
        now,
      ),
    ).toBe(true);

    expect(
      isTenantInGoodStanding(
        {
          status: "suspended",
          commercial_status: "active",
          trial_starts_at: null,
          trial_ends_at: null,
        },
        now,
      ),
    ).toBe(false);

    expect(
      isTenantInGoodStanding(
        {
          status: "active",
          commercial_status: "trial",
          trial_starts_at: "2026-12-01T00:00:00Z",
          trial_ends_at: "2026-12-15T00:00:00Z",
        },
        now,
      ),
    ).toBe(true);

    expect(
      isTenantInGoodStanding(
        {
          status: "active",
          commercial_status: "trial",
          trial_starts_at: "2026-11-01T00:00:00Z",
          trial_ends_at: "2026-12-07T12:00:00Z",
        },
        now,
      ),
    ).toBe(false);

    expect(
      isTenantInGoodStanding(
        {
          status: "active",
          commercial_status: "suspended",
          trial_starts_at: null,
          trial_ends_at: null,
        },
        now,
      ),
    ).toBe(false);
  });

  it("respeita módulos opt-in e módulos padrão (pca, relatorios)", () => {
    expect(hasAnyEnabledModule(null, ["fornecedores"])).toBe(false);
    expect(hasAnyEnabledModule({}, ["fornecedores"])).toBe(false);
    expect(hasAnyEnabledModule({ fornecedores: true }, ["fornecedores"])).toBe(true);
    expect(hasAnyEnabledModule({ pca: false }, ["pca"])).toBe(false);
    expect(hasAnyEnabledModule({}, ["pca"])).toBe(true);
    expect(hasAnyEnabledModule({ relatorios: false, contratos: true }, ["contratos"])).toBe(true);
  });

  it("identifica garantia AAL2 em JWT válido e rejeita AAL1/malformado", () => {
    expect(hasJwtAal2(buildJwt({ aal: "aal2" }))).toBe(true);
    expect(hasJwtAal2(buildJwt({ aal: "aal1" }))).toBe(false);
    expect(hasJwtAal2(buildJwt({}))).toBe(false);
    expect(hasJwtAal2("not-a-jwt")).toBe(false);
  });

  it("compara segredos em tempo constante inclusive para comprimentos diferentes", () => {
    expect(constantTimeEquals("segredo-super-forte-32-chars", "segredo-super-forte-32-chars")).toBe(
      true,
    );
    expect(constantTimeEquals("segredo-a", "segredo-b")).toBe(false);
    expect(constantTimeEquals("curto", "curto-mais-longo")).toBe(false);
  });

  it("aceita apenas origens HTTPS ou localhost HTTP sem credenciais", () => {
    expect(normalizeAppOrigin("https://primus.exemplo.gov.br/painel")).toBe(
      "https://primus.exemplo.gov.br",
    );
    expect(normalizeAppOrigin("http://localhost:5173/entrar")).toBe("http://localhost:5173");
    expect(normalizeAppOrigin("http://evil.example.com")).toBe("");
    expect(normalizeAppOrigin("https://user:pass@primus.exemplo.gov.br")).toBe("");
    expect(normalizeAppOrigin("javascript:alert(1)")).toBe("");
  });
});
