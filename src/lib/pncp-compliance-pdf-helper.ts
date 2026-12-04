import type { DiagnosticoConformidadePncp } from "@/lib/pncp-compliance-helper";

export interface DadosCertidaoConformidadePncp {
  tipo: "contrato" | "processo";
  numero: string;
  objeto: string;
  modalidade?: string | undefined;
  instrumentoTipo?: string | undefined;
  dataAssinatura?: string | undefined;
  pncpControlNumber?: string | null | undefined;
  pncpPublishedAt?: string | null | undefined;
  pncpUrl?: string | null | undefined;
  diagnostico: DiagnosticoConformidadePncp;
  responsavelNome?: string | undefined;
  dataEmissao?: string | undefined;
}

export interface PncpCompliancePdfOptions {
  tenantId?: string | undefined;
  tenantName?: string | undefined;
}

function isContratoDiag(
  diag: DiagnosticoConformidadePncp,
): diag is Extract<DiagnosticoConformidadePncp, { contratoId: string }> {
  return "contratoId" in diag;
}

function formatDateBr(iso: string | null | undefined): string {
  if (!iso) return "Não informada";
  const clean = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return iso;
  const [y, m, d] = clean.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Gera o texto formal estruturado da Certidão Oficial de Conformidade e
 * Publicidade no PNCP (Arts. 54, 94, 174 e 175 da Lei nº 14.133/2021).
 */
export function gerarTextoEstruturadoCertidaoConformidadePncp(
  dados: DadosCertidaoConformidadePncp,
): string {
  const { diagnostico } = dados;
  const isContrato = isContratoDiag(diagnostico);

  const dataTexto =
    dados.dataEmissao?.trim() ||
    new Date().toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

  const responsavel =
    dados.responsavelNome?.trim() || "Gestor de Contratos / Agente de Contratação";

  const statusTexto = isContrato
    ? diagnostico.status.toUpperCase()
    : diagnostico.publicado
      ? "PUBLICADO"
      : "PENDENTE";

  const linhasPrazo = isContrato
    ? `- Status de Conformidade PNCP: ${statusTexto}
- Amparo Legal Específico: ${diagnostico.amparoLegal}
- Prazo Legal Aplicável: ${diagnostico.prazoLegalDiasUteis} dias úteis após a assinatura
- Data Limite Calculada: ${diagnostico.dataLimitePublicacao ? formatDateBr(diagnostico.dataLimitePublicacao) : "Não aplicável"}
- Saldo / Situação do Prazo: ${
        diagnostico.diasUteisRestantes === null
          ? diagnostico.status === "publicado"
            ? "Cumprido (publicação registrada)"
            : "Aguardando assinatura"
          : diagnostico.diasUteisRestantes < 0
            ? `${Math.abs(diagnostico.diasUteisRestantes)} dia(s) úteis em atraso`
            : `${diagnostico.diasUteisRestantes} dia(s) úteis restantes`
      }`
    : `- Status de Divulgação Prévia: ${statusTexto}
- Amparo Legal Específico: ${diagnostico.amparoLegal}
- Síntese: ${diagnostico.mensagem}`;

  const isPublicado = isContrato ? diagnostico.status === "publicado" : diagnostico.publicado;
  const isAtrasadoCritico = isContrato && diagnostico.status === "atrasado_critico";

  const blocoPortal = isPublicado
    ? `- Número de Controle PNCP: ${dados.pncpControlNumber?.trim() || "Registrado"}
- Data de Divulgação Oficial: ${formatDateBr(dados.pncpPublishedAt)}
- Link Oficial de Acesso: ${dados.pncpUrl?.trim() || "Consultar no Portal Nacional de Contratações Públicas (pncp.gov.br)"}`
    : `- Número de Controle PNCP: Não registrado até a data desta certidão
- Alerta de Ausência de Publicação: Ainda não consta registro de divulgação oficial vinculado a este instrumento no PNCP.`;

  const parecerConclusivo = isPublicado
    ? "CERTIFICA-SE que o instrumento encontra-se devidamente divulgado no Portal Nacional de Contratações Públicas (PNCP), restando atendida a condição indispensável de eficácia jurídica prevista no Art. 94 (ou Art. 54, quando edital) da Lei Federal nº 14.133/2021."
    : isAtrasadoCritico
      ? "CERTIFICA-SE que o prazo legal de publicação no PNCP encontra-se EXPIRADO, configurando suspensão/risco de ineficácia jurídica do instrumento e de seus aditivos até a efetiva regularização no Portal Nacional, nos estritos termos do Art. 94, § 1º da Lei Federal nº 14.133/2021."
      : "CERTIFICA-SE que o instrumento encontra-se pendente de publicação no PNCP, devendo a unidade competente providenciar a divulgação dentro do prazo legal para assegurar sua eficácia jurídica plena nos termos do Art. 94 da Lei Federal nº 14.133/2021.";

  return `# CERTIDÃO DE CONFORMIDADE E PUBLICIDADE NO PNCP
ENQUADRAMENTO LEGAL: Arts. 54, 94, 174 e 175 da Lei Federal nº 14.133/2021
DATA DE EMISSÃO: ${dataTexto}

---

## 1. IDENTIFICAÇÃO DO INSTRUMENTO ADMINISTRATIVO
- Tipo de Registro: ${dados.tipo === "contrato" ? "Contrato / Termo Aditivo / Ata" : "Processo de Contratação"}
- Número Oficial: ${dados.numero}
- Objeto: ${dados.objeto}
- Modalidade: ${dados.modalidade?.trim() || "Não informada"}
- Tipo de Instrumento: ${dados.instrumentoTipo?.trim() || (dados.tipo === "contrato" ? "Contrato" : "Processo Licitatório")}
- Data de Assinatura / Referência: ${formatDateBr(dados.dataAssinatura)}

## 2. DIAGNÓSTICO DE EFICÁCIA JURÍDICA E PRAZOS LEGAIS
${linhasPrazo}

## 3. DADOS OFICIAIS REGISTRADOS NO PORTAL NACIONAL
${blocoPortal}

## 4. PARECER CONCLUSIVO DE AUDITORIA E EFICÁCIA
${parecerConclusivo}

## 5. FUNDAMENTAÇÃO LEGAL DETALHADA
- Art. 54 da Lei nº 14.133/2021: A publicidade do edital de licitação será realizada mediante divulgação e manutenção do inteiro teor do ato convocatório e de seus anexos no PNCP.
- Art. 94 da Lei nº 14.133/2021: A divulgação no PNCP é condição indispensável para a eficácia do contrato e de seus aditamentos e deverá ocorrer nos seguintes prazos, contados da data de sua assinatura: I - 20 (vinte) dias úteis, no caso de licitação; II - 10 (dez) dias úteis, no caso de contratação direta (§ 1º e § 2º aplicáveis).
- Arts. 174 e 175 da Lei nº 14.133/2021: Institui o Portal Nacional de Contratações Públicas (PNCP) como sítio eletrônico oficial destinado à divulgação centralizada e obrigatória dos atos exigidos pela Nova Lei de Licitações.

## 6. DATA, LOCAL E ASSINATURA ELETRÔNICA DO AGENTE RESPONSÁVEL
Certidão emitida eletronicamente em ${dataTexto}.

___________________________________
${responsavel}
Responsável pela Conferência e Publicidade PNCP`;
}

/**
 * Renderiza os bytes do PDF timbrado oficial da Certidão de Conformidade PNCP.
 */
export async function gerarPdfCertidaoConformidadePncpBytes(
  dados: DadosCertidaoConformidadePncp,
  opcoes?: PncpCompliancePdfOptions,
): Promise<Uint8Array> {
  const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
    await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);

  const branding = await carregarTimbradoSecretaria(
    opcoes?.tenantId ?? "",
    opcoes?.tenantName ?? "Secretaria Municipal",
  );

  const titulo = `Certidão de Conformidade PNCP — ${dados.numero}`;
  const documentText = gerarTextoEstruturadoCertidaoConformidadePncp(dados);
  const docxBytes = await buildDocxFromText(documentText, titulo, "portrait");
  const model = await docxToModel(docxBytes);

  return renderPdf(model, {
    branding,
    title: titulo,
    useTemplatePageSize: true,
  });
}

/**
 * Dispara o download automático no navegador do PDF da Certidão PNCP.
 */
export async function baixarPdfCertidaoConformidadePncp(
  dados: DadosCertidaoConformidadePncp,
  opcoes?: PncpCompliancePdfOptions,
): Promise<void> {
  const pdfBytes = await gerarPdfCertidaoConformidadePncpBytes(dados, opcoes);
  const blob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
    type: "application/pdf",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const numLimpo = dados.numero.replace(/[^a-zA-Z0-9_-]/g, "_") || "registro";
  anchor.href = url;
  anchor.download = `Certidao_Conformidade_PNCP_${numLimpo}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
