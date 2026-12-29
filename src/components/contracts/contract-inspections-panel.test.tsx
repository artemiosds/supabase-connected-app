import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ContractInspectionsPanel } from "./contract-inspections-panel";

const {
  mockBaixarPdfTermo,
  mockBaixarPdfLivro,
  mockCarregarTodasAsPaginas,
  mockCarregarFeriados,
  mockToastSuccess,
  mockToastError,
} = vi.hoisted(() => ({
  mockBaixarPdfTermo: vi.fn(),
  mockBaixarPdfLivro: vi.fn(),
  mockCarregarTodasAsPaginas: vi.fn(),
  mockCarregarFeriados: vi.fn(),
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
}));

vi.mock("@/lib/contract-inspections-pdf-helper", () => ({
  baixarPdfTermoFiscalizacao: mockBaixarPdfTermo,
  baixarPdfLivroConsolidado: mockBaixarPdfLivro,
}));

vi.mock("@/lib/db", () => ({
  db: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({
          order: vi.fn(() => ({
            order: vi.fn(),
          })),
        })),
      })),
    })),
  },
  carregarTodasAsPaginas: mockCarregarTodasAsPaginas,
}));

vi.mock("@/lib/business-days", () => ({
  carregarConjuntoFeriados: mockCarregarFeriados,
}));

vi.mock("sonner", () => ({
  toast: {
    success: mockToastSuccess,
    error: mockToastError,
  },
}));

vi.mock("@/components/shared/public-intelligence-dialog", () => ({
  PublicIntelligenceDialog: () => <button type="button">Jurisprudência</button>,
}));

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (!Element.prototype.hasPointerCapture) {
    Element.prototype.hasPointerCapture = () => false;
  }
  if (!Element.prototype.setPointerCapture) {
    Element.prototype.setPointerCapture = () => {};
  }
  if (!Element.prototype.releasePointerCapture) {
    Element.prototype.releasePointerCapture = () => {};
  }
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = () => {};
  }
});

const contratosMock = [
  {
    id: "ct-1",
    number: "045/2026",
    object_description: "Fornecimento contínuo de medicamentos essenciais",
    supplier_name: "Farmacêutica Brasil Ltda",
    supplier_cnpj: "12.345.678/0001-90",
    responsible_name: "Ana Paula Lima",
    status: "ativo",
  },
  {
    id: "ct-2",
    number: "078/2026",
    object_description: "Manutenção preventiva de frota",
    supplier_name: "Oficina Central ME",
    supplier_cnpj: "98.765.432/0001-10",
    responsible_name: "Carlos Eduardo",
    status: "ativo",
  },
];

const registrosMock = [
  {
    id: "reg-1",
    contract_id: "ct-1",
    record_number: "NOTIF-001/2026",
    record_type: "notificacao",
    severity: "atencao",
    status: "aguardando_defesa",
    title: "Atraso parcial na entrega do lote 04",
    description: "Entrega realizada com 5 dias de atraso em relação ao cronograma.",
    legal_basis: "Art. 117 da Lei nº 14.133/2021",
    occurred_at: "2026-10-10",
    inspector_name: "Ana Paula Lima",
    defense_deadline: "2026-10-17",
    supplier_response: null,
    resolved_at: null,
    resolution_notes: null,
    created_at: "2026-10-10T10:00:00Z",
  },
  {
    id: "reg-2",
    contract_id: "ct-2",
    record_number: "VIST-001/2026",
    record_type: "vistoria",
    severity: "informativa",
    status: "registrada",
    title: "Vistoria mensal de oficina",
    description: "Instalações e ferramental em conformidade.",
    legal_basis: "Art. 117 da Lei nº 14.133/2021",
    occurred_at: "2026-10-12",
    inspector_name: "Carlos Eduardo",
    defense_deadline: null,
    supplier_response: null,
    resolved_at: null,
    resolution_notes: null,
    created_at: "2026-10-12T10:00:00Z",
  },
];

const baseProps = {
  tenantId: "tenant-1",
  userId: "user-1",
  orgaoNome: "Secretaria Municipal de Saúde",
  busca: "",
  contratos: contratosMock,
};

