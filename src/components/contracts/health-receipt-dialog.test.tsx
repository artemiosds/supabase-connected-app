import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { HealthReceiptDialog } from "./health-receipt-dialog";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe("HealthReceiptDialog", () => {
  const baseProps = {
    open: true,
    onOpenChange: vi.fn(),
    contratoNumero: "042/2026-FMS",
    fornecedorNome: "Distribuidora Norte Saúde Ltda",
    fornecedorCnpj: "12.345.678/0001-90",
    ordemNumero: "OF-2026/019",
    itensIniciais: [
      {
        description: "Insulina Humana NPH 100UI/mL",
        unit: "frasco",
        quantity: 100,
      },
    ],
  };

  it("renderiza dados do contrato, ordem de fornecimento e itens iniciais", () => {
    render(<HealthReceiptDialog {...baseProps} />);

    expect(
      screen.getByText(/Conferência & Termo de Recebimento \(Art\. 140\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText("042/2026-FMS")).toBeInTheDocument();
    expect(screen.getByText("OF-2026/019")).toBeInTheDocument();
    expect(screen.getByText(/Item 1: Insulina Humana NPH 100UI\/mL/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Resumo de Conformidade: 1 de 1 item\(ns\) aprovado/i),
    ).toBeInTheDocument();
  });

  it("permite alternar entre Termo Provisório e Termo Definitivo", () => {
    render(<HealthReceiptDialog {...baseProps} />);

    expect(
      screen.getByText(/Recebimento pelo responsável para efeito de posterior verificação/i),
    ).toBeInTheDocument();

    const tabDefinitivo = screen.getByRole("tab", {
      name: /Termo Definitivo/i,
    });
    fireEvent.mouseDown(tabDefinitivo);
    fireEvent.click(tabDefinitivo);

    expect(
      screen.getByText(/Atesto definitivo da conformidade com a especificação/i),
    ).toBeInTheDocument();
  });

  it("exibe alerta visual de desvio térmico ao inserir temperatura inadequada em produto refrigerado", () => {
    render(<HealthReceiptDialog {...baseProps} />);

    const storageSelect = screen.getByLabelText("Armazenamento");
    fireEvent.change(storageSelect, { target: { value: "refrigerado_2_a_8" } });

    const tempInput = screen.getByLabelText("Temp. (°C)");
    fireEvent.change(tempInput, { target: { value: "12" } });

    expect(
      screen.getAllByText(/Desvio térmico em item refrigerado \(12°C\)/i).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(/Resumo de Conformidade: 0 de 1 item\(ns\) aprovado/i),
    ).toBeInTheDocument();
  });

  it("valida preenchimento obrigatório e dispara onConcluir com os dados estruturados", () => {
    const onConcluir = vi.fn();
    const onOpenChange = vi.fn();

    render(
      <HealthReceiptDialog {...baseProps} onOpenChange={onOpenChange} onConcluir={onConcluir} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Confirmar & Emitir Termo/i }));
    expect(screen.getByText(/Informe o número da Nota Fiscal/i)).toBeInTheDocument();
    expect(onConcluir).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Número da Nota Fiscal/i), {
      target: { value: "NF-e 998877" },
    });
    fireEvent.change(screen.getByLabelText(/Fiscal Responsável/i), {
      target: { value: "Ana Paula Lima" },
    });
    fireEvent.change(screen.getByLabelText(/Matrícula/i), {
      target: { value: "MAT-550" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Confirmar & Emitir Termo/i }));

    expect(onConcluir).toHaveBeenCalledTimes(1);
    const payload = onConcluir.mock.calls[0]?.[0];
    expect(payload?.contractNumber).toBe("042/2026-FMS");
    expect(payload?.supplyOrderNumber).toBe("OF-2026/019");
    expect(payload?.invoiceNumber).toBe("NF-e 998877");
    expect(payload?.fiscalName).toBe("Ana Paula Lima");
    expect(payload?.fiscalRegistration).toBe("MAT-550");
    expect(payload?.termoType).toBe("provisorio");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
