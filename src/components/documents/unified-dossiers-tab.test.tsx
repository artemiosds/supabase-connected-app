import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UnifiedDossiersTab } from "./unified-dossiers-tab";
import type { OfficialDossierItem } from "@/lib/unified-dossier-helper";

const MOCK_ITEMS: OfficialDossierItem[] = [
  {
    id: "proc-1",
    type: "processo",
    title: "Aquisição de Medicamentos Básicos",
    referenceNumber: "PE-010/2026",
    category: "Processos",
    date: "2026-04-12",
    responsibleName: "Ana Paula",
    badgeLabel: "TCE",
    badgeVariant: "default",
    summary: "Autos do processo licitatório com pesquisa BPS.",
  },
  {
    id: "cont-1",
    type: "contrato",
    title: "Contrato de Oxigênio Medicinal",
    referenceNumber: "CT-022/2026",
    category: "Contratos",
    date: "2026-05-15",
    responsibleName: "Carlos Silva",
    badgeLabel: "Vigente",
    badgeVariant: "secondary",
    summary: "Fornecimento hospitalar contínuo com aditivo.",
  },
  {
    id: "saude-1",
    type: "parecer_saude",
    title: "Parecer Técnico FMS Oriximiná",
    referenceNumber: "SIOPS-1505304",
    category: "Saúde & FMS",
    date: "2026-06-01",
    badgeLabel: "EC 29",
    badgeVariant: "outline",
    summary: "Conformidade ASPS e blocos FNS.",
  },
];

describe("UnifiedDossiersTab", () => {
  it("renderiza os contadores por tipo e todos os cards iniciais", () => {
    render(<UnifiedDossiersTab itens={MOCK_ITEMS} />);

    expect(screen.getByRole("button", { name: /Todos\s*3/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Processos\s*1/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Contratos\s*1/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Saúde \/ FMS\s*1/i })).toBeInTheDocument();
    expect(screen.getByText("Aquisição de Medicamentos Básicos")).toBeInTheDocument();
    expect(screen.getByText("Contrato de Oxigênio Medicinal")).toBeInTheDocument();
    expect(screen.getByText("Parecer Técnico FMS Oriximiná")).toBeInTheDocument();
  });

  it("filtra em tempo real pela busca textual e exibe EmptyState quando não encontra nada", () => {
    render(<UnifiedDossiersTab itens={MOCK_ITEMS} />);

    const input = screen.getByLabelText("Buscar dossiê oficial");
    fireEvent.change(input, { target: { value: "Oxigênio" } });

    expect(screen.getByText("Contrato de Oxigênio Medicinal")).toBeInTheDocument();
    expect(screen.queryByText("Aquisição de Medicamentos Básicos")).not.toBeInTheDocument();

    fireEvent.change(input, { target: { value: "termo-inexistente-xyz" } });
    expect(screen.getByText("Nenhuma peça oficial encontrada")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Limpar filtros" })).toBeInTheDocument();
  });

  it("filtra ao clicar no botão de tipo e restaura ao clicar em Limpar", () => {
    render(<UnifiedDossiersTab itens={MOCK_ITEMS} />);

    fireEvent.click(screen.getByRole("button", { name: /Saúde \/ FMS/i }));

    expect(screen.getByText("Parecer Técnico FMS Oriximiná")).toBeInTheDocument();
    expect(screen.queryByText("Contrato de Oxigênio Medicinal")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Limpar/i }));

    expect(screen.getByText("Contrato de Oxigênio Medicinal")).toBeInTheDocument();
    expect(screen.getByText("Aquisição de Medicamentos Básicos")).toBeInTheDocument();
  });

  it("dispara onVisualizarItem ao clicar em Detalhes do card", () => {
    const onVisualizarItem = vi.fn();
    render(<UnifiedDossiersTab itens={MOCK_ITEMS} onVisualizarItem={onVisualizarItem} />);

    const botoes = screen.getAllByRole("button", { name: "Detalhes" });
    fireEvent.click(botoes[0]!);

    expect(onVisualizarItem).toHaveBeenCalledTimes(1);
    expect(onVisualizarItem).toHaveBeenCalledWith(
      expect.objectContaining({ id: "saude-1", type: "parecer_saude" }),
    );
  });

  it("dispara onBaixarPdf ao clicar em Baixar PDF do card", () => {
    const onBaixarPdf = vi.fn();
    render(<UnifiedDossiersTab itens={MOCK_ITEMS} onBaixarPdf={onBaixarPdf} />);

    const botoes = screen.getAllByRole("button", { name: /Baixar PDF/i });
    fireEvent.click(botoes[0]!);

    expect(onBaixarPdf).toHaveBeenCalledTimes(1);
    expect(onBaixarPdf).toHaveBeenCalledWith(
      expect.objectContaining({ id: "saude-1", type: "parecer_saude" }),
    );
  });

  it("exibe estado de carregamento e desabilita o botão quando gerandoPdfId corresponde ao item", () => {
    const onBaixarPdf = vi.fn();
    render(
      <UnifiedDossiersTab itens={MOCK_ITEMS} onBaixarPdf={onBaixarPdf} gerandoPdfId="saude-1" />,
    );

    const botaoGerando = screen.getByRole("button", { name: /Gerando\.\.\./i });
    expect(botaoGerando).toBeDisabled();
    expect(screen.getAllByRole("button", { name: /Baixar PDF/i })).toHaveLength(2);
  });
});
