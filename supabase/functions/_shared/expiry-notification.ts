/**
 * Fonte única da régua de vencimento (front e Edge Function importam daqui):
 * marcos de 180/120/90/60/30 dias. O admin só é copiado no escalonamento:
 * contrato sem responsável vinculado, ou sem ação registrada por 30 dias
 * ou mais depois de atingido o marco de 90 dias (ou sem ação até o marco
 * de 30 dias). "Ação" é providência registrada no sistema (acompanhamento
 * de renovação, avaliação de renovação ou registro de ação do alerta).
 */
export const EXPIRY_ALERT_MILESTONES = [180, 120, 90, 60, 30] as const;
export const EXPIRY_ALERT_HORIZON_DAYS = 180;
export const EXPIRY_ESCALATION_MILESTONE_DAYS = 90;
export const EXPIRY_ESCALATION_NO_ACTION_DAYS = 30;

export type ExpiryAlertLevel = "overdue" | "due" | "30" | "60" | "90" | "120" | "180";
export type ExpiryRecipientRole =
  "responsavel" | "admin_escalonamento" | "admin_sem_responsavel" | "admin_legado";
export type ExpiryEscalationReason = "sem_responsavel" | "sem_acao_30_dias" | null;

export function utcDateOnly(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function daysUntilDate(dueOn: string, today: string): number {
  const datePattern = /^\d{4}-\d{2}-\d{2}$/;
  if (!datePattern.test(dueOn) || !datePattern.test(today)) {
    throw new Error("Invalid ISO date.");
  }
  const [dueYear, dueMonth, dueDay] = dueOn.split("-").map(Number);
  const [todayYear, todayMonth, todayDay] = today.split("-").map(Number);
  const due = Date.UTC(dueYear!, dueMonth! - 1, dueDay!);
  const base = Date.UTC(todayYear!, todayMonth! - 1, todayDay!);
  const result = Math.round((due - base) / 86_400_000);
  if (
    new Date(due).toISOString().slice(0, 10) !== dueOn ||
    new Date(base).toISOString().slice(0, 10) !== today
  ) {
    throw new Error("Invalid calendar date.");
  }
  return result;
}

export function alertLevelForDays(days: number): ExpiryAlertLevel | null {
  if (!Number.isFinite(days)) return null;
  if (days < 0) return "overdue";
  if (days === 0) return "due";
  if (days <= 30) return "30";
  if (days <= 60) return "60";
  if (days <= 90) return "90";
  if (days <= 120) return "120";
  if (days <= EXPIRY_ALERT_HORIZON_DAYS) return "180";
  return null;
}

export function expiryAlertIdempotencyKey(input: {
  tenantId: string;
  entityType: "contract" | "supplier_document";
  entityId: string;
  recipientUserId: string;
  alertLevel: ExpiryAlertLevel;
  dueOn: string;
}): string {
  return [
    "gfs-expiry",
    input.tenantId,
    input.entityType,
    input.entityId,
    input.recipientUserId,
    input.alertLevel,
    input.dueOn,
  ].join(":");
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return character;
    }
  });
}

export type NotificationBatchWindow = {
  start: number;
  end: number;
  processed: number;
  hasMore: boolean;
  nextOffset: number | null;
};

export function notificationBatchWindow(
  total: number,
  offset: number,
  batchSize: number,
): NotificationBatchWindow {
  if (
    !Number.isSafeInteger(total) ||
    !Number.isSafeInteger(offset) ||
    !Number.isSafeInteger(batchSize) ||
    total < 0 ||
    offset < 0 ||
    batchSize < 1
  ) {
    throw new Error("Invalid notification batch window.");
  }

  const start = Math.min(offset, total);
  const end = Math.min(start + batchSize, total);
  const hasMore = end < total;
  return {
    start,
    end,
    processed: end - start,
    hasMore,
    nextOffset: hasMore ? end : null,
  };
}

export function sanitizeEmailSubject(value: string): string {
  return value.replace(/[\r\n]+/g, " ").slice(0, 180);
}

export function notificationDryRun(value: unknown): boolean {
  if (value !== undefined && typeof value !== "boolean") {
    throw new Error("dry_run must be a boolean");
  }
  return value !== false;
}

export type NotificationRuntimeConfiguration = {
  supabaseUrl?: string | null;
  serviceRoleKey?: string | null;
  resendApiKey?: string | null;
  from?: string | null;
  appUrl?: string | null;
  dryRun: boolean;
};

export function missingNotificationConfiguration(
  configuration: NotificationRuntimeConfiguration,
): string[] {
  const required: Array<[string, string | null | undefined]> = [
    ["SUPABASE_URL", configuration.supabaseUrl],
    ["SUPABASE_SERVICE_ROLE_KEY", configuration.serviceRoleKey],
  ];

  if (!configuration.dryRun) {
    required.push(["APP_URL", configuration.appUrl]);
  }

  return required.filter(([, value]) => !value?.trim()).map(([name]) => name);
}

export type ExpiryRecipients = {
  /** Gestor/fiscal vinculados (deduplicados; o mesmo usuário pode ser os dois). */
  principalUserIds: string[];
  /** Admins copiados somente no escalonamento (nunca toda a organização). */
  escalatedAdminUserIds: string[];
  orphan: boolean;
  escalated: boolean;
  escalationReason: ExpiryEscalationReason;
};

function isoDatePart(value: string | null | undefined): string | null {
  const date = value?.slice(0, 10) ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

/**
 * Decide quem recebe o alerta de vencimento de um contrato.
 * Principal: gestor e fiscal vinculados. Sem nenhum dos dois, o admin é o
 * destinatário (órfão não pode ficar sem alerta). Com responsável, o admin
 * só entra copiado no escalonamento por falta de ação (ver régua acima).
 */
export function expiryAlertRecipients(input: {
  managerUserId?: string | null | undefined;
  inspectorUserId?: string | null | undefined;
  adminUserIds: readonly string[];
  daysUntil: number;
  today: string;
  /** Última ação registrada (ISO); null quando nunca houve ação. */
  lastActionAt?: string | null | undefined;
  /** Primeiro alerta já enviado deste vencimento (ISO), se houver. */
  firstAlertSentAt?: string | null | undefined;
}): ExpiryRecipients {
  const principalUserIds = [
    ...new Set([input.managerUserId, input.inspectorUserId].filter((id): id is string => !!id)),
  ];
  const admins = [...new Set(input.adminUserIds.filter(Boolean))];
  if (principalUserIds.length === 0) {
    return {
      principalUserIds,
      escalatedAdminUserIds: admins,
      orphan: true,
      escalated: true,
      escalationReason: "sem_responsavel",
    };
  }
  const lastAction = isoDatePart(input.lastActionAt);
  const reference = lastAction ?? isoDatePart(input.firstAlertSentAt);
  const semAcaoProlongada =
    reference !== null && daysUntilDate(input.today, reference) >= EXPIRY_ESCALATION_NO_ACTION_DAYS;
  const semAcaoAteMarco30 = lastAction === null && input.daysUntil <= 30;
  const escalated =
    input.daysUntil <= EXPIRY_ESCALATION_MILESTONE_DAYS && (semAcaoProlongada || semAcaoAteMarco30);
  return {
    principalUserIds,
    escalatedAdminUserIds: escalated ? admins.filter((id) => !principalUserIds.includes(id)) : [],
    orphan: false,
    escalated,
    escalationReason: escalated ? "sem_acao_30_dias" : null,
  };
}
