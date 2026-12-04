export interface DadosDespachoSancao {
  fornecedorNome: string;
  fornecedorCnpj: string;
  processoNumero?: string | undefined;
  atoNumero?: string | undefined;
  tipoSancao: string;
  fundamentoLegal: string;
  motivoDescricao: string;
  dataInicio: string;
  dataFim?: string | null | undefined;
  status: string;
  valorMulta?: number | undefined;
  percentualMulta?: number | undefined;
  prazoMeses?: number | null | undefined;
  gravidade?: string | undefined;
  autoridadeResponsavel?: string | undefined;
}

export interface SanctionPdfOptions {
  tenantId?: string | undefined;
  tenantName?: string | undefined;
}

function formatDateBr(iso: string | null | undefined): string {
  if (!iso) return "Não informada";
  const clean = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return iso;
  const [year, month, day] = clean.split("-");
  return `${day}/${month}/${year}`;
}

function formatCurrencyBrl(value: number): string {
  return value.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Gera o texto estruturado do Despacho Decisório de Aplicação de Penalidade
 * Administrativa com base no Art. 156 e Art. 158 da Lei nº 14.133/2021.
 */
export function gerarTextoEstruturadoDespachoSancao(dados: DadosDespachoSancao): string {
  const referenciaProcesso = dados.processoNumero?.trim() || "Conforme autos administrativos";
  const referenciaAto = dados.atoNumero?.trim() || "Registro Interno";
  const vigencia = dados.dataFim
    ? `${formatDateBr(dados.dataInicio)} a ${formatDateBr(dados.dataFim)}`
    : `${formatDateBr(dados.dataInicio)} (em aberto / cumprimento imediato)`;

  const linhasDosimetria: string[] = [];
  if (dados.gravidade?.trim()) {
    linhasDosimetria.push(`- Gravidade Apurada: ${dados.gravidade.trim()}`);
  }
  if (dados.percentualMulta !== undefined && Number.isFinite(dados.percentualMulta)) {
    linhasDosimetria.push(
      `- Percentual de Multa Aplicado: ${dados.percentualMulta.toFixed(2).replace(".", ",")}%`,
    );
  }
  if (dados.valorMulta !== undefined && Number.isFinite(dados.valorMulta)) {
    linhasDosimetria.push(
      `- Valor Pecuniário da Penalidade: ${formatCurrencyBrl(dados.valorMulta)}`,
    );
  }
  if (dados.prazoMeses !== undefined && dados.prazoMeses !== null) {
    linhasDosimetria.push(`- Prazo de Restrição Temporária: ${dados.prazoMeses} mês(es)`);
  }
  if (linhasDosimetria.length === 0) {
    linhasDosimetria.push(
      `- Critério de Dosimetria (Art. 156, § 1º): Proporcionalidade aplicada conforme a medida "${dados.tipoSancao}" e situação "${dados.status}".`,
    );
  }

  const dataHoje = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const autoridade =
    dados.autoridadeResponsavel?.trim() || "Autoridade Competente / Ordenador de Despesas";

  return `# DESPACHO DECISÓRIO DE APLICAÇÃO DE PENALIDADE ADMINISTRATIVA
ATO / REFERÊNCIA: ${referenciaAto} | SITUAÇÃO: ${dados.status.toUpperCase()}

---

## 1. IDENTIFICAÇÃO DO INTERESSADO
- Razão Social: ${dados.fornecedorNome}
- CNPJ: ${dados.fornecedorCnpj}
- Processo Administrativo de Apuração: ${referenciaProcesso}
- Ato / Documento de Referência: ${referenciaAto}

## 2. TIPIFICAÇÃO DA CONDUTA E MEDIDA SANCIONATÓRIA
- Sanção / Medida Aplicada: ${dados.tipoSancao}
- Fundamentação Legal: ${dados.fundamentoLegal || "Art. 156 da Lei Federal nº 14.133/2021"}
- Período de Vigência / Eficácia: ${vigencia}

## 3. DOSIMETRIA DA PENALIDADE
${linhasDosimetria.join("\n")}

## 4. MOTIVAÇÃO E GARANTIAS PROCESSUAIS
Síntese Fática e Motivação:
${dados.motivoDescricao}

Garantias Constitucionais e Legais: Asseguram-se ao contratado o direito ao contraditório e à ampla defesa nos termos do Art. 156 c/c Art. 158 da Lei Federal nº 14.133/2021, ressalvado o prazo recursal legal de 15 (quinze) dias úteis a contar da intimação oficial deste despacho (Arts. 166 e 167 da Lei nº 14.133/2021).

## 5. DETERMINAÇÃO DE REGISTRO E PUBLICIDADE
Determina-se a imediata anotação da penalidade no Cadastro Municipal de Fornecedores, a comunicação para inscrição no Cadastro Nacional de Empresas Inidôneas e Suspensas (CEIS) e no Cadastro Nacional de Empresas Punidas (CNEP), quando cabível nos termos do Art. 161 da Lei nº 14.133/2021, bem como a publicação do extrato oficial no Diário Oficial competente.

## 6. LOCAL, DATA E ASSINATURA DA AUTORIDADE COMPETENTE
Emitido eletronicamente em ${dataHoje}.

___________________________________
${autoridade}
Autoridade Competente — Aplicação de Sanção (Lei nº 14.133/2021)`;
}

/**
 * Gera os bytes do PDF timbrado oficial do Despacho Decisório de Sanção.
 */
export async function gerarPdfDespachoSancaoBytes(
  dados: DadosDespachoSancao,
  opcoes?: SanctionPdfOptions,
): Promise<Uint8Array> {
  const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
    await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);

  const branding = await carregarTimbradoSecretaria(
    opcoes?.tenantId ?? "",
    opcoes?.tenantName ?? "Secretaria Municipal",
  );

  const titulo = `Despacho Decisório de Sanção — ${dados.fornecedorNome}`;
  const documentText = gerarTextoEstruturadoDespachoSancao(dados);
  const docxBytes = await buildDocxFromText(documentText, titulo, "portrait");
  const model = await docxToModel(docxBytes);

  return renderPdf(model, {
    branding,
    title: titulo,
    useTemplatePageSize: true,
  });
}

/**
 * Dispara o download automático no navegador do PDF timbrado do Despacho de Sanção.
 */
export async function baixarPdfDespachoSancao(
  dados: DadosDespachoSancao,
  opcoes?: SanctionPdfOptions,
): Promise<void> {
  const pdfBytes = await gerarPdfDespachoSancaoBytes(dados, opcoes);
  const blob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
    type: "application/pdf",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const cnpjLimpo = dados.fornecedorCnpj.replace(/\D/g, "") || "fornecedor";
  const dataLimpa = dados.dataInicio.replace(/[^0-9-]/g, "") || "data";
  anchor.href = url;
  anchor.download = `Despacho_Sancao_${cnpjLimpo}_${dataLimpa}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
