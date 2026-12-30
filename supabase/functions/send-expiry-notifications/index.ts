import { smtpSender } from "../_shared/tenant-smtp.ts";
import { renderInstitutionalEmail } from "../_shared/institutional-email.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.57.4";
import { sendResendEmail, type ResendEmailInput } from "../_shared/expiry-notification-provider.ts";
import {
  alertLevelForDays,
  expiryAlertRecipients,
  EXPIRY_ALERT_HORIZON_DAYS,
  type ExpiryEscalationReason,
  type ExpiryRecipientRole,
  daysUntilDate,
  escapeHtml,
  expiryAlertIdempotencyKey,
  notificationBatchWindow,
  utcDateOnly,
  sanitizeEmailSubject,
  notificationDryRun,
  missingNotificationConfiguration,
  type ExpiryAlertLevel,
} from "../_shared/expiry-notification.ts";

const PAGE_SIZE = 500;
const DEFAULT_BATCH_SIZE = 100;
const MAX_BATCH_SIZE = 100;
// Keep the Edge Function self-contained for Supabase deployment. Query
// results are validated by the explicit row types below and bounded casts.
type AdminClient = SupabaseClient;

type TenantRow = {
  id: string;
  name: string;
  enabled_modules: { contratos?: boolean; documentos?: boolean };
};
type SupplierRow = { legal_name: string | null; trade_name: string | null } | null;
type ContractRow = {
  id: string;
  tenant_id: string;
  number: string;
  end_date: string;
  supplier_id: string | null;
  manager_user_id: string | null;
  inspector_user_id: string | null;
  suppliers: SupplierRow;
};
type DocumentRow = {
  id: string;
  tenant_id: string;
  title: string;
  expires_at: string | null;
  supplier_id: string;
  suppliers: SupplierRow;
};
type Recipient = { userId: string; email: string; name: string };
type ExpiryTask = {
  tenantId: string;
  tenantName: string;
  entityType: "contract" | "supplier_document";
  entityId: string;
  recipientUserId: string;
  recipientEmail: string;
  recipientName: string;
  alertLevel: ExpiryAlertLevel;
  recipientRole: ExpiryRecipientRole;
  escalationReason: ExpiryEscalationReason;
  dueOn: string;
  title: string;
  supplierName: string | null;
  daysUntil: number;
};

