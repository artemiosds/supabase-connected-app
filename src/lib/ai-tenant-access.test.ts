import { describe, expect, it, vi } from "vitest";
import { loadAiForActiveMembership } from "./ai-tenant-access";

const activeMembership = { tenant_id: "secretaria-a", user_id: "usuario-a", status: "active" };

describe("pré-verificação do vínculo municipal da IA", () => {
  it("consulta capacidades somente para vínculo ativo da conta e Secretaria atuais", async () => {
    const invoke = vi.fn().mockResolvedValue({ enabled: true });
    const result = await loadAiForActiveMembership({
      tenantId: "secretaria-a",
      userId: "usuario-a",
      checkMembership: async () => ({ data: activeMembership, error: null }),
      isCurrent: () => true,
      invoke,
    });
    expect(result).toEqual({ allowed: true, result: { enabled: true } });
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it.each([
    null,
    { ...activeMembership, status: "inactive" },
    { ...activeMembership, status: "suspended" },
    { ...activeMembership, status: "invited" },
    { ...activeMembership, tenant_id: "secretaria-b" },
    { ...activeMembership, user_id: "usuario-b" },
  ])("não solicita IA sem vínculo municipal ativo e correspondente: %j", async (data) => {
    const invoke = vi.fn();
    const result = await loadAiForActiveMembership({
      tenantId: "secretaria-a",
      userId: "usuario-a",
      checkMembership: async () => ({ data, error: null }),
      isCurrent: () => true,
      invoke,
    });
    expect(result.allowed).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("não trata falha de consulta como vínculo válido", async () => {
    const invoke = vi.fn();
    const result = await loadAiForActiveMembership({
      tenantId: "secretaria-a",
      userId: "usuario-a",
      checkMembership: async () => ({ data: activeMembership, error: new Error("network") }),
      isCurrent: () => true,
      invoke,
    });
    expect(result.allowed).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });

  it("não chama IA após fechar o painel ou trocar o contexto durante a consulta", async () => {
    const invoke = vi.fn();
    const result = await loadAiForActiveMembership({
      tenantId: "secretaria-a",
      userId: "usuario-a",
      checkMembership: async () => ({ data: activeMembership, error: null }),
      isCurrent: () => false,
      invoke,
    });
    expect(result.allowed).toBe(false);
    expect(invoke).not.toHaveBeenCalled();
  });
});
