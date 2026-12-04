import {
  FUNDAMENTOS_LEGAIS_PADRAO,
  ROTULOS_SEVERIDADE_FISCALIZACAO,
  ROTULOS_STATUS_FISCALIZACAO,
  ROTULOS_TIPO_FISCALIZACAO,
  type SeveridadeFiscalizacao,
  type StatusFiscalizacao,
  type TipoRegistroFiscalizacao,
} from "@/lib/contract-inspections-helper";

export interface DadosTermoFiscalizacaoIndividual {
  registroNumero: string;
  tipo: TipoRegistroFiscalizacao;
  status: StatusFiscalizacao;
  severidade?: SeveridadeFiscalizacao | undefined;
  titulo: string;
  descricao: string;
  dataOcorrencia: string;
  prazoDefesa?: string | null | undefined;
  fundamentoLegal?: string | undefined;
  fiscalNome: string;
  fiscalMatriculaOuCargo?: string | undefined;
  contratoNumero: string;
  contratoObjeto: string;
  fornecedorNome: string;
  fornecedorCnpj?: string | null | undefined;
  manifestacaoFornecedor?: string | null | undefined;
  observacaoResolucao?: string | null | undefined;
}

export interface DadosLivroFiscalizacaoConsolidado {
  contratoNumero: string;
  contratoObjeto: string;
  fornecedorNome: string;
  fornecedorCnpj?: string | null | undefined;
  fiscalTitularNome: string;
  periodoVigencia?: string | undefined;
  registros: readonly DadosTermoFiscalizacaoIndividual[];
}

export interface InspectionPdfOptions {
  tenantId?: string | undefined;
  tenantName?: string | undefined;
}

function formatDateBr(iso: string | null | undefined): string {
  if (!iso) return "Não informada";
  const clean = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return iso;
  const [y, m, d] = clean.split("-");
  return `${d}/${m}/${y}`;
}

/**
 * Gera o texto formal estruturado de um Termo Individual ou Notificação Formal
 * no Livro Eletrônico de Fiscalização Contratual (Art. 117 da Lei nº 14.133/2021).
 */
export function gerarTextoEstruturadoTermoFiscalizacao(
  dados: DadosTermoFiscalizacaoIndividual,
): string {
  const tituloPrincipal =
    dados.tipo === "notificacao"
      ? "NOTIFICAÇÃO FORMAL DE FISCALIZAÇÃO CONTRATUAL"
      : "TERMO DE REGISTRO NO LIVRO DE FISCALIZAÇÃO CONTRATUAL";

  const tipoLabel = ROTULOS_TIPO_FISCALIZACAO[dados.tipo];
  const statusLabel = ROTULOS_STATUS_FISCALIZACAO[dados.status];
  const severidadeLabel = dados.severidade
    ? ROTULOS_SEVERIDADE_FISCALIZACAO[dados.severidade]
    : "Não classificada";
  const fundamento = dados.fundamentoLegal?.trim() || FUNDAMENTOS_LEGAIS_PADRAO[dados.tipo];

  const secaoPrazoDefesa = dados.prazoDefesa
    ? `\n## 4. PRAZO LEGAL DE DEFESA PRÉVIA / REGULARIZAÇÃO\n- Prazo Limite Concedido: ${formatDateBr(dados.prazoDefesa)}\n- Advertência Legal (Art. 156): O não atendimento às determinações desta fiscalização ou a ausência de regularização integral até a data fixada ensejará a instauração de procedimento administrativo para apuração de responsabilidade e eventual aplicação das sanções previstas no Art. 156 da Lei Federal nº 14.133/2021.\n`
    : `\n## 4. PRAZO LEGAL DE DEFESA PRÉVIA / REGULARIZAÇÃO\n- Não aplicável / Sem prazo de defesa aberto para este lançamento.\n`;

  const temManifestacao =
    Boolean(dados.manifestacaoFornecedor?.trim()) || Boolean(dados.observacaoResolucao?.trim());

  const secaoManifestacao = temManifestacao
    ? `\n## 5. MANIFESTAÇÃO DO CONTRATADO E DESPACHO DE ENCERRAMENTO\n${dados.manifestacaoFornecedor?.trim() ? `- Manifestação do Contratado: ${dados.manifestacaoFornecedor.trim()}\n` : ""}${dados.observacaoResolucao?.trim() ? `- Despacho / Observação de Resolução: ${dados.observacaoResolucao.trim()}\n` : ""}`
    : `\n## 5. MANIFESTAÇÃO DO CONTRATADO E DESPACHO DE ENCERRAMENTO\n- Sem manifestação registrada ou despacho complementar até o momento.\n`;

  return `# ${tituloPrincipal}
Fundamento: Lei Federal nº 14.133/2021, Art. 117, § 1º e § 2º | CONTROLE: ${dados.registroNumero}

---

## 1. IDENTIFICAÇÃO DO CONTRATO E DO CONTRATADO
- Contrato Administrativo nº: ${dados.contratoNumero}
- Objeto Contratual: ${dados.contratoObjeto}
- Contratado / Razão Social: ${dados.fornecedorNome}
- CNPJ: ${dados.fornecedorCnpj?.trim() || "Não informado"}

## 2. DADOS DO REGISTRO DE FISCALIZAÇÃO
- Espécie do Registro: ${tipoLabel}
- Severidade: ${severidadeLabel}
- Data da Ocorrência: ${formatDateBr(dados.dataOcorrencia)}
- Status Atual: ${statusLabel}
- Fundamentação Legal Específica: ${fundamento}
- Fiscal Responsável: ${dados.fiscalNome}${dados.fiscalMatriculaOuCargo?.trim() ? ` (${dados.fiscalMatriculaOuCargo.trim()})` : ""}

## 3. RELATO CIRCUNSTANCIADO DOS FATOS
- Título do Apontamento: ${dados.titulo}
- Descrição Minuciosa:
${dados.descricao}
${secaoPrazoDefesa}${secaoManifestacao}
## 6. ASSINATURAS E CIÊNCIA FORMAL
Emitido para registro oficial nos autos da execução contratual nos termos do Art. 117 da Lei nº 14.133/2021.

___________________________________          ___________________________________
${dados.fiscalNome}                          Preposto da Contratada (Ciência)
Fiscal do Contrato                           ${dados.fornecedorNome}`;
}

