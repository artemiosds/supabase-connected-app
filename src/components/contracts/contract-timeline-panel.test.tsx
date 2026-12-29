import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractTimelinePanel } from "./contract-timeline-panel";

const { estado } = vi.hoisted(() => ({
  estado: {
    contrato: null as Record<string, unknown> | null,
    tabelas: {} as Record<string, Array<Record<string, unknown>>>,
    erroAlertas: null as { code: string; message: string } | null,
  },
}));

vi.mock("@tanstack/react-router", () => ({
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

vi.mock("@/lib/db", () => {
  const consulta = (tabela: string) => {
    const resultado = () => ({ data: estado.tabelas[tabela] ?? [], error: null });
    const cadeia: Record<string, unknown> = {};
    for (const metodo of ["select", "eq", "in", "order", "range", "abortSignal"]) {
      cadeia[metodo] = () => cadeia;
    }
    cadeia["maybeSingle"] = async () => ({ data: estado.contrato, error: null });
    cadeia["then"] = (
      resolver: (valor: unknown) => unknown,
      rejeitar?: (erro: unknown) => unknown,
    ) => Promise.resolve(resultado()).then(resolver, rejeitar);
    return cadeia;
  };
  return {
    db: { from: (tabela: string) => consulta(tabela) },
    carregarTodasAsPaginas: async (
      consultar: (
        inicio: number,
        fim: number,
      ) => Promise<{ data: unknown[] | null; error: { message: string } | null }>,
    ) => {
      const { data, error } = await consultar(0, 499);
      if (error) throw error;
      return data ?? [];
    },
    loadContractAmendments: async () => ({
      data: (estado.tabelas["contract_amendments"] ?? []).map((row) => ({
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
    listContractExpiryAlertDeliveries: async () =>
      estado.erroAlertas
        ? { data: null, error: estado.erroAlertas }
        : { data: estado.tabelas["alertas"] ?? [], error: null },
  };
});

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!Element.prototype.hasPointerCapture) Element.prototype.hasPointerCapture = () => false;
  if (!Element.prototype.setPointerCapture) Element.prototype.setPointerCapture = () => {};
  if (!Element.prototype.releasePointerCapture) Element.prototype.releasePointerCapture = () => {};
  if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
});

function prepararDados() {
  estado.contrato = {
    id: "ct-1",
    number: "045/2026",
    object: "Fornecimento de medicamentos",
    instrument_type: "contrato",
    supplier_id: "sup-1",
    total_value: 100000,
    start_date: "2026-01-15",
    end_date: "2027-01-14",
    status: "vigente",
    created_at: "2026-01-10T13:00:00.000Z",
    created_by: "user-1",
  };
  estado.tabelas = {
    contract_amendments: [
      {
        id: "ad-1",
        number: "1º Termo Aditivo",
        kind: "prorrogacao",
        signed_at: "2026-12-20",
        created_at: "2026-12-29T14:00:00.000Z",
        created_by: "user-1",
        new_end_date: "2027-07-14",
        value_change: 0,
        notes: null,
      },
    ],
    generated_documents: [],
    contract_commitments: [],
    contract_items: [],
    contract_item_movements: [],
    supplier_documents: [],
    audit_events: [],
    tenant_memberships: [{ user_id: "user-1", profiles: { full_name: "Ana Paula" } }],
    profiles: [],
    alertas: [
      {
        id: "al-1",
        alert_level: "30",
        due_on: "2027-01-14",
        sent_at: "2026-12-15T15:00:00.000Z",
        recipient_user_id: "user-1",
        recipient_role: "responsavel",
        read_at: null,
        action_at: null,
      },
    ],
  };
  estado.erroAlertas = null;
}

function renderizar(onOpenOriginal = vi.fn()) {
  return render(
    <ContractTimelinePanel
      tenantId="tenant-1"
      contractId="ct-1"
      contractNumber="045/2026"
      supplierId="sup-1"
      supplierName="Farmacêutica Brasil Ltda"
      showTestData={false}
      canOpenDocuments
      canOpenSupplier
      onOpenOriginal={onOpenOriginal}
    />,
  );
}

describe("ContractTimelinePanel", () => {
  beforeEach(prepararDados);

  it("mostra loading, agrupa por mês com o recente aberto e expande o antigo", async () => {
    renderizar();
    expect(screen.getByLabelText("Carregando linha do tempo do contrato")).toBeTruthy();

    expect(await screen.findByText(/Aditivo 1º Termo Aditivo/)).toBeTruthy();
    expect(screen.getByText(/registrado em 29\/12\/2026/)).toBeTruthy();
    expect(screen.getByText(/Alerta de vencimento enviado/)).toBeTruthy();
    expect(screen.getAllByText("por Ana Paula").length).toBeGreaterThan(0);
    // Mês antigo (criação do contrato) começa recolhido.
    expect(screen.queryByText(/cadastrado · vigência/)).toBeNull();
    const cabecalhos = screen
      .getAllByRole("button")
      .filter((botao) => botao.getAttribute("aria-expanded") !== null);
    expect(cabecalhos).toHaveLength(2);
    expect(cabecalhos[0]!.getAttribute("aria-expanded")).toBe("true");
    expect(cabecalhos[1]!.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(cabecalhos[1]!);
    expect(await screen.findByText(/cadastrado · vigência/)).toBeTruthy();
  });

  it("busca filtra, vazio é distinto e limpar restaura; link interno abre o objeto", async () => {
    const onOpenOriginal = vi.fn();
    renderizar(onOpenOriginal);
    expect(await screen.findByText(/Aditivo 1º Termo Aditivo/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Buscar na linha do tempo"), {
      target: { value: "termo inexistente" },
    });
    expect(
      await screen.findByText("Nenhum evento corresponde ao filtro e à busca aplicados."),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtro e busca" }));
    expect(await screen.findByText(/Aditivo 1º Termo Aditivo/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Ver histórico de aditivos" }));
    expect(onOpenOriginal).toHaveBeenCalledWith("aditivo");
  });

  it("sem a migration da Fase 3, alertas degradam sem derrubar a linha do tempo", async () => {
    estado.erroAlertas = {
      code: "PGRST202",
      message: "Could not find the function public.list_contract_expiry_alert_deliveries",
    };
    renderizar();
    expect(await screen.findByText(/Aditivo 1º Termo Aditivo/)).toBeTruthy();
    expect(screen.getByText(/alertas enviados \(aguardando migration da Fase 3\)/)).toBeTruthy();
    expect(screen.queryByText(/Alerta de vencimento enviado/)).toBeNull();
  });

  it("erro ao carregar o contrato mostra alerta próprio com nova tentativa", async () => {
    estado.contrato = null;
    renderizar();
    expect(
      await screen.findByText("Não foi possível carregar a linha do tempo deste contrato."),
    ).toBeTruthy();
    prepararDados();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    await waitFor(() => expect(screen.getByText(/Aditivo 1º Termo Aditivo/)).toBeTruthy());
  });
});
