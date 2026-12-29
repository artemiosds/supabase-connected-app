import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/contratos";

vi.setConfig({ testTimeout: 20000 });

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ children, ...props }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
      <a {...props}>{children}</a>
    ),
  };
});
vi.mock("@/hooks/use-tenant", () => ({
  useTenant: () => ({ selecionado: { id: "tenant-1", nome: "Secretaria" } }),
}));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ session: { user: { id: "user-1" } } }),
}));
vi.mock("@/hooks/use-form-draft", () => ({
  useFormDraft: () => ({
    isOnline: true,
    draftAvailable: null,
    lastSavedAt: null,
    restoreDraft: () => {},
    discardDraft: () => {},
    clearDraft: () => {},
  }),
}));
vi.mock("@/components/assignee-select", () => ({
  AssigneeSelect: () => null,
  useAssignees: () => [],
}));
vi.mock("@/components/supplier-select", () => ({ SupplierSelect: () => null }));
vi.mock("@/components/reports/report-export-actions", () => ({ ReportExportActions: () => null }));
vi.mock("@/components/contracts/contract-items-balance", () => ({
  ContractItemsBalance: () => null,
}));
vi.mock("@/components/contracts/contract-inspections-panel", () => ({
  ContractInspectionsPanel: () => null,
}));
vi.mock("@/components/contracts/contract-readjustment-calculator", () => ({
  ContractReadjustmentCalculator: () => null,
}));
vi.mock("@/components/contracts/renewal-workspace", () => ({ RenewalWorkspace: () => null }));
vi.mock("@/components/contracts/contract-extension-dialog", () => ({
  ContractExtensionDialog: () => null,
}));
vi.mock("@/components/procurement/pncp-compliance-mirror-dialog", () => ({
  PncpComplianceMirrorDialog: () => null,
}));
vi.mock("@/components/procurement/pncp-export-dialog", () => ({ PncpExportDialog: () => null }));
vi.mock("@/components/procurement/pncp-portfolio-compliance-banner", () => ({
  PncpPortfolioComplianceBanner: () => null,
}));

const leituras: string[][] = [];
const contratoBase = {
  updated_at: "2026-12-17T00:00:00Z",
  supplier_id: null,
  process_id: null,
  modality: "pregao",
  instrument_type: "contrato",
  total_value: 1000,
  start_date: "2000-01-01",
  end_date: "2000-12-31",
  manager_name: null,
  manager_user_id: "user-1",
  inspector_name: null,
  inspector_user_id: null,
  ordinance: null,
  status: "vigente",
  notes: null,
};
const contratos = [
  { ...contratoBase, id: "c1", number: "CT-001", object: "Material hospitalar" },
  {
    ...contratoBase,
    id: "c2",
    number: "CT-002",
    object: "Material hospitalar",
    manager_user_id: "user-2",
  },
  {
    ...contratoBase,
    id: "c3",
    number: "CT-003",
    object: "Material escolar",
    end_date: "2099-12-31",
  },
];
const aditivos = [
  {
    id: "a1",
    contract_id: "c1",
    number: "AD-001",
    kind: "prorrogacao",
    new_end_date: "2001-12-31",
    value_change: 0,
    notes: "Prorrogação",
    signed_at: "2000-12-01",
    created_at: "2000-12-01",
  },
  {
    id: "a2",
    contract_id: "c2",
    number: "AD-002",
    kind: "reajuste",
    new_end_date: null,
    value_change: 100,
    notes: "Reajuste",
    signed_at: "2000-12-01",
    created_at: "2000-12-01",
  },
];
let semContratos = false;
const navigateTab = vi.fn();