/**
 * Gera o texto estruturado consolidado de todo o Livro Eletrônico de Fiscalização
 * de um Contrato Administrativo (Art. 117, § 1º da Lei nº 14.133/2021).
 */
export function gerarTextoEstruturadoLivroConsolidado(
  dados: DadosLivroFiscalizacaoConsolidado,
): string {
  const dataEmissao = new Date().toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });

  const totalNotificacoes = dados.registros.filter(
    (r) => r.tipo === "notificacao" || r.tipo === "penalidade",
  ).length;
  const totalPendentes = dados.registros.filter(
    (r) => r.status === "aguardando_defesa" || r.status === "encaminhada_sancao",
  ).length;

  const linhasRegistros =
    dados.registros.length > 0
      ? dados.registros
          .map((reg, index) => {
            const tipoLabel = ROTULOS_TIPO_FISCALIZACAO[reg.tipo];
            const statusLabel = ROTULOS_STATUS_FISCALIZACAO[reg.status];
            const sevLabel = reg.severidade
              ? ROTULOS_SEVERIDADE_FISCALIZACAO[reg.severidade]
              : "N/C";
            return `- [${String(index + 1).padStart(2, "0")}] ${formatDateBr(reg.dataOcorrencia)} | Nº ${reg.registroNumero} | ${tipoLabel} | Severidade: ${sevLabel} | Situação: ${statusLabel}\n  Título: ${reg.titulo}\n  Síntese: ${reg.descricao}${reg.prazoDefesa ? ` (Prazo de defesa: ${formatDateBr(reg.prazoDefesa)})` : ""}`;
          })
          .join("\n")
      : "- Nenhum lançamento registrado até a data de emissão deste livro.";

  return `# LIVRO ELETRÔNICO DE FISCALIZAÇÃO DO CONTRATO ADMINISTRATIVO
FUNDAMENTO LEGAL: Art. 117 e §§ 1º a 4º da Lei Federal nº 14.133/2021
DATA DE EXTRAÇÃO: ${dataEmissao}

---

## 1. IDENTIFICAÇÃO CONTRATUAL E FISCAL TITULAR
- Contrato Administrativo nº: ${dados.contratoNumero}
- Objeto: ${dados.contratoObjeto}
- Contratado: ${dados.fornecedorNome} (CNPJ: ${dados.fornecedorCnpj?.trim() || "Não informado"})
- Fiscal Titular Designado: ${dados.fiscalTitularNome}
${dados.periodoVigencia?.trim() ? `- Período de Vigência: ${dados.periodoVigencia.trim()}\n` : ""}
## 2. SÍNTESE DAS OCORRÊNCIAS ANOTADAS
- Total de Lançamentos no Livro: ${dados.registros.length}
- Notificações / Encaminhamentos de Sanção: ${totalNotificacoes}
- Ocorrências Pendentes de Defesa ou Apuração: ${totalPendentes}

## 3. RELAÇÃO CRONOLÓGICA DOS LANÇAMENTOS
${linhasRegistros}

## 4. TERMO DE ENCERRAMENTO E AUTENTICIDADE
Certifica-se que as anotações acima reproduzem fielmente os registros lançados no Livro Eletrônico de Fiscalização Contratual mantido pela Administração, em cumprimento ao dever legal de acompanhamento e registro de ocorrências previsto no Art. 117, § 1º da Lei Federal nº 14.133/2021.

___________________________________
${dados.fiscalTitularNome}
Fiscal Titular do Contrato — Art. 117 da Lei nº 14.133/2021`;
}

