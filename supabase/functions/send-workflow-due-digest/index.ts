import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { smtpSender } from "../_shared/tenant-smtp.ts";
import { sendResendEmail, type ResendEmailInput } from "../_shared/expiry-notification-provider.ts";
import { renderInstitutionalEmail } from "../_shared/institutional-email.ts";
import { constantTimeEquals, normalizeAppOrigin } from "../_shared/tenant-access.ts";
import { escapeHtml } from "../_shared/expiry-notification.ts";

type AdminClient = ReturnType<typeof createClient>;
type EmailMessage = Omit<ResendEmailInput, "apiKey" | "from" | "replyTo">;
type Sender = (message: EmailMessage) => Promise<{ status: string; errorCode?: string }>;
type TenantEmailSettings = {
  email_provider: string | null;
  email_from_name: string | null;
  email_from_address: string | null;
  email_reply_to: string | null;
  email_api_secret_ciphertext: string | null;
  email_smtp_host: string | null;
  email_smtp_port: number | null;
  email_smtp_security: string | null;
  email_smtp_username: string | null;
  email_smtp_secret_ciphertext: string | null;
};

const DEFAULT_DAYS = 3;
const MAX_DAYS = 15;
const MAX_INSTANCES_PER_USER = 20;

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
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

async function resolveSender(settings: TenantEmailSettings): Promise<Sender> {
  if (settings.email_provider === "smtp_gateway") {
    return smtpSender(settings, decryptTenantEmailSecret) as Sender;
  }
  if (settings.email_provider !== "resend") throw new Error("EMAIL_PROVIDER_CONFIGURATION");
  if (!settings.email_api_secret_ciphertext || !settings.email_from_address)
    throw new Error("EMAIL_PROVIDER_CONFIGURATION");
  const apiKey = await decryptTenantEmailSecret(settings.email_api_secret_ciphertext);
  const from = settings.email_from_name
    ? `${String(settings.email_from_name).replace(/[<>\r\n]/g, "")} <${settings.email_from_address}>`
    : settings.email_from_address;
  const replyTo =
    typeof settings.email_reply_to === "string" ? settings.email_reply_to : undefined;
  return async (message) =>
    sendResendEmail({ ...message, apiKey, from, replyTo }) as Promise<{ status: string }>;
}

function todayISODate(): string {
  return new Date().toISOString().slice(0, 10);
}

function json(payload: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const expected = Deno.env.get("WORKFLOW_DIGEST_SECRET") ?? "";
  const supplied = request.headers.get("x-workflow-digest-secret") ?? "";
  if (expected.length < 32 || !constantTimeEquals(supplied, expected)) {
    return json({ error: "unauthorized" }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const appUrl = normalizeAppOrigin(Deno.env.get("APP_URL") ?? "");
  if (!supabaseUrl || !serviceKey) {
    return json({ error: "server_not_configured" }, 500);
  }

  let body: { dry_run?: boolean; days?: number } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const dryRun = body.dry_run === true;
  const days = Math.min(MAX_DAYS, Math.max(1, Number(body.days ?? DEFAULT_DAYS) || DEFAULT_DAYS));
  const limitDate = new Date();
  limitDate.setUTCDate(limitDate.getUTCDate() + days);
  const limitISO = limitDate.toISOString().slice(0, 10);
  const digestDate = todayISODate();

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  }) as AdminClient;

  const { data: settingsRows, error: settingsError } = await admin
    .from("tenant_integration_settings")
    .select(
      "tenant_id,email_provider,email_from_name,email_from_address,email_reply_to,email_api_secret_ciphertext,email_smtp_host,email_smtp_port,email_smtp_security,email_smtp_username,email_smtp_secret_ciphertext",
    )
    .not("email_from_address", "is", null);
  if (settingsError) {
    return json({ error: "settings_query_failed" }, 500);
  }

  let candidates = 0;
  let sent = 0;
  let skipped = 0;
  let failed = 0;

  for (const settings of (settingsRows ?? []) as (TenantEmailSettings & { tenant_id: string })[]) {
    const tenantId = settings.tenant_id;
    const { data: instances, error: instancesError } = await admin
      .from("workflow_instances")
      .select("id,title,assigned_to,due_date,template_name")
      .eq("tenant_id", tenantId)
      .eq("status", "em_andamento")
      .not("assigned_to", "is", null)
      .not("due_date", "is", null)
      .lte("due_date", limitISO)
      .order("due_date");
    if (instancesError || !instances?.length) continue;

    const porUsuario = new Map<string, typeof instances>();
    for (const instance of instances) {
      if (!instance.assigned_to) continue;
      const lista = porUsuario.get(instance.assigned_to) ?? [];
      lista.push(instance);
      porUsuario.set(instance.assigned_to, lista);
    }

    let sender: Sender | null = null;
    try {
      sender = await resolveSender(settings);
    } catch {
      failed += 1;
      continue;
    }

    for (const [userId, lista] of porUsuario) {
      candidates += 1;
      if (dryRun) continue;

      const { data: claim, error: claimError } = await admin
        .from("workflow_due_digest_deliveries")
        .insert({ tenant_id: tenantId, user_id: userId, digest_date: digestDate })
        .select("id")
        .maybeSingle();
      if (claimError || !claim?.id) {
        skipped += 1;
        continue;
      }

      const { data: userResult } = await admin.auth.admin.getUserById(userId);
      const email = userResult?.user?.email ?? "";
      if (!email) {
        await admin.from("workflow_due_digest_deliveries").delete().eq("id", claim.id);
        skipped += 1;
        continue;
      }

      const itens = lista
        .slice(0, MAX_INSTANCES_PER_USER)
        .map(
          (item) =>
            `<li style="margin:4px 0"><strong>${escapeHtml(item.title)}</strong> · ${escapeHtml(
              item.template_name,
            )} · prazo ${escapeHtml(item.due_date ?? "")}</li>`,
        )
        .join("");
      const html = renderInstitutionalEmail({
        issuer: "Primus Gestão",
        category: "Fluxos personalizados",
        heading: "Prazos de fluxos sob sua responsabilidade",
        preheader: `${lista.length} fluxo(s) com prazo próximo.`,
        greeting: "Olá,",
        message: `Você possui ${lista.length} fluxo(s) em andamento com prazo previsto até ${limitISO}.<ul style="margin:12px 0 0;padding-left:18px">${itens}</ul>`,
        fields: [{ label: "Total de fluxos", value: String(lista.length) }],
        action: appUrl ? { label: "Abrir acompanhamento", url: `${appUrl}/fluxos` } : undefined,
        guidance:
          "Conclua o checklist da etapa e movimente o fluxo antes do prazo ou atualize o responsável.",
        tone: "attention",
      });

      const result = await sender?.({
        to: email,
        subject: `Resumo diário de prazos · ${lista.length} fluxo(s)`,
        html,
        idempotencyKey: `workflow-digest-${tenantId}-${userId}-${digestDate}`,
      });

      if (result && (result.status === "accepted" || result.status === "sent")) {
        sent += 1;
      } else {
        failed += 1;
        await admin.from("workflow_due_digest_deliveries").delete().eq("id", claim.id);
      }
    }
  }

  return json({
    status: dryRun ? "dry_run" : "processed",
    date: digestDate,
    window_until: limitISO,
    candidates,
    sent,
    skipped,
    failed,
  });
});
