import type { DadosTermoRecebimentoSaude } from "@/lib/health-receipt-term-helper";
import { gerarTextoEstruturadoTermo } from "@/lib/health-receipt-term-helper";

export interface HealthReceiptPdfOptions {
  tenantId?: string | undefined;
  tenantName?: string | undefined;
}

/**
 * Renderiza os bytes do PDF timbrado oficial do Termo de Recebimento (Art. 140).
 */
export async function gerarPdfTermoRecebimentoBytes(
  dados: DadosTermoRecebimentoSaude,
  opcoes?: HealthReceiptPdfOptions,
): Promise<Uint8Array> {
  const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
    await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);

  const branding = await carregarTimbradoSecretaria(
    opcoes?.tenantId ?? "",
    opcoes?.tenantName ?? "Fundo Municipal de Saúde",
  );

  const titulo =
    dados.termoType === "provisorio"
      ? `Termo de Recebimento Provisório — ${dados.termNumber}`
      : `Termo de Recebimento Definitivo — ${dados.termNumber}`;

  const documentText = gerarTextoEstruturadoTermo(dados);
  const docxBytes = await buildDocxFromText(documentText, titulo, "portrait");
  const model = await docxToModel(docxBytes);

  return renderPdf(model, {
    branding,
    title: titulo,
    useTemplatePageSize: true,
  });
}

/**
 * Dispara o download automático do PDF do Termo de Recebimento no navegador.
 */
export async function baixarPdfTermoRecebimento(
  dados: DadosTermoRecebimentoSaude,
  opcoes?: HealthReceiptPdfOptions,
): Promise<void> {
  const pdfBytes = await gerarPdfTermoRecebimentoBytes(dados, opcoes);
  const blob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
    type: "application/pdf",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  const prefixo = dados.termoType === "provisorio" ? "TRP" : "TRD";
  const numLimpo = dados.termNumber.replace(/\D/g, "") || "01";
  anchor.href = url;
  anchor.download = `Termo_Recebimento_${prefixo}_${numLimpo}_${dados.contractNumber.replace(/\D/g, "")}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