function jsonResponse(payload: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function constantTimeEquals(left: string, right: string): boolean {
  const encoder = new TextEncoder();
  const a = encoder.encode(left);
  const b = encoder.encode(right);
  let difference = a.length ^ b.length;
  const maxLength = Math.max(a.length, b.length);
  for (let index = 0; index < maxLength; index += 1) {
    difference |= (a[index] ?? 0) ^ (b[index] ?? 0);
  }
  return difference === 0;
}

function dateLabel(value: string): string {
  const [year, month, day] = value.split("-");
  return [day, month, year].join("/");
}

function alertLabel(level: ExpiryAlertLevel, days: number): string {
  if (level === "overdue") return `Vencido há ${Math.abs(days)} dia(s)`;
  if (level === "due") return "Vence hoje";
  return `Vence em até ${level} dias`;
}

function makeEmail(task: ExpiryTask, appUrl: string) {
  const kind = task.entityType === "contract" ? "Contrato" : "Documento do fornecedor";
  const safeSubjectTitle = sanitizeEmailSubject(task.title);
  const subject = `[Primus Gestão] ${kind} — ${safeSubjectTitle}`;
  const destination = new URL(
    task.entityType === "contract" ? "/contratos" : "/documentos",
    appUrl,
  ).toString();
  const status = alertLabel(task.alertLevel, task.daysUntil);
  const overdue = task.alertLevel === "overdue";
  const today = task.alertLevel === "due";
  const html = renderInstitutionalEmail({
    issuer: task.tenantName,
    category: "Comunicado de acompanhamento de vencimentos",
    heading: overdue
      ? "Prazo vencido: atenção necessária"
      : today
        ? "Vencimento previsto para hoje"
        : "Aviso preventivo de vencimento",
    preheader: `${kind}: ${task.title}. ${status}. Consulte os registros no Primus Gestão.`,
    greeting: task.recipientName ? `Prezado(a) ${task.recipientName},` : undefined,
    message: overdue
      ? "Identificamos um registro com prazo já vencido. Solicitamos a verificação da situação e o encaminhamento das providências administrativas cabíveis."
      : today
        ? "Informamos que um registro alcança sua data prevista de vencimento hoje. Solicitamos atenção à documentação e às providências pertinentes."
        : "Comunicamos preventivamente a proximidade do vencimento de um registro sob acompanhamento da Secretaria. Recomendamos a conferência antecipada para evitar pendências.",
    fields: [
      { label: "Tipo de registro", value: kind },
      { label: "Identificação", value: task.title },
      ...(task.supplierName ? [{ label: "Fornecedor", value: task.supplierName }] : []),
      { label: "Data de vencimento", value: dateLabel(task.dueOn) },
      { label: "Situação", value: status },
      {
        label: "Destinatário",
        value:
          task.recipientRole === "responsavel"
            ? "Gestor/fiscal responsável pelo contrato"
            : task.recipientRole === "admin_sem_responsavel"
              ? "Administração — contrato sem gestor/fiscal vinculado"
              : task.recipientRole === "admin_escalonamento"
                ? "Administração (cópia de escalonamento) — sem ação registrada há 30 dias ou mais após o marco de 90 dias"
                : "Administração",
      },
    ],
    action: { label: "Consultar registro no Primus Gestão", url: destination },
    guidance:
      "Este aviso é informativo. Confirme o estado atualizado do documento ou contrato no sistema antes de qualquer providência.",
    tone: overdue ? "critical" : today ? "attention" : "standard",
  });
  return { subject, html };
}

async function fetchContracts(
  admin: AdminClient,
  tenantId: string,
  limitDate: string,
): Promise<ContractRow[]> {
  const rows: ContractRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await admin
      .from("contracts")
      .select(
        "id,tenant_id,number,end_date,supplier_id,manager_user_id,inspector_user_id,suppliers(legal_name,trade_name)",
      )
      .eq("tenant_id", tenantId)
      .eq("status", "vigente")
      .lte("end_date", limitDate)
      .order("end_date")
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error("CONTRACT_QUERY_FAILED");
    rows.push(...((data ?? []) as unknown as ContractRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

async function fetchDocuments(
  admin: AdminClient,
  tenantId: string,
  limitDate: string,
): Promise<DocumentRow[]> {
  const rows: DocumentRow[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await admin
      .from("supplier_documents")
      .select("id,tenant_id,title,expires_at,supplier_id,suppliers(legal_name,trade_name)")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .not("expires_at", "is", null)
      .lte("expires_at", limitDate)
      .order("expires_at")
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error("DOCUMENT_QUERY_FAILED");
    rows.push(...((data ?? []) as unknown as DocumentRow[]));
    if (!data || data.length < PAGE_SIZE) break;
  }
  return rows;
}

type TenantMembers = { byUserId: Map<string, Recipient>; adminUserIds: string[] };

async function fetchMembers(admin: AdminClient, tenantId: string): Promise<TenantMembers> {
  const memberships: Array<{ id: string; user_id: string }> = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await admin
      .from("tenant_memberships")
      .select("id,user_id")
      .eq("tenant_id", tenantId)
      .eq("status", "active")
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error) throw new Error("MEMBERSHIP_QUERY_FAILED");
    memberships.push(...((data ?? []) as Array<{ id: string; user_id: string }>));
    if (!data || data.length < PAGE_SIZE) break;
  }

  if (memberships.length === 0) return { byUserId: new Map(), adminUserIds: [] };
  const membershipIds = memberships.map((membership) => membership.id);
  const userByMembership = new Map(
    memberships.map((membership) => [membership.id, membership.user_id]),
  );
  const authorizedUserIds = new Set<string>();

  for (let offset = 0; offset < membershipIds.length; offset += PAGE_SIZE) {
    const batch = membershipIds.slice(offset, offset + PAGE_SIZE);
    const { data, error } = await admin
      .from("membership_roles")
      .select("membership_id,tenant_roles(slug)")
      .eq("tenant_id", tenantId)
      .in("membership_id", batch);
    if (error) throw new Error("MEMBERSHIP_ROLE_QUERY_FAILED");

    for (const link of data ?? []) {
      const related = link.tenant_roles as unknown as
        { slug?: string } | { slug?: string }[] | null;
      const role = Array.isArray(related) ? related[0] : related;
      if (role?.slug === "admin" || role?.slug === "manager") {
        const userId = userByMembership.get(link.membership_id);
        if (userId) authorizedUserIds.add(userId);
      }
    }
  }

  // Todos os membros ativos podem ser gestor/fiscal vinculado; o papel
  // admin/manager só define quem recebe cópia de escalonamento/legado.
  const recipientIds = [...new Set(memberships.map((membership) => membership.user_id))];
  if (recipientIds.length === 0) return { byUserId: new Map(), adminUserIds: [] };

  const profilesById = new Map<string, string>();
  for (let offset = 0; offset < recipientIds.length; offset += PAGE_SIZE) {
    const batch = recipientIds.slice(offset, offset + PAGE_SIZE);
    const { data, error } = await admin.from("profiles").select("id,full_name").in("id", batch);
    if (error) throw new Error("PROFILE_QUERY_FAILED");
    for (const profile of data ?? []) profilesById.set(profile.id, profile.full_name);
  }

  const recipients: Recipient[] = [];
  for (const userId of recipientIds) {
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data.user || data.user.deleted_at || !data.user.email_confirmed_at) continue;
    const email = data.user.email?.trim().toLowerCase();
    if (!email || email.length > 254) continue;
    recipients.push({
      userId,
      email,
      name:
        profilesById.get(userId)?.trim() ||
        data.user.user_metadata?.full_name ||
        data.user.user_metadata?.name ||
        email,
    });
  }
  return {
    byUserId: new Map(recipients.map((recipient) => [recipient.userId, recipient])),
    adminUserIds: [...authorizedUserIds],
  };
}

function pushTask(
  tasks: ExpiryTask[],
  tenant: TenantRow,
  recipient: Recipient,
  entity: {
    id: string;
    entityType: "contract" | "supplier_document";
    dueOn: string;
    title: string;
    supplierName: string | null;
  },
  alertLevel: ExpiryAlertLevel,
  daysUntil: number,
  recipientRole: ExpiryRecipientRole,
  escalationReason: ExpiryEscalationReason,
) {
  tasks.push({
    tenantId: tenant.id,
    tenantName: tenant.name,
    entityType: entity.entityType,
    entityId: entity.id,
    recipientUserId: recipient.userId,
    recipientEmail: recipient.email,
    recipientName: recipient.name,
    alertLevel,
    recipientRole,
    escalationReason,
    dueOn: entity.dueOn,
    title: entity.title,
    supplierName: entity.supplierName,
    daysUntil,
  });
}

/**
 * Contrato: principal é gestor/fiscal vinculado; admin só recebe órfão ou
 * cópia de escalonamento por falta de ação. Responsável vinculado sem
 * e-mail verificado/membro ativo conta como órfão (não fica sem alerta).
 * Documento de fornecedor mantém o destinatário legado (admin/manager).
 */
function addCandidateTasks(
  tasks: ExpiryTask[],
  tenant: TenantRow,
  members: TenantMembers,
  entity: {
    id: string;
    entityType: "contract" | "supplier_document";
    dueOn: string;
    title: string;
    supplierName: string | null;
    managerUserId?: string | null;
    inspectorUserId?: string | null;
    lastActionAt?: string | null;
    firstAlertSentAt?: string | null;
  },
  today: string,
) {
  const daysUntil = daysUntilDate(entity.dueOn, today);
  const alertLevel = alertLevelForDays(daysUntil);
  if (!alertLevel) return;

  if (entity.entityType === "supplier_document") {
    for (const userId of members.adminUserIds) {
      const recipient = members.byUserId.get(userId);
      if (recipient) {
        pushTask(tasks, tenant, recipient, entity, alertLevel, daysUntil, "admin_legado", null);
      }
    }
    return;
  }

  const decision = expiryAlertRecipients({
    managerUserId: entity.managerUserId,
    inspectorUserId: entity.inspectorUserId,
    adminUserIds: members.adminUserIds,
    daysUntil,
    today,
    lastActionAt: entity.lastActionAt ?? null,
    firstAlertSentAt: entity.firstAlertSentAt ?? null,
  });
  const principals = decision.principalUserIds
    .map((userId) => members.byUserId.get(userId))
    .filter((recipient): recipient is Recipient => !!recipient);
  if (principals.length === 0) {
    for (const userId of members.adminUserIds) {
      const recipient = members.byUserId.get(userId);
      if (recipient) {
        pushTask(
          tasks,
          tenant,
          recipient,
          entity,
          alertLevel,
          daysUntil,
          "admin_sem_responsavel",
          "sem_responsavel",
        );
      }
    }
    return;
  }
  for (const recipient of principals) {
    pushTask(tasks, tenant, recipient, entity, alertLevel, daysUntil, "responsavel", null);
  }
  for (const userId of decision.escalatedAdminUserIds) {
    const recipient = members.byUserId.get(userId);
    if (recipient) {
      pushTask(
        tasks,
        tenant,
        recipient,
        entity,
        alertLevel,
        daysUntil,
        "admin_escalonamento",
        decision.escalationReason,
      );
    }
  }
}

/**
 * Última ação registrada e primeiro alerta enviado por contrato.
 * Fontes ausentes (migration da Fase 1 não aplicada) degradam para
 * "sem registro", sem derrubar o lote.
 */
async function fetchContractActionSignals(
  admin: AdminClient,
  tenantId: string,
): Promise<Map<string, { lastActionAt: string | null; firstAlertSentAt: string | null }>> {
  const signals = new Map<
    string,
    { lastActionAt: string | null; firstAlertSentAt: string | null }
  >();
  const ensure = (contractId: string) => {
    let entry = signals.get(contractId);
    if (!entry) {
      entry = { lastActionAt: null, firstAlertSentAt: null };
      signals.set(contractId, entry);
    }
    return entry;
  };
  const noteAction = (contractId: string, at: string | null) => {
    if (!at) return;
    const entry = ensure(contractId);
    if (!entry.lastActionAt || at > entry.lastActionAt) entry.lastActionAt = at;
  };
  const [followups, assessments, acks, deliveries] = await Promise.all([
    admin
      .from("contract_renewal_followups")
      .select("contract_id,started_at")
      .eq("tenant_id", tenantId),
    admin
      .from("contract_renewal_assessments")
      .select("contract_id,updated_at")
      .eq("tenant_id", tenantId),
    admin
      .from("contract_expiry_alert_acknowledgements")
      .select("contract_id,created_at")
      .eq("tenant_id", tenantId)
      .eq("kind", "action"),
    admin
      .from("expiry_notification_deliveries")
      .select("entity_id,sent_at")
      .eq("tenant_id", tenantId)
      .eq("entity_type", "contract")
      .eq("status", "sent")
      .not("sent_at", "is", null),
  ]);
  for (const row of followups.data ?? []) noteAction(row.contract_id, row.started_at);
  for (const row of assessments.data ?? []) noteAction(row.contract_id, row.updated_at);
  for (const row of acks.data ?? []) noteAction(row.contract_id, row.created_at);
  for (const row of deliveries.data ?? []) {
    if (!row.sent_at) continue;
    const entry = ensure(row.entity_id);
    if (!entry.firstAlertSentAt || row.sent_at < entry.firstAlertSentAt) {
      entry.firstAlertSentAt = row.sent_at;
    }
  }
  return signals;
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function decryptTenantEmailSecret(ciphertext: string): Promise<string> {
  const encodedKey = Deno.env.get("INTEGRATION_SECRETS_KEY") ?? "";
  const keyBytes = decodeBase64(encodedKey);
  if (keyBytes.length !== 32) throw new Error("INTEGRATION_SECRETS_KEY_INVALID");
  const key = await crypto.subtle.importKey("raw", asArrayBuffer(keyBytes), "AES-GCM", false, [
    "decrypt",
  ]);
  const [version, iv, encrypted] = ciphertext.split(".");
  if (version !== "v1" || !iv || !encrypted) throw new Error("EMAIL_SECRET_INVALID");
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: asArrayBuffer(decodeBase64(iv)) },
    key,
    asArrayBuffer(decodeBase64(encrypted)),
  );
  return new TextDecoder().decode(plain);
}

