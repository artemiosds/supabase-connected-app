// Regras de negócio puras de Contratos e Processos de Contratação.
import {
  alertLevelForDays,
  EXPIRY_ALERT_HORIZON_DAYS,
} from "../../supabase/functions/_shared/expiry-notification";

export { EXPIRY_ALERT_HORIZON_DAYS };

/** Normaliza textos de formulários para CAIXA ALTA respeitando acentuação pt-BR. */
export function paraCaixaAlta(valor: string): string {
  return valor.toLocaleUpperCase("pt-BR");
}

export const ETAPAS = [
  {
    id: "planejamento",
    nome: "Solicitação / DFD",
    descricao: "Formalização da demanda e alinhamento com o PCA",
  },
  {
    id: "estudos",
    nome: "Estudo Técnico Preliminar",
    descricao: "ETP, análise de soluções e riscos",
  },
  { id: "objeto", nome: "Termo de Referência", descricao: "Definição do objeto e requisitos" },
  { id: "pesquisa", nome: "Pesquisa de preços", descricao: "Cotações, fontes e mapa comparativo" },
  { id: "parecer", nome: "Parecer jurídico", descricao: "Análise jurídica e controle interno" },
  { id: "conclusao", nome: "Autorização", descricao: "Decisão da autoridade competente" },
  {
    id: "publicacao",
    nome: "Publicação / Abertura",
    descricao: "Divulgação do edital ou aviso de contratação",
  },
  {
    id: "julgamento",
    nome: "Julgamento / Homologação",
    descricao: "Análise das propostas, recursos e homologação",
  },
  {
    id: "assinatura",
    nome: "Assinatura do contrato",
    descricao: "Formalização e publicação do instrumento",
  },
  {
    id: "fiscalizacao",
    nome: "Fiscalização e execução",
    descricao: "Acompanhamento de entregas e obrigações",
  },
] as const;

export type EtapaId = (typeof ETAPAS)[number]["id"];

export const CHECKLIST_PADRAO: Record<EtapaId, string[]> = {
  planejamento: ["DFD — Documento de Formalização da Demanda", "Previsão no PCA"],
  estudos: ["ETP — Estudo Técnico Preliminar", "Matriz de gerenciamento de riscos"],
  objeto: ["Termo de Referência / Projeto Básico"],
  pesquisa: ["Cotações de preços (mín. 3)", "Mapa comparativo de preços"],
  parecer: ["Parecer jurídico", "Manifestação do controle interno"],
  conclusao: ["Autorização da autoridade competente", "Encaminhamento à licitação"],
  publicacao: ["Publicação do edital ou aviso de contratação"],
  julgamento: [
    "Sessão pública / abertura das propostas",
    "Julgamento das propostas",
    "Habilitação",
    "Recursos",
    "Adjudicação",
    "Homologação",
  ],
  assinatura: ["Formalização e assinatura do contrato ou ata"],
  fiscalizacao: ["Designação da fiscalização", "Acompanhamento da execução e entregas"],
};

/**
 * Roteiro por modalidade (Fase 3 do workflow).
 *
 * As etapas físicas continuam as 10 de ETAPAS; cada modalidade percorre só
 * as aplicáveis, com checklist próprio semeado na criação. Processo antigo
 * (legado) é identificado pela evidência do checklist: se há item em etapa
 * fora do roteiro da modalidade, ele mantém o roteiro completo de 10 etapas,
 * sem reescrever nada. A semeadura e o salto de etapas não aplicáveis no
 * banco dependem da migration 20261230130000; antes dela, processo novo
 * nasce com checklist completo e é tratado como legado pela mesma regra.
 */
export type RoteiroModalidade = {
  etapas: EtapaId[];
  checklist: Partial<Record<EtapaId, string[]>>;
  nomes: Partial<Record<EtapaId, string>>;
};

const ROTEIRO_COMPLETO: RoteiroModalidade = {
  etapas: ETAPAS.map((e) => e.id),
  checklist: CHECKLIST_PADRAO,
  nomes: {},
};

