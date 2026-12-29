// Linha do tempo única do contrato (Fase 3 das prioridades).
//
// Agregação somente leitura sobre os objetos que já existem — contrato,
// aditivos, minutas geradas vinculadas, empenhos, ordens de fornecimento
// (consumos agrupados por referência), certidões/documentos do fornecedor
// contratado, alertas de vencimento enviados e auditoria. Nenhuma tabela
// nova copia esses dados: cada evento referencia o objeto original e a tela
// liga de volta para ele. A auditoria continua append-only; aqui ela é só
// lida, nunca escrita.
//
// Data do evento × data do registro: quando o fato tem data própria
// (assinatura do aditivo, emissão do empenho, emissão da certidão), o evento
// se posiciona nela e o resumo mostra "registrado em …" quando o cadastro no
// sistema foi em outro dia — assinatura passada não vira registro de hoje, e
// registro tardio não reescreve a cronologia do contrato.

import { formatarData, formatarMoeda } from "@/lib/contratacao";
import {
  amendmentSummary,
  describeAmendmentEffects,
  normalizeAmendmentStatus,
} from "@/lib/amendment-draft";
import {
  resumirDetalhesAuditoria,
  rotuloAcaoAuditoria,
  rotuloEntidadeAuditoria,
} from "@/lib/audit-history-helper";
import { groupMovementsBySupplyOrder } from "@/lib/supply-order-history-helper";
import { hasExplicitTestMarker } from "@/lib/test-data-visibility";

export type ContractTimelineKind =
  "contrato" | "aditivo" | "minuta" | "empenho" | "ordem" | "certidao" | "alerta" | "auditoria";

export const ROTULOS_TIPO_LINHA_TEMPO: Record<ContractTimelineKind, string> = {
  contrato: "Contrato",
  aditivo: "Aditivo",
  minuta: "Minuta gerada",
  empenho: "Empenho",
  ordem: "Ordem de fornecimento/serviço",
  certidao: "Certidão/documento do fornecedor",
  alerta: "Alerta enviado",
  auditoria: "Auditoria",
};

export type ContractTimelineLink =
  | { label: string; destino: "interno" }
  | {
      label: string;
      destino: "rota";
      to: "/documentos" | "/fornecedores" | "/historico";
      search?: Record<string, string | number>;
    };

export type ContractTimelineEvent = {
  id: string;
  kind: ContractTimelineKind;
  /** Instante de ordenação/agrupamento (meio-dia local para datas sem hora). */
  occurredAt: number;
  /** true quando o fato só tem data (assinatura, emissão): exibir sem hora. */
  dateOnly: boolean;
  /** ISO original do fato, para exibição. */
  occurredAtIso: string;
  summary: string;
  actorId: string | null;
  actorName: string | null;
  link: ContractTimelineLink | null;
  searchText: string;
};

export type TimelineContractRow = {
  id: string;
  number: string;
  object: string;
  instrument_type: string;
  supplier_id: string | null;
  total_value: number;
  start_date: string;
  end_date: string;
  status: string;
  created_at: string;
  created_by: string | null;
};

export type TimelineAmendmentRow = {
  id: string;
  number: string;
  kind: string;
  signed_at: string | null;
  created_at: string;
  created_by: string | null;
  new_end_date: string | null;
  value_change: number;
  notes: string | null;
  /** Fase 7: ausente = legado formalizado. */
  status?: string | null;
  effects?: unknown;
  formalized_at?: string | null;
  cancelled_at?: string | null;
  cancelled_by?: string | null;
  cancellation_reason?: string | null;
};

export type TimelineGeneratedDocumentRow = {
  id: string;
  title: string;
  status: string;
  document_type: string | null;
  amendment_id: string | null;
  created_at: string;
  created_by: string | null;
  signed_at: string | null;
};

export type TimelineCommitmentRow = {
  id: string;
  number: string;
  amount: number;
  issued_on: string;
  status: string;
  notes: string | null;
  created_at: string;
  created_by: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
};

export type TimelineContractItemRow = {
  id: string;
  line_number: number;
  description: string;
  unit: string;
};