async function tenantLogo(admin: AdminClient, tenantId: string) {
  const { data } = await admin
    .from("tenant_document_branding")
    .select("logo_storage_path,logo_file_size,logo_mime")
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (!data) return undefined;
  const path = data.logo_storage_path;
  if (
    typeof path !== "string" ||
    !path.startsWith(tenantId + "/document-branding/") ||
    path.includes("..") ||
    !(data?.logo_file_size > 0 && data.logo_file_size <= 307200) ||
    !["image/png", "image/jpeg"].includes(data.logo_mime)
  )
    return undefined;
  const { data: file } = await admin.storage.from("gfs-private-documents").download(path);
  if (!file || file.size !== data.logo_file_size) return undefined;
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return [
    {
      filename: data.logo_mime === "image/png" ? "brasao.png" : "brasao.jpg",
      content: btoa(binary),
      content_id: "brasao",
    },
  ];
}
const logoHtml =
  '<img src="cid:brasao" alt="Brasão da Secretaria" style="max-width:96px;max-height:80px">';

type NotificationMessage = Omit<ResendEmailInput, "apiKey" | "from" | "replyTo">;

async function emailProvider(admin: AdminClient, tenantId: string, apiKey: string, from: string) {
  let effectiveApiKey = apiKey;
  let effectiveFrom = from;
  let effectiveReplyTo: string | undefined;
  const { data: tenantEmail, error: tenantEmailError } = await admin
    .from("tenant_integration_settings")
    .select(
      "email_provider,email_from_name,email_from_address,email_reply_to,email_api_secret_ciphertext,email_smtp_host,email_smtp_port,email_smtp_security,email_smtp_username,email_smtp_secret_ciphertext",
    )
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (tenantEmailError) throw new Error("EMAIL_PROVIDER_CONFIGURATION");
  if (tenantEmail?.email_provider === "smtp_gateway") {
    return smtpSender(tenantEmail, decryptTenantEmailSecret);
  }
  if (tenantEmail?.email_provider === "resend") {
    if (!tenantEmail.email_api_secret_ciphertext || !tenantEmail.email_from_address) {
      throw new Error("EMAIL_PROVIDER_CONFIGURATION");
    }
    try {
      effectiveApiKey = await decryptTenantEmailSecret(tenantEmail.email_api_secret_ciphertext);
      effectiveFrom = tenantEmail.email_from_name
        ? `${String(tenantEmail.email_from_name).replace(/[<>\r\n]/g, "")} <${tenantEmail.email_from_address}>`
        : tenantEmail.email_from_address;
      effectiveReplyTo =
        typeof tenantEmail.email_reply_to === "string" ? tenantEmail.email_reply_to : undefined;
    } catch {
      console.error("Não foi possível abrir a credencial Resend da Secretaria", tenantId);
      throw new Error("EMAIL_PROVIDER_CONFIGURATION");
    }
  }

  if (!effectiveApiKey.trim() || !effectiveFrom.trim())
    throw new Error("EMAIL_PROVIDER_CONFIGURATION");

  return (message: NotificationMessage) =>
    sendResendEmail({
      ...message,
      apiKey: effectiveApiKey,
      from: effectiveFrom,
      replyTo: effectiveReplyTo,
    });
}

