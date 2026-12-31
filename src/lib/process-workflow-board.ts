import {
  ETAPAS,
  MODALIDADES,
  etapasAplicaveisProcesso,
  nomeEtapaModalidade,
  type EtapaId,
} from "@/lib/contratacao";
import { DIAS_PROCESSO_PARADO } from "@/lib/process-stagnation";

/**
 * Leitura de gestão (workflow) dos processos de contratação.
 *
 * Não muda regra de etapa/checklist: só deriva, dos dados já gravados, o que
 * a tela precisa responder em segundos — onde está, com quem está, qual o
 * prazo, há quanto tempo não se mexe e qual a próxima providência.
 *
 * Fontes:
 * - responsável atual: responsável do primeiro item pendente da etapa atual;
 *   sem ele, o responsável geral do processo;
 * - prazo atual: prazo desse item pendente; sem ele, o prazo do processo;
 * - dias parado: última atividade conhecida = maior `updated_at` entre o
 *   processo e os itens do checklist dele.
 */

export type ProcessChecklistSummaryItem = {
  stage: string;
  title: string;
  is_done: boolean;
  sort_order: number;
  responsible_name: string | null;
  responsible_user_id: string | null;
  due_date: string | null;
  updated_at: string;
};

export type ProcessBoardSource = {
  id: string;
  number: string;
  title: string;
  modality: string;
  stage: EtapaId;
  status: string;
  priority: string;
  requesting_unit: string | null;
  responsible_name: string | null;
  responsible_user_id: string | null;
  estimated_value: number | null;
  due_date: string | null;
  updated_at: string;
  process_items: ProcessChecklistSummaryItem[];
};

export type ProcessBoardRow = Omit<ProcessBoardSource, "process_items"> & {
  etapaNumero: number;
  totalEtapas: number;
  faltamEtapas: number;
  etapaNome: string;
  pendenciaPrincipal: string;
  pendentesEtapa: number;
  concluidosEtapa: number;
  totalItensEtapa: number;
  responsavelAtualNome: string | null;
  responsavelAtualId: string | null;
  prazoAtual: string | null;
  prazoFonte: "etapa" | "processo" | null;
  ultimaAtividade: string | null;
  diasParado: number | null;
  atrasado: boolean;
  semResponsavel: boolean;
  parado: boolean;
  venceEstaSemana: boolean;
  concluido: boolean;
  roteiroLegado: boolean;
};

const DIA_MS = 86_400_000;

function hojeLocal(agora: Date): number {
  return Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate());
}

function dataISOParaUTC(iso: string | null): number | null {
  if (!iso) return null;
  const [ano, mes, dia] = iso.slice(0, 10).split("-").map(Number);
  if (!ano || !mes || !dia) return null;
  return Date.UTC(ano, mes - 1, dia);
}

/**
 * Fonte agregada no banco (RPC process_workflow_board, A5): só os itens da
 * etapa atual, as etapas presentes no checklist (detecção de legado) e a
 * última atividade já calculada — sem baixar o checklist inteiro de todos
 * os processos. Produz exatamente a mesma linha do caminho completo.
 */
export type ProcessBoardAggregatedSource = Omit<ProcessBoardSource, "process_items"> & {
  itens_etapa_atual: ProcessChecklistSummaryItem[];
  etapas_presentes: string[];
  ultima_atividade: string | null;
};

export function resumirProcessoWorkflow(
  processo: ProcessBoardSource,
  agora = new Date(),
): ProcessBoardRow {
  const { process_items: itens, ...base } = processo;
  const instantes = [processo.updated_at, ...itens.map((item) => item.updated_at)]
    .map((valor) => Date.parse(valor))
    .filter((valor) => Number.isFinite(valor));
  return resumirNucleo(
    base,
    itens.filter((item) => item.stage === processo.stage),
    itens,
    instantes.length ? Math.max(...instantes) : null,
    agora,
  );
}

export function resumirProcessoWorkflowAgregado(
  processo: ProcessBoardAggregatedSource,
  agora = new Date(),
): ProcessBoardRow {
  const { itens_etapa_atual, etapas_presentes, ultima_atividade, ...base } = processo;
  const ultimaMs = ultima_atividade ? Date.parse(ultima_atividade) : Number.NaN;
  return resumirNucleo(
    base,
    itens_etapa_atual,
    etapas_presentes.map((stage) => ({ stage })),
    Number.isFinite(ultimaMs) ? ultimaMs : null,
    agora,
  );
}

