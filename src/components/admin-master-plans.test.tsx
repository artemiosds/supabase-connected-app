import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AdminMasterPlans } from "./admin-master-plans";
import type { PlatformPlanTemplate } from "@/lib/admin-master-helper";

const plans: PlatformPlanTemplate[] = [
  {
    id: "basico",
    name: "Básico",
    description: "Plano de entrada",
    default_monthly_fee: 1000,
    default_max_users: 10,
    default_ai_monthly_budget_usd: 50,
    default_ai_monthly_token_limit: 100000,
    default_modules: { fornecedores: true, processos: true, contratos: false },
    sort_order: 1,
    is_active: true,
  },
  {
    id: "profissional",
    name: "Profissional",
    description: "Plano completo",
    default_monthly_fee: 2500,
    default_max_users: 30,
    default_ai_monthly_budget_usd: null,
    default_ai_monthly_token_limit: null,
    default_modules: { fornecedores: true, processos: true, contratos: true },
    sort_order: 2,
    is_active: false,
  },
];

const modules = [
  { key: "fornecedores", label: "Fornecedores", description: "Cadastro" },
  { key: "processos", label: "Processos", description: "Fluxo" },
  { key: "contratos", label: "Contratos", description: "Gestão" },
];

function renderPlans(overrides: Partial<Parameters<typeof AdminMasterPlans>[0]> = {}) {
  const abrirEdicaoPlano = vi.fn<(plan: PlatformPlanTemplate) => void>();
  render(
    <AdminMasterPlans
      plans={plans}
      plansBackedByDatabase
      planosMrr={[{ plano: "basico", mrr: 2000 }]}
      modules={modules}
      planCounts={{ basico: 2, profissional: 0 }}
      money={(value) => `R$ ${value.toFixed(0)}`}
      abrirEdicaoPlano={abrirEdicaoPlano}
      {...overrides}
    />,
  );
  return { abrirEdicaoPlano };
}

describe("AdminMasterPlans", () => {
  it("mostra planos, módulos inclusos e MRR por plano", () => {
    renderPlans();
    expect(screen.getByText("Básico")).toBeInTheDocument();
    expect(screen.getByText("Profissional")).toBeInTheDocument();
    expect(screen.getByText("R$ 1000")).toBeInTheDocument();
    expect(screen.getByText("2 (R$ 2000)")).toBeInTheDocument();
    expect(screen.getByText("Módulos inclusos (2/3)")).toBeInTheDocument();
    expect(screen.getByText("Módulos inclusos (3/3)")).toBeInTheDocument();
    expect(screen.getByText("Oculto")).toBeInTheDocument();
  });

  it("abre a edição do plano quando o catálogo está no banco", () => {
    const { abrirEdicaoPlano } = renderPlans();
    fireEvent.click(screen.getAllByRole("button", { name: /Editar padrão/i })[0]!);
    expect(abrirEdicaoPlano).toHaveBeenCalledTimes(1);
    expect(abrirEdicaoPlano.mock.calls[0]?.[0]).toMatchObject({ id: "basico" });
  });

  it("bloqueia edição e avisa quando o catálogo ainda é local", () => {
    renderPlans({ plansBackedByDatabase: false });
    expect(screen.getByText(/Aguardando migration do catálogo de planos/)).toBeInTheDocument();
    const botoes = screen.getAllByRole("button", { name: /Editar padrão/i });
    expect(botoes.every((botao) => botao.hasAttribute("disabled"))).toBe(true);
  });
});
