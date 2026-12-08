import { exportarCsv, gerarCsv, type CsvColumn } from "@/lib/csv-export";
import { dataHojeLocalISO, formatarData } from "@/lib/contratacao";
import { getSanctionDisplayStatus, type SanctionDisplayStatus } from "@/lib/supplier-sanctions";

interface SancaoCsv {
  id: string;
  measure: string;
  reference_number: string | null;
  legal_basis: string | null;
  start_date: string;
  end_date: string | null;
  status: string;
  reason: string;
}

interface HistoricoSancoesCsvParams {
  fornecedor: { legal_name: string; cnpj: string };
  sancoes: SancaoCsv[];
  hojeIso?: string;
}

const situacoes: Record<SanctionDisplayStatus, string> = {
  vigente: "Vigente",
  encerrada: "Expirada",
  revogada: "Revogada",
  programada: "Programada",
};

function colunasHistorico(
  fornecedor: HistoricoSancoesCsvParams["fornecedor"],
  hojeIso: string,
): readonly CsvColumn<SancaoCsv>[] {
  return [
    { header: "Fornecedor", value: () => fornecedor.legal_name },
    { header: "CNPJ", value: () => fornecedor.cnpj },
    { header: "Medida Aplicada", value: (sancao) => sancao.measure },
    { header: "Ato/Processo", value: (sancao) => sancao.reference_number },
    { header: "Fundamento Legal", value: (sancao) => sancao.legal_basis },
    { header: "Início Vigência", value: (sancao) => formatarData(sancao.start_date) },
    {
      header: "Fim Vigência",
      value: (sancao) => (sancao.end_date ? formatarData(sancao.end_date) : "Indeterminado"),
    },
    {
      header: "Situação",
      value: (sancao) => situacoes[getSanctionDisplayStatus(sancao, hojeIso)],
    },
    { header: "Motivo Detalhado", value: (sancao) => sancao.reason },
  ];
}

export function gerarCsvHistoricoSancoes({
  fornecedor,
  sancoes,
  hojeIso = dataHojeLocalISO(),
}: HistoricoSancoesCsvParams): string {
  return gerarCsv(colunasHistorico(fornecedor, hojeIso), sancoes);
}

export function baixarCsvHistoricoSancoes({
  fornecedor,
  sancoes,
  hojeIso = dataHojeLocalISO(),
}: HistoricoSancoesCsvParams): void {
  const cnpjNormalizado = fornecedor.cnpj.replace(/[./\s-]/gu, "");
  // Para CNPJ alfanumérico ou ausente, usa o nome em vez de um identificador truncado.
  const identificador =
    (/^\d{14}$/u.test(cnpjNormalizado) ? cnpjNormalizado : "") ||
    fornecedor.legal_name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/gu, "")
      .replace(/[^a-zA-Z0-9_-]+/gu, "-")
      .replace(/^-+|-+$/gu, "")
      .slice(0, 80) ||
    "fornecedor";

  if (
    !exportarCsv(`sancoes-${identificador}.csv`, colunasHistorico(fornecedor, hojeIso), sancoes)
  ) {
    throw new Error("Download indisponível neste ambiente.");
  }
}
