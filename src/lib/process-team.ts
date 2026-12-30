// Painel da equipe e alertas do workflow de processos (Fase 5).
//
// Tudo derivado de fonte real já carregada: linhas do quadro (responsável,
// prazo, dias parado) e histórico de passagem (audit_events
// process.stage_advanced/returned). Sem histórico suficiente, tempo médio
// fica null e a tela diz isso — nenhum número é inventado.
//
// Régua de alertas (deduplicada por chave):
// - recebida: passagem para o responsável nas últimas 72h, uma por evento;
// - prazo: vence em 3 dias, vence hoje, atrasado (marco semanal do atraso);
// - parado: mais de 8 dias sem atividade (marcos 9/16/30 dias);
// - sem responsável: processo ativo sem responsável atual;
// - escalonamento ao gestor: atrasado há 7+ dias, parado há 16+ dias ou
//   sem responsável. O alerta em tela é imediato; etapa recebida e parado
//   já têm e-mail pela outbox operacional existente, prazo e escalonamento
//   dependem da migration da Fase 5 + função publicada.

import { ETAPAS, type EtapaId } from "@/lib/contratacao";
import { chaveProfissional, type ProcessBoardRow } from "@/lib/process-workflow-board";

export type EventoEquipeProcesso = {
  id: string;
  processId: string;
  action: string;
  created_at: string;
  de: string | null;
  para: string | null;
  responsavelSeguinteId: string | null;
  devolucao: boolean;
};

export type LinhaEquipe = {
  chave: string;
  nome: string;
  total: number;
  atrasados: number;
  parados: number;
  vencendoSemana: number;
};

export type TempoMedioEtapa = {
  id: EtapaId;
  nome: string;
  amostras: number;
  diasMedios: number | null;
};

export type PainelEquipe = {
  porProfissional: LinhaEquipe[];
  semResponsavel: number;
  tempoMedioPorEtapa: TempoMedioEtapa[];
  /** Etapas com mais trabalho travado no mês corrente. */
  gargalosDoMes: { id: EtapaId; nome: string; travados: number; devolucoes: number }[];
  historicoSuficiente: boolean;
};

const DIA_MS = 86_400_000;

export function painelDaEquipe(
  rows: readonly ProcessBoardRow[],
  eventos: readonly EventoEquipeProcesso[],
  agora = new Date(),
): PainelEquipe {
  const ativos = rows.filter((row) => !row.concluido);
  const mapa = new Map<string, LinhaEquipe>();
  let semResponsavel = 0;
  for (const row of ativos) {
    const chave = chaveProfissional(row);
    if (!chave) {
      semResponsavel += 1;
      continue;
    }
    const atual = mapa.get(chave) ?? {
      chave,
      nome: row.responsavelAtualNome ?? "Responsável vinculado",
      total: 0,
      atrasados: 0,
      parados: 0,
      vencendoSemana: 0,
    };
    atual.total += 1;
    if (row.atrasado) atual.atrasados += 1;
    if (row.parado) atual.parados += 1;
    if (row.venceEstaSemana) atual.vencendoSemana += 1;
    mapa.set(chave, atual);
  }

  // Tempo em cada etapa: entre a entrada (passagem para a etapa) e a saída
  // (próxima passagem do mesmo processo). Só amostras fechadas contam.
  const porProcesso = new Map<string, EventoEquipeProcesso[]>();
  for (const evento of eventos) {
    if (evento.action !== "process.stage_advanced" && evento.action !== "process.stage_returned")
      continue;
    const lista = porProcesso.get(evento.processId) ?? [];
    lista.push(evento);
    porProcesso.set(evento.processId, lista);
  }
  const duracoes = new Map<string, number[]>();
  for (const lista of porProcesso.values()) {
    const ordenados = [...lista].sort((a, b) => a.created_at.localeCompare(b.created_at));
    for (let i = 0; i + 1 < ordenados.length; i += 1) {
      const entrada = ordenados[i]!;
      const saida = ordenados[i + 1]!;
      if (!entrada.para) continue;
      const dias = (Date.parse(saida.created_at) - Date.parse(entrada.created_at)) / DIA_MS;
      if (!Number.isFinite(dias) || dias < 0) continue;
      const amostras = duracoes.get(entrada.para) ?? [];
      amostras.push(dias);
      duracoes.set(entrada.para, amostras);
    }
  }
  const tempoMedioPorEtapa = ETAPAS.map((etapa) => {
    const amostras = duracoes.get(etapa.id) ?? [];
    return {
      id: etapa.id,
      nome: etapa.nome,
      amostras: amostras.length,
      diasMedios: amostras.length
        ? Math.round((amostras.reduce((soma, d) => soma + d, 0) / amostras.length) * 10) / 10
        : null,
    };
  });

  const inicioMes = new Date(agora.getFullYear(), agora.getMonth(), 1).getTime();
  const gargalosDoMes = ETAPAS.map((etapa) => ({
    id: etapa.id,
    nome: etapa.nome,
    travados: ativos.filter(
      (row) => row.stage === etapa.id && (row.atrasado || row.parado || row.semResponsavel),
    ).length,
    devolucoes: eventos.filter(
      (evento) =>
        evento.devolucao && evento.de === etapa.id && Date.parse(evento.created_at) >= inicioMes,
    ).length,
  }))
    .filter((g) => g.travados > 0 || g.devolucoes > 0)
    .sort((a, b) => b.travados + b.devolucoes - (a.travados + a.devolucoes));

  return {
    porProfissional: [...mapa.values()].sort(
      (a, b) =>
        b.atrasados - a.atrasados || b.total - a.total || a.nome.localeCompare(b.nome, "pt-BR"),
    ),
    semResponsavel,
    tempoMedioPorEtapa,
    gargalosDoMes,
    historicoSuficiente: tempoMedioPorEtapa.some((t) => t.amostras > 0),
  };
}

