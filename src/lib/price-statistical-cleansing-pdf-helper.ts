import { formatarMoeda } from "@/lib/contratacao";
import type { ResultadoSaneamentoPrecos } from "@/lib/price-statistical-cleansing-helper";

export interface DadosCertidaoSaneamentoPrecos {
  processoNumero?: string | undefined;
  processoTitulo?: string | undefined;
  itemNumero: number;
  itemDescricao: string;
  itemQuantidade: number;
  itemUnidade: string;
  resultado: ResultadoSaneamentoPrecos;
  responsavelNome?: string | undefined;
  dataEmissao?: string | undefined;
}

export interface PriceCleansingPdfOptions {
  tenantId?: string | undefined;
  tenantName?: string | undefined;
}

function fmtMoney(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return formatarMoeda(val);
}

function fmtPercent(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return "—";
  return `${val.toFixed(2).replace(".", ",")}%`;
}

/**
 * Gera o texto estruturado oficial da Certidão Técnica de Estimativa de Preços
 * e Saneamento Estatístico fundamentada no Art. 23 da Lei nº 14.133/2021 e
 * na IN SEGES/ME nº 65/2021.
 */
export function gerarTextoEstruturadoCertidaoSaneamentoPrecos(
  dados: DadosCertidaoSaneamentoPrecos,
): string {
  const { estatisticasBrutas, estatisticasSaneadas, amostrasClassificadas } = dados.resultado;

  const dataTexto =
    dados.dataEmissao?.trim() ||
    new Date().toLocaleDateString("pt-BR", {
      day: "2-digit",
      month: "long",
      year: "numeric",
    });

  const responsavel =
    dados.responsavelNome?.trim() || "Agente de Contratação / Equipe de Planejamento";

  const linhasAmostras =
    amostrasClassificadas.length > 0
      ? amostrasClassificadas
          .map((a, idx) => {
            const statusRotulo =
              a.status === "valida"
                ? "VÁLIDA"
                : a.status === "outlier_inferior"
                  ? "OUTLIER INFERIOR (EXPURGO)"
                  : "OUTLIER SUPERIOR (EXPURGO)";
            const justificativa =
              a.justificativaSugerida ?? "Mantida na cesta estatística saneada.";
            return `- Amostra ${String(idx + 1).padStart(2, "0")}: ${a.identificadorFonte}${a.tipoFonte ? ` (${a.tipoFonte})` : ""} | Preço Unitário: ${fmtMoney(a.precoUnitario)} | Classificação: ${statusRotulo} — ${justificativa}`;
          })
          .join("\n")
      : "- Nenhuma amostra ativa informada para este item.";

  return `# CERTIDÃO TÉCNICA DE ESTIMATIVA DE PREÇOS E SANEAMENTO ESTATÍSTICO
ENQUADRAMENTO LEGAL: Art. 23, § 1º da Lei Federal nº 14.133/2021 e Arts. 3º e 6º da IN SEGES/ME nº 65/2021
DATA DE EMISSÃO: ${dataTexto}

---

## 1. IDENTIFICAÇÃO DO PROCESSO ADMINISTRATIVO E ITEM DE REFERÊNCIA
- Processo Administrativo nº: ${dados.processoNumero?.trim() || "Não especificado"}
${dados.processoTitulo?.trim() ? `- Objeto / Título do Processo: ${dados.processoTitulo.trim()}\n` : ""}- Item nº ${dados.itemNumero}: ${dados.itemDescricao}
- Quantidade / Unidade: ${dados.itemQuantidade} ${dados.itemUnidade}

## 2. DIAGNÓSTICO ESTATÍSTICO DA CESTA BRUTA
- Quantidade de Amostras Coletadas: ${estatisticasBrutas.quantidadeTotal}
- Menor Preço Bruto: ${fmtMoney(estatisticasBrutas.menor)}
- Maior Preço Bruto: ${fmtMoney(estatisticasBrutas.maior)}
- Média Bruta: ${fmtMoney(estatisticasBrutas.media)}
- Mediana Bruta: ${fmtMoney(estatisticasBrutas.mediana)}
- Desvio Padrão Amostral Bruto: ${fmtMoney(estatisticasBrutas.desvioPadrao)}
- Coeficiente de Variação (CV%) Bruto: ${fmtPercent(estatisticasBrutas.coeficienteVariacao)} (${estatisticasBrutas.dispersaoElevada ? "DISPERSÃO ELEVADA > 25%" : "Dispersão Regular <= 25%"})

## 3. METODOLOGIA DE SANEAMENTO (INTERVALO INTERQUARTIL — IQR) E AMOSTRAS CLASSIFICADAS
- Primeiro Quartil (Q1 - 25%): ${fmtMoney(estatisticasBrutas.q1)}
- Terceiro Quartil (Q3 - 75%): ${fmtMoney(estatisticasBrutas.q3)}
- Amplitude Interquartil (IQR = Q3 - Q1): ${fmtMoney(estatisticasBrutas.iqr)}
- Limite Inferior (Piso de Exequibilidade: Q1 - 1,5 × IQR): ${fmtMoney(estatisticasBrutas.limiteInferior)}
- Limite Superior (Teto de Sobrepreço: Q3 + 1,5 × IQR): ${fmtMoney(estatisticasBrutas.limiteSuperior)}
- Amostras Expurgadas (Outliers): ${dados.resultado.quantidadeOutliers}

Relação Detalhada das Amostras Avaliadas:
${linhasAmostras}

## 4. CESTA SANEADA E PREÇO DE REFERÊNCIA SUGERIDO
- Amostras Válidas Remanescentes: ${estatisticasSaneadas.quantidadeTotal}
- Preço de Referência Balizador (MEDIANA SANEADA): ${fmtMoney(dados.resultado.precoReferenciaSugerido.mediana)}
- Média Saneada: ${fmtMoney(dados.resultado.precoReferenciaSugerido.media)}
- Menor Preço Saneado: ${fmtMoney(dados.resultado.precoReferenciaSugerido.menor)}
- Coeficiente de Variação (CV%) Saneado: ${fmtPercent(estatisticasSaneadas.coeficienteVariacao)}

## 5. FUNDAMENTAÇÃO LEGAL RESUMIDA
${dados.resultado.fundamentacaoLegalResumida}

## 6. DATA, LOCAL E ASSINATURA ELETRÔNICA
Certidão emitida eletronicamente em ${dataTexto}.

___________________________________
${responsavel}
Responsável Técnico pela Pesquisa de Preços (Art. 23 — Lei nº 14.133/2021)`;
}

