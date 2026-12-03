// =============================================================================
// supplier-regularity-cover-pdf-helper.ts — Capa Consolidada de Certidões (PDF)
// Inspirado em certidoes-do-fornecedor · Art. 68 da Lei 14.133/2021 — Primus Gestão
// =============================================================================

import { formatarCnpj } from "./cnpj";
import { formatarData } from "./contratacao";
import { rotuloStatusRegularidade, type SupplierRegularityCheck } from "./supplier-regularity";
import { calcularCnpjMatriz, ehCnpjFilial } from "./supplier-regularity-lookup";

export interface SupplierRegularityCoverPayload {
  tenantName: string;
  supplierName: string;
  supplierCnpj: string;
  checks: SupplierRegularityCheck[];
  pdfHashes?: Array<{ fileName: string; sha256: string; sourceLabel?: string }>;
  generatedAt?: Date;
  referenceDateIso?: string;
}

function safeText(value: string | null | undefined, fallback = "—"): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : fallback;
}

function formatDateTimePtBr(date: Date | undefined): string {
  const target = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
  })
    .format(target)
    .replace(/[\u00a0\u202f]/g, " ");
}

function todayIso(date: Date | undefined): string {
  const target = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, "0");
  const d = String(target.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function buildSupplierRegularityCoverText(payload: SupplierRegularityCoverPayload): string {
  const tenantName = safeText(payload.tenantName, "Secretaria Municipal de Saúde");
  const supplierName = safeText(payload.supplierName, "Fornecedor não identificado");
  const cnpjFormatado = formatarCnpj(payload.supplierCnpj);
  const isFilial = ehCnpjFilial(payload.supplierCnpj);
  const matrizDigits = calcularCnpjMatriz(payload.supplierCnpj);
  const matrizInfo = isFilial
    ? `Filial (Matriz vinculada para CND Federal RFB/PGFN: ${matrizDigits ? formatarCnpj(matrizDigits) : "—"})`
    : "Matriz";
  const emitidoEm = formatDateTimePtBr(payload.generatedAt);
  const hoje = payload.referenceDateIso ?? todayIso(payload.generatedAt);

  const checks = payload.checks ?? [];
  const regulares = checks.filter((c) => c.status === "regular").length;
  const irregulares = checks.filter((c) => c.status === "irregular" || c.requires_action).length;
  const vencidas = checks.filter((c) => c.valid_until && c.valid_until < hoje).length;

  const linhas: string[] = [
    "CAPA CONSOLIDADA DE REGULARIDADE FISCAL, SOCIAL E TRABALHISTA",
    "Instrução Processual — Art. 68 da Lei Federal nº 14.133/2021",
    "",
    "1. IDENTIFICAÇÃO DA SECRETARIA E DO FORNECEDOR",
    `Órgão / Secretaria: ${tenantName}`,
    `Razão Social: ${supplierName}`,
    `CNPJ Consultado: ${cnpjFormatado}`,
    `Enquadramento Estabelecimento: ${matrizInfo}`,
    `Data/Hora da Consolidação: ${emitidoEm}`,
    "",
    "2. RESUMO DAS VERIFICAÇÕES REGISTRADAS",
    `Total de Fontes/Certidões Registradas: ${checks.length}`,
    `Regulares / Nada Consta: ${regulares}`,
    `Irregulares ou Exigem Providência: ${irregulares}`,
    `Certidões com Validade Expirada (ref. ${formatarData(hoje)}): ${vencidas}`,
    "",
    "3. DEMONSTRATIVO DAS CERTIDÕES E CONSULTAS OFICIAIS",
  ];

  if (checks.length === 0) {
    linhas.push("Nenhuma verificação oficial foi registrada até o momento para este fornecedor.");
  } else {
    linhas.push("Nº | Fonte Oficial | Situação | Certidão / Protocolo | Validade | Consultado em");
    checks.forEach((item, index) => {
      const statusLabel = rotuloStatusRegularidade(item.status).label;
      const validadeStr = item.valid_until
        ? item.valid_until < hoje
          ? `${formatarData(item.valid_until)} (VENCIDA)`
          : formatarData(item.valid_until)
        : "—";
      const obs = item.notes?.trim() ? ` | Obs: ${item.notes.trim()}` : "";
      linhas.push(
        `${index + 1} | ${safeText(item.source_label)} | ${statusLabel} | ${safeText(item.certificate_number)} | ${validadeStr} | ${formatarData(item.checked_at)}${obs}`,
      );
    });
  }

  linhas.push(
    "",
    "4. NOTA LEGAL E CONFERÊNCIA ADMINISTRATIVA",
    "Este documento reúne exclusivamente os registros de consultas realizadas nos portais oficiais (TCU, CGU/CEIS/CNEP, CNJ/CNIA, Receita Federal, TST, Caixa/FGTS e SEFAZ) no âmbito do Primus Gestão. Não substitui os arquivos originais das certidões nem a análise jurídica/administrativa de habilitação ou liquidação de despesa pela autoridade competente.",
  );

  const hashes = payload.pdfHashes ?? [];
  if (hashes.length > 0) {
    linhas.push(
      "",
      "5. ANEXO — CÓDIGO DE INTEGRIDADE DAS CERTIDÕES ANEXAS (SHA-256)",
      "Arquivo | Origem | SHA-256",
    );
    hashes.forEach((h) => {
      linhas.push(`${h.fileName} | ${safeText(h.sourceLabel)} | ${h.sha256}`);
    });
  }

  linhas.push(
    "",
    "__________________________________________________",
    "Responsável pela Conferência Documental",
    "",
    "__________________________________________________",
    "Gestor / Fiscal de Contratos",
  );

  return linhas.join("\n");
}
