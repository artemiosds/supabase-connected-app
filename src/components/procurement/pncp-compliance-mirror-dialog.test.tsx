import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi, beforeEach } from "vitest";
import { PncpComplianceMirrorDialog } from "./pncp-compliance-mirror-dialog";

const mockEqId = vi.fn().mockResolvedValue({ error: null });
const mockEqTenant = vi.fn(() => ({ eq: mockEqId }));
const mockUpdate = vi.fn((_payload: unknown) => ({ eq: mockEqTenant }));
const mockFrom = vi.fn((_table: string) => ({ update: mockUpdate }));

vi.mock("@/lib/db", () => ({
  db: {
    from: (table: string) => mockFrom(table),
  },
}));

describe("PncpComplianceMirrorDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("renderiza contrato publicado com Número de Controle PNCP e link externo ativo", () => {
    render(
      <PncpComplianceMirrorDialog
        open={true}
        onOpenChange={vi.fn()}
        tenantId="tenant-1"
        tenantName="FMS Oriximiná"
        tipo="contrato"
        dados={{
          id: "ct-1",
          numero: "CT-042/2026",
          objeto: "Fornecimento de medicamentos básicos",
          modalidade: "Pregão Eletrônico",
          instrumentoTipo: "contrato",
          dataAssinatura: "2026-10-01",
          status: "vigente",
          pncpControlNumber: "1505304-2-000012/2026",
          pncpPublishedAt: "2026-10-05T10:00:00Z",
          pncpUrl: "https://pncp.gov.br/app/contratos/1505304-2-000012-2026",
          pncpEnvironment: "producao",
        }}
      />,
    );

    expect(screen.getByText("Publicado no PNCP")).toBeInTheDocument();
    expect(screen.getByText("1505304-2-000012/2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Acessar no Portal PNCP/i })).toHaveAttribute(
      "href",
      "https://pncp.gov.br/app/contratos/1505304-2-000012-2026",
    );
  });

  it("renderiza contrato em prazo legal (8 dias úteis restantes) com cálculo do Art. 94, I", () => {
    // 2026-11-02 + 20 dias úteis = 2026-11-30; ref 2026-11-18 -> 8 dias úteis restantes
    render(
      <PncpComplianceMirrorDialog
        open={true}
        onOpenChange={vi.fn()}
        tenantId="tenant-1"
        tenantName="FMS Oriximiná"
        tipo="contrato"
        dataReferenciaISO="2026-11-18"
        dados={{
          id: "ct-2",
          numero: "CT-043/2026",
          objeto: "Oxigênio medicinal",
          modalidade: "Pregão Eletrônico",
          instrumentoTipo: "contrato",
          dataAssinatura: "2026-11-02",
          status: "vigente",
          pncpControlNumber: null,
          pncpPublishedAt: null,
        }}
      />,
    );

    expect(screen.getByText("No Prazo Legal")).toBeInTheDocument();
    expect(screen.getByText(/Art\. 94, I da Lei 14\.133\/2021/i)).toBeInTheDocument();
    expect(screen.getAllByText(/20 dias úteis/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/8 dia\(s\) úteis/i)).toBeInTheDocument();
  });

  it("renderiza contrato em atraso crítico com banner de alerta de eficácia jurídica", () => {
    render(
      <PncpComplianceMirrorDialog
        open={true}
        onOpenChange={vi.fn()}
        tenantId="tenant-1"
        tenantName="FMS Oriximiná"
        tipo="contrato"
        dataReferenciaISO="2026-11-20"
        dados={{
          id: "ct-3",
          numero: "CT-044/2026",
          objeto: "Insumos laboratoriais",
          modalidade: "Dispensa de Licitação",
          instrumentoTipo: "contrato",
          dataAssinatura: "2026-11-02",
          status: "vigente",
          pncpControlNumber: null,
          pncpPublishedAt: null,
        }}
      />,
    );

    expect(screen.getByText("Atraso Crítico (Art. 94)")).toBeInTheDocument();
    expect(screen.getByText(/Risco de Ineficácia Jurídica/i)).toBeInTheDocument();
    expect(
      screen.getByText(/condição indispensável para a eficácia do contrato/i),
    ).toBeInTheDocument();
  });

  it("permite registrar manualmente o número de controle e atualiza o banco filtrando por tenant_id e id", async () => {
    const onAtualizado = vi.fn();

    render(
      <PncpComplianceMirrorDialog
        open={true}
        onOpenChange={vi.fn()}
        tenantId="tenant-abc"
        tenantName="FMS Oriximiná"
        tipo="contrato"
        dataReferenciaISO="2026-11-10"
        onAtualizado={onAtualizado}
        dados={{
          id: "ct-99",
          numero: "CT-099/2026",
          objeto: "Material médico-hospitalar",
          modalidade: "Pregão Eletrônico",
          instrumentoTipo: "contrato",
          dataAssinatura: "2026-11-02",
          status: "vigente",
          pncpControlNumber: null,
          pncpPublishedAt: null,
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText(/Número de Controle PNCP/i), {
      target: { value: "1505304-2-000099/2026" },
    });
    fireEvent.change(screen.getByLabelText(/Link no Portal PNCP/i), {
      target: { value: "https://pncp.gov.br/app/contratos/99" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Salvar Registro PNCP/i }));

    await waitFor(() => {
      expect(mockFrom).toHaveBeenCalledWith("contracts");
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          pncp_control_number: "1505304-2-000099/2026",
          pncp_url: "https://pncp.gov.br/app/contratos/99",
        }),
      );
      expect(mockEqTenant).toHaveBeenCalledWith("tenant_id", "tenant-abc");
      expect(mockEqId).toHaveBeenCalledWith("id", "ct-99");
      expect(onAtualizado).toHaveBeenCalledTimes(1);
    });
  });
});