/**
 * Gera os bytes do PDF timbrado oficial da Certidão de Saneamento de Preços.
 */
export async function gerarPdfCertidaoSaneamentoPrecosBytes(
  dados: DadosCertidaoSaneamentoPrecos,
  opcoes?: PriceCleansingPdfOptions,
): Promise<Uint8Array> {
  const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
    await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);

  const branding = await carregarTimbradoSecretaria(
    opcoes?.tenantId ?? "",
    opcoes?.tenantName ?? "Secretaria Municipal",
  );

  const titulo = `Certidão Técnica de Preços — Item ${dados.itemNumero}`;
  const documentText = gerarTextoEstruturadoCertidaoSaneamentoPrecos(dados);
  const docxBytes = await buildDocxFromText(documentText, titulo, "portrait");
  const model = await docxToModel(docxBytes);

  return renderPdf(model, {
    branding,
    title: titulo,
    useTemplatePageSize: true,
  });
}

/**
 * Dispara o download automático da Certidão Técnica de Preços em PDF timbrado.
 */
export async function baixarPdfCertidaoSaneamentoPrecos(
  dados: DadosCertidaoSaneamentoPrecos,
  opcoes?: PriceCleansingPdfOptions,
): Promise<void> {
  const pdfBytes = await gerarPdfCertidaoSaneamentoPrecosBytes(dados, opcoes);
  const blob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
    type: "application/pdf",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const processoLimpo = dados.processoNumero?.replace(/[^a-zA-Z0-9_-]/g, "_") || "processo";
  anchor.href = url;
  anchor.download = `Certidao_Precos_Item_${dados.itemNumero}_${processoLimpo}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
