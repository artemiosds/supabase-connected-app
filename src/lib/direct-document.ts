import { podeGerarComModelo, type TemplateGovernanceLike } from "@/lib/template-governance";

// Fase 3 do Modo Básico: documento por finalidade, só com modelo aprovado.
// Módulo puro: a tela reaproveita a geração existente; aqui só classificamos
// finalidade, filtramos modelos utilizáveis e nomeamos o instrumento.

export type FinalidadeDocumento =
  "aditivo" | "contrato-ata" | "oficio-notificacao" | "despacho" | "processo" | "outro";

export const FINALIDADES_DOCUMENTO: Array<{
  id: FinalidadeDocumento;
  rotulo: string;
  descricao: string;
  tipos: readonly string[];
}> = [
  {
    id: "aditivo",
    rotulo: "Aditivo",
    descricao: "Minuta de termo aditivo de contrato ou ata",
    tipos: ["term_addendum_renewal"],
  },
  {
    id: "contrato-ata",
    rotulo: "Contrato ou ata",
    descricao: "Minuta de contrato ou ata de registro de preços",
    tipos: ["contrato"],
  },
  {
    id: "oficio-notificacao",
    rotulo: "Ofício ou notificação",
    descricao: "Comunicação oficial a fornecedor, órgão ou setor",
    tipos: ["notificacao"],
  },
  {
    id: "despacho",
    rotulo: "Despacho",
    descricao: "Despacho ou autorização administrativa",
    tipos: ["despacho"],
  },
  {
    id: "processo",
    rotulo: "Processo de contratação",
    descricao: "DFD, ETP, Termo de Referência, edital e peças do processo",
    tipos: ["dfd", "etp", "risk_analysis", "risk_matrix", "tr", "edital", "parecer_juridico"],
  },
  {
    id: "outro",
    rotulo: "Outro documento",
    descricao: "Demais modelos aprovados da Secretaria",
    tipos: ["custom"],
  },
];

export function finalidadeDoTipoModelo(templateType: string): FinalidadeDocumento {
  return (
    FINALIDADES_DOCUMENTO.find((finalidade) => finalidade.tipos.includes(templateType))?.id ??
    "outro"
  );
}

export type ModeloDiretoLike = TemplateGovernanceLike & {
  id: string;
  title: string;
  template_type: string;
};

/** Só modelo ativo com versão aprovada utilizável entra no fluxo direto. */
export function modelosAprovadosDaFinalidade<T extends ModeloDiretoLike>(
  modelos: readonly T[],
  finalidade: FinalidadeDocumento,
): T[] {
  return modelos
    .filter(
      (modelo) =>
        podeGerarComModelo(modelo) && finalidadeDoTipoModelo(modelo.template_type) === finalidade,
    )
    .sort((a, b) => a.title.localeCompare(b.title, "pt-BR"));
}

export function contagemModelosAprovadosPorFinalidade<T extends ModeloDiretoLike>(
  modelos: readonly T[],
): Record<FinalidadeDocumento, number> {
  const contagem = Object.fromEntries(
    FINALIDADES_DOCUMENTO.map((finalidade) => [finalidade.id, 0]),
  ) as Record<FinalidadeDocumento, number>;
  for (const modelo of modelos) {
    if (podeGerarComModelo(modelo)) contagem[finalidadeDoTipoModelo(modelo.template_type)] += 1;
  }
  return contagem;
}

export type CampoLacuna = { key: string; label?: string; required?: boolean };

/** Lacunas que ainda impedem gerar: campo obrigatório vazio, sem duplicar. */
export function lacunasObrigatorias(
  campos: readonly CampoLacuna[],
  valores: Readonly<Record<string, string | undefined>>,
): string[] {
  return campos
    .filter((campo) => campo.required && !valores[campo.key]?.trim())
    .map((campo) => campo.label || campo.key);
}

/** Ata não é contrato: rótulo pelo tipo real do instrumento. */
export function rotuloInstrumento(
  instrumentType: string | null | undefined,
  numero: string,
  comNumero = false,
): string {
  const ata = instrumentType === "ata_registro_precos";
  return `${ata ? "Ata" : "Contrato"}${comNumero ? " nº" : ""} ${numero}`;
}

export function nomeInstrumento(instrumentType: string | null | undefined): string {
  return instrumentType === "ata_registro_precos" ? "ata" : "contrato";
}