function resumirNucleo(
  processo: Omit<ProcessBoardSource, "process_items">,
  itensEtapaBrutos: ProcessChecklistSummaryItem[],
  itensParaRoteiro: readonly { stage: string }[],
  ultimaAtividadeMs: number | null,
  agora: Date,
): ProcessBoardRow {
  const base = processo;
  const aplicaveis = etapasAplicaveisProcesso(processo.modality, processo.stage, itensParaRoteiro);
  const idx = Math.max(0, aplicaveis.etapas.indexOf(processo.stage));
  const proximaId = aplicaveis.etapas[idx + 1];
  const proxima = proximaId
    ? { id: proximaId, nome: nomeEtapaModalidade(processo.modality, proximaId) }
    : undefined;
  const concluido = processo.status === "concluido";
  const itensEtapa = [...itensEtapaBrutos].sort(
    (a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title, "pt-BR"),
  );
  const pendentes = itensEtapa.filter((item) => !item.is_done);
  const primeiraPendencia = pendentes[0];

  const responsavelAtualNome =
    primeiraPendencia?.responsible_name?.trim() || processo.responsible_name?.trim() || null;
  const responsavelAtualId =
    primeiraPendencia?.responsible_user_id || processo.responsible_user_id || null;
  const prazoEtapa = primeiraPendencia?.due_date || null;
  const prazoAtual = prazoEtapa || processo.due_date || null;

  const diasParado =
    ultimaAtividadeMs === null
      ? null
      : Math.max(0, Math.floor((agora.getTime() - ultimaAtividadeMs) / DIA_MS));

  const prazoMs = dataISOParaUTC(prazoAtual);
  const hoje = hojeLocal(agora);
  const diasParaPrazo = prazoMs === null ? null : Math.round((prazoMs - hoje) / DIA_MS);

  return {
    ...base,
    etapaNumero: idx + 1,
    totalEtapas: aplicaveis.etapas.length,
    faltamEtapas: concluido ? 0 : aplicaveis.etapas.length - (idx + 1),
    etapaNome: nomeEtapaModalidade(processo.modality, processo.stage),
    pendenciaPrincipal: concluido
      ? "Processo concluído"
      : (primeiraPendencia?.title ??
        (proxima ? `Avançar para ${proxima.nome}` : "Concluir o processo")),
    pendentesEtapa: pendentes.length,
    concluidosEtapa: itensEtapa.length - pendentes.length,
    totalItensEtapa: itensEtapa.length,
    responsavelAtualNome,
    responsavelAtualId,
    prazoAtual,
    prazoFonte: prazoEtapa ? "etapa" : processo.due_date ? "processo" : null,
    ultimaAtividade: ultimaAtividadeMs === null ? null : new Date(ultimaAtividadeMs).toISOString(),
    diasParado,
    atrasado: !concluido && diasParaPrazo !== null && diasParaPrazo < 0,
    semResponsavel: !concluido && !responsavelAtualNome && !responsavelAtualId,
    parado: !concluido && diasParado !== null && diasParado > DIAS_PROCESSO_PARADO,
    venceEstaSemana:
      !concluido && diasParaPrazo !== null && diasParaPrazo >= 0 && diasParaPrazo <= 7,
    concluido,
    roteiroLegado: aplicaveis.legado,
  };
}

export type FiltroRapidoProcesso =
  "todos" | "comigo" | "sem_responsavel" | "atrasados" | "parados" | "vencendo_semana";

export type OrdenacaoProcesso = "prazo" | "parado" | "responsavel" | "etapa";

export function chaveProfissional(row: ProcessBoardRow): string | null {
  if (row.responsavelAtualId) return `id:${row.responsavelAtualId}`;
  if (row.responsavelAtualNome)
    return `nome:${row.responsavelAtualNome.toLocaleLowerCase("pt-BR")}`;
  return null;
}

export function correspondeFiltroRapido(
  row: ProcessBoardRow,
  filtro: FiltroRapidoProcesso,
  userId: string,
): boolean {
  switch (filtro) {
    case "comigo":
      return Boolean(userId) && row.responsavelAtualId === userId && !row.concluido;
    case "sem_responsavel":
      return row.semResponsavel;
    case "atrasados":
      return row.atrasado;
    case "parados":
      return row.parado;
    case "vencendo_semana":
      return row.venceEstaSemana;
    default:
      return true;
  }
}

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

