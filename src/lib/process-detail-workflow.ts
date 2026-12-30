import { ETAPAS, type EtapaId } from "@/lib/contratacao";

export type AcaoPrincipalProcesso =
  "documentos" | "itens_precos" | "avancar" | "concluir" | "checklist";

export function progressoProcessoTexto(
  stage: EtapaId,
  itens: readonly { stage: string; is_done: boolean }[],
  status?: string,
): string {
  const idx = Math.max(
    0,
    ETAPAS.findIndex((e) => e.id === stage),
  );
  const daEtapa = itens.filter((i) => i.stage === stage);
  const feitos = daEtapa.filter((i) => i.is_done).length;
  const faltam = status === "concluido" ? 0 : ETAPAS.length - (idx + 1);
  return `Etapa ${idx + 1} de ${ETAPAS.length} · faltam ${faltam} etapa(s) · nesta etapa ${feitos}/${daEtapa.length} itens`;
}

export function acaoPrincipalProcesso(
  stage: EtapaId,
  pendentesEtapa: number,
  status?: string,
): { tipo: AcaoPrincipalProcesso; rotulo: string } {
  if (status === "concluido") return { tipo: "checklist", rotulo: "Ver checklist" };
  if (pendentesEtapa === 0) {
    return stage === "fiscalizacao"
      ? { tipo: "concluir", rotulo: "Concluir processo" }
      : { tipo: "avancar", rotulo: "Avançar etapa" };
  }
  if (stage === "objeto" || stage === "pesquisa")
    return { tipo: "itens_precos", rotulo: "Abrir itens, preços e orçamento" };
  if (stage === "planejamento" || stage === "estudos" || stage === "parecer")
    return { tipo: "documentos", rotulo: "Abrir documentos da etapa" };
  return { tipo: "checklist", rotulo: "Resolver pendência da etapa" };
}

/**
 * Motivo pelo qual "Concluir processo" fica desabilitado, espelhando a regra
 * real: só conclui na fiscalização e com todo o checklist concluído
 * (concluir() na tela e trigger de guarda no banco). Null = pode concluir.
 */
export function motivoBloqueioConclusaoProcesso(
  stage: EtapaId,
  itens: readonly { stage: string; is_done: boolean }[],
  status?: string,
): string | null {
  if (status === "concluido") return "Processo já concluído";
  if (itens.some((i) => i.stage === stage && !i.is_done)) {
    return "Conclua os itens pendentes da etapa para concluir";
  }
  if (itens.some((i) => !i.is_done)) {
    return "Conclua os itens pendentes do checklist para concluir";
  }
  return null;
}

export type EventoPassagemProcesso = {
  id: string;
  created_at: string;
  actor_id: string | null;
  de: string | null;
  para: string | null;
  responsavelSeguinte: string | null;
  nota: string | null;
  devolucao: boolean;
};

function texto(valor: unknown): string | null {
  return typeof valor === "string" && valor.trim() ? valor.trim() : null;
}

export function interpretarPassagensProcesso(
  rows: readonly {
    id: string;
    action: string;
    actor_id: string | null;
    created_at: string;
    details: unknown;
  }[],
): EventoPassagemProcesso[] {
  return rows
    .filter((r) => r.action === "process.stage_advanced" || r.action === "process.stage_returned")
    .map((r) => {
      const d =
        r.details && typeof r.details === "object" && !Array.isArray(r.details)
          ? (r.details as Record<string, unknown>)
          : {};
      return {
        id: r.id,
        created_at: r.created_at,
        actor_id: r.actor_id,
        de: texto(d["from_stage"]),
        para: texto(d["to_stage"]),
        responsavelSeguinte: texto(d["next_responsible_name"]),
        nota: texto(d["note"]),
        devolucao: r.action === "process.stage_returned",
      };
    });
}

export function nomeEtapa(id: string | null): string {
  if (!id) return "—";
  return ETAPAS.find((e) => e.id === id)?.nome ?? id;
}