async function deliverTask(
  admin: AdminClient,
  task: ExpiryTask,
  apiKey: string,
  from: string,
  appUrl: string,
): Promise<"sent" | "failed" | "skipped" | "uncertain"> {
  const uniqueFilter = {
    tenant_id: task.tenantId,
    entity_type: task.entityType,
    entity_id: task.entityId,
    recipient_user_id: task.recipientUserId,
    alert_level: task.alertLevel,
    due_on: task.dueOn,
  };

  let deliveryId: string | null = null;
  // recipient_role exige a migration da Fase 1; sem ela, grava no formato
  // legado e o marco 180 é pulado (check antigo) sem derrubar o lote.
  let { data: inserted, error: insertError } = await admin
    .from("expiry_notification_deliveries")
    .insert({ ...uniqueFilter, recipient_role: task.recipientRole })
    .select("id")
    .maybeSingle();
  if (insertError && ["42703", "PGRST204"].includes(insertError.code ?? "")) {
    ({ data: inserted, error: insertError } = await admin
      .from("expiry_notification_deliveries")
      .insert(uniqueFilter)
      .select("id")
      .maybeSingle());
  }
  if (insertError?.code === "23514" && task.alertLevel === "180") return "skipped";

  if (insertError?.code === "23505") {
    const { data: existing, error: existingError } = await admin
      .from("expiry_notification_deliveries")
      .select("id,status,attempts")
      .match(uniqueFilter)
      .maybeSingle();
    if (existingError || !existing || existing.status === "sent" || existing.attempts >= 5) {
      return "skipped";
    }
    deliveryId = existing.id;
  } else if (insertError || !inserted) {
    return "failed";
  } else {
    deliveryId = inserted.id;
  }

  const { data: claimData, error: claimError } = await admin.rpc(
    "claim_expiry_notification_delivery",
    { p_delivery_id: deliveryId },
  );
  const claimed = Array.isArray(claimData) ? claimData[0] : claimData;
  if (claimError || !claimed) return "skipped";

  async function failConfiguration(): Promise<"failed" | "uncertain"> {
    const { data, error } = await admin.rpc("finish_expiry_notification_delivery", {
      p_delivery_id: deliveryId,
      p_status: "failed",
      p_error_code: "EMAIL_PROVIDER_CONFIGURATION",
    });
    return error || data !== true ? "uncertain" : "failed";
  }

  let provider;
  try {
    provider = await emailProvider(admin, task.tenantId, apiKey, from);
  } catch {
    return failConfiguration();
  }

  const email = makeEmail(task, appUrl);
  const idempotencyKey = expiryAlertIdempotencyKey({
    tenantId: task.tenantId,
    entityType: task.entityType,
    entityId: task.entityId,
    recipientUserId: task.recipientUserId,
    alertLevel: task.alertLevel,
    dueOn: task.dueOn,
  });

  const attachments = await tenantLogo(admin, task.tenantId);
  const providerResult = await provider({
    to: task.recipientEmail,
    subject: email.subject,
    attachments,
    html: attachments
      ? email.html.replace("<!--primus-institutional-logo-->", logoHtml)
      : email.html,
    idempotencyKey,
  });

  if (providerResult.status === "uncertain") return "uncertain";

  if (providerResult.status === "rejected") {
    const { data: markedFailed, error: finishError } = await admin.rpc(
      "finish_expiry_notification_delivery",
      {
        p_delivery_id: deliveryId,
        p_status: "failed",
        p_error_code: providerResult.errorCode,
      },
    );
    return finishError || markedFailed !== true ? "uncertain" : "failed";
  }

  const { data: completed, error: completionError } = await admin.rpc(
    "finish_expiry_notification_delivery",
    {
      p_delivery_id: deliveryId,
      p_status: "sent",
      p_provider_message_id: providerResult.providerMessageId,
    },
  );
  return completionError || completed !== true ? "uncertain" : "sent";
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") return jsonResponse({ error: "Método não permitido." }, 405);

  const expectedSecret = Deno.env.get("EXPIRY_ALERTS_CRON_SECRET") ?? "";
  const suppliedSecret = request.headers.get("x-expiry-alert-secret") ?? "";
  if (
    expectedSecret.length < 32 ||
    !suppliedSecret ||
    !constantTimeEquals(suppliedSecret, expectedSecret)
  ) {
    return jsonResponse({ error: "Não autorizado." }, 401);
  }

  let batchSize = DEFAULT_BATCH_SIZE;
  let offset = 0;
  let dryRun = true;
  let operational = false;
  try {
    const body = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonResponse({ error: "Corpo da solicitação inválido." }, 400);
    }
    dryRun = notificationDryRun(body.dry_run);
    operational = body.channel === "operational";
    if (body?.batch_size !== undefined) {
      const value = Number(body.batch_size);
      if (!Number.isInteger(value) || value < 1 || value > MAX_BATCH_SIZE) {
        return jsonResponse({ error: "batch_size precisa estar entre 1 e 100." }, 400);
      }
      batchSize = value;
    }
    if (body?.offset !== undefined) {
      const value = Number(body.offset);
      if (!Number.isSafeInteger(value) || value < 0 || value > 1_000_000) {
        return jsonResponse({ error: "offset precisa ser um inteiro entre 0 e 1.000.000." }, 400);
      }
      offset = value;
    }
  } catch {
    return jsonResponse({ error: "Corpo da solicitação inválido." }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const resendApiKey = Deno.env.get("RESEND_API_KEY") ?? "";
  const from = Deno.env.get("EXPIRY_ALERTS_FROM") ?? "";
  const appUrl = Deno.env.get("APP_URL") ?? "";
  const missingConfiguration = missingNotificationConfiguration({
    supabaseUrl,
    serviceRoleKey,
    resendApiKey,
    from,
    appUrl,
    dryRun,
  });
  if (missingConfiguration.length > 0) {
    return jsonResponse({ error: "Alertas automáticos não configurados no servidor." }, 503);
  }

  let appOrigin = "";
  if (!dryRun) {
    try {
      const parsed = new URL(appUrl);
      if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
        throw new Error("Invalid application origin.");
      }
      appOrigin = parsed.origin;
    } catch {
      return jsonResponse({ error: "APP_URL precisa ser uma origem HTTPS válida." }, 503);
    }
  }

  const admin: AdminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
  });

  if (operational) {
    try {
      return jsonResponse(
        await processOperational(admin, dryRun, appOrigin, resendApiKey, from),
        200,
      );
    } catch {
      return jsonResponse({ error: "Falha ao processar fila operacional." }, 500);
    }
  }

  const today = utcDateOnly(new Date());
  const horizon = new Date(`${today}T00:00:00.000Z`);
  horizon.setUTCDate(horizon.getUTCDate() + EXPIRY_ALERT_HORIZON_DAYS);
  const limitDate = horizon.toISOString().slice(0, 10);
  const tasks: ExpiryTask[] = [];

  try {
    const tenants: TenantRow[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const { data, error } = await admin
        .from("tenants")
        .select("id,name,enabled_modules")
        .eq("status", "active")
        .in("commercial_status", ["active", "trial"])
        .order("id")
        .range(offset, offset + PAGE_SIZE - 1);
      if (error) throw new Error("TENANT_QUERY_FAILED");
      tenants.push(...((data ?? []) as TenantRow[]));
      if (!data || data.length < PAGE_SIZE) break;
    }

    for (const tenant of tenants) {
      const [contracts, documents, members, actionSignals] = await Promise.all([
        tenant.enabled_modules?.contratos === true
          ? fetchContracts(admin, tenant.id, limitDate)
          : Promise.resolve([] as ContractRow[]),
        tenant.enabled_modules?.documentos === true
          ? fetchDocuments(admin, tenant.id, limitDate)
          : Promise.resolve([] as DocumentRow[]),
        fetchMembers(admin, tenant.id),
        fetchContractActionSignals(admin, tenant.id),
      ]);
      if (members.byUserId.size === 0) continue;

      for (const contract of contracts) {
        const supplier = contract.suppliers?.trade_name || contract.suppliers?.legal_name || null;
        const signals = actionSignals.get(contract.id);
        addCandidateTasks(
          tasks,
          tenant,
          members,
          {
            id: contract.id,
            entityType: "contract",
            dueOn: contract.end_date,
            title: `Contrato nº ${contract.number}`,
            supplierName: supplier,
            managerUserId: contract.manager_user_id,
            inspectorUserId: contract.inspector_user_id,
            lastActionAt: signals?.lastActionAt ?? null,
            firstAlertSentAt: signals?.firstAlertSentAt ?? null,
          },
          today,
        );
      }

      for (const document of documents) {
        if (!document.expires_at) continue;
        const supplier = document.suppliers?.trade_name || document.suppliers?.legal_name || null;
        addCandidateTasks(
          tasks,
          tenant,
          members,
          {
            id: document.id,
            entityType: "supplier_document",
            dueOn: document.expires_at,
            title: document.title,
            supplierName: supplier,
          },
          today,
        );
      }
    }

    const batchWindow = notificationBatchWindow(tasks.length, offset, batchSize);
    const batchTasks = tasks.slice(batchWindow.start, batchWindow.end);
    if (dryRun) {
      return jsonResponse({
        status: "dry_run",
        date: today,
        candidates: tasks.length,
        processed: batchTasks.length,
        sent: 0,
        failed: 0,
        skipped: 0,
        uncertain: 0,
        has_more: batchWindow.hasMore,
        next_offset: batchWindow.nextOffset,
      });
    }
    let sent = 0;
    let failed = 0;
    let skipped = 0;
    let uncertain = 0;

    for (const task of batchTasks) {
      const result = await deliverTask(admin, task, resendApiKey, from, appOrigin);
      if (result === "sent") sent += 1;
      else if (result === "failed") failed += 1;
      else if (result === "uncertain") uncertain += 1;
      else skipped += 1;
    }

    return jsonResponse({
      status: "processed",
      date: today,
      candidates: tasks.length,
      processed: batchTasks.length,
      sent,
      failed,
      skipped,
      uncertain,
      has_more: batchWindow.hasMore,
      next_offset: batchWindow.nextOffset,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "UNEXPECTED_ERROR";
    console.error("Expiry notification run failed:", code);
    return jsonResponse({ error: "Falha ao processar notificações de vencimento." }, 500);
  }
});

