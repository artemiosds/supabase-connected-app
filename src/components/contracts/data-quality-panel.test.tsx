import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DataQualityPanel } from "./data-quality-panel";
import { calcularQualidadeDados, type EntradaQualidadeDados } from "@/lib/data-quality";

const hoje = new Date(2026, 11, 9);

const entradaBase: EntradaQualidadeDados = {
  contratos: [
    {
      id: "c1",
      number: "045/2026",
      supplier_id: "s1",
      status: "vigente",
      start_date: "2026-01-05",
      end_date: "2027-01-04",
      total_value: 10000,
      modality: "pregao",
      instrument_type: "contrato",
      manager_user_id: "gestor-1",
      inspector_user_id: null,
      manager_name: "Gestora Um",
      inspector_name: null,
      pncp_control_number: "PNCP-1",
      pncp_published_at: "2026-01-20",
    },
    {
      id: "c2",
      number: "046/2026",
      supplier_id: "s1",
      status: "vigente",
      start_date: "2026-01-05",
      end_date: "2026-11-30",
      total_value: 5000,
      modality: "pregao",
      instrument_type: "contrato",
      manager_user_id: "gestor-2",
      inspector_user_id: "fiscal-2",
      manager_name: "Gestor Dois",
      inspector_name: "Fiscal Dois",
      pncp_control_number: "PNCP-2",
      pncp_published_at: "2026-01-20",
    },
  ],
  fornecedores: [{ id: "s1", legal_name: "Fornecedor Exemplo LTDA", trade_name: null }],
  aditivos: [],
  minutasAditivos: [],
  empenhos: [
    { contract_id: "c1", amount: 10000, status: "active" },
    { contract_id: "c2", amount: 5000, status: "active" },
  ],
  documentosFornecedor: [],
  itensContrato: [],
  movimentacoesItens: [],
  providenciasRenovacao: [],
  hoje,
};

describe("painel de qualidade de dados", () => {
  it("agrupa por tipo com contagens, responsável, prazo, link e ação rápida", () => {
    const onAcao = vi.fn();
    render(
      <DataQualityPanel
        resultado={calcularQualidadeDados(entradaBase)}
        loading={false}
        erro={null}
        userId="gestor-1"
        onRecalcular={() => {}}
        onAcao={onAcao}
      />,
    );
    expect(screen.getByRole("button", { name: /Todos os tipos \(2\)/ })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /sem fiscal vinculado \(1\)/i })).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: /vencido sem renovação registrada \(1\)/i }),
    ).toBeTruthy();
    expect(screen.getByText(/Responsável sugerido: Gestor — Gestora Um/)).toBeTruthy();
    expect(screen.getAllByText(/Prazo sugerido:/).length).toBeGreaterThan(0);
    const link = screen.getByRole("link", { name: /Contrato nº 045\/2026/ });
    expect(link.getAttribute("href")).toBe("/contratos?contrato=c1");
    fireEvent.click(screen.getByRole("button", { name: "Vincular fiscal" }));
    expect(onAcao).toHaveBeenCalledWith(expect.objectContaining({ tipo: "sem_fiscal" }));
  });

  it("filtro de responsabilidade mostra só a fila do usuário", () => {
    render(
      <DataQualityPanel
        resultado={calcularQualidadeDados(entradaBase)}
        loading={false}
        erro={null}
        userId="gestor-1"
        onRecalcular={() => {}}
        onAcao={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Somente sob minha responsabilidade" }));
    expect(screen.getByText(/Exibindo 1 de 2/)).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /vencido sem renovação/i })).toBeNull();
  });

  it("loading, erro, parcial e vazio são estados distintos", () => {
    const { rerender } = render(
      <DataQualityPanel
        resultado={null}
        loading
        erro={null}
        onRecalcular={() => {}}
        onAcao={() => {}}
      />,
    );
    expect(screen.getByText(/Calculando a fila/)).toBeTruthy();

    rerender(
      <DataQualityPanel
        resultado={null}
        loading={false}
        erro="Falha de rede."
        onRecalcular={() => {}}
        onAcao={() => {}}
      />,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(screen.getByText(/Nenhuma pendência foi descartada/)).toBeTruthy();

    rerender(
      <DataQualityPanel
        resultado={calcularQualidadeDados({ ...entradaBase, empenhos: null })}
        loading={false}
        erro={null}
        onRecalcular={() => {}}
        onAcao={() => {}}
      />,
    );
    expect(screen.getByText(/Cálculo parcial/)).toBeTruthy();

    rerender(
      <DataQualityPanel
        resultado={calcularQualidadeDados({
          ...entradaBase,
          contratos: [
            {
              ...entradaBase.contratos[0]!,
              inspector_user_id: "fiscal-1",
              inspector_name: "Fiscal Um",
            },
          ],
        })}
        loading={false}
        erro={null}
        onRecalcular={() => {}}
        onAcao={() => {}}
      />,
    );
    expect(screen.getByText("Nenhuma pendência de qualidade de dados")).toBeTruthy();
  });

  it("ação negada por permissão aparece desabilitada com o motivo", () => {
    render(
      <DataQualityPanel
        resultado={calcularQualidadeDados(entradaBase)}
        loading={false}
        erro={null}
        onRecalcular={() => {}}
        onAcao={() => {}}
        acaoDesabilitada={(item) =>
          item.acao.kind === "editar_contrato" ? "Sem permissão contracts:update." : null
        }
      />,
    );
    const botao = screen.getByRole("button", { name: "Vincular fiscal" }) as HTMLButtonElement;
    expect(botao.disabled).toBe(true);
    expect(screen.getByText("Sem permissão contracts:update.")).toBeTruthy();
  });
});