vi.mock("@/lib/db", () => ({
  bancoNaoConfigurado: () => false,
  db: {
    from: (table: string) => {
      let ids: string[] = [];
      const terms: RegExp[] = [];
      let mine = false;
      let end = "";
      let contractScope = "";
      const query = {
        in: (_key: string, values: string[]) => {
          ids = values;
          leituras.push(values);
          return query;
        },
        abortSignal: () =>
          Promise.resolve({
            data: table === "contracts" ? contratos.filter((row) => ids.includes(row.id)) : [],
            error: null,
          }),
        select: () => query,
        or: (group: string, options?: unknown) => {
          if (!options && group.startsWith("manager_user_id.")) mine = true;
          if (!options && group.startsWith("number.imatch.")) {
            const pattern = group.split(",")[0]?.slice("number.imatch.".length);
            if (pattern) terms.push(new RegExp(JSON.parse(pattern), "i"));
          }
          return query;
        },
        filter: (key: string, operator: string, value: string) => {
          if (key === "end_date" && operator === "lte") end = value;
          if ((key === "id" || key === "contract_id") && operator === "eq") contractScope = value;
          return query;
        },
        eq: () => query,
        not: () => query,
        neq: () => query,
        order: () => query,
        range: (start: number, finish: number) => {
          const matches = (text: string) => terms.every((term) => term.test(text));
          const rows = semContratos
            ? []
            : table === "contracts"
              ? contratos.filter(
                  (row) =>
                    (!contractScope || row.id === contractScope) &&
                    (!mine || row.manager_user_id === "user-1") &&
                    (!end || row.end_date <= end) &&
                    matches(row.number + " " + row.object),
                )
              : table === "contract_amendments"
                ? aditivos.filter(
                    (row) =>
                      (!contractScope || row.contract_id === contractScope) && matches(row.number),
                  )
                : [];
          const result = { data: rows.slice(start, finish + 1), error: null, count: rows.length };
          return { ...result, abortSignal: () => Promise.resolve(result) };
        },
      };
      return query;
    },
  },
  carregarTodasAsPaginas: async (
    consultar: (inicio: number, fim: number) => Promise<{ data: unknown[] }>,
  ) => (await consultar(0, 499)).data,
  loadContractAmendments: async () => ({
    data: aditivos.map((row) => ({
      created_by: "user-1",
      status: "formalizado",
      effects: [],
      formalized_at: null,
      formalized_by: null,
      cancelled_at: null,
      cancelled_by: null,
      cancellation_reason: null,
      ...row,
    })),
    supportsDrafts: true,
  }),
  saveAmendmentDraft: async () => ({ data: { id: "a-novo" }, error: null }),
  formalizeContractAmendment: async () => ({ error: null }),
  cancelContractAmendmentDraft: async () => ({ error: null }),
}));

function montar() {
  const Page = Route.options.component;
  if (!Page) throw new Error("Rota de contratos sem componente.");
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Page />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  semContratos = false;
  vi.spyOn(Route, "useSearch").mockReturnValue({});
  navigateTab.mockClear();
  vi.spyOn(Route, "useNavigate").mockReturnValue(navigateTab);
});

afterEach(() => {
  cleanup();
  contratos.splice(3);
  leituras.length = 0;
  vi.restoreAllMocks();
});