async function processOperational(
  admin: AdminClient,
  dryRun: boolean,
  origin: string,
  key: string,
  from: string,
) {
  const stats = { sent: 0, failed: 0, skipped: 0, uncertain: 0 };
  if (!dryRun) {
    const { data: interrupted, error } = await admin
      .from("operational_email_events")
      .update({ status: "uncertain", reason: "INTERRUPTED_DELIVERY" })
      .eq("status", "sending")
      .lt("claimed_at", new Date(Date.now() - 1800000).toISOString())
      .select("id");
    if (error) throw error;
    stats.uncertain += interrupted.length;
  }
  if (
    !dryRun &&
    new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "America/Sao_Paulo" }).format(
      new Date(),
    ) === "Mon"
  ) {
    const { error } = await admin.rpc("queue_idle_process_emails");
    if (error) throw error;
  }
  if (!dryRun) {
    // Fase 5: prazo vencendo/atrasado + escalonamento ao gestor.
    // Antes da migration a função não existe: degrada sem derrubar o job.
    const { error } = await admin.rpc("queue_process_alert_emails");
    if (error && !/queue_process_alert_emails|PGRST202|42883/i.test(error.message ?? ""))
      throw error;
  }
  const { data: rows, error } = await admin
    .from("operational_email_events")
    .select("id,tenant_id,kind,entity_id,stage,recipient")
    .eq("status", "pending")
    .order("created_at")
    .order("id")
    .limit(25);
  if (error) throw error;
  if (dryRun) return { status: "dry_run", candidates: rows.length, ...stats };
  for (const row of rows) {
    const queue = () => admin.from("operational_email_events");
    const { data: claim, error: claimError } = await queue()
      .update({ status: "sending", claimed_at: new Date().toISOString() })
      .eq("id", row.id)
      .eq("status", "pending")
      .select("id")
      .maybeSingle();
    if (claimError) throw claimError;
    if (!claim) continue;
    let status: keyof typeof stats = "failed";
    let reason: string | null = "LOOKUP_OR_CONFIGURATION";
    try {
      const contract = row.kind === "manager" || row.kind === "inspector";
      const { data: tenant, error: te } = await admin
        .from("tenants")
        .select("name,enabled_modules")
        .eq("id", row.tenant_id)
        .eq("status", "active")
        .in("commercial_status", ["active", "trial"])
        .maybeSingle();
      const { data: member, error: me } = await admin
        .from("tenant_memberships")
        .select("id")
        .eq("tenant_id", row.tenant_id)
        .eq("user_id", row.recipient)
        .eq("status", "active")
        .maybeSingle();
      let query = admin
        .from(contract ? "contracts" : "procurement_processes")
        .select("number")
        .eq("id", row.entity_id)
        .eq("tenant_id", row.tenant_id);
      if (contract) query = query.eq(row.kind + "_user_id", row.recipient);
      else if (row.kind === "stage" || row.kind === "process_due")
        query = query.eq("stage", row.stage).eq("status", "em_andamento");
      else if (row.kind === "process_escalation") query = query.eq("status", "em_andamento");
      else
        query = query
          .eq("responsible_user_id", row.recipient)
          .eq("status", "em_andamento")
          .lte("updated_at", new Date(Date.now() - 8 * 86400000).toISOString());
      const { data: entity, error: ee } = await query.maybeSingle();
      if (te || me || ee) throw new Error("LOOKUP");
      let eligible = !!(
        tenant?.enabled_modules?.[contract ? "contratos" : "processos"] &&
        member &&
        entity
      );
      let taskId = "";
      if (eligible && !contract) {
        let items = admin
          .from("process_items")
          .select("id")
          .eq("tenant_id", row.tenant_id)
          .eq("process_id", row.entity_id);
        items =
          row.kind === "stage" || row.kind === "process_due"
            ? items
                .eq("stage", row.stage)
                .eq("responsible_user_id", row.recipient)
                .eq("is_done", false)
            : items.gt("updated_at", new Date(Date.now() - 8 * 86400000).toISOString());
        const { data: list, error } = await items.order("id").limit(1);
        if (error) throw error;
        eligible =
          row.kind === "stage"
            ? !!list?.length
            : row.kind === "process_due" || row.kind === "process_escalation"
              ? true
              : !list?.length;
        taskId = list?.[0]?.id ?? "";
      }
      if (!eligible) {
        status = "skipped";
        reason = "NO_LONGER_ELIGIBLE";
      } else {
        const { data, error } = await admin.auth.admin.getUserById(row.recipient);
        if (error) throw error;
        if (!data.user.email_confirmed_at || !data.user.email) {
          status = "skipped";
          reason = "NO_VERIFIED_EMAIL";
        } else {
          const provider = await emailProvider(admin, row.tenant_id, key, from);
          const title = contract
            ? `Você foi designado ${row.kind === "manager" ? "Gestor" : "Fiscal"} do Contrato nº ${entity!.number}`
            : row.kind === "stage"
              ? `Nova tarefa no processo nº ${entity!.number}`
              : row.kind === "process_due"
                ? `Prazo do processo nº ${entity!.number} vencendo ou vencido`
                : row.kind === "process_escalation"
                  ? `Processo nº ${entity!.number} precisa de atenção da gestão`
                  : `Processo nº ${entity!.number} sem movimentação há pelo menos 8 dias`;
          const url = new URL(contract ? "/contratos" : "/processos", origin);
          if (!contract) {
            url.searchParams.set("processo", row.entity_id);
            if (taskId) url.hash = "tarefa-" + taskId;
          }
          const subject = sanitizeEmailSubject(title + " — " + tenant!.name);
          const attachments = await tenantLogo(admin, row.tenant_id);
          const operationalMessage = contract
            ? "Informamos sua designação para uma função de acompanhamento contratual. Consulte o contrato e suas atribuições no sistema."
            : row.kind === "stage"
              ? "Uma nova atividade requer seu acompanhamento no processo administrativo indicado. Consulte os registros e verifique as próximas providências."
              : row.kind === "process_due"
                ? "O prazo da etapa atual do processo indicado está vencendo ou vencido. Consulte o processo e registre a próxima providência."
                : row.kind === "process_escalation"
                  ? "O processo indicado está atrasado, parado ou sem responsável e foi escalonado para a gestão. Consulte o painel da equipe em Processos."
                  : "O processo indicado permanece sem movimentação registrada há pelo menos oito dias. Recomendamos revisar a situação e avaliar as providências necessárias.";
          const operationalHtml = renderInstitutionalEmail({
            issuer: tenant!.name,
            category: contract
              ? "Designação para acompanhamento contratual"
              : row.kind === "stage"
                ? "Nova atividade administrativa"
                : row.kind === "process_due"
                  ? "Prazo de processo"
                  : row.kind === "process_escalation"
                    ? "Escalonamento de processo"
                    : "Acompanhamento de processo",
            heading: contract
              ? "Nova designação de responsabilidade"
              : row.kind === "stage"
                ? "Uma atividade requer sua atenção"
                : row.kind === "process_due"
                  ? "Prazo vencendo ou vencido"
                  : row.kind === "process_escalation"
                    ? "Processo escalonado à gestão"
                    : "Processo sem movimentação recente",
            preheader: title,
            message: operationalMessage,
            fields: [
              { label: contract ? "Contrato" : "Processo", value: `Nº ${entity!.number}` },
              { label: "Ocorrência", value: title },
            ],
            action: { label: "Consultar no Primus Gestão", url: url.href },
            guidance:
              "Acompanhe o registro oficial no sistema. Este comunicado não substitui os atos e procedimentos administrativos aplicáveis.",
            tone:
              row.kind === "idle" || row.kind === "process_due" || row.kind === "process_escalation"
                ? "attention"
                : "standard",
          });
          const result = await provider({
            attachments,
            to: data.user.email,
            subject,
            html: attachments
              ? operationalHtml.replace("<!--primus-institutional-logo-->", logoHtml)
              : operationalHtml,
            idempotencyKey: "operational-" + row.id,
          });
          status =
            result.status === "accepted"
              ? "sent"
              : result.status === "uncertain"
                ? "uncertain"
                : "failed";
          reason =
            result.status === "rejected"
              ? result.errorCode
              : result.status === "uncertain"
                ? "PROVIDER_UNCERTAIN"
                : null;
        }
      }
    } catch {
      /* Persist only the stable diagnostic code. */
    }
    const { error: finish } = await queue()
      .update({ status, reason })
      .eq("id", row.id)
      .eq("status", "sending");
    if (finish) throw finish;
    stats[status]++;
  }
  return { status: "processed", ...stats, has_more: rows.length === 25 };
}
