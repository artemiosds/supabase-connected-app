import { exportarCsv, gerarCsv, type CsvColumn } from "./csv-export";
import type { ItemCriticoSugerido } from "./stock-replenishment-helper";

interface ItensCriticosCsvParams {
  numeroContrato: string;
  itensCriticos: ItemCriticoSugerido[];
}

const quantidade = new Intl.NumberFormat("pt-BR", {
  useGrouping: false,
  maximumFractionDigits: 4,
});
const percentual = new Intl.NumberFormat("pt-BR", {
  useGrouping: false,
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const valorUnitario = new Intl.NumberFormat("pt-BR", {
  useGrouping: false,
  minimumFractionDigits: 2,
  maximumFractionDigits: 10,
});

const colunas: readonly CsvColumn<ItemCriticoSugerido>[] = [
  { header: "Item", value: (item) => item.line_number },
  { header: "Descrição", value: (item) => item.description },
  { header: "Especificação", value: (item) => item.specification },
  { header: "Unidade", value: (item) => item.unit },
  { header: "Qtd Total", value: (item) => quantidade.format(item.quantity_total) },
  {
    header: "Saldo Disponível (%)",
    value: (item) => percentual.format(item.percentualDisponivel) + "%",
  },
  { header: "Nível", value: (item) => (item.nivel === "esgotado" ? "Esgotado" : "Crítico") },
  { header: "Valor Unitário (R$)", value: (item) => valorUnitario.format(item.unit_value) },
];

export function gerarCsvItensCriticos({ itensCriticos }: ItensCriticosCsvParams): string {
  return gerarCsv(colunas, itensCriticos);
}

export function baixarCsvItensCriticos({
  numeroContrato,
  itensCriticos,
}: ItensCriticosCsvParams): void {
  const numero =
    numeroContrato
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/gu, "")
      .replace(/[^a-zA-Z0-9_-]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 80) || "sem-numero";

  if (!exportarCsv(`itens-criticos-contrato-${numero}.csv`, colunas, itensCriticos)) {
    throw new Error("Download indisponível neste ambiente.");
  }
}