export type TimelineMovementRow = {
  id: string;
  contract_item_id: string;
  movement_type: string;
  quantity: number;
  unit_value_snapshot: number;
  reason: string;
  reference_number: string | null;
  created_at: string;
  created_by: string | null;
};

export type TimelineSupplierDocumentRow = {
  id: string;
  supplier_id: string;
  title: string;
  document_type: string | null;
  issue_date: string | null;
  expires_at: string | null;
  status: string;
  created_at: string;
  created_by: string | null;
};

export type TimelineAlertDeliveryRow = {
  id: string;
  alert_level: string;
  due_on: string;
  sent_at: string;
  recipient_user_id: string | null;
  /** Papel do destinatário (Fase 1); null enquanto a migration não foi aplicada. */
  recipient_role: string | null;
  read_at: string | null;
  action_at: string | null;
};

export type TimelineAuditRow = {
  id: string;
  action: string;
  actor_id: string | null;
  created_at: string;
  details: unknown;
  entity: string;
  entity_id: string | null;
};

export type ContractTimelineInput = {
  contract: TimelineContractRow;
  supplierName?: string | null;
  amendments: TimelineAmendmentRow[];
  generatedDocuments: TimelineGeneratedDocumentRow[];
  commitments: TimelineCommitmentRow[];
  contractItems: TimelineContractItemRow[];
  movements: TimelineMovementRow[];
  supplierDocuments: TimelineSupplierDocumentRow[];
  alertDeliveries: TimelineAlertDeliveryRow[];
  auditEvents: TimelineAuditRow[];
  /** Nomes resolvidos de autores/destinatários; ausência degrada o rótulo. */
  actorNames?: ReadonlyMap<string, string>;
  /** Segregação de dados de teste: desligado oculta objetos com marcador. */
  showTestData: boolean;
  /** Módulos habilitados na Secretaria; sem módulo, o evento fica sem link. */
  canOpenDocuments: boolean;
  canOpenSupplier: boolean;
};

const ROTULOS_STATUS_MINUTA: Record<string, string> = {
  draft: "rascunho",
  signed: "assinada",
  cancelled: "cancelada",
};

const ROTULOS_PAPEL_DESTINATARIO: Record<string, string> = {
  responsavel: "responsável pelo contrato",
  admin_escalonamento: "administrador (escalonamento)",
  admin_sem_responsavel: "administrador (contrato sem responsável)",
  admin_legado: "administrador",
};

function rotuloMarcoAlerta(alertLevel: string): string {
  if (alertLevel === "overdue") return "vencido";
  if (alertLevel === "due") return "vencimento";
  return `${alertLevel} dias antes do vencimento`;
}

/** Meio-dia local: data sem hora não muda de mês por fuso na ordenação. */
function instanteDataSemHora(isoDate: string): number {
  return Date.parse(`${isoDate.slice(0, 10)}T12:00:00`);
}

function instanteValido(value: number): boolean {
  return Number.isFinite(value);
}

/** "registrado em 29/12/2026" só quando o cadastro foi em outro dia do fato. */
function sufixoRegistro(fatoIso: string, registroIso: string | null | undefined): string {
  if (!registroIso) return "";
  if (registroIso.slice(0, 10) === fatoIso.slice(0, 10)) return "";
  return ` · registrado em ${formatarData(registroIso)}`;
}

function nomeAtor(
  actorId: string | null,
  actorNames: ReadonlyMap<string, string> | undefined,
): string | null {
  if (!actorId) return null;
  return actorNames?.get(actorId) ?? null;
}