describe("ContractInspectionsPanel — Emissão de PDF Timbrado (Art. 117)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCarregarTodasAsPaginas.mockResolvedValue(registrosMock);
    mockCarregarFeriados.mockResolvedValue([]);
    mockBaixarPdfTermo.mockResolvedValue(undefined);
    mockBaixarPdfLivro.mockResolvedValue(undefined);
  });

  it("oferece o Livro em PDF (Art. 117) no menu Exportar e o botão Termo PDF em cada card", async () => {
    render(<ContractInspectionsPanel {...baseProps} />);

    await waitFor(() => {
      expect(screen.getByText("Atraso parcial na entrega do lote 04")).toBeInTheDocument();
    });

    expect(screen.getAllByRole("button", { name: /Termo PDF/i })).toHaveLength(2);
    fireEvent.keyDown(screen.getByRole("button", { name: /Exportar relatório/i }), {
      key: "ArrowDown",
    });
    expect(
      await screen.findByRole("menuitem", { name: /Livro em PDF \(Art\. 117\)/i }),
    ).toBeInTheDocument();
  });

  it("emite PDF individual timbrado ao clicar em Termo PDF de um registro", async () => {
    render(<ContractInspectionsPanel {...baseProps} />);

    await waitFor(() => {
      expect(screen.getByText("Atraso parcial na entrega do lote 04")).toBeInTheDocument();
    });

    const botoesTermo = screen.getAllByRole("button", { name: /Termo PDF/i });
    fireEvent.click(botoesTermo[0]!);

    await waitFor(() => {
      expect(mockBaixarPdfTermo).toHaveBeenCalledTimes(1);
    });

    expect(mockBaixarPdfTermo).toHaveBeenCalledWith(
      expect.objectContaining({
        registroNumero: "NOTIF-001/2026",
        tipo: "notificacao",
        contratoNumero: "045/2026",
        fornecedorNome: "Farmacêutica Brasil Ltda",
        fornecedorCnpj: "12.345.678/0001-90",
        fiscalNome: "Ana Paula Lima",
      }),
      {
        tenantId: "tenant-1",
        tenantName: "Secretaria Municipal de Saúde",
      },
    );
    expect(mockToastSuccess).toHaveBeenCalledWith("Termo em PDF timbrado gerado com sucesso.");
  });

  it("orienta selecionar contrato específico ao clicar em Livro em PDF sem filtro", async () => {
    render(<ContractInspectionsPanel {...baseProps} />);

    await waitFor(() => {
      expect(screen.getByText("Atraso parcial na entrega do lote 04")).toBeInTheDocument();
    });

    fireEvent.keyDown(screen.getByRole("button", { name: /Exportar relatório/i }), {
      key: "ArrowDown",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Livro em PDF \(Art\. 117\)/i }));

    expect(mockBaixarPdfLivro).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith(
      "Selecione um contrato específico no filtro para emitir o Livro Consolidado em PDF.",
    );
  });

  it("emite Livro Digital Consolidado apenas com os registros do contrato selecionado", async () => {
    render(<ContractInspectionsPanel {...baseProps} />);

    await waitFor(() => {
      expect(screen.getByText("Atraso parcial na entrega do lote 04")).toBeInTheDocument();
    });

    const filtroContratoTrigger = screen.getByRole("combobox", { name: "Filtrar por contrato" });
    fireEvent.click(filtroContratoTrigger);

    const opcaoContrato = await screen.findByRole("option", {
      name: /045\/2026 — Farmacêutica Brasil Ltda/i,
    });
    fireEvent.click(opcaoContrato);

    fireEvent.keyDown(screen.getByRole("button", { name: /Exportar relatório/i }), {
      key: "ArrowDown",
    });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Livro em PDF \(Art\. 117\)/i }));

    await waitFor(() => {
      expect(mockBaixarPdfLivro).toHaveBeenCalledTimes(1);
    });

    expect(mockBaixarPdfLivro).toHaveBeenCalledWith(
      expect.objectContaining({
        contratoNumero: "045/2026",
        contratoObjeto: "Fornecimento contínuo de medicamentos essenciais",
        fornecedorNome: "Farmacêutica Brasil Ltda",
        fornecedorCnpj: "12.345.678/0001-90",
        fiscalTitularNome: "Ana Paula Lima",
        registros: [
          expect.objectContaining({
            registroNumero: "NOTIF-001/2026",
          }),
        ],
      }),
      {
        tenantId: "tenant-1",
        tenantName: "Secretaria Municipal de Saúde",
      },
    );
    expect(mockToastSuccess).toHaveBeenCalledWith(
      "Livro Digital de Fiscalização em PDF timbrado gerado com sucesso.",
    );
  });
});
