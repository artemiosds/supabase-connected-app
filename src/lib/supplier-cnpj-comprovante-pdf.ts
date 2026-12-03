// =============================================================================
// supplier-cnpj-comprovante-pdf.ts — Extrato Cadastral RFB + QSA (PDF / DOCX)
// Padrão estruturado inspirado no Comprovante de Inscrição e Situação Cadastral RFB
// =============================================================================

import { formatarCnpj } from "@/lib/cnpj";
import { dataHojeLocalISO, formatarData, formatarMoeda } from "@/lib/contratacao";
import type { CnpjLookupData } from "../../supabase/functions/_shared/cnpj-mapping.ts";

function val(value: string | null | undefined, fallback = "********"): string {
  const clean = value?.trim();
  return clean ? clean : fallback;
}

function formatIsoMaybe(value: string | null | undefined): string {
  const clean = value?.trim();
  if (!clean) return "********";
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return formatarData(clean.slice(0, 10));
  return clean;
}

function tipoEstabelecimento(cnpj: string | null | undefined): string {
  const digits = (cnpj ?? "").replace(/\D/g, "");
  if (digits.length === 14 && digits.slice(8, 12) !== "0001") return "FILIAL";
  return "MATRIZ";
}

function regimeSimplesTexto(data: CnpjLookupData): string {
  if (data.mei_optante === true) {
    return `OPTANTE PELO MEI (SIMEI)${data.mei_data_opcao ? ` — Opção desde ${formatIsoMaybe(data.mei_data_opcao)}` : ""}`;
  }
  if (data.simples_optante === true) {
    return `OPTANTE PELO SIMPLES NACIONAL${data.simples_data_opcao ? ` — Opção desde ${formatIsoMaybe(data.simples_data_opcao)}` : ""}`;
  }
  if (data.simples_optante === false) {
    return "NÃO OPTANTE (Lucro Presumido / Real)";
  }
  return "Não informado pela fonte pública";
}

/**
 * Monta o texto oficial estruturado do Comprovante Cadastral CNPJ + QSA (Padrão RFB)
 * para geração de PDF timbrado ou DOCX editável no Primus Gestão.
 */
export function buildComprovanteCadastralQsaText(
  data: CnpjLookupData,
  tenantName = "Secretaria Municipal",
): string {
  const cnpjFmt = data.cnpj ? formatarCnpj(data.cnpj) : "Não informado";
  const estabelecimento = tipoEstabelecimento(data.cnpj);
  const fontes =
    data.sources && data.sources.length > 0 ? data.sources.join(", ") : val(data.source, "RFB API");
  const consultadoEm = data.consulted_at
    ? new Date(data.consulted_at).toLocaleString("pt-BR")
    : new Date().toLocaleString("pt-BR");

  const cnaePrincipal = data.main_activity
    ? `${val(data.main_activity.code, "")} - ${val(data.main_activity.description, "")}`.replace(
        /^\s*-\s*|\s*-\s*$/g,
        "",
      )
    : "Não informado";

  const secLines =
    data.secondary_activities.length > 0
      ? data.secondary_activities.map(
          (a) => `- ${[a.code, a.description].filter(Boolean).join(" — ")}`,
        )
      : ["- Não há atividades econômicas secundárias informadas."];

  const qsaLines =
    data.partners.length > 0
      ? data.partners.map(
          (p, i) =>
            `${i + 1}. ${p.name} | Qualificação: ${val(p.qualification, "Sócio/Administrador")}${p.age_range ? ` | Faixa etária: ${p.age_range}` : ""}`,
        )
      : ["Não consta Quadro de Sócios e Administradores (QSA) para esta natureza jurídica."];

  return [
    "REPÚBLICA FEDERATIVA DO BRASIL",
    "CADASTRO NACIONAL DA PESSOA JURÍDICA — COMPROVANTE DE INSCRIÇÃO E DE SITUAÇÃO CADASTRAL",
    `EXTRATO CADASTRAL AUDITÁVEL E QSA · EMITIDO VIA PRIMUS GESTÃO (${tenantName.toUpperCase()})`,
    "",
    "1. IDENTIFICAÇÃO DO CONTRIBUINTE / FORNECEDOR",
    `NÚMERO DE INSCRIÇÃO: ${cnpjFmt} — ESTABELECIMENTO: ${estabelecimento}`,
    `DATA DE ABERTURA: ${formatIsoMaybe(data.opening_date)}`,
    `NOME EMPRESARIAL (RAZÃO SOCIAL): ${val(data.legal_name)}`,
    `TÍTULO DO ESTABELECIMENTO (NOME FANTASIA): ${val(data.trade_name)}`,
    `PORTE: ${val(data.company_size)}`,
    `CÓDIGO E DESCRIÇÃO DA NATUREZA JURÍDICA: ${val(data.legal_nature)}`,
    `CAPITAL SOCIAL DECLARADO: ${data.share_capital !== null ? formatarMoeda(data.share_capital) : "********"}`,
    `ENQUADRAMENTO TRIBUTÁRIO (LC 123/2006): ${regimeSimplesTexto(data)}`,
    "",
    "2. ATIVIDADES ECONÔMICAS (CNAE)",
    `ATIVIDADE ECONÔMICA PRINCIPAL: ${cnaePrincipal}`,
    "ATIVIDADES ECONÔMICAS SECUNDÁRIAS:",
    ...secLines,
    "",
    "3. ENDEREÇO E CONTATO OFICIAL",
    `LOGRADOURO: ${val(data.street)} | NÚMERO: ${val(data.street_number, "S/N")} | COMPLEMENTO: ${val(data.complement)}`,
    `CEP: ${val(data.postal_code)} | BAIRRO/DISTRITO: ${val(data.neighborhood)}`,
    `MUNICÍPIO: ${val(data.city)} | UF: ${val(data.state)}`,
    `ENDEREÇO ELETRÔNICO (E-MAIL): ${val(data.contact_email)}`,
    `TELEFONE: ${val(data.contact_phone)}`,
    "",
    "4. SITUAÇÃO CADASTRAL",
    `SITUAÇÃO CADASTRAL: ${val(data.registration_status)}`,
    `DATA DA SITUAÇÃO CADASTRAL: ${formatIsoMaybe(data.registration_status_date)}`,
    `MOTIVO DE SITUAÇÃO CADASTRAL: ${val(data.registration_status_reason, "Sem restrições / Normal")}`,
    "",
    "5. QUADRO DE SÓCIOS E ADMINISTRADORES (QSA)",
    ...qsaLines,
    "",
    "6. RASTREABILIDADE DA CONSULTA E PORTAL OFICIAL RFB",
    `Fontes públicas consultadas: ${fontes}`,
    `Data e hora da extração eletrônica: ${consultadoEm}`,
    "Portal oficial RFB com emissão direta (requer CAPTCHA humano): https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/cnpjreva_solicitacao.asp",
    "Nota: Extrato gerado automaticamente a partir dos Dados Abertos Públicos do CNPJ (Receita Federal) para instrução processual no âmbito da Lei nº 14.133/2021.",
  ].join("\n");
}

