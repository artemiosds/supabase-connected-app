import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractItemsBalance } from "@/components/contracts/contract-items-balance";

vi.setConfig({ testTimeout: 20000 });

const baixarCsvItensCriticos = vi.hoisted(() => vi.fn());
vi.mock("@/lib/critical-items-csv-export", () => ({ baixarCsvItensCriticos }));
vi.mock("@/hooks/use-tenant", () => ({
  useTenant: () => ({ selecionado: { id: "tenant-1", nome: "Secretaria" } }),
}));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ session: { user: { id: "user-1" } } }),
}));
vi.mock("@/components/contracts/supply-order-dialog", () => ({
  SupplyOrderDialog: () => <button>Emitir ordem de fornecimento</button>,
}));
vi.mock("@/components/contracts/nfe-conference-dialog", () => ({
  NfeConferenceDialog: () => null,
}));
vi.mock("@/components/contracts/stock-replenishment-dialog", () => ({
  StockReplenishmentDialog: () => null,
}));
vi.mock("@/components/contracts/health-receipt-dialog", () => ({
  HealthReceiptDialog: () => null,
}));
vi.mock("@/components/contracts/contract-items-import", () => ({
  ContractItemsImport: () => null,
}));
vi.mock("@/components/documents/document-viewer-sheet", () => ({
  DocumentViewerSheet: () => null,
}));

const item = {
  id: "item-1",
  line_number: 1,
  description: "Luva de procedimento",
  specification: "Tamanho M",
  unit: "UN",
  quantity_total: 100,
  unit_value: 2,
  total_value: 200,
};
const movement = {
  id: "mov-1",
  contract_item_id: "item-1",
  movement_type: "consumption",
  quantity: 85,
  unit_value_snapshot: 2,
  reason: "Entrega registrada",
  reference_number: "OF-001",
  reverses_movement_id: null,
  created_at: "2026-01-01T12:00:00Z",
};

vi.mock("@/lib/db", () => ({
  db: {
    from: (table: string) => {
      const query = {
        select: () => query,
        eq: () => query,
        in: () => query,
        order: () => query,
        range: () =>
          Promise.resolve({
            data: table === "contract_items" ? [item] : [movement],
            error: null,
          }),
      };
      return query;
    },
    rpc: () => Promise.resolve({ data: [{ can_update: true }], error: null }),
  },
  carregarTodasAsPaginas: async (
    consultar: (inicio: number, fim: number) => Promise<{ data: unknown[] }>,
  ) => (await consultar(0, 499)).data,
}));

const storageKey = "primus:contract-items-density";

function montar() {
  return render(
    <ContractItemsBalance
      contract={{
        id: "contract-1",
        number: "CT-001",
        total_value: 200,
        status: "vigente",
        end_date: "2099-12-31",
        process_id: null,
      }}
      tenantId="tenant-1"
      userId="user-1"
      autoOpen
    />,
  );
}

beforeEach(() => {
  localStorage.removeItem(storageKey);
});

afterEach(() => {
  cleanup();
  localStorage.removeItem(storageKey);
  vi.restoreAllMocks();
  baixarCsvItensCriticos.mockClear();
});

describe("Densidade de itens contratuais", () => {
  it("exibe o alternador com o modo confortável como padrão", async () => {
    montar();
    await screen.findByText("Luva de procedimento");
    expect(screen.getByRole("button", { name: "Confortável" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "Compacto" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(
      screen.queryByRole("table", { name: "Itens e saldos compactos" }),
    ).not.toBeInTheDocument();
  });

  it("alterna para a tabela compacta, preservando os dados e ações", async () => {
    montar();
    await screen.findByText("Luva de procedimento");
    fireEvent.click(screen.getByRole("button", { name: "Compacto" }));

    const tabela = screen.getByRole("table", { name: "Itens e saldos compactos" });
    expect(within(tabela).getAllByRole("columnheader")).toHaveLength(9);
    expect(within(tabela).getByText("Luva de procedimento")).toBeInTheDocument();
    expect(within(tabela).getByText("Tamanho M")).toBeInTheDocument();
    expect(within(tabela).getByText("Crítico")).toBeInTheDocument();
    expect(within(tabela).getByText("15%")).toBeInTheDocument();
    expect(within(tabela).getByRole("button", { name: "Editar item" })).toBeEnabled();
    fireEvent.click(within(tabela).getByRole("button", { name: "Lançar" }));
    expect(within(tabela).getByLabelText("Quantidade a consumir *")).toBeInTheDocument();
    fireEvent.click(within(tabela).getByRole("button", { name: "Histórico (1)" }));
    expect(within(tabela).getByText(/Entrega registrada/)).toBeInTheDocument();
    expect(within(tabela).getByRole("button", { name: "Estornar" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Ordens Emitidas (OFs)" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Emitir ordem de fornecimento" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Confortável" }));
    expect(
      screen.queryByRole("table", { name: "Itens e saldos compactos" }),
    ).not.toBeInTheDocument();
  });

  it("persiste a escolha e restaura a densidade ao reabrir", async () => {
    const primeira = montar();
    await screen.findByText("Luva de procedimento");
    fireEvent.click(screen.getByRole("button", { name: "Compacto" }));
    expect(localStorage.getItem(storageKey)).toBe("compacto");

    primeira.unmount();
    montar();
    expect(
      await screen.findByRole("table", { name: "Itens e saldos compactos" }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Confortável" }));
    expect(localStorage.getItem(storageKey)).toBe("confortavel");
  });

  it("usa o modo confortável quando a preferência é inválida", async () => {
    localStorage.setItem(storageKey, "invalido");
    montar();
    await screen.findByText("Luva de procedimento");
    expect(screen.getByRole("button", { name: "Confortável" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
  it("exporta itens críticos pelo sinal do menu contextual, sem botão solto", async () => {
    const props = {
      contract: {
        id: "contract-1",
        number: "CT-001",
        total_value: 200,
        status: "vigente",
        end_date: "2099-12-31",
        process_id: null,
      },
      tenantId: "tenant-1",
      userId: "user-1",
      autoOpen: true,
    };
    const { rerender } = render(<ContractItemsBalance {...props} exportCriticalItemsSignal={0} />);
    await screen.findByText("Luva de procedimento");
    expect(
      screen.queryByRole("button", { name: /Exportar itens críticos/ }),
    ).not.toBeInTheDocument();
    rerender(<ContractItemsBalance {...props} exportCriticalItemsSignal={1} />);
    await vi.waitFor(() => expect(baixarCsvItensCriticos).toHaveBeenCalledTimes(1));
    expect(baixarCsvItensCriticos.mock.calls[0]![0].numeroContrato).toBe("CT-001");
    expect(baixarCsvItensCriticos.mock.calls[0]![0].itensCriticos).toHaveLength(1);
  });
});