export const ROTEIRO_POR_MODALIDADE: Record<string, RoteiroModalidade> = {
  pregao: ROTEIRO_COMPLETO,
  concorrencia: ROTEIRO_COMPLETO,
  outro: ROTEIRO_COMPLETO,
  dispensa: {
    etapas: [
      "planejamento",
      "pesquisa",
      "parecer",
      "conclusao",
      "publicacao",
      "assinatura",
      "fiscalizacao",
    ],
    nomes: {
      planejamento: "Demanda e justificativa",
      publicacao: "Publicação do ato",
      assinatura: "Contratação",
    },
    checklist: {
      planejamento: [
        "DFD — Documento de Formalização da Demanda",
        "Previsão no PCA",
        "Justificativa e fundamento da dispensa",
      ],
      pesquisa: ["Cotações de preços (mín. 3)", "Mapa comparativo de preços"],
      parecer: [
        "Parecer jurídico ou registro de não cabimento",
        "Manifestação do controle interno ou registro de não cabimento",
      ],
      conclusao: ["Autorização da autoridade competente", "Encaminhamento para contratação"],
      publicacao: ["Publicação do ato de dispensa"],
      assinatura: ["Formalização e assinatura do contrato ou ata"],
      fiscalizacao: ["Designação da fiscalização", "Acompanhamento da execução e entregas"],
    },
  },
  inexigibilidade: {
    etapas: [
      "planejamento",
      "pesquisa",
      "parecer",
      "conclusao",
      "publicacao",
      "assinatura",
      "fiscalizacao",
    ],
    nomes: {
      planejamento: "Demanda e justificativa",
      pesquisa: "Comprovação de preço",
      publicacao: "Publicação do ato",
      assinatura: "Contratação",
    },
    checklist: {
      planejamento: [
        "DFD — Documento de Formalização da Demanda",
        "Previsão no PCA",
        "Justificativa da inviabilidade de competição",
        "Razão da escolha do fornecedor",
      ],
      pesquisa: ["Comprovação de preço praticado"],
      parecer: ["Parecer jurídico", "Manifestação do controle interno"],
      conclusao: ["Autorização da autoridade competente", "Encaminhamento para contratação"],
      publicacao: ["Publicação do ato de inexigibilidade"],
      assinatura: ["Formalização e assinatura do contrato ou ata"],
      fiscalizacao: ["Designação da fiscalização", "Acompanhamento da execução e entregas"],
    },
  },
  adesao_ata: {
    etapas: ["planejamento", "objeto", "pesquisa", "conclusao", "assinatura", "fiscalizacao"],
    nomes: {
      planejamento: "Demanda e justificativa",
      objeto: "Anuência e aceite",
      pesquisa: "Preço da ata",
      assinatura: "Contratação",
    },
    checklist: {
      planejamento: [
        "DFD — Documento de Formalização da Demanda",
        "Previsão no PCA",
        "Justificativa da vantagem da adesão",
      ],
      objeto: ["Anuência do órgão gerenciador", "Aceite do fornecedor"],
      pesquisa: ["Preço registrado na ata conferido"],
      conclusao: ["Autorização da autoridade competente", "Encaminhamento para contratação"],
      assinatura: ["Formalização e assinatura do contrato ou ata"],
      fiscalizacao: ["Designação da fiscalização", "Acompanhamento da execução e entregas"],
    },
  },
};

export function roteiroDaModalidade(modalidade: string): RoteiroModalidade {
  return ROTEIRO_POR_MODALIDADE[modalidade] ?? ROTEIRO_COMPLETO;
}

export function nomeEtapaModalidade(modalidade: string, etapa: EtapaId): string {
  return (
    roteiroDaModalidade(modalidade).nomes[etapa] ??
    ETAPAS.find((e) => e.id === etapa)?.nome ??
    etapa
  );
}

export function checklistDoRoteiro(
  modalidade: string,
): { stage: EtapaId; title: string; sort_order: number }[] {
  const roteiro = roteiroDaModalidade(modalidade);
  return roteiro.etapas.flatMap((stage) =>
    (roteiro.checklist[stage] ?? []).map((title, sort_order) => ({ stage, title, sort_order })),
  );
}

export type EtapasAplicaveisProcesso = {
  etapas: EtapaId[];
  /** Roteiro completo mantido por evidência do checklist (processo anterior). */
  legado: boolean;
};

/**
 * Etapas que este processo realmente percorre. Legado: checklist com item
 * em etapa fora do roteiro da modalidade mantém as 10 etapas. A etapa atual
 * sempre entra na lista, para ninguém ficar preso fora do roteiro.
 */
export function etapasAplicaveisProcesso(
  modalidade: string,
  etapaAtual: EtapaId,
  itens: readonly { stage: string }[],
): EtapasAplicaveisProcesso {
  const roteiro = roteiroDaModalidade(modalidade);
  const foraDoRoteiro = itens.some((item) => !roteiro.etapas.includes(item.stage as EtapaId));
  if (foraDoRoteiro) return { etapas: ETAPAS.map((e) => e.id), legado: true };
  if (roteiro.etapas.includes(etapaAtual)) return { etapas: roteiro.etapas, legado: false };
  const etapas = ETAPAS.map((e) => e.id).filter(
    (id) => roteiro.etapas.includes(id) || id === etapaAtual,
  );
  return { etapas, legado: false };
}

export function proximaEtapaAplicavel(
  modalidade: string,
  etapaAtual: EtapaId,
  itens: readonly { stage: string }[],
): EtapaId | null {
  const { etapas } = etapasAplicaveisProcesso(modalidade, etapaAtual, itens);
  const idx = etapas.indexOf(etapaAtual);
  return idx >= 0 && idx < etapas.length - 1 ? etapas[idx + 1]! : null;
}

export function etapaAnteriorAplicavel(
  modalidade: string,
  etapaAtual: EtapaId,
  itens: readonly { stage: string }[],
): EtapaId | null {
  const { etapas } = etapasAplicaveisProcesso(modalidade, etapaAtual, itens);
  const idx = etapas.indexOf(etapaAtual);
  return idx > 0 ? etapas[idx - 1]! : null;
}