function triggerDownload(bytes: Uint8Array, fileName: string, mimeType: string) {
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Gera e baixa o Comprovante Cadastral RFB + QSA em PDF timbrado da Secretaria. */
export async function downloadComprovanteCadastralPdf(params: {
  data: CnpjLookupData;
  tenantId: string;
  tenantName: string;
}): Promise<void> {
  const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
    await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);
  const cnpjDigits = (params.data.cnpj ?? "").replace(/\D/g, "") || "cnpj";
  const cnpjFmt = params.data.cnpj ? formatarCnpj(params.data.cnpj) : cnpjDigits;
  const title = `Comprovante Cadastral e QSA — ${cnpjFmt}`;
  const text = buildComprovanteCadastralQsaText(params.data, params.tenantName);
  const branding = await carregarTimbradoSecretaria(params.tenantId, params.tenantName);
  const docxBytes = await buildDocxFromText(text, title, "portrait");
  const model = await docxToModel(docxBytes);
  const pdfBytes = await renderPdf(model, {
    branding,
    title,
    useTemplatePageSize: true,
  });
  triggerDownload(
    pdfBytes,
    `comprovante-cnpj-qsa-${cnpjDigits}-${dataHojeLocalISO()}.pdf`,
    "application/pdf",
  );
}

/** Gera e baixa o Comprovante Cadastral RFB + QSA em DOCX editável. */
export async function downloadComprovanteCadastralDocx(params: {
  data: CnpjLookupData;
  tenantName: string;
}): Promise<void> {
  const { buildDocxFromText } = await import("@/lib/docx-engine");
  const cnpjDigits = (params.data.cnpj ?? "").replace(/\D/g, "") || "cnpj";
  const cnpjFmt = params.data.cnpj ? formatarCnpj(params.data.cnpj) : cnpjDigits;
  const title = `Comprovante Cadastral e QSA — ${cnpjFmt}`;
  const text = buildComprovanteCadastralQsaText(params.data, params.tenantName);
  const docxBytes = await buildDocxFromText(text, title, "portrait");
  triggerDownload(
    docxBytes,
    `comprovante-cnpj-qsa-${cnpjDigits}-${dataHojeLocalISO()}.docx`,
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  );
}