export function buildContractTimeline(input: ContractTimelineInput): ContractTimelineEvent[] {
  const { contract, showTestData, actorNames } = input;
  const events: ContractTimelineEvent[] = [];
  const instrumento = contract.instrument_type === "ata_registro_precos" ? "Ata" : "Contrato";

  // Objetos incluídos definem o recorte da auditoria: evento de objeto
  // oculto (dado de teste) não vaza pela trilha.
  const objetosAuditaveis = new Set<string>([`contracts:${contract.id}`]);

  const createdAt = Date.parse(contract.created_at);
  if (instanteValido(createdAt)) {
    events.push({
      id: `contrato:${contract.id}`,
      kind: "contrato",
      occurredAt: createdAt,
      dateOnly: false,
      occurredAtIso: contract.created_at,
      summary:
        `${instrumento} nº ${contract.number} cadastrado · vigência de ` +
        `${formatarData(contract.start_date)} a ${formatarData(contract.end_date)} · ` +
        formatarMoeda(Number(contract.total_value)),
      actorId: contract.created_by,
      actorName: nomeAtor(contract.created_by, actorNames),
      link: { label: "Ver contrato", destino: "interno" },
      searchText: [contract.number, contract.object, input.supplierName, contract.status]
        .filter(Boolean)
        .join(" "),
    });
  }

  const amendments = input.amendments.filter(
    (item) => showTestData || !hasExplicitTestMarker(item.number),
  );
  const amendmentById = new Map(amendments.map((item) => [item.id, item]));
  for (const item of amendments) {
    const statusAditivo = normalizeAmendmentStatus(item.status);
    const resumo = amendmentSummary(item);
    if (statusAditivo !== "formalizado") {
      // Fase 7: rascunho fora da linha do tempo oficial — só o evento de
      // elaboração iniciada (e o descarte, quando cancelado). Efeitos
      // pretendidos e auditoria das edições não entram.
      const iniciado = Date.parse(item.created_at);
      if (instanteValido(iniciado)) {
        events.push({
          id: `aditivo-elaboracao:${item.id}`,
          kind: "aditivo",
          occurredAt: iniciado,
          dateOnly: false,
          occurredAtIso: item.created_at,
          summary: `Aditivo ${item.number} — elaboração iniciada (em elaboração, sem efeito no contrato)`,
          actorId: item.created_by,
          actorName: nomeAtor(item.created_by, actorNames),
          link: { label: "Ver histórico de aditivos", destino: "interno" },
          searchText: [item.number, "em elaboração", resumo.kindLabel].filter(Boolean).join(" "),
        });
      }
      if (statusAditivo === "cancelado" && item.cancelled_at) {
        const cancelado = Date.parse(item.cancelled_at);
        if (instanteValido(cancelado)) {
          events.push({
            id: `aditivo-cancelado:${item.id}`,
            kind: "aditivo",
            occurredAt: cancelado,
            dateOnly: false,
            occurredAtIso: item.cancelled_at,
            summary:
              `Aditivo ${item.number} em elaboração descartado/cancelado` +
              (item.cancellation_reason ? ` · motivo: ${item.cancellation_reason}` : ""),
            actorId: item.cancelled_by ?? null,
            actorName: nomeAtor(item.cancelled_by ?? null, actorNames),
            link: { label: "Ver histórico de aditivos", destino: "interno" },
            searchText: [item.number, "cancelado", item.cancellation_reason]
              .filter(Boolean)
              .join(" "),
          });
        }
      }
      continue;
    }
    objetosAuditaveis.add(`contract_amendments:${item.id}`);
    const dataFato =
      item.signed_at ?? item.formalized_at?.slice(0, 10) ?? item.created_at.slice(0, 10);
    const signedAt = instanteDataSemHora(dataFato);
    if (!instanteValido(signedAt)) continue;
    const partes = [
      `Aditivo ${item.number} — ${resumo.kindLabel}`,
      item.signed_at ? `assinado em ${formatarData(item.signed_at)}` : "formalizado",
    ];
    if (resumo.effects.length > 1) {
      partes.push(...describeAmendmentEffects(resumo.effects));
    } else {
      if (resumo.newEndDate) partes.push(`nova vigência até ${formatarData(resumo.newEndDate)}`);
      if (resumo.valueChange !== 0) {
        partes.push(`alteração de ${formatarMoeda(resumo.valueChange)}`);
      }
    }
    events.push({
      id: `aditivo:${item.id}`,
      kind: "aditivo",
      occurredAt: signedAt,
      dateOnly: true,
      occurredAtIso: dataFato,
      summary: partes.join(" · ") + sufixoRegistro(dataFato, item.created_at),
      actorId: item.created_by,
      actorName: nomeAtor(item.created_by, actorNames),
      link: { label: "Ver histórico de aditivos", destino: "interno" },
      searchText: [item.number, resumo.kindLabel, item.notes].filter(Boolean).join(" "),
    });
  }

  const generatedDocuments = input.generatedDocuments.filter(
    (doc) => showTestData || !hasExplicitTestMarker(doc.title),
  );
  for (const doc of generatedDocuments) {
    objetosAuditaveis.add(`generated_documents:${doc.id}`);
    const created = Date.parse(doc.created_at);
    if (!instanteValido(created)) continue;
    const aditivoVinculado = doc.amendment_id ? amendmentById.get(doc.amendment_id) : undefined;
    const partes = [`Minuta gerada: ${doc.title}`];
    if (aditivoVinculado) partes.push(`aditivo ${aditivoVinculado.number}`);
    partes.push(ROTULOS_STATUS_MINUTA[doc.status] ?? doc.status);
    if (doc.signed_at) partes.push(`assinada em ${formatarData(doc.signed_at)}`);
    events.push({
      id: `minuta:${doc.id}`,
      kind: "minuta",
      occurredAt: created,
      dateOnly: false,
      occurredAtIso: doc.created_at,
      summary: partes.join(" · "),
      actorId: doc.created_by,
      actorName: nomeAtor(doc.created_by, actorNames),
      link: input.canOpenDocuments
        ? {
            label: "Abrir minuta",
            destino: "rota",
            to: "/documentos",
            search: { documento: doc.id },
          }
        : null,
      searchText: [doc.title, doc.document_type, doc.status, aditivoVinculado?.number]
        .filter(Boolean)
        .join(" "),
    });
  }

  const commitments = input.commitments.filter(
    (item) => showTestData || !hasExplicitTestMarker(item.number),
  );
  for (const item of commitments) {
    objetosAuditaveis.add(`contract_commitments:${item.id}`);
    const issued = instanteDataSemHora(item.issued_on);
    if (instanteValido(issued)) {
      events.push({
        id: `empenho:${item.id}`,
        kind: "empenho",
        occurredAt: issued,
        dateOnly: true,
        occurredAtIso: item.issued_on,
        summary:
          `Empenho ${item.number} emitido em ${formatarData(item.issued_on)} · ` +
          formatarMoeda(Number(item.amount)) +
          sufixoRegistro(item.issued_on, item.created_at),
        actorId: item.created_by,
        actorName: nomeAtor(item.created_by, actorNames),
        link: { label: "Ver empenhos e saldo", destino: "interno" },
        searchText: [item.number, item.notes, item.status].filter(Boolean).join(" "),
      });
    }
    if (item.cancelled_at) {
      const cancelled = Date.parse(item.cancelled_at);
      if (instanteValido(cancelled)) {
        events.push({
          id: `empenho-cancelado:${item.id}`,
          kind: "empenho",
          occurredAt: cancelled,
          dateOnly: false,
          occurredAtIso: item.cancelled_at,
          summary:
            `Empenho ${item.number} cancelado` +
            (item.cancellation_reason ? ` · motivo: ${item.cancellation_reason}` : ""),
          actorId: item.cancelled_by,
          actorName: nomeAtor(item.cancelled_by, actorNames),
          link: { label: "Ver empenhos e saldo", destino: "interno" },
          searchText: [item.number, item.cancellation_reason, "cancelado"]
            .filter(Boolean)
            .join(" "),
        });
      }
    }
  }

  // Ordens de fornecimento/serviço: consumos agrupados pela referência
  // (mesma leitura do saldo de itens). Consumo sem referência não é ordem e
  // fica só no saldo; estorno com referência entra como evento da ordem.
  for (const item of input.contractItems) objetosAuditaveis.add(`contract_items:${item.id}`);
  const movements = input.movements.filter(
    (movement) => showTestData || !hasExplicitTestMarker(movement.reference_number),
  );
  for (const movement of movements) {
    objetosAuditaveis.add(`contract_item_movements:${movement.id}`);
  }
  const autorPorReferencia = new Map<string, string | null>();
  for (const movement of [...movements].sort((a, b) => a.created_at.localeCompare(b.created_at))) {
    const referencia = movement.reference_number?.trim();
    if (referencia && !autorPorReferencia.has(referencia)) {
      autorPorReferencia.set(referencia, movement.created_by);
    }
  }
  for (const order of groupMovementsBySupplyOrder(movements, input.contractItems)) {
    const created = Date.parse(order.createdAt);
    if (!instanteValido(created)) continue;
    const actorId = autorPorReferencia.get(order.referenceNumber) ?? null;
    events.push({
      id: `ordem:${order.referenceNumber}`,
      kind: "ordem",
      occurredAt: created,
      dateOnly: false,
      occurredAtIso: order.createdAt,
      summary:
        `Ordem ${order.referenceNumber} · ${order.itemsCount} item(ns) · ` +
        formatarMoeda(order.totalValue),
      actorId,
      actorName: nomeAtor(actorId, actorNames),
      link: { label: "Ver itens e ordens", destino: "interno" },
      searchText: [
        order.referenceNumber,
        order.reason,
        ...order.items.map((item) => item.description),
      ]
        .filter(Boolean)
        .join(" "),
    });
  }
  for (const movement of movements) {
    const referencia = movement.reference_number?.trim();
    if (movement.movement_type !== "reversal" || !referencia) continue;
    const created = Date.parse(movement.created_at);
    if (!instanteValido(created)) continue;
    events.push({
      id: `ordem-estorno:${movement.id}`,
      kind: "ordem",
      occurredAt: created,
      dateOnly: false,
      occurredAtIso: movement.created_at,
      summary: `Estorno de consumo da ordem ${referencia} · ${movement.reason}`,
      actorId: movement.created_by,
      actorName: nomeAtor(movement.created_by, actorNames),
      link: { label: "Ver itens e ordens", destino: "interno" },
      searchText: [referencia, movement.reason, "estorno"].filter(Boolean).join(" "),
    });
  }

  // Certidões/documentos do fornecedor contratado: a relação é o fornecedor
  // do contrato. Fato é a emissão quando informada; validade vai no resumo.
  const supplierDocuments = input.supplierDocuments.filter(
    (doc) =>
      doc.supplier_id === contract.supplier_id &&
      (showTestData || !hasExplicitTestMarker(doc.title)),
  );
  for (const doc of supplierDocuments) {
    objetosAuditaveis.add(`supplier_documents:${doc.id}`);
    const fatoIso = doc.issue_date ?? doc.created_at;
    const occurredAt = doc.issue_date
      ? instanteDataSemHora(doc.issue_date)
      : Date.parse(doc.created_at);
    if (!instanteValido(occurredAt)) continue;
    const partes = [`${doc.title} (${input.supplierName ?? "fornecedor contratado"})`];
    if (doc.issue_date) partes.push(`emitida em ${formatarData(doc.issue_date)}`);
    if (doc.expires_at) partes.push(`válida até ${formatarData(doc.expires_at)}`);
    if (doc.status !== "active") partes.push(doc.status === "archived" ? "arquivada" : doc.status);
    events.push({
      id: `certidao:${doc.id}`,
      kind: "certidao",
      occurredAt,
      dateOnly: Boolean(doc.issue_date),
      occurredAtIso: fatoIso,
      summary: partes.join(" · ") + sufixoRegistro(fatoIso, doc.created_at),
      actorId: doc.created_by,
      actorName: nomeAtor(doc.created_by, actorNames),
      link:
        input.canOpenSupplier && contract.supplier_id
          ? {
              label: "Abrir ficha do fornecedor",
              destino: "rota",
              to: "/fornecedores",
              search: { fornecedor: contract.supplier_id, ficha: 1 },
            }
          : null,
      searchText: [doc.title, doc.document_type, input.supplierName, doc.status]
        .filter(Boolean)
        .join(" "),
    });
  }

  for (const delivery of input.alertDeliveries) {
    const sent = Date.parse(delivery.sent_at);
    if (!instanteValido(sent)) continue;
    const destinatario =
      nomeAtor(delivery.recipient_user_id, actorNames) ??
      (delivery.recipient_role
        ? (ROTULOS_PAPEL_DESTINATARIO[delivery.recipient_role] ?? delivery.recipient_role)
        : "destinatário vinculado");
    const partes = [
      `Alerta de vencimento enviado (${rotuloMarcoAlerta(delivery.alert_level)}) para ${destinatario}`,
      `vencimento em ${formatarData(delivery.due_on)}`,
    ];
    if (delivery.action_at) partes.push(`ação registrada em ${formatarData(delivery.action_at)}`);
    else if (delivery.read_at) partes.push(`lido em ${formatarData(delivery.read_at)}`);
    events.push({
      id: `alerta:${delivery.id}`,
      kind: "alerta",
      occurredAt: sent,
      dateOnly: false,
      occurredAtIso: delivery.sent_at,
      summary: partes.join(" · "),
      // O autor do envio é o sistema; o destinatário vai no resumo.
      actorId: null,
      actorName: null,
      link: { label: "Ver contrato", destino: "interno" },
      searchText: [destinatario, delivery.recipient_role, rotuloMarcoAlerta(delivery.alert_level)]
        .filter(Boolean)
        .join(" "),
    });
  }

  for (const audit of input.auditEvents) {
    if (!audit.entity_id || !objetosAuditaveis.has(`${audit.entity}:${audit.entity_id}`)) continue;
    const created = Date.parse(audit.created_at);
    if (!instanteValido(created)) continue;
    // Só nomes de campos alterados, nunca conteúdo/valores (regra da auditoria).
    const { camposAlterados } = resumirDetalhesAuditoria(audit.details);
    const partes = [
      `${rotuloEntidadeAuditoria(audit.entity)} — ${rotuloAcaoAuditoria(audit.action)}`,
    ];
    if (camposAlterados.length > 0) partes.push(`campos: ${camposAlterados.join(", ")}`);
    events.push({
      id: `auditoria:${audit.id}`,
      kind: "auditoria",
      occurredAt: created,
      dateOnly: false,
      occurredAtIso: audit.created_at,
      summary: partes.join(" · "),
      actorId: audit.actor_id,
      actorName: nomeAtor(audit.actor_id, actorNames),
      link: { label: "Abrir histórico e auditoria", destino: "rota", to: "/historico" },
      searchText: [
        rotuloEntidadeAuditoria(audit.entity),
        rotuloAcaoAuditoria(audit.action),
        audit.entity,
        audit.action,
        ...camposAlterados,
      ].join(" "),
    });
  }

  return events.sort((a, b) => b.occurredAt - a.occurredAt || a.id.localeCompare(b.id));
}

