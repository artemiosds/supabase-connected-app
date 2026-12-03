// =============================================================================
// certificate-pdf-reader.ts — Leitor Local de Certidões em PDF e Hash SHA-256
// Inspirado em certidoes-do-fornecedor (leitura.py + capa.py) — Primus Gestão
// Processamento 100% local no navegador (sem envio de documentos a terceiros)
// =============================================================================

import type { RegularitySource, RegularityStatus } from "./supplier-regularity";

export interface LeituraCertidaoPdf {
  status: RegularityStatus;
  situacaoLabel: string;
  validUntilIso: string | null;
  certificateNumber: string | null;
  cnpjConfere: boolean | null;
  sha256: string;
  fileName: string;
}

export function normalizarTextoCertidao(texto: string): string {
  return texto
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function brParaIso(ddmmyyyy: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(ddmmyyyy.trim());
  if (!m) return null;
  const dia = Number(m[1]);
  const mes = Number(m[2]);
  const ano = Number(m[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31 || ano < 2000 || ano > 2100) return null;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

export async function calcularSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function descomprimirFlate(bytes: Uint8Array): Promise<string> {
  if (typeof DecompressionStream === "undefined") return "";
  try {
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    }).pipeThrough(new DecompressionStream("deflate"));
    const buf = await new Response(stream).arrayBuffer();
    return new TextDecoder("latin1").decode(buf);
  } catch {
    return "";
  }
}

function extrairLiteraisDeTextoPdf(rawPdfChunk: string): string {
  const partes: string[] = [];
  const parenRe = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRe.exec(rawPdfChunk)) !== null) {
    const cleaned = (match[1] ?? "")
      .replace(/\\n/g, " ")
      .replace(/\\r/g, " ")
      .replace(/\\t/g, " ")
      .replace(/\\([()\\])/g, "$1");
    if (cleaned.trim()) partes.push(cleaned);
  }
  return partes.join(" ");
}

export async function extrairTextoPdfBasico(bytes: Uint8Array): Promise<string> {
  const latin1 = new TextDecoder("latin1").decode(bytes);
  const chunks: string[] = [extrairLiteraisDeTextoPdf(latin1)];

  // Tenta descompactar streams FlateDecode comuns em PDFs da RFB / Caixa / TST
  let searchPos = 0;
  let streamsLidos = 0;
  while (streamsLidos < 24) {
    const startIdx = latin1.indexOf("stream", searchPos);
    if (startIdx < 0) break;
    const endIdx = latin1.indexOf("endstream", startIdx + 6);
    if (endIdx < 0) break;

    let dataStart = startIdx + 6;
    if (latin1[dataStart] === "\r" && latin1[dataStart + 1] === "\n") dataStart += 2;
    else if (latin1[dataStart] === "\n" || latin1[dataStart] === "\r") dataStart += 1;

    if (endIdx > dataStart && endIdx - dataStart < 2_000_000) {
      const slice = bytes.slice(dataStart, endIdx);
      const decompressed = await descomprimirFlate(slice);
      if (decompressed) {
        chunks.push(extrairLiteraisDeTextoPdf(decompressed));
      }
      streamsLidos += 1;
    }
    searchPos = endIdx + 9;
  }

  return chunks.join(" ").replace(/\s+/g, " ").trim();
}

export function conferirRaizCnpjNoTexto(
  textoNormalizado: string,
  expectedCnpj?: string,
): boolean | null {
  const clean = (expectedCnpj ?? "").replace(/[^0-9A-Z]/gi, "").toUpperCase();
  if (clean.length !== 14) return null;
  const root8 = clean.slice(0, 8);
  const fullRe = /([0-9A-Z]{2})\.?([0-9A-Z]{3})\.?([0-9A-Z]{3})\/[0-9A-Z]{4}-?\d{2}/g;
  const raizRe = /\bCNPJ:\s*([0-9A-Z]{2})\.([0-9A-Z]{3})\.([0-9A-Z]{3})(?![/0-9A-Z])/g;
  const encontradas: string[] = [];
  for (const re of [fullRe, raizRe]) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(textoNormalizado)) !== null) {
      encontradas.push(`${m[1]}${m[2]}${m[3]}`);
    }
  }
  if (encontradas.length === 0) return null;
  return encontradas.some((r) => r === root8);
}