export const MODALIDADES: Record<string, string> = {
  pregao: "Pregão",
  concorrencia: "Concorrência",
  dispensa: "Dispensa",
  inexigibilidade: "Inexigibilidade",
  adesao_ata: "Adesão a ata",
  outro: "Outro",
};

export function proximaEtapa(atual: EtapaId): EtapaId | null {
  const i = ETAPAS.findIndex((e) => e.id === atual);
  return i >= 0 && i < ETAPAS.length - 1 ? ETAPAS[i + 1]!.id : null;
}

export function etapaAnterior(atual: EtapaId): EtapaId | null {
  const i = ETAPAS.findIndex((e) => e.id === atual);
  return i > 0 ? ETAPAS[i - 1]!.id : null;
}

/** Régua de alertas de vencimento: 180, 120, 90, 60 e 30 dias (fonte única compartilhada). */
export type NivelAlerta = "vencido" | "30" | "60" | "90" | "120" | "180" | "ok";

export function diasAte(dataFim: string, hoje: Date = new Date()): number {
  const [a = 0, m = 1, d = 1] = dataFim.split("-").map(Number);
  const fim = Date.UTC(a, m - 1, d);
  const base = Date.UTC(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  return Math.round((fim - base) / 86_400_000);
}

export function nivelAlerta(dias: number): NivelAlerta {
  const nivel = alertLevelForDays(dias);
  if (nivel === null) return "ok";
  if (nivel === "overdue") return "vencido";
  if (nivel === "due") return "30";
  return nivel;
}

/** Retorna somente contratos vigentes que vencem entre hoje e os próximos 90 dias. */
export function selecionarContratosAVencerEm90Dias<
  T extends { status: string; end_date: string; number?: string },
>(contratos: readonly T[], hoje: Date = new Date()): T[] {
  return contratos
    .filter((contrato) => {
      const dias = diasAte(contrato.end_date, hoje);
      return contrato.status === "vigente" && dias >= 0 && dias <= 90;
    })
    .sort(
      (a, b) =>
        a.end_date.localeCompare(b.end_date) ||
        (a.number ?? "").localeCompare(b.number ?? "", "pt-BR"),
    );
}

/**
 * Parses decimal text from Brazilian and international keyboards.
 * Examples: 1.234,56; 1234,56; 1,234.56; 1234.56.
 * Ambiguous single separators are treated as decimal separators, not grouping.
 */
export function numeroDecimal(valor: string): number {
  const texto = valor.trim().replace(/\s/g, "").replace(/^R\$/i, "");
  if (!texto) return Number.NaN;

  const ultimaVirgula = texto.lastIndexOf(",");
  const ultimoPonto = texto.lastIndexOf(".");
  let normalizado = texto;

  if (ultimaVirgula >= 0 && ultimoPonto >= 0) {
    normalizado =
      ultimaVirgula > ultimoPonto
        ? texto.replace(/\./g, "").replace(",", ".")
        : texto.replace(/,/g, "");
  } else if (ultimaVirgula >= 0) {
    const temVirgulasRepetidas = (texto.match(/,/g) ?? []).length > 1;
    normalizado =
      temVirgulasRepetidas && /^[-+]?\d{1,3}(,\d{3})+$/.test(texto)
        ? texto.replace(/,/g, "")
        : texto.replace(",", ".");
  } else if ((texto.match(/\./g) ?? []).length > 1) {
    normalizado = /^[-+]?\d{1,3}(\.\d{3})+$/.test(texto) ? texto.replace(/\./g, "") : texto;
  }

  if (!/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalizado)) {
    return Number.NaN;
  }
  return Number(normalizado);
}

export const ROTULO_ALERTA: Record<NivelAlerta, string> = {
  vencido: "Vencido",
  "30": "Vence em até 30 dias",
  "60": "Vence em até 60 dias",
  "90": "Vence em até 90 dias",
  "120": "Vence em até 120 dias",
  "180": "Vence em até 180 dias",
  ok: "Em dia",
};

export const ORIENTACAO_ALERTA: Record<NivelAlerta, string> = {
  vencido: "Contrato vencido: não execute serviços sem cobertura contratual.",
  "30": "Urgente: formalize o aditivo ou a nova contratação imediatamente.",
  "60": "Prazo crítico: abra o termo aditivo de prorrogação.",
  "90": "Notifique gestor e fiscal para definir as providências.",
  "120": "Planeje a renovação ou o novo processo de contratação.",
  "180": "Inicie o planejamento da renovação ou do novo processo de contratação.",
  ok: "Nenhuma ação necessária no momento.",
};

export function formatarMoeda(v: number | null | undefined): string {
  return (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatarData(iso: string | null | undefined): string {
  if (!iso) return "—";
  const [a, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${a}`;
}

export function dataHojeLocalISO(hoje: Date = new Date()): string {
  return hoje.toLocaleDateString("sv-SE");
}