export type TipoAlertaProcesso =
  "recebida" | "prazo_proximo" | "prazo_hoje" | "atrasado" | "parado" | "sem_responsavel";

export type AlertaProcesso = {
  /** Chave de deduplicação estável do marco do alerta. */
  chave: string;
  tipo: TipoAlertaProcesso;
  processId: string;
  numero: string;
  titulo: string;
  etapaNome: string;
  responsavelNome: string | null;
  responsavelId: string | null;
  mensagem: string;
  /** Gestor também precisa ver (escalonamento). */
  escalarGestor: boolean;
};

function diasParaPrazo(row: ProcessBoardRow, agora: Date): number | null {
  if (!row.prazoAtual) return null;
  const [ano, mes, dia] = row.prazoAtual.slice(0, 10).split("-").map(Number);
  if (!ano || !mes || !dia) return null;
  const hoje = Date.UTC(agora.getFullYear(), agora.getMonth(), agora.getDate());
  return Math.round((Date.UTC(ano, mes - 1, dia) - hoje) / DIA_MS);
}

export function alertasDosProcessos(
  rows: readonly ProcessBoardRow[],
  eventos: readonly EventoEquipeProcesso[],
  agora = new Date(),
): AlertaProcesso[] {
  const alertas: AlertaProcesso[] = [];
  const porId = new Map(rows.map((row) => [row.id, row]));

  for (const evento of eventos) {
    const row = porId.get(evento.processId);
    if (!row || row.concluido || !evento.responsavelSeguinteId) continue;
    const idadeHoras = (agora.getTime() - Date.parse(evento.created_at)) / 3_600_000;
    if (!Number.isFinite(idadeHoras) || idadeHoras < 0 || idadeHoras > 72) continue;
    if (row.responsavelAtualId !== evento.responsavelSeguinteId) continue;
    alertas.push({
      chave: `recebida:${evento.id}`,
      tipo: "recebida",
      processId: row.id,
      numero: row.number,
      titulo: row.title,
      etapaNome: row.etapaNome,
      responsavelNome: row.responsavelAtualNome,
      responsavelId: row.responsavelAtualId,
      mensagem: `Etapa recebida: ${row.etapaNome}. Próxima providência: ${row.pendenciaPrincipal}.`,
      escalarGestor: false,
    });
  }

  for (const row of rows) {
    if (row.concluido) continue;
    const base = {
      processId: row.id,
      numero: row.number,
      titulo: row.title,
      etapaNome: row.etapaNome,
      responsavelNome: row.responsavelAtualNome,
      responsavelId: row.responsavelAtualId,
    };
    const dias = diasParaPrazo(row, agora);
    if (dias !== null && dias < 0) {
      const marcoSemanal = Math.floor(-dias / 7);
      alertas.push({
        ...base,
        chave: `atrasado:${row.id}:${row.prazoAtual}:${marcoSemanal}`,
        tipo: "atrasado",
        mensagem: `Prazo vencido há ${-dias} dia(s) na etapa ${row.etapaNome}.`,
        escalarGestor: -dias >= 7,
      });
    } else if (dias === 0) {
      alertas.push({
        ...base,
        chave: `prazo_hoje:${row.id}:${row.prazoAtual}`,
        tipo: "prazo_hoje",
        mensagem: `Prazo vence hoje na etapa ${row.etapaNome}.`,
        escalarGestor: false,
      });
    } else if (dias !== null && dias <= 3) {
      alertas.push({
        ...base,
        chave: `prazo_proximo:${row.id}:${row.prazoAtual}`,
        tipo: "prazo_proximo",
        mensagem: `Prazo vence em ${dias} dia(s) na etapa ${row.etapaNome}.`,
        escalarGestor: false,
      });
    }
    if (row.parado && row.diasParado !== null) {
      const marco = row.diasParado >= 30 ? 30 : row.diasParado >= 16 ? 16 : 9;
      alertas.push({
        ...base,
        chave: `parado:${row.id}:${marco}`,
        tipo: "parado",
        mensagem: `Sem atividade há ${row.diasParado} dia(s) na etapa ${row.etapaNome}.`,
        escalarGestor: row.diasParado >= 16,
      });
    }
    if (row.semResponsavel) {
      alertas.push({
        ...base,
        chave: `sem_responsavel:${row.id}:${row.stage}`,
        tipo: "sem_responsavel",
        mensagem: `Sem responsável atual na etapa ${row.etapaNome}.`,
        escalarGestor: true,
      });
    }
  }

  const vistos = new Set<string>();
  return alertas
    .filter((alerta) => {
      if (vistos.has(alerta.chave)) return false;
      vistos.add(alerta.chave);
      return true;
    })
    .sort(
      (a, b) =>
        Number(b.escalarGestor) - Number(a.escalarGestor) ||
        a.numero.localeCompare(b.numero, "pt-BR"),
    );
}
