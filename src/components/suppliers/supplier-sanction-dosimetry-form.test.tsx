import { fireEvent, render, screen } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { SupplierSanctionDosimetryForm } from "./supplier-sanction-dosimetry-form";

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === "undefined") {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

describe("SupplierSanctionDosimetryForm", () => {
  it("renderiza os campos de tipo de sanção, gravidade e destaque da rede de saúde", () => {
    render(
      <SupplierSanctionDosimetryForm onApplyDosimetry={vi.fn()} contractValueSuggestion={100000} />,
    );

    expect(screen.getByText(/Calculadora de Dosimetria \(Art\. 156/i)).toBeInTheDocument();
    expect(screen.getByLabelText("Tipo de Sanção")).toBeInTheDocument();
    expect(screen.getByLabelText("Gravidade da Infração")).toBeInTheDocument();
    expect(
      screen.getByText(/Impacto na Rede Municipal de Saúde \/ Risco de Desabastecimento/i),
    ).toBeInTheDocument();
  });

  it("calcula e exibe multa atualizada ao alterar valor contratual e selecionar agravante de saúde", () => {
    render(
      <SupplierSanctionDosimetryForm onApplyDosimetry={vi.fn()} contractValueSuggestion={100000} />,
    );

    fireEvent.change(screen.getByLabelText("Valor Contratual Base (R$)"), {
      target: { value: "200000" },
    });

    const agravanteSaude = screen.getByText(
      /Impacto na Rede Municipal de Saúde \/ Risco de Desabastecimento/i,
    );
    fireEvent.click(agravanteSaude);

    // Gravidade média (8%) + impacto saúde (+6%) = 14% de R$ 200.000 = R$ 28.000,00
    expect(screen.getByText("14,00%")).toBeInTheDocument();
    expect(screen.getByText(/28\.000,00/)).toBeInTheDocument();
  });

  it("dispara onApplyDosimetry com os valores formatados de medida, fundamento legal, motivo e data fim", () => {
    const onApplyDosimetry = vi.fn();

    render(
      <SupplierSanctionDosimetryForm
        onApplyDosimetry={onApplyDosimetry}
        contractValueSuggestion={100000}
        startDate="2026-12-01"
      />,
    );

    fireEvent.change(screen.getByLabelText("Tipo de Sanção"), {
      target: { value: "impedimento_licitar" },
    });
    fireEvent.change(screen.getByLabelText("Gravidade da Infração"), {
      target: { value: "media" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Aplicar Dosimetria ao Registro/i }));

    expect(onApplyDosimetry).toHaveBeenCalledTimes(1);
    const arg = onApplyDosimetry.mock.calls[0]?.[0];
    expect(arg?.measure).toContain("Impedimento de Licitar e Contratar");
    expect(arg?.measure).toContain("12 meses");
    expect(arg?.legal_basis).toContain("Art. 156, inciso III e § 4º");
    expect(arg?.reason).toContain("DOSIMETRIA SANCIONATÓRIA");
    expect(arg?.endDate).toBe("2027-12-01");
  });
});