describe("Filtros de contratos e aditivos", () => {
  it("consulta somente os detalhes dos contratos da página visível", async () => {
    for (let i = 4; i <= 27; i++) {
      contratos.push({ ...contratoBase, id: `c${i}`, number: `CT-${i}`, object: "Material" });
    }
    montar();
    await screen.findByText("Exibindo 27 de 27 contrato(s).");
    await screen.findByText("Contrato nº CT-001");
    expect(leituras.at(-1)).toEqual(contratos.slice(0, 25).map((row) => row.id));
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    await screen.findByText("Contrato nº CT-27");
    expect(leituras.at(-1)).toEqual(["c26", "c27"]);
  });

  it("mantém o instrumento selecionado pelo ID exato e permite limpar o vínculo", async () => {
    vi.spyOn(Route, "useSearch").mockReturnValue({ contrato: "c2" });
    montar();
    await screen.findByText("Gestão do instrumento CT-002");
    await screen.findByText("Exibindo 1 de 3 contrato(s).");
    expect(await screen.findByText("Contrato nº CT-002")).toBeInTheDocument();
    expect(screen.queryByText("Contrato nº CT-001")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Ver todos os instrumentos" }));
    await screen.findByText("Exibindo 3 de 3 contrato(s).");
  });

  it("abre a central de aditivos pelo parâmetro de navegação do menu", async () => {
    vi.spyOn(Route, "useSearch").mockReturnValue({ aba: "aditivos" });
    montar();
    expect(await screen.findByText("AD-001")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Pesquisar aditivos" })).toBeInTheDocument();
  });

  it("limpa busca, alerta e filtro de gestão com o botão da barra", async () => {
    montar();
    await screen.findByText("Exibindo 3 de 3 contrato(s).");
    const busca = screen.getByRole("textbox", { name: "Pesquisar contratos" });
    const alerta = screen.getByRole("button", { name: "Somente com alerta" });
    const meus = screen.getByRole("button", { name: "Sob minha gestão/fiscalização" });
    expect(screen.queryByRole("button", { name: "Limpar filtros" })).not.toBeInTheDocument();

    fireEvent.click(alerta);
    fireEvent.click(meus);
    fireEvent.change(busca, { target: { value: "CT-001" } });
    expect(await screen.findByText("Exibindo 1 de 3 contrato(s).")).toBeInTheDocument();
    expect(alerta).toHaveAttribute("aria-pressed", "true");
    expect(meus).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(busca).toHaveValue("");
    expect(alerta).toHaveAttribute("aria-pressed", "false");
    expect(meus).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "Todos" })).toHaveAttribute("aria-pressed", "true");
    expect(await screen.findByText("Exibindo 3 de 3 contrato(s).")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Limpar filtros" })).not.toBeInTheDocument();
  });

  it("oferece limpeza no EmptyState e recupera os contratos", async () => {
    montar();
    await screen.findByText("Exibindo 3 de 3 contrato(s).");
    fireEvent.change(screen.getByRole("textbox", { name: "Pesquisar contratos" }), {
      target: { value: "sem correspondência" },
    });
    expect(await screen.findByText("Exibindo 0 de 3 contrato(s).")).toBeInTheDocument();
    const estadoVazio = (await screen.findByRole("heading", { name: "Nenhum contrato encontrado" }))
      .parentElement;
    if (!estadoVazio) throw new Error("EmptyState não encontrado.");
    fireEvent.click(within(estadoVazio).getByRole("button", { name: "Limpar filtros" }));
    expect(await screen.findByText("Exibindo 3 de 3 contrato(s).")).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Nenhum contrato encontrado" }),
    ).not.toBeInTheDocument();
  });

  it("atualiza o contador acessível a cada pesquisa", async () => {
    montar();
    const contador = await screen.findByText("Exibindo 3 de 3 contrato(s).");
    expect(contador).toHaveAttribute("aria-live", "polite");
    fireEvent.change(screen.getByRole("textbox", { name: "Pesquisar contratos" }), {
      target: { value: "hospitalar" },
    });
    expect(await screen.findByText("Exibindo 2 de 3 contrato(s).")).toBe(contador);
  });

  it("preserva o cadastro de novo contrato no estado realmente vazio", async () => {
    semContratos = true;
    montar();
    const titulo = await screen.findByRole("heading", { name: "Nenhum contrato cadastrado" });
    if (!titulo.parentElement) throw new Error("EmptyState não encontrado.");
    expect(
      within(titulo.parentElement).getByRole("button", { name: "Novo contrato" }),
    ).toBeEnabled();
    expect(await screen.findByText("Exibindo 0 de 0 contrato(s).")).toBeInTheDocument();
  });

  it("limpa a pesquisa de aditivos pelo EmptyState sem afetar o contador de contratos", async () => {
    montar();
    await screen.findByText("Exibindo 3 de 3 contrato(s).");
    fireEvent.click(screen.getByRole("button", { name: /Central de aditivos/ }));
    expect(navigateTab).toHaveBeenCalledWith({ search: expect.any(Function), replace: true });
    expect(await screen.findByText("AD-001")).toBeInTheDocument();
    const busca = screen.getByRole("textbox", { name: "Pesquisar aditivos" });
    fireEvent.change(busca, { target: { value: "sem correspondência" } });
    const titulo = await screen.findByRole("heading", { name: "Nenhum aditivo encontrado" });
    if (!titulo.parentElement) throw new Error("EmptyState não encontrado.");
    expect(screen.getAllByRole("button", { name: "Limpar filtros" })).toHaveLength(2);
    fireEvent.click(within(titulo.parentElement).getByRole("button", { name: "Limpar filtros" }));
    expect(busca).toHaveValue("");
    expect(await screen.findByText("AD-001")).toBeInTheDocument();
    expect(await screen.findByText("AD-002")).toBeInTheDocument();
    expect(screen.queryByText(/Exibindo .* contrato\(s\)/)).not.toBeInTheDocument();
  });
});
