import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AdminMasterClients } from "./admin-master-clients";
import type { MasterTenant } from "@/hooks/use-platform-admin";

vi.setConfig({ testTimeout: 20000 });

function tenant(overrides: Partial<MasterTenant> & { id: string; name: string }): MasterTenant {
  return {
    billing_contact: null,
    billing_day: 10,
    billing_email: null,
    cnpj: null,
    commercial_notes: null,
    commercial_status: "active",
    contact_email: null,
    contact_phone: null,
    created_at: "2026-01-01T00:00:00Z",
    created_by: "user-1",
    enabled_modules: {},
    ibge_code: null,
    manager_name: null,
    max_users: 10,
    monthly_fee: 1000,
    municipality: "Cidade",
    plan_tier: "basico",
    slug: overrides.id,
    state: "SP",
    status: "active",
    street: null,
    trade_name: null,
    trial_ends_at: null,
    trial_starts_at: null,
    updated_at: "2026-01-01T00:00:00Z",
    ...overrides,
  } as MasterTenant;
}

type Handlers = {
  setTab?: (tab: string) => void;
  abrirNovoCliente?: () => void;
  abrirEdicao?: (tenant: MasterTenant) => void;
  atualizarStatus?: (tenant: MasterTenant, status: "active" | "blocked_billing") => void;
  prorrogarTrial?: (tenant: MasterTenant, dias: number) => void;
  abrirProvisionamento?: (tenant: MasterTenant) => void;
  aplicarOnboardingPadrao?: (tenant: MasterTenant) => void;
};

function renderClients(tenants: MasterTenant[], handlers: Handlers = {}) {
  const props = {
    tenants,
    activeUsersByTenant: {},
    aiEnabledByTenant: {},
    aiUsageByTenant: {},
    aiLimitsByTenant: {},
    onboardingTenantId: null,
    statusLabels: { active: "Ativa", trial: "Demonstração" },
    planLabels: { basico: "Básico" },
    money: (value: number) => `R$ ${value.toFixed(2)}`,
    dataCurta: (value: string | null | undefined) => value ?? "—",
    setTab: handlers.setTab ?? vi.fn<(tab: string) => void>(),
    abrirNovoCliente: handlers.abrirNovoCliente ?? vi.fn<() => void>(),
    abrirEdicao: handlers.abrirEdicao ?? vi.fn<(tenant: MasterTenant) => void>(),
    atualizarStatus:
      handlers.atualizarStatus ??
      vi.fn<(tenant: MasterTenant, status: "active" | "blocked_billing") => void>(),
    prorrogarTrial:
      handlers.prorrogarTrial ?? vi.fn<(tenant: MasterTenant, dias: number) => void>(),
    abrirProvisionamento: handlers.abrirProvisionamento ?? vi.fn<(tenant: MasterTenant) => void>(),
    aplicarOnboardingPadrao:
      handlers.aplicarOnboardingPadrao ?? vi.fn<(tenant: MasterTenant) => void>(),
  };
  return render(<AdminMasterClients {...props} />);
}
describe("AdminMasterClients", () => {
  const base = Array.from({ length: 12 }, (_, index) =>
    tenant({ id: `t-${index + 1}`, name: `Secretaria ${index + 1}` }),
  );

  it("pagina em blocos de 10 e avança com segurança", () => {
    renderClients(base);
    expect(screen.getByText(/Exibindo 1–10 de 12/)).toBeInTheDocument();
    expect(screen.queryByText("Secretaria 11")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Próxima/i }));
    expect(screen.getByText(/Exibindo 11–12 de 12/)).toBeInTheDocument();
    expect(screen.getByText("Secretaria 11")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Anterior/i }));
    expect(screen.getByText(/Exibindo 1–10 de 12/)).toBeInTheDocument();
  });

  it("filtra por busca e volta para a primeira página", () => {
    renderClients(base);
    const busca = screen.getByPlaceholderText(/Buscar por Secretaria/);
    fireEvent.change(busca, { target: { value: "Secretaria 12" } });
    expect(screen.getByText(/Exibindo 1–1 de 1/)).toBeInTheDocument();
    expect(screen.getByText("Secretaria 12")).toBeInTheDocument();
    expect(screen.queryByText("Secretaria 1")).not.toBeInTheDocument();
  });

  it("mostra vazio contextual e dispara a configuração do cliente", () => {
    const abrirEdicao = vi.fn();
    renderClients(base, { abrirEdicao });

    fireEvent.change(screen.getByPlaceholderText(/Buscar por Secretaria/), {
      target: { value: "inexistente" },
    });
    expect(
      screen.getByText(/Nenhuma Secretaria encontrada para os filtros aplicados/),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/Buscar por Secretaria/), {
      target: { value: "" },
    });
    const configurar = screen.getAllByRole("button", { name: "Configurar" })[0];
    fireEvent.click(configurar as HTMLElement);
    expect(abrirEdicao).toHaveBeenCalledTimes(1);
    expect(abrirEdicao.mock.calls[0]?.[0]).toMatchObject({ id: "t-1" });
  });
});