export type FiltrosProcessos = {
  busca: string;
  status: "todos" | "em_andamento" | "concluido";
  etapa: "todas" | EtapaId;
  modalidade: string;
  profissional: string;
};

export function filtrarProcessosBase(
  rows: readonly ProcessBoardRow[],
  filtros: FiltrosProcessos,
): ProcessBoardRow[] {
  const termo = normalizar(filtros.busca.trim());
  return rows.filter((row) => {
    if (filtros.status === "concluido" && !row.concluido) return false;
    if (filtros.status === "em_andamento" && row.concluido) return false;
    if (filtros.etapa !== "todas" && row.stage !== filtros.etapa) return false;
    if (filtros.modalidade !== "todas" && row.modality !== filtros.modalidade) return false;
    if (filtros.profissional !== "todos" && chaveProfissional(row) !== filtros.profissional)
      return false;
    if (!termo) return true;
    const texto = normalizar(
      [
        row.number,
        row.title,
        row.requesting_unit ?? "",
        row.responsavelAtualNome ?? "",
        row.responsible_name ?? "",
        MODALIDADES[row.modality] ?? row.modality,
        row.etapaNome,
        row.pendenciaPrincipal,
      ].join(" "),
    );
    return termo.split(/\s+/).every((parte) => texto.includes(parte));
  });
}

function compararPrazo(a: ProcessBoardRow, b: ProcessBoardRow): number {
  if (a.concluido !== b.concluido) return a.concluido ? 1 : -1;
  const pa = a.prazoAtual ?? "9999-12-31";
  const pb = b.prazoAtual ?? "9999-12-31";
  return (
    pa.localeCompare(pb) ||
    (b.diasParado ?? -1) - (a.diasParado ?? -1) ||
    a.number.localeCompare(b.number, "pt-BR")
  );
}

export function ordenarProcessos(
  rows: readonly ProcessBoardRow[],
  ordenacao: OrdenacaoProcesso,
): ProcessBoardRow[] {
  const copia = [...rows];
  switch (ordenacao) {
    case "parado":
      return copia.sort(
        (a, b) =>
          Number(a.concluido) - Number(b.concluido) ||
          (b.diasParado ?? -1) - (a.diasParado ?? -1) ||
          compararPrazo(a, b),
      );
    case "responsavel":
      return copia.sort((a, b) => {
        const na = a.responsavelAtualNome;
        const nb = b.responsavelAtualNome;
        if (!na && nb) return 1;
        if (na && !nb) return -1;
        return (na ?? "").localeCompare(nb ?? "", "pt-BR") || compararPrazo(a, b);
      });
    case "etapa":
      return copia.sort((a, b) => a.etapaNumero - b.etapaNumero || compararPrazo(a, b));
    default:
      return copia.sort(compararPrazo);
  }
}

export type ResumoWorkflowProcessos = {
  total: number;
  emAndamento: number;
  concluidos: number;
  atrasados: number;
  semResponsavel: number;
  parados: number;
  gargalo: { id: EtapaId; nome: string; numero: number; total: number }[];
};

export function resumirWorkflow(rows: readonly ProcessBoardRow[]): ResumoWorkflowProcessos {
  const ativos = rows.filter((row) => !row.concluido);
  return {
    total: rows.length,
    emAndamento: ativos.length,
    concluidos: rows.length - ativos.length,
    atrasados: ativos.filter((row) => row.atrasado).length,
    semResponsavel: ativos.filter((row) => row.semResponsavel).length,
    parados: ativos.filter((row) => row.parado).length,
    gargalo: ETAPAS.map((etapa, idx) => ({
      id: etapa.id,
      nome: etapa.nome,
      numero: idx + 1,
      total: ativos.filter((row) => row.stage === etapa.id).length,
    })),
  };
}

export function profissionaisDosProcessos(rows: readonly ProcessBoardRow[]) {
  const mapa = new Map<string, { chave: string; nome: string; total: number }>();
  for (const row of rows) {
    const chave = chaveProfissional(row);
    if (!chave) continue;
    const atual = mapa.get(chave);
    if (atual) atual.total += 1;
    else
      mapa.set(chave, {
        chave,
        nome: row.responsavelAtualNome ?? "Responsável vinculado",
        total: 1,
      });
  }
  return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}