async function renderTextToPdfBytes(
  documentText: string,
  titulo: string,
  opcoes?: InspectionPdfOptions,
): Promise<Uint8Array> {
  const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
    await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);

  const branding = await carregarTimbradoSecretaria(
    opcoes?.tenantId ?? "",
    opcoes?.tenantName ?? "Secretaria Municipal",
  );

  const docxBytes = await buildDocxFromText(documentText, titulo, "portrait");
  const model = await docxToModel(docxBytes);

  return renderPdf(model, {
    branding,
    title: titulo,
    useTemplatePageSize: true,
  });
}

function triggerPdfDownload(bytes: Uint8Array, filename: string): void {
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], {
    type: "application/pdf",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Renderiza os bytes do PDF timbrado de um Termo Individual de Fiscalização.
 */
export async function gerarPdfTermoFiscalizacaoBytes(
  dados: DadosTermoFiscalizacaoIndividual,
  opcoes?: InspectionPdfOptions,
): Promise<Uint8Array> {
  const titulo = `${dados.tipo === "notificacao" ? "Notificação de Fiscalização" : "Termo de Fiscalização"} — ${dados.registroNumero}`;
  const texto = gerarTextoEstruturadoTermoFiscalizacao(dados);
  return renderTextToPdfBytes(texto, titulo, opcoes);
}

/**
 * Dispara o download automático do PDF timbrado de Termo Individual de Fiscalização.
 */
export async function baixarPdfTermoFiscalizacao(
  dados: DadosTermoFiscalizacaoIndividual,
  opcoes?: InspectionPdfOptions,
): Promise<void> {
  const bytes = await gerarPdfTermoFiscalizacaoBytes(dados, opcoes);
  const numLimpo = dados.registroNumero.replace(/[^a-zA-Z0-9_-]/g, "_");
  triggerPdfDownload(bytes, `Termo_Fiscalizacao_${numLimpo}.pdf`);
}

/**
 * Renderiza os bytes do PDF timbrado do Livro Consolidado de Fiscalização.
 */
export async function gerarPdfLivroConsolidadoBytes(
  dados: DadosLivroFiscalizacaoConsolidado,
  opcoes?: InspectionPdfOptions,
): Promise<Uint8Array> {
  const titulo = `Livro de Fiscalização — Contrato ${dados.contratoNumero}`;
  const texto = gerarTextoEstruturadoLivroConsolidado(dados);
  return renderTextToPdfBytes(texto, titulo, opcoes);
}

/**
 * Dispara o download automático do PDF timbrado do Livro Consolidado de Fiscalização.
 */
export async function baixarPdfLivroConsolidado(
  dados: DadosLivroFiscalizacaoConsolidado,
  opcoes?: InspectionPdfOptions,
): Promise<void> {
  const bytes = await gerarPdfLivroConsolidadoBytes(dados, opcoes);
  const contratoLimpo = dados.contratoNumero.replace(/[^a-zA-Z0-9_-]/g, "_");
  triggerPdfDownload(bytes, `Livro_Fiscalizacao_${contratoLimpo}.pdf`);
}
