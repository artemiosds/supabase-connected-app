import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const salvarRascunho = vi.hoisted(() =>
  vi.fn(async () => ({ data: { id: "aditivo-1" }, error: null })),
);

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({
    options,
    useSearch: () => ({}),
    useNavigate: () => vi.fn(),
  }),
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ session: { user: { id: "user-1" } } }),
}));
vi.mock("@/hooks/use-tenant", () => ({
  useTenant: () => ({
    selecionado: {
      id: "tenant-1",
      nome: "Secretaria",
      enabled_modules: { contratos: true, documentos: true },
    },
    loading: false,
  }),
}));
vi.mock("@/hooks/use-contract-capabilities", () => ({
  useContractCapabilities: () => ({
    capabilities: {
      contractsView: true,
      contractsCreate: true,
      contractsUpdate: true,
      contractsDelete: false,
      amendmentsCreate: true,
      amendmentsUpdate: true,
      commitmentsCreate: true,
      documentsGenerate: true,
      documentsUpdate: true,
      reportsExport: true,
    },
  }),
}));
const carregarFornecedores = vi.hoisted(() =>
  vi.fn(async () => [{ id: "s1", legal_name: "Alfa LTDA", trade_name: null }]),
);
vi.mock("@/hooks/use-supplier-options", () => ({
  useSupplierOptions: () => ({ loadOptions: carregarFornecedores }),
}));
vi.mock("@/hooks/use-test-data-visibility", () => ({
  useTestDataVisibility: () => ({ showTestData: false, setShowTestData: vi.fn() }),
}));
vi.mock("@/lib/db", () => {
  const tabelas: Record<string, unknown[]> = {
    contracts: [
      {
        id: "c1",
        number: "012/2026",
        object: "Material hospitalar",
        supplier_id: "s1",
        instrument_type: "contrato",
        total_value: 100000,
        start_date: "2026-01-01",
        end_date: "2027-12-31",
        manager_name: "Gestora",
        inspector_name: null,
        status: "vigente",
      },
    ],
    contract_commitments: [{ contract_id: "c1", amount: 40000, status: "active" }],
    generated_documents: [],
  };
  return {
    db: {
      from: (table: string) => {
        const query: Record<string, unknown> = {
          select: () => query,
          eq: () => query,
          not: () => query,
          order: () => query,
          range: () => Promise.resolve({ data: tabelas[table] ?? [], error: null }),
        };
        return query;
      },
    },
    carregarTodasAsPaginas: async (
      consultar: (inicio: number, fim: number) => Promise<{ data: unknown[] }>,
    ) => (await consultar(0, 499)).data,
    loadContractAmendments: async () => ({ data: [], supportsDrafts: true }),
    saveAmendmentDraft: salvarRascunho,
  };
});

import { Route } from "@/routes/_authenticated/aditivo-guiado";

describe("aditivo guiado — fluxo em 4 passos", () => {
  it("escolhe contrato, prorroga, confere antes/depois e salva em elaboração", async () => {
    const Componente = (Route as unknown as { options: { component: React.ComponentType } }).options
      .component;
    render(<Componente />);

    fireEvent.click(await screen.findByRole("button", { name: /Contrato 012\/2026/ }));
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ }));

    fireEvent.click(screen.getByLabelText(/Prorrogação de prazo/));
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ }));

    fireEvent.change(screen.getByLabelText(/Nova data final/), {
      target: { value: "2028-12-31" },
    });
    fireEvent.change(screen.getByLabelText(/Data de assinatura/), {
      target: { value: new Date().toLocaleDateString("sv-SE") },
    });
    fireEvent.change(screen.getByLabelText(/Justificativa e fundamento/), {
      target: { value: "Continuidade do serviço essencial no município." },
    });
    fireEvent.click(screen.getByRole("button", { name: /Continuar/ }));

    expect(await screen.findByText(/Pré-checagem legal aprovada/)).toBeInTheDocument();
    expect(screen.getByText(/31\/12\/2027 →/)).toBeInTheDocument();
    expect(screen.getByText(/60\.000,00/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Salvar em elaboração/ }));
    expect(await screen.findByText("Aditivo salvo em elaboração")).toBeInTheDocument();
    expect(salvarRascunho).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          contract_id: "c1",
          kind: "prorrogacao",
          effects: [{ kind: "prorrogacao", value_change: null, new_end_date: "2028-12-31" }],
        }),
      }),
    );
  });
});
