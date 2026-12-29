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
  julgamento: ["Julgamento das propostas", "Recursos e homologação"],
  assinatura: ["Formalização e assinatura do contrato ou ata"],
  fiscalizacao: ["Designação da fiscalização", "Acompanhamento da execução e entregas"],
};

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
