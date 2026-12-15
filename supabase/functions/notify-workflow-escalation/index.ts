import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { getAllowedOrigins } from "../_shared/origins.ts";
import { smtpSender } from "../_shared/tenant-smtp.ts";
import { sendResendEmail, type ResendEmailInput } from "../_shared/expiry-notification-provider.ts";
import { renderInstitutionalEmail } from "../_shared/institutional-email.ts";

type AdminClient = ReturnType<typeof createClient>;
type EmailMessage = Omit<ResendEmailInput, "apiKey" | "from" | "replyTo">;
type Sender = (message: EmailMessage) => Promise<{ status: string }>;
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

function json(payload: Record<string, unknown>, status = 200, origin = "") {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...(origin
        ? {
            "Access-Control-Allow-Origin": origin,
            "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
            "Access-Control-Allow-Methods": "POST, OPTIONS",
            Vary: "Origin",
          }
        : {}),
      "Content-Type": "application/json",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function normalizeAppOrigin(rawUrl: string): string {
  if (!rawUrl.trim()) return "";
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.username || parsed.password) return "";
    if (
      parsed.protocol !== "https:" &&
      !(
        parsed.protocol === "http:" &&
        (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1")
      )
    ) {
      return "";
    }
    return parsed.origin;
  } catch {
    return "";
  }
}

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
  const replyTo = typeof settings.email_reply_to === "string" ? settings.email_reply_to : undefined;
  return async (message) => sendResendEmail({ ...message, apiKey, from, replyTo });
}

Deno.serve(async (request: Request) => {
  let origin = "";
  try {
    origin = new URL(request.headers.get("Origin") ?? "").origin;
  } catch {
    origin = "";
  }
  if (!origin || !getAllowedOrigins((name) => Deno.env.get(name)).has(origin)) {
    return new Response("Origem não autorizada.", {
      status: 403,
      headers: { "X-Content-Type-Options": "nosniff" },
    });
  }

  if (request.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (request.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const appUrl = normalizeAppOrigin(Deno.env.get("APP_URL") ?? "");
  if (!supabaseUrl || !anonKey || !serviceKey) {
    return json({ error: "server_not_configured" }, 500, origin);
  }

  const authorization = request.headers.get("Authorization") ?? "";
  if (!authorization.toLowerCase().startsWith("bearer ")) {
    return json({ error: "unauthorized" }, 401, origin);
  }
  const token = authorization.slice("bearer ".length).trim();

  let body: { tenant_id?: string; instance_id?: string } = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const tenantId = body.tenant_id ?? "";
  const instanceId = body.instance_id ?? "";
  if (!tenantId || !instanceId) {
    return json({ error: "invalid_request" }, 400, origin);
  }

  // Leitura sob a sessão do usuário: valida conta confirmada e deixa a RLS garantir o isolamento.
  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false },
    global: { headers: { Authorization: authorization } },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  if (
    authError ||
    !authData.user ||
    authData.user.is_anonymous ||
    !authData.user.email_confirmed_at
  ) {
    return json({ error: "unauthorized" }, 401, origin);
  }

  const { data: instance, error: instanceError } = await userClient
    .from("workflow_instances")
    .select("id,title,template_name,entity_label,escalated_to,escalated_at")
    .eq("tenant_id", tenantId)
    .eq("id", instanceId)
    .maybeSingle();
  if (instanceError) {
    return json({ error: "instance_query_failed" }, 500, origin);
  }
  if (!instance) {
    return json({ error: "forbidden" }, 403, origin);
  }
  if (!instance.escalated_to) {
    return json({ error: "not_escalated" }, 400, origin);
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  }) as AdminClient;

  async function registrarEvento(
    tipo: "notificado" | "notificacao_falhou",
    nota: string,
  ): Promise<void> {
    const { error: eventError } = await admin.from("workflow_instance_events").insert({
      tenant_id: tenantId,
      instance_id: instanceId,
      event_type: tipo,
      note: nota,
      actor_id: null,
    });
    if (eventError) {
      console.error("Falha ao registrar evento de notificação de fluxo:", eventError.message);
    }
  }

  const { data: settings, error: settingsError } = await admin
    .from("tenant_integration_settings")
    .select(
      "email_provider,email_from_name,email_from_address,email_reply_to,email_api_secret_ciphertext,email_smtp_host,email_smtp_port,email_smtp_security,email_smtp_username,email_smtp_secret_ciphertext",
    )
    .eq("tenant_id", tenantId)
    .maybeSingle();
  if (settingsError) {
    return json({ error: "settings_query_failed" }, 500, origin);
  }
  if (!settings?.email_from_address) {
    await registrarEvento(
      "notificacao_falhou",
      "E-mail institucional não configurado; gestor não notificado.",
    );
    return json({ status: "skipped", reason: "email_not_configured" }, 200, origin);
  }

  let sender: Sender;
  try {
    sender = await resolveSender(settings as TenantEmailSettings);
  } catch {
    await registrarEvento(
      "notificacao_falhou",
      "Credencial de e-mail indisponível; gestor não notificado.",
    );
    return json({ status: "skipped", reason: "email_not_configured" }, 200, origin);
  }

  const { data: managerResult } = await admin.auth.admin.getUserById(instance.escalated_to);
  const email = managerResult?.user?.email ?? "";
  if (!email) {
    await registrarEvento("notificacao_falhou", "Gestor sem e-mail cadastrado.");
    return json({ status: "skipped", reason: "manager_without_email" }, 200, origin);
  }

  const html = renderInstitutionalEmail({
    issuer: "Primus Gestão",
    category: "Fluxos personalizados",
    heading: "Fluxo escalado para sua análise",
    preheader: "Uma etapa parada foi encaminhada a você como gestor.",
    greeting: "Olá,",
    message:
      "Um fluxo sob sua responsabilidade foi escalado por apresentar etapa parada há dias. Verifique o checklist e movimente a etapa ou redefina o responsável.",
    fields: [
      { label: "Fluxo", value: instance.title },
      { label: "Modelo", value: instance.template_name },
      ...(instance.entity_label ? [{ label: "Vínculo", value: instance.entity_label }] : []),
    ],
    action: appUrl ? { label: "Abrir acompanhamento", url: `${appUrl}/fluxos` } : undefined,
    guidance:
      "Se a etapa não puder avançar, registre a justificativa no checklist antes de devolver o fluxo.",
    tone: "attention",
  });

  const result = await sender({
    to: email,
    subject: `Fluxo escalado · ${instance.title}`,
    html,
    idempotencyKey: `workflow-escalation-${instanceId}-${instance.escalated_at ?? "sem-data"}`,
  });

  if (result.status !== "accepted" && result.status !== "sent") {
    await registrarEvento("notificacao_falhou", "Falha no envio do e-mail ao gestor.");
    return json({ status: "failed" }, 502, origin);
  }

  await registrarEvento("notificado", "Notificação por e-mail enviada ao gestor.");
  return json({ status: "sent" }, 200, origin);
});