export function analisarTextoCertidaoPdf(params: {
  textoBruto: string;
  sha256: string;
  fileName: string;
  sourceHint?: RegularitySource;
  expectedCnpj?: string;
}): LeituraCertidaoPdf {
  const t = normalizarTextoCertidao(params.textoBruto);
  const cnpjConfere = conferirRaizCnpjNoTexto(t, params.expectedCnpj);

  let status: RegularityStatus = "pending_review";
  let situacaoLabel = "Conferir no PDF";
  let validUntilIso: string | null = null;

  // 1. FGTS / CRF (Caixa)
  if (t.includes("CERTIFICADO DE REGULARIDADE DO FGTS")) {
    if (t.includes("SITUACAO REGULAR")) {
      status = "regular";
      situacaoLabel = "Regular (FGTS/CRF)";
    } else if (t.includes("NAO REGULAR") || t.includes("IRREGULAR")) {
      status = "irregular";
      situacaoLabel = "Irregular (FGTS)";
    }
    const valFgts = /VALIDADE:\s*\d{2}\/\d{2}\/\d{4}\s*A\s*(\d{2}\/\d{2}\/\d{4})/.exec(t);
    if (valFgts?.[1]) validUntilIso = brParaIso(valFgts[1]);
  }
  // 2. CND Federal / CNDT / SEFAZ (Negativa / Positiva com Efeitos / Positiva)
  else if (/CERTIDAO POSITIVA\b.*\bCOM EFEITOS? DE NEGATIVA\b/.test(t)) {
    status = "regular";
    situacaoLabel = "Positiva com efeitos de negativa";
  } else if (/\bCERTIDAO NEGATIVA\b/.test(t)) {
    status = "regular";
    situacaoLabel = "Negativa (Regular)";
  } else if (/\bCERTIDAO POSITIVA\b/.test(t) && !t.includes("COM EFEITO DE NEGATIVA")) {
    status = "irregular";
    situacaoLabel = "Positiva (Constam débitos)";
  } else if (/\bNADA CONSTA\b/.test(t)) {
    status = "regular";
    situacaoLabel = "Nada consta";
  } else if (/\bCONSTA(M)? REGISTRO\b/.test(t)) {
    status = "irregular";
    situacaoLabel = "Consta ocorrência";
  }

  if (!validUntilIso) {
    const valPatterns = [
      /VALIDA ATE\s*:?\s*(\d{2}\/\d{2}\/\d{4})/,
      /VALIDADE\s*:?\s*(\d{2}\/\d{2}\/\d{4})/,
      /VALIDA ATÉ\s*:?\s*(\d{2}\/\d{2}\/\d{4})/,
    ];
    for (const pat of valPatterns) {
      const m = pat.exec(t);
      if (m?.[1]) {
        validUntilIso = brParaIso(m[1]);
        if (validUntilIso) break;
      }
    }
  }

  let certificateNumber: string | null = null;
  const numMatch =
    /(?:CODIGO DE CONTROLE DA CERTIDAO|CERTIDAO N[Oº]?|NUMERO DA CERTIDAO|PROTOCOLO)\s*:?\s*([A-Z0-9./-]{6,32})/.exec(
      t,
    );
  if (numMatch?.[1]) {
    certificateNumber = numMatch[1];
  }

  return {
    status,
    situacaoLabel,
    validUntilIso,
    certificateNumber,
    cnpjConfere,
    sha256: params.sha256,
    fileName: params.fileName,
  };
}

export async function lerArquivoCertidaoPdf(params: {
  file: File;
  sourceHint?: RegularitySource;
  expectedCnpj?: string;
}): Promise<LeituraCertidaoPdf> {
  const buffer = await params.file.arrayBuffer();
  const sha256 = await calcularSha256Hex(buffer);
  const textoBruto = await extrairTextoPdfBasico(new Uint8Array(buffer));
  return analisarTextoCertidaoPdf({
    textoBruto,
    sha256,
    fileName: params.file.name,
    ...(params.sourceHint ? { sourceHint: params.sourceHint } : {}),
    ...(params.expectedCnpj ? { expectedCnpj: params.expectedCnpj } : {}),
  });
}
