import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PriceCleansingDialog } from "./price-cleansing-dialog";
import type { MatrixItem, MatrixQuote } from "@/lib/price-matrix-helper";

const SAMPLE_ITEM: MatrixItem = {
  id: "item-1",
  line_number: 1,
  description: "Dipirona Sódica 500mg Comprimido",
  unit: "cx",
  quantity: 100,
};

function makeQuote(id: string, sourceName: string, unitPrice: number): MatrixQuote {
  return {
    id,
    procurement_item_id: "item-1",
    source_name: sourceName,
    source_type: "painel_precos",
    quoted_at: "2026-11-10",
    quantity: 100,
    unit_price: unitPrice,
    delivery_cost: 0,
    total_price: unitPrice * 100,
    selected_for_estimate: true,
    is_active: true,
  };
}

describe("PriceCleansingDialog", () => {
  const quotes: MatrixQuote[] = [
    makeQuote("q1", "BPS Ministério da Saúde", 10),
    makeQuote("q2", "PNCP Pregão Municipal", 11),
    makeQuote("q3", "Banco de Preços Regional", 10.5),
    makeQuote("q4", "Fornecedor Alfa", 12),
    makeQuote("q5", "Fornecedor Beta (Discrepante)", 95),
  ];

  it("renderiza as amostras do item e identifica corretamente outlier superior e válidas", () => {
    render(
      <PriceCleansingDialog
        open={true}
        onOpenChange={vi.fn()}
        item={SAMPLE_ITEM}
        quotes={quotes}
      />,
    );

    expect(screen.getByText(/Saneamento Estatístico de Preços/i)).toBeInTheDocument();
    expect(screen.getByText(/Dipirona Sódica 500mg Comprimido/i)).toBeInTheDocument();
    expect(screen.getByText("BPS Ministério da Saúde")).toBeInTheDocument();
    expect(screen.getByText("Fornecedor Beta (Discrepante)")).toBeInTheDocument();
    expect(screen.getByText("Outlier Superior")).toBeInTheDocument();
    expect(screen.getAllByText("Válida")).toHaveLength(4);
  });

  it("exibe comparativo Cesta Bruta vs Cesta Saneada com Preço de Referência Sugerido", () => {
    render(
      <PriceCleansingDialog
        open={true}
        onOpenChange={vi.fn()}
        item={SAMPLE_ITEM}
        quotes={quotes}
      />,
    );

    expect(screen.getByText("Cesta Bruta")).toBeInTheDocument();
    expect(screen.getByText("Cesta Saneada")).toBeInTheDocument();
    expect(screen.getByText("5 amostra(s)")).toBeInTheDocument();
    expect(screen.getByText("4 amostra(s)")).toBeInTheDocument();
    expect(screen.getByText(/Mediana da Cesta Saneada/i)).toBeInTheDocument();
    expect(screen.getAllByText(/10,75/).length).toBeGreaterThan(0);
  });

  it("exibe fundamentação jurídica e copia justificativa para área de transferência", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: { writeText },
    });

    render(
      <PriceCleansingDialog
        open={true}
        onOpenChange={vi.fn()}
        item={SAMPLE_ITEM}
        quotes={quotes}
      />,
    );

    expect(
      screen.getByText(/Lei nº 14\.133\/2021 c\/c Arts\. 3º e 6º da IN SEGES\/ME nº 65\/2021/i),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Copiar Justificativa Técnica/i }));

    await waitFor(() => {
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText.mock.calls[0]?.[0]).toContain("14.133/2021");
    });
  });
});