export type ContractTimelineGroup = {
  key: string;
  label: string;
  events: ContractTimelineEvent[];
};

/** Agrupa por mês/ano (mais recente primeiro), no fuso de exibição. */
export function groupContractTimelineByMonth(
  events: ContractTimelineEvent[],
  timeZone?: string,
): ContractTimelineGroup[] {
  const parts = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    ...(timeZone ? { timeZone } : {}),
  });
  const keyParts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  });
  const groups = new Map<string, ContractTimelineGroup>();
  for (const event of events) {
    const date = new Date(event.occurredAt);
    const key = keyParts.format(date); // YYYY-MM
    const existing = groups.get(key);
    if (existing) existing.events.push(event);
    else {
      const label = parts.format(date);
      groups.set(key, {
        key,
        label: label.charAt(0).toLocaleUpperCase("pt-BR") + label.slice(1),
        events: [event],
      });
    }
  }
  return [...groups.values()].sort((a, b) => b.key.localeCompare(a.key));
}

function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR");
}

export function filterContractTimeline(
  events: ContractTimelineEvent[],
  kind: ContractTimelineKind | "todos",
  search: string,
): ContractTimelineEvent[] {
  const termos = normalizar(search).trim().split(/\s+/).filter(Boolean);
  return events.filter((event) => {
    if (kind !== "todos" && event.kind !== kind) return false;
    if (termos.length === 0) return true;
    const alvo = normalizar(
      `${ROTULOS_TIPO_LINHA_TEMPO[event.kind]} ${event.summary} ${event.actorName ?? ""} ${event.searchText}`,
    );
    return termos.every((termo) => alvo.includes(termo));
  });
}

/** Exibição da data/hora do fato; data sem hora não inventa horário. */
export function formatarDataHoraEvento(event: ContractTimelineEvent): string {
  if (event.dateOnly) return formatarData(event.occurredAtIso);
  const date = new Date(event.occurredAt);
  if (!instanteValido(date.getTime())) return formatarData(event.occurredAtIso);
  return new Intl.DateTimeFormat("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
