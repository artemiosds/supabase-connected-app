import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  EyeOff,
  FileCheck,
  Loader2,
  Radio,
  Save,
  Server,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import {
  obterChaveFiscalApi,
  removerChaveLegadaFiscalApi,
  salvarChaveFiscalApiServidor,
  testarConexaoFiscalApiServidor,
} from "@/lib/fiscalapi-client";
import { SystemIntegrationsCatalog } from "@/components/settings/system-integrations-catalog";
import { useTenant } from "@/hooks/use-tenant";
import { db } from "@/lib/db";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  REGRAS_ALERTAS_VENCIMENTO,
  diagnosticarIntegracoesSecretaria,
} from "@/lib/tenant-settings-helpers";
import {
  normalizeTestRecipient,
  smtpPortSecurityError,
  TEST_EMAIL_MAX_LENGTH,
} from "../../../supabase/functions/_shared/test-email.ts";

type PrivacyRequest = {
  id: string;
  requester_email: string | null;
  request_type: string;
  subject_description: string;
  status: string;
  created_at: string;
};

type IntegrationSettings = {
  email_provider: "none" | "resend" | "smtp_gateway";
  email_from_name: string;
  email_from_address: string;
  email_reply_to: string;
  email_domain: string;
  email_domain_verified_at: string | null;
  email_smtp_host: string;
  email_smtp_port: string;
  email_smtp_security: "tls" | "starttls";
  email_smtp_username: string;
  has_smtp_secret: boolean;
  has_email_api_secret: boolean;
  drive_enabled: boolean;
  drive_client_id: string;
  has_drive_client_secret: boolean;
  has_drive_refresh_token: boolean;
  drive_connected_at: string | null;
  drive_last_sync_at: string | null;
  drive_root_folder_id: string;
  retention_days: string;
  retention_policy_version: string;
  retention_policy_text: string;
  retention_approved_at: string | null;
  pncp_enabled: boolean;
  pncp_environment: "treinamento" | "producao";
  pncp_login: string;
  has_pncp_password: boolean;
  pncp_unidade_compradora: string;
  pncp_last_test_at: string | null;
  pncp_last_test_status: string | null;
  govbr_enabled: boolean;
  govbr_environment: "homologacao" | "producao";
  govbr_client_id: string;
  has_govbr_client_secret: boolean;
  govbr_redirect_uri: string;
  agu_assistant_enabled: boolean;
  has_fiscalapi_key: boolean;
  updated_at: string | null;
};

const EMPTY: IntegrationSettings = {
  email_provider: "none",
  email_from_name: "",
  email_from_address: "",
  email_reply_to: "",
  email_domain: "",
  email_domain_verified_at: null,
  email_smtp_host: "",
  email_smtp_port: "465",
  email_smtp_security: "tls",
  email_smtp_username: "",
  has_smtp_secret: false,
  has_email_api_secret: false,
  drive_enabled: false,
  drive_client_id: "",
  has_drive_client_secret: false,
  has_drive_refresh_token: false,
  drive_connected_at: null,
  drive_last_sync_at: null,
  drive_root_folder_id: "",
  retention_days: "",
  retention_policy_version: "",
  retention_policy_text: "",
  retention_approved_at: null,
  pncp_enabled: false,
  pncp_environment: "treinamento",
  pncp_login: "",
  has_pncp_password: false,
  pncp_unidade_compradora: "",
  pncp_last_test_at: null,
  pncp_last_test_status: null,
  govbr_enabled: false,
  govbr_environment: "homologacao",
  govbr_client_id: "",
  has_govbr_client_secret: false,
  govbr_redirect_uri: "",
  agu_assistant_enabled: false,
  has_fiscalapi_key: false,
  updated_at: null,
};

export function TenantIntegrationsSettings() {
  const { selecionado } = useTenant();
  const [settings, setSettings] = useState<IntegrationSettings>(EMPTY);
  const [smtpPassword, setSmtpPassword] = useState("");
  const [emailApiSecret, setEmailApiSecret] = useState("");
  const [driveClientSecret, setDriveClientSecret] = useState("");
  const [pncpPassword, setPncpPassword] = useState("");
  const [govbrClientSecret, setGovbrClientSecret] = useState("");
  const [testingPncp, setTestingPncp] = useState(false);
  const [approvePolicy, setApprovePolicy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);
  const [testRecipient, setTestRecipient] = useState("");
  const [testResult, setTestResult] = useState<{
    outcome: "accepted" | "rejected" | "uncertain" | "configuration" | "error";
    message: string;
  } | null>(null);
  const [fiscalApiKey, setFiscalApiKey] = useState("");
  const [hasLegacyFiscalApiKey, setHasLegacyFiscalApiKey] = useState(false);
  const [showFiscalApiKey, setShowFiscalApiKey] = useState(false);
  const [savingFiscalApi, setSavingFiscalApi] = useState(false);
  const [testingFiscalApi, setTestingFiscalApi] = useState(false);
  const [fiscalApiTestMsg, setFiscalApiTestMsg] = useState<{ ok: boolean; text: string } | null>(
    null,
  );

  useEffect(() => {
    setFiscalApiTestMsg(null);
    if (!selecionado?.id) {
      setFiscalApiKey("");
      setHasLegacyFiscalApiKey(false);
      return;
    }
    const legacy = obterChaveFiscalApi(selecionado.id);
    if (legacy) {
      setFiscalApiKey(legacy);
      setHasLegacyFiscalApiKey(true);
    } else {
      setFiscalApiKey("");
      setHasLegacyFiscalApiKey(false);
    }
  }, [selecionado?.id]);

  async function salvarChaveFiscal(clear = false) {
    if (!selecionado?.id) return;
    setSavingFiscalApi(true);
    try {
      const res = await salvarChaveFiscalApiServidor(
        selecionado.id,
        clear ? "" : fiscalApiKey,
        clear,
      );
      setSettings((prev) => ({ ...prev, has_fiscalapi_key: res.hasFiscalApiKey }));
      setFiscalApiKey("");
      setHasLegacyFiscalApiKey(false);
      setFiscalApiTestMsg(null);
      toast.success(res.mensagem);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar chave FiscalAPI.");
    } finally {
      setSavingFiscalApi(false);
    }
  }

  async function testarFiscalApi() {
    if (!selecionado?.id) return;
    setTestingFiscalApi(true);
    try {
      const res = await testarConexaoFiscalApiServidor(
        selecionado.id,
        fiscalApiKey.trim() || undefined,
      );
      setFiscalApiTestMsg({ ok: res.ok, text: res.mensagem });
      if (res.ok) {
        toast.success(res.mensagem);
      } else {
        toast.error(res.mensagem);
      }
    } finally {
      setTestingFiscalApi(false);
    }
  }
  const [verifyingDomain, setVerifyingDomain] = useState(false);
  const [connectingDrive, setConnectingDrive] = useState(false);
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [canEdit, setCanEdit] = useState(false);
  const [privacyRequests, setPrivacyRequests] = useState<PrivacyRequest[]>([]);
  const [requestType, setRequestType] = useState("access");
  const [requestDescription, setRequestDescription] = useState("");
  const [submittingPrivacy, setSubmittingPrivacy] = useState(false);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewDecision, setReviewDecision] = useState<"approved" | "rejected">("approved");
  const [reviewLegalBasis, setReviewLegalBasis] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const smtpPortError =
    settings.email_provider === "smtp_gateway"
      ? smtpPortSecurityError(settings.email_smtp_port, settings.email_smtp_security)
      : null;
  const canaisDiagnostico = diagnosticarIntegracoesSecretaria(settings);

  const update = <K extends keyof IntegrationSettings>(key: K, value: IntegrationSettings[K]) =>
    setSettings((current) => ({ ...current, [key]: value }));

  const load = useCallback(async () => {
    if (!selecionado?.id) {
      setSettings(EMPTY);
      return;
    }
    setLoading(true);
    setLoadError(null);
    const { data, error } = await db.functions.invoke("tenant-integration-settings", {
      body: { action: "get", tenant_id: selecionado.id },
    });
    setLoading(false);
    if (error || data?.error) {
      setLoadError(data?.error ?? "Não foi possível carregar as configurações protegidas.");
      return;
    }
    setCanEdit(data?.can_edit === true);
    if (data?.can_edit === true) {
      const listed = await db.functions.invoke("tenant-integration-settings", {
        body: { action: "list_privacy_requests", tenant_id: selecionado.id },
      });
      setPrivacyRequests(listed.data?.requests ?? []);
    } else {
      setPrivacyRequests([]);
    }
    const row = data?.configuration;
    if (!row) {
      setSettings(EMPTY);
      return;
    }
    setSettings({
      ...EMPTY,
      ...row,
      email_smtp_port: row.email_smtp_port == null ? "" : String(row.email_smtp_port),
      retention_days: row.retention_days == null ? "" : String(row.retention_days),
      retention_policy_text: row.retention_policy_text ?? "",
      retention_policy_version: row.retention_policy_version ?? "",
    });
    if (row.has_fiscalapi_key && selecionado?.id) {
      removerChaveLegadaFiscalApi(selecionado.id);
      setHasLegacyFiscalApiKey(false);
    }
  }, [selecionado?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  async function connectDrive() {
    if (!selecionado?.id) return;
    setConnectingDrive(true);
    const { data, error } = await db.functions.invoke("tenant-integration-settings", {
      body: { action: "start_drive_oauth", tenant_id: selecionado.id },
    });
    setConnectingDrive(false);
    if (error || data?.error || !data?.authorization_url) {
      toast.error(data?.error ?? error?.message ?? "Não foi possível iniciar a conexão.");
      return;
    }
    window.location.assign(data.authorization_url);
  }

  async function verifyEmailDomain() {
    if (!selecionado?.id) return;
    setVerifyingDomain(true);
    const { data, error } = await db.functions.invoke("tenant-integration-settings", {
      body: { action: "verify_email_domain", tenant_id: selecionado.id },
    });
    setVerifyingDomain(false);
    if (error || data?.error) {
      toast.error(data?.error ?? error?.message ?? "Não foi possível verificar o domínio.");
      return;
    }
    if (data.verified) toast.success(data.message);
    else toast.warning(data.message ?? "O domínio ainda não foi verificado.");
    await load();
  }

  async function syncDrive() {
    if (!selecionado?.id) return;
    setSyncingDrive(true);
    const { data, error } = await db.functions.invoke("google-drive-sync", {
      body: { tenant_id: selecionado.id },
    });
    setSyncingDrive(false);
    if (error || data?.error) {
      toast.error(data?.error ?? error?.message ?? "A sincronização falhou.");
      return;
    }
    toast.success(
      `Drive: ${data.synced} enviado(s), ${data.skipped} ignorado(s), ${data.failed} falha(s), ${data.uncertain} resultado(s) incerto(s).`,
    );
    await load();
  }

  async function testEmail() {
    if (!selecionado?.id || testingEmail) return;
    const recipient = normalizeTestRecipient(testRecipient);
    if (smtpPortError) {
      setTestResult({ outcome: "configuration", message: smtpPortError });
      return;
    }
    if (!recipient) {
      setTestResult({
        outcome: "error",
        message: "Informe exatamente um endereço de e-mail válido, sem espaços ou listas.",
      });
      return;
    }
    setTestingEmail(true);
    setTestResult(null);
    const { data, error } = await db.functions.invoke("tenant-integration-settings", {
      body: { action: "test_email", tenant_id: selecionado.id, test_recipient_email: recipient },
    });
    setTestingEmail(false);
    if (error || data?.error) {
      const message = data?.error ?? error?.message ?? "O teste de e-mail falhou.";
      setTestResult({ outcome: "error", message });
      toast.error(message);
      return;
    }
    const outcome =
      data.outcome === "accepted" ||
      data.outcome === "uncertain" ||
      data.outcome === "rejected" ||
      data.outcome === "configuration"
        ? data.outcome
        : data.success
          ? "accepted"
          : "rejected";
    setTestResult({ outcome, message: data.message ?? "" });
    if (outcome === "accepted") toast.success(data.message);
    else if (outcome === "uncertain") toast.warning(data.message);
    else toast.error(data.message);
    await load();
  }

  async function submitPrivacyRequest() {
    if (!selecionado?.id) return;
    setSubmittingPrivacy(true);
    const { data, error } = await db.functions.invoke("tenant-integration-settings", {
      body: {
        action: "submit_privacy_request",
        tenant_id: selecionado.id,
        request_type: requestType,
        subject_description: requestDescription,
      },
    });
    setSubmittingPrivacy(false);
    if (error || data?.error) {
      toast.error(data?.error ?? error?.message ?? "Não foi possível registrar a solicitação.");
      return;
    }
    setRequestDescription("");
    toast.success("Solicitação registrada para análise.");
    await load();
  }

  async function reviewPrivacyRequest(requestId: string) {
    if (!selecionado?.id) return;
    setReviewingId(requestId);
    const { data, error } = await db.functions.invoke("tenant-integration-settings", {
      body: {
        action: "review_privacy_request",
        tenant_id: selecionado.id,
        request_id: requestId,
        decision: reviewDecision,
        legal_basis_review: reviewLegalBasis,
        decision_notes: reviewNotes,
      },
    });
    setReviewingId(null);
    if (error || data?.error) {
      toast.error(data?.error ?? error?.message ?? "Não foi possível registrar a decisão.");
      return;
    }
    setReviewLegalBasis("");
    setReviewNotes("");
    toast.success(data.message ?? "Análise registrada.");
    await load();
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!selecionado?.id) return;
    if (smtpPortError) {
      toast.error(smtpPortError);
      return;
    }
    setSaving(true);
    const { data, error } = await db.functions.invoke("tenant-integration-settings", {
      body: {
        action: "save",
        tenant_id: selecionado.id,
        ...settings,
        email_smtp_port: settings.email_smtp_port ? Number(settings.email_smtp_port) : null,
        retention_days: settings.retention_days ? Number(settings.retention_days) : null,
        email_smtp_password: smtpPassword || undefined,
        email_api_secret: emailApiSecret || undefined,
        drive_client_secret: driveClientSecret || undefined,
        pncp_password: pncpPassword || undefined,
        govbr_client_secret: govbrClientSecret || undefined,
        approve_retention_policy: approvePolicy,
      },
    });
    setSaving(false);
    if (error || data?.error) {
      toast.error(data?.error ?? error?.message ?? "Não foi possível salvar.");
      return;
    }
    setSmtpPassword("");
    setEmailApiSecret("");
    setDriveClientSecret("");
    setPncpPassword("");
    setGovbrClientSecret("");
    setApprovePolicy(false);
    toast.success("Configurações protegidas atualizadas.");
    await load();
  }

  async function testPncp() {
    if (!selecionado?.id || testingPncp) return;
    setTestingPncp(true);
    const { data, error } = await db.functions.invoke("publish-pncp", {
      body: { action: "test", tenant_id: selecionado.id },
    });
    setTestingPncp(false);
    if (error || data?.error) {
      toast.error(data?.error ?? error?.message ?? "Não foi possível autenticar no PNCP.");
      await load();
      return;
    }
    toast.success(data?.message ?? "Conexão PNCP confirmada!");
    await load();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Integrações e conformidade da Secretaria</CardTitle>
        <p className="text-sm text-muted-foreground">
          Credenciais por Secretaria. Senhas e tokens são criptografados no servidor e nunca
          retornam ao navegador.
        </p>
      </CardHeader>
      <CardContent>
        {!selecionado ? (
          <Alert>
            <AlertTitle>Selecione uma Secretaria</AlertTitle>
            <AlertDescription>As integrações são isoladas por organização.</AlertDescription>
          </Alert>
        ) : loading ? (
          <div className="flex h-24 items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : loadError ? (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Configuração indisponível</AlertTitle>
            <AlertDescription>
              {loadError} Verifique se a migration e a Edge Function foram implantadas.
            </AlertDescription>
          </Alert>
        ) : (
          <form onSubmit={save} className="space-y-8">
            {!canEdit && (
              <Alert>
                <ShieldCheck className="h-4 w-4" />
                <AlertTitle>Modo de consulta</AlertTitle>
                <AlertDescription>
                  Seu papel permite visualizar integrações e registrar solicitações LGPD, mas apenas
                  perfis com permissão de edição da Secretaria podem alterar credenciais e
                  políticas.
                </AlertDescription>
              </Alert>
            )}
            <SystemIntegrationsCatalog
              hasFiscalApiKey={settings.has_fiscalapi_key}
              pncpEnabled={settings.pncp_enabled}
              govbrEnabled={settings.govbr_enabled}
              driveEnabled={settings.drive_enabled}
            />
            <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Radio className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-semibold">
                    Central de Diagnóstico de Conexões (Tempo Real)
                  </h3>
                </div>
                <span className="text-xs text-muted-foreground">
                  {canaisDiagnostico.filter((c) => c.status === "ativo").length} de{" "}
                  {canaisDiagnostico.length} canais ativos
                </span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {canaisDiagnostico.map((canal) => (
                  <div
                    key={canal.id}
                    className="flex flex-col justify-between gap-2 rounded-lg border bg-card p-3 shadow-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-xs font-semibold text-foreground">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            canal.status === "ativo"
                              ? "bg-emerald-500"
                              : canal.status === "homologacao" || canal.status === "parcial"
                                ? "bg-amber-500"
                                : "bg-muted-foreground/40"
                          }`}
                        />
                        {canal.titulo}
                      </span>
                      <Badge
                        variant={
                          canal.status === "ativo"
                            ? "default"
                            : canal.status === "homologacao" || canal.status === "parcial"
                              ? "secondary"
                              : "outline"
                        }
                        className="text-[10px] font-normal"
                      >
                        {canal.badge}
                      </Badge>
                    </div>
                    <p className="truncate text-[11px] text-muted-foreground">{canal.detalhe}</p>
                  </div>
                ))}
              </div>
            </div>

            <fieldset disabled={!canEdit} className="space-y-6 disabled:opacity-90">
              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Server className="h-4 w-4 text-primary" />
                    1. E-mail Institucional & Motor de Alertas Automáticos
                  </CardTitle>
                  <CardDescription>
                    Remetente, credenciais operacionais e régua oficial de notificações da
                    Secretaria.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="integration-email-from-name">Nome do remetente</Label>
                      <Input
                        id="integration-email-from-name"
                        maxLength={160}
                        value={settings.email_from_name}
                        onChange={(e) => update("email_from_name", e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="integration-email-from">E-mail do remetente</Label>
                      <Input
                        id="integration-email-from"
                        type="email"
                        maxLength={254}
                        value={settings.email_from_address}
                        onChange={(e) => update("email_from_address", e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="integration-email-reply">Responder para</Label>
                      <Input
                        id="integration-email-reply"
                        type="email"
                        maxLength={254}
                        value={settings.email_reply_to}
                        onChange={(e) => update("email_reply_to", e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="integration-email-domain">Domínio institucional</Label>
                      <Input
                        id="integration-email-domain"
                        maxLength={253}
                        value={settings.email_domain}
                        onChange={(e) => update("email_domain", e.target.value.toLowerCase())}
                        placeholder="saude.municipio.gov.br"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="integration-email-provider">Provedor operacional</Label>
                      <select
                        id="integration-email-provider"
                        className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                        value={settings.email_provider}
                        onChange={(e) =>
                          update(
                            "email_provider",
                            e.target.value as IntegrationSettings["email_provider"],
                          )
                        }
                      >
                        <option value="none">Ainda não configurado</option>
                        <option value="resend">Resend (API)</option>
                        <option value="smtp_gateway">SMTP institucional</option>
                      </select>
                    </div>
                  </div>
                  {settings.email_provider === "smtp_gateway" && (
                    <div className="grid gap-4 rounded-lg border p-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="smtp-host">Servidor SMTP</Label>
                        <Input
                          id="smtp-host"
                          value={settings.email_smtp_host}
                          onChange={(e) => update("email_smtp_host", e.target.value)}
                          placeholder="smtp.seudominio.gov.br"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="smtp-port">Porta</Label>
                        <Input
                          id="smtp-port"
                          inputMode="numeric"
                          value={settings.email_smtp_port}
                          onChange={(e) => update("email_smtp_port", e.target.value)}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="smtp-security">Segurança</Label>
                        <select
                          id="smtp-security"
                          className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                          value={settings.email_smtp_security}
                          onChange={(e) =>
                            update("email_smtp_security", e.target.value as "tls" | "starttls")
                          }
                        >
                          <option value="tls">TLS</option>
                          <option value="starttls">STARTTLS</option>
                        </select>
                      </div>
                      {smtpPortError && (
                        <p role="alert" className="text-sm text-destructive sm:col-span-2">
                          {smtpPortError}
                        </p>
                      )}
                      <div className="space-y-2">
                        <Label htmlFor="smtp-user">Usuário SMTP</Label>
                        <Input
                          id="smtp-user"
                          autoComplete="off"
                          value={settings.email_smtp_username}
                          onChange={(e) => update("email_smtp_username", e.target.value)}
                        />
                      </div>
                      <div className="space-y-2 sm:col-span-2">
                        <Label htmlFor="smtp-password">
                          Senha SMTP{" "}
                          {settings.has_smtp_secret
                            ? "(já cadastrada; deixe em branco para manter)"
                            : ""}
                        </Label>
                        <Input
                          id="smtp-password"
                          type="password"
                          autoComplete="new-password"
                          value={smtpPassword}
                          onChange={(e) => setSmtpPassword(e.target.value)}
                        />
                      </div>
                      <Alert>
                        <AlertTitle>Conexão SMTP para alertas</AlertTitle>
                        <AlertDescription>
                          Use TLS na porta 465 ou STARTTLS na porta 2525, conforme o provedor. A TI
                          deve autorizar o servidor de saída e confirmar a entrega em uma caixa
                          monitorada.
                        </AlertDescription>
                      </Alert>
                    </div>
                  )}
                  {settings.email_provider === "resend" && (
                    <div className="space-y-3">
                      <div className="space-y-2">
                        <Label htmlFor="email-api-secret">
                          Chave API Resend{" "}
                          {settings.has_email_api_secret
                            ? "(já cadastrada; deixe em branco para manter)"
                            : ""}
                        </Label>
                        <Input
                          id="email-api-secret"
                          type="password"
                          autoComplete="new-password"
                          value={emailApiSecret}
                          onChange={(e) => setEmailApiSecret(e.target.value)}
                        />
                      </div>
                      {settings.email_domain_verified_at ? (
                        <p className="flex items-center gap-2 text-xs text-muted-foreground">
                          <CheckCircle2 className="h-4 w-4" /> Domínio verificado em{" "}
                          {new Date(settings.email_domain_verified_at).toLocaleString("pt-BR")}.
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Adicione e valide os registros DNS do domínio no painel do Resend antes de
                          verificar aqui.
                        </p>
                      )}
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          verifyingDomain ||
                          saving ||
                          !settings.email_domain ||
                          !settings.has_email_api_secret
                        }
                        onClick={() => void verifyEmailDomain()}
                      >
                        {verifyingDomain ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Verificar domínio no Resend
                      </Button>
                    </div>
                  )}
                  <Alert>
                    <AlertTitle>SMTP do Supabase Auth</AlertTitle>
                    <AlertDescription>
                      Convites, confirmação de conta e recuperação de senha usam o SMTP global do
                      Supabase Auth. Configure esse serviço no painel do projeto Supabase, em
                      Authentication → SMTP Settings; esta tela não altera essa configuração global.
                    </AlertDescription>
                  </Alert>

                  <div className="space-y-3 rounded-lg border bg-muted/20 p-4">
                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-primary" />
                      <h4 className="text-sm font-semibold">
                        Regras de Disparo Automático de Alertas da Saúde
                      </h4>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      Os avisos de vencimento de contratos e certidões são encaminhados aos fiscais
                      e gestores responsáveis com registros gravados em auditoria protegida.
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {REGRAS_ALERTAS_VENCIMENTO.map((regra) => (
                        <div
                          key={regra.dias}
                          className="flex items-start gap-2.5 rounded-md border bg-card p-2.5 text-xs"
                        >
                          <Badge
                            variant={regra.nivel === "critico" ? "destructive" : "secondary"}
                            className="shrink-0 font-semibold"
                          >
                            {regra.dias} dias · {regra.rotulo}
                          </Badge>
                          <span className="text-muted-foreground">{regra.descricao}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ShieldCheck className="h-4 w-4 text-primary" />
                    2. Integrações Governamentais & Armazenamento em Nuvem
                  </CardTitle>
                  <CardDescription>
                    Google Drive, envio direto opcional ao PNCP, Assinatura Gov.br e Assistente AGU.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  <section className="space-y-4">
                    <div>
                      <h3 className="font-medium">Google Drive</h3>
                      <p className="text-sm text-muted-foreground">
                        Credenciais OAuth e pasta de destino. A sincronização só deve ser ativada
                        após concluir o callback OAuth e validar a conexão.
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-2">
                        <Label htmlFor="drive-client-id">OAuth Client ID</Label>
                        <Input
                          id="drive-client-id"
                          value={settings.drive_client_id}
                          onChange={(e) => update("drive_client_id", e.target.value)}
                          maxLength={512}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label htmlFor="drive-client-secret">
                          OAuth Client Secret{" "}
                          {settings.has_drive_client_secret
                            ? "(já cadastrada; deixe em branco para manter)"
                            : ""}
                        </Label>
                        <Input
                          id="drive-client-secret"
                          type="password"
                          autoComplete="new-password"
                          value={driveClientSecret}
                          onChange={(e) => setDriveClientSecret(e.target.value)}
                        />
                      </div>
                      <div className="space-y-2 sm:col-span-2">
                        <Label htmlFor="drive-root-folder">ID da pasta raiz no Drive</Label>
                        <Input
                          id="drive-root-folder"
                          value={settings.drive_root_folder_id}
                          onChange={(e) => update("drive_root_folder_id", e.target.value)}
                          maxLength={512}
                        />
                      </div>
                    </div>
                    {settings.has_drive_refresh_token && settings.drive_connected_at ? (
                      <p className="flex items-center gap-2 text-xs text-muted-foreground">
                        <CheckCircle2 className="h-4 w-4" /> Conta Google autorizada em{" "}
                        {new Date(settings.drive_connected_at).toLocaleString("pt-BR")}. A
                        sincronização automática ainda não está habilitada.
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Após salvar as credenciais, conecte a conta Google. A autorização usa escopo
                        mínimo drive.file e não transfere arquivos automaticamente.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          connectingDrive ||
                          saving ||
                          !settings.drive_client_id ||
                          !settings.has_drive_client_secret
                        }
                        onClick={() => void connectDrive()}
                      >
                        {connectingDrive ? (
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        ) : (
                          <CheckCircle2 className="mr-2 h-4 w-4" />
                        )}
                        {connectingDrive
                          ? "Conectando..."
                          : settings.has_drive_refresh_token
                            ? "Reautorizar Google Drive"
                            : "Conectar Google Drive"}
                      </Button>
                      <Button
                        type="button"
                        disabled={
                          syncingDrive ||
                          connectingDrive ||
                          saving ||
                          !settings.has_drive_refresh_token
                        }
                        onClick={() => void syncDrive()}
                      >
                        {syncingDrive ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        {syncingDrive ? "Sincronizando..." : "Sincronizar documentos (até 25)"}
                      </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      A sincronização copia até 25 documentos privados por execução. Os originais
                      permanecem no armazenamento da plataforma; resultados incertos não são
                      reenviados automaticamente para evitar duplicatas.
                    </p>
                    {settings.drive_last_sync_at && (
                      <p className="text-xs text-muted-foreground">
                        Última execução:{" "}
                        {new Date(settings.drive_last_sync_at).toLocaleString("pt-BR")}.
                      </p>
                    )}
                  </section>

                  <section className="space-y-4 border-t pt-6">
                    <div>
                      <h3 className="font-medium">PNCP — Envio Direto via API (Opcional)</h3>
                      <p className="text-sm text-muted-foreground">
                        Permite publicar PCA, Processos e Contratos diretamente no Portal Nacional
                        de Contratações Públicas. Se mantido desativado, o sistema continua gerando
                        os arquivos JSON/XML normalmente para envio manual.
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={settings.pncp_enabled}
                        onChange={(e) => update("pncp_enabled", e.target.checked)}
                      />
                      <span>Habilitar envio direto opcional ao PNCP nesta Secretaria</span>
                    </label>
                    {settings.pncp_enabled && (
                      <div className="space-y-4 rounded-md border bg-muted/20 p-4">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-2">
                            <Label htmlFor="pncp-env">Ambiente PNCP</Label>
                            <select
                              id="pncp-env"
                              className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                              value={settings.pncp_environment}
                              onChange={(e) =>
                                update(
                                  "pncp_environment",
                                  e.target.value === "producao" ? "producao" : "treinamento",
                                )
                              }
                            >
                              <option value="treinamento">
                                Treinamento / Homologação (sem efeito legal)
                              </option>
                              <option value="producao">Produção oficial (pncp.gov.br)</option>
                            </select>
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="pncp-unidade">
                              Código Unidade Compradora (opcional)
                            </Label>
                            <Input
                              id="pncp-unidade"
                              value={settings.pncp_unidade_compradora}
                              onChange={(e) => update("pncp_unidade_compradora", e.target.value)}
                              placeholder="Ex.: 987654"
                              maxLength={80}
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="pncp-login">Login de API PNCP</Label>
                            <Input
                              id="pncp-login"
                              value={settings.pncp_login}
                              onChange={(e) => update("pncp_login", e.target.value)}
                              maxLength={254}
                            />
                          </div>
                          <div className="space-y-2">
                            <Label htmlFor="pncp-password">
                              Senha de API PNCP{" "}
                              {settings.has_pncp_password
                                ? "(já cadastrada; deixe em branco para manter)"
                                : ""}
                            </Label>
                            <Input
                              id="pncp-password"
                              type="password"
                              autoComplete="new-password"
                              value={pncpPassword}
                              onChange={(e) => setPncpPassword(e.target.value)}
                            />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                          <Button
                            type="button"
                            variant="outline"
                            disabled={
                              testingPncp || !settings.pncp_login || !settings.has_pncp_password
                            }
                            onClick={() => void testPncp()}
                          >
                            {testingPncp ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                            Testar autenticação PNCP
                          </Button>
                          {settings.pncp_last_test_status && (
                            <span className="text-xs text-muted-foreground">
                              Último teste: {settings.pncp_last_test_status}
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </section>

                  <section className="space-y-4 border-t pt-6">
                    <div>
                      <h3 className="font-medium">Assinatura Eletrônica Gov.br (Opcional)</h3>
                      <p className="text-sm text-muted-foreground">
                        Permite oferecer a assinatura via conta Gov.br (Prata/Ouro) como opção
                        adicional à assinatura eletrônica SHA-256 nativa do sistema.
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={settings.govbr_enabled}
                        onChange={(e) => update("govbr_enabled", e.target.checked)}
                      />
                      <span>Habilitar opção de assinatura Gov.br nos documentos</span>
                    </label>
                    {settings.govbr_enabled && (
                      <div className="grid gap-4 rounded-md border bg-muted/20 p-4 sm:grid-cols-2">
                        <div className="space-y-2">
                          <Label htmlFor="govbr-env">Ambiente Gov.br</Label>
                          <select
                            id="govbr-env"
                            className="h-9 w-full rounded-md border bg-background px-3 text-sm"
                            value={settings.govbr_environment}
                            onChange={(e) =>
                              update(
                                "govbr_environment",
                                e.target.value === "producao" ? "producao" : "homologacao",
                              )
                            }
                          >
                            <option value="homologacao">
                              Homologação (sso.staging.acesso.gov.br)
                            </option>
                            <option value="producao">Produção oficial (sso.acesso.gov.br)</option>
                          </select>
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="govbr-client-id">Gov.br Client ID</Label>
                          <Input
                            id="govbr-client-id"
                            value={settings.govbr_client_id}
                            onChange={(e) => update("govbr_client_id", e.target.value)}
                            maxLength={512}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="govbr-secret">
                            Gov.br Client Secret{" "}
                            {settings.has_govbr_client_secret
                              ? "(já cadastrado; deixe em branco para manter)"
                              : ""}
                          </Label>
                          <Input
                            id="govbr-secret"
                            type="password"
                            autoComplete="new-password"
                            value={govbrClientSecret}
                            onChange={(e) => setGovbrClientSecret(e.target.value)}
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="govbr-redirect">Redirect URI autorizada</Label>
                          <Input
                            id="govbr-redirect"
                            value={settings.govbr_redirect_uri}
                            onChange={(e) => update("govbr_redirect_uri", e.target.value)}
                            placeholder="https://seu-dominio/govbr/callback"
                            maxLength={512}
                          />
                        </div>
                      </div>
                    )}
                  </section>

                  <section className="space-y-3 border-t pt-6">
                    <div>
                      <h3 className="font-medium">
                        Assistente AGU para ETP e Termo de Referência (Opcional)
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        Disponibiliza um botão opcional no módulo Documentos para inserir roteiros e
                        cláusulas orientativas da AGU (IN SEGES nº 58/2022 e nº 81/2022) sem alterar
                        os modelos existentes.
                      </p>
                    </div>
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={settings.agu_assistant_enabled}
                        onChange={(e) => update("agu_assistant_enabled", e.target.checked)}
                      />
                      <span>
                        Disponibilizar Assistente AGU (ETP/TR) como opção para os profissionais
                      </span>
                    </label>
                  </section>

                  <section className="space-y-3 border-t pt-6">
                    <div>
                      <h3 className="font-medium">Modelos oficiais DOCX</h3>
                      <p className="text-sm text-muted-foreground">
                        O módulo Documentos já possui cadastro de modelos, fontes DOCX privadas,
                        versões e motor de geração. Cadastre ou atualize os modelos oficiais por lá;
                        não há uma segunda biblioteca de modelos nesta tela.
                      </p>
                    </div>
                    <Button type="button" variant="outline" asChild>
                      <Link to="/documentos">Abrir gestão de modelos e documentos</Link>
                    </Button>
                  </section>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="text-base">
                    3. Governança LGPD e Retenção Documental
                  </CardTitle>
                  <CardDescription>
                    Defina a política institucional de guarda. O prazo não dispara exclusão
                    automática.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-2">
                      <Label htmlFor="retention-days">Prazo de retenção (dias)</Label>
                      <Input
                        id="retention-days"
                        type="number"
                        min={30}
                        max={36500}
                        value={settings.retention_days}
                        onChange={(e) => update("retention_days", e.target.value)}
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="retention-version">Versão da política</Label>
                      <Input
                        id="retention-version"
                        maxLength={40}
                        value={settings.retention_policy_version}
                        onChange={(e) => update("retention_policy_version", e.target.value)}
                        placeholder="Ex.: 1.0 - 2026"
                      />
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="retention-text">Texto da política aprovada</Label>
                    <Textarea
                      id="retention-text"
                      rows={5}
                      maxLength={8000}
                      value={settings.retention_policy_text}
                      onChange={(e) => update("retention_policy_text", e.target.value)}
                      placeholder="Descreva finalidade, base legal, prazos, responsáveis, exceções legais e procedimento de descarte seguro."
                    />
                  </div>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={approvePolicy}
                      onChange={(e) => setApprovePolicy(e.target.checked)}
                      className="mt-1"
                    />
                    <span>
                      Confirmo que esta política foi revisada e aprovada pela autoridade responsável
                      da Secretaria. Não estou autorizando exclusão automática de registros.
                    </span>
                  </label>
                  {settings.retention_approved_at && (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <CheckCircle2 className="h-4 w-4" /> Política registrada em{" "}
                      {new Date(settings.retention_approved_at).toLocaleString("pt-BR")}.
                    </p>
                  )}
                </CardContent>
              </Card>
            </fieldset>

            <section className="space-y-4">
              <div className="space-y-3 rounded-lg border p-4">
                <div>
                  <h4 className="font-medium">Solicitações de titulares</h4>
                  <p className="text-xs text-muted-foreground">
                    Registre pedidos de acesso, correção, exportação, oposição ou exclusão. Toda
                    exclusão exige análise legal e decisão humana.
                  </p>
                </div>
                <div className="space-y-3">
                  <div className="space-y-2">
                    <Label htmlFor="privacy-request-type">Tipo de solicitação</Label>
                    <select
                      id="privacy-request-type"
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                      value={requestType}
                      onChange={(e) => setRequestType(e.target.value)}
                    >
                      <option value="access">Acesso aos dados</option>
                      <option value="correction">Correção</option>
                      <option value="export">Exportação</option>
                      <option value="deletion">Exclusão (sujeita à análise legal)</option>
                      <option value="objection">Oposição</option>
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="privacy-request-description">
                      Descrição e identificação do pedido
                    </Label>
                    <Textarea
                      id="privacy-request-description"
                      rows={3}
                      minLength={10}
                      maxLength={4000}
                      value={requestDescription}
                      onChange={(e) => setRequestDescription(e.target.value)}
                      required
                      placeholder="Descreva os dados envolvidos e o que está sendo solicitado."
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={submittingPrivacy || requestDescription.trim().length < 10}
                    onClick={() => void submitPrivacyRequest()}
                  >
                    {submittingPrivacy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                    Registrar solicitação
                  </Button>
                </div>
                {canEdit && (
                  <div className="space-y-2 border-t pt-3">
                    <p className="text-sm font-medium">Pedidos registrados nesta Secretaria</p>
                    {privacyRequests.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        Nenhuma solicitação registrada.
                      </p>
                    ) : (
                      privacyRequests.map((request) => (
                        <div key={request.id} className="rounded-md bg-muted/40 p-3 text-sm">
                          <div className="flex flex-wrap justify-between gap-2">
                            <span className="font-medium">
                              {request.request_type.toUpperCase()} · {request.status}
                            </span>
                            <span className="text-xs text-muted-foreground">
                              {new Date(request.created_at).toLocaleString("pt-BR")}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {request.requester_email ?? "Solicitante autenticado"}
                          </p>
                          <p className="mt-2 whitespace-pre-wrap">{request.subject_description}</p>
                          {canEdit &&
                            ["received", "under_review", "awaiting_identity"].includes(
                              request.status,
                            ) && (
                              <div className="mt-3 space-y-2 border-t pt-3">
                                <div className="grid gap-2 sm:grid-cols-2">
                                  <div className="space-y-1">
                                    <Label htmlFor={`privacy-decision-${request.id}`}>
                                      Decisão
                                    </Label>
                                    <select
                                      id={`privacy-decision-${request.id}`}
                                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-xs"
                                      value={reviewDecision}
                                      onChange={(e) =>
                                        setReviewDecision(e.target.value as "approved" | "rejected")
                                      }
                                    >
                                      <option value="approved">Aprovar solicitação</option>
                                      <option value="rejected">Rejeitar solicitação</option>
                                    </select>
                                  </div>
                                  <div className="space-y-1">
                                    <Label htmlFor={`privacy-basis-${request.id}`}>
                                      Análise da base legal
                                    </Label>
                                    <Input
                                      id={`privacy-basis-${request.id}`}
                                      value={reviewLegalBasis}
                                      onChange={(e) => setReviewLegalBasis(e.target.value)}
                                      maxLength={2000}
                                      placeholder="Base legal e obrigações de guarda"
                                    />
                                  </div>
                                </div>
                                <div className="space-y-1">
                                  <Label htmlFor={`privacy-notes-${request.id}`}>
                                    Justificativa da decisão
                                  </Label>
                                  <Textarea
                                    id={`privacy-notes-${request.id}`}
                                    rows={2}
                                    value={reviewNotes}
                                    onChange={(e) => setReviewNotes(e.target.value)}
                                    maxLength={4000}
                                  />
                                </div>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  disabled={
                                    reviewingId === request.id ||
                                    !reviewLegalBasis.trim() ||
                                    !reviewNotes.trim()
                                  }
                                  onClick={() => void reviewPrivacyRequest(request.id)}
                                >
                                  {reviewingId === request.id
                                    ? "Registrando..."
                                    : "Registrar decisão"}
                                </Button>
                              </div>
                            )}
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </section>

            {canEdit &&
              (settings.email_provider === "resend" ||
                settings.email_provider === "smtp_gateway") && (
                <section className="space-y-3 rounded-lg border border-dashed bg-muted/30 p-4">
                  <div>
                    <h3 className="text-sm font-semibold">Teste individual de e-mail</h3>
                    <p className="text-xs text-muted-foreground">
                      Envia uma única mensagem ao endereço informado. Não aciona alertas de
                      contratos, profissionais ou filas. Usa a configuração já salva; salve antes de
                      testar. Este campo não é gravado na configuração.
                    </p>
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="flex-1 space-y-2">
                      <Label htmlFor="test-recipient">Destinatário do teste</Label>
                      <Input
                        id="test-recipient"
                        type="email"
                        maxLength={TEST_EMAIL_MAX_LENGTH}
                        autoComplete="off"
                        value={testRecipient}
                        onChange={(e) => setTestRecipient(e.target.value)}
                        placeholder="ex: teste@orgao.gov.br"
                      />
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={
                        testingEmail ||
                        saving ||
                        Boolean(smtpPortError) ||
                        !normalizeTestRecipient(testRecipient)
                      }
                      onClick={() => void testEmail()}
                    >
                      {testingEmail ? (
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                      )}
                      {testingEmail ? "Enviando..." : "Enviar 1 e-mail de teste"}
                    </Button>
                  </div>
                  {testResult && (
                    <Alert variant={testResult.outcome === "accepted" ? "default" : "destructive"}>
                      {testResult.outcome === "accepted" ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : (
                        <AlertCircle className="h-4 w-4" />
                      )}
                      <AlertTitle>
                        {testResult.outcome === "accepted"
                          ? "Aceito pelo servidor (entrega não confirmada)"
                          : testResult.outcome === "uncertain"
                            ? "Resultado incerto"
                            : testResult.outcome === "rejected"
                              ? "Rejeitado pelo servidor"
                              : testResult.outcome === "configuration"
                                ? "Configuração SMTP inválida"
                                : "Teste não enviado"}
                      </AlertTitle>
                      <AlertDescription>{testResult.message}</AlertDescription>
                    </Alert>
                  )}
                </section>
              )}

            <section className="space-y-4 rounded-xl border bg-muted/15 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold">
                      <FileCheck className="h-4 w-4 text-primary" aria-hidden="true" />
                      FiscalAPI &amp; Certidões em Tempo Real
                    </h3>
                    {settings.has_fiscalapi_key ? (
                      <Badge variant="default" className="gap-1 text-[11px]">
                        <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                        Chave protegida no cofre do servidor
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="text-[11px]">
                        Não configurada
                      </Badge>
                    )}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Automatize a consulta de CNDT, CRF/FGTS, CND Federal, CND Estadual e Simples
                    Nacional via proxy seguro no servidor (chave cifrada com AES-GCM, nunca exposta
                    ao navegador).
                  </p>
                </div>
                <a
                  href="https://app.fiscalapi.com.br"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                >
                  Obter chave ou consultar saldo em app.fiscalapi.com.br
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              </div>

              {hasLegacyFiscalApiKey && !settings.has_fiscalapi_key && (
                <Alert>
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>Chave detectada no navegador</AlertTitle>
                  <AlertDescription>
                    Encontramos uma chave salva localmente neste navegador. Clique em{" "}
                    <strong>Salvar no Cofre</strong> para protegê-la com criptografia no servidor e
                    disponibilizá-la para toda a equipe da Secretaria.
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <div className="flex-1 space-y-1.5">
                  <Label htmlFor="fiscalapi-key">
                    {settings.has_fiscalapi_key
                      ? "Substituir chave de API FiscalAPI"
                      : "Chave de API FiscalAPI"}
                  </Label>
                  <div className="relative">
                    <Input
                      id="fiscalapi-key"
                      type={showFiscalApiKey ? "text" : "password"}
                      autoComplete="off"
                      placeholder={
                        settings.has_fiscalapi_key
                          ? "Chave protegida salva — digite apenas para substituir (fapi_...)"
                          : "fapi_..."
                      }
                      value={fiscalApiKey}
                      onChange={(e) => setFiscalApiKey(e.target.value)}
                      className="pr-10"
                      disabled={!canEdit || savingFiscalApi}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="absolute right-1 top-1/2 h-7 w-7 -translate-y-1/2 p-0"
                      onClick={() => setShowFiscalApiKey((prev) => !prev)}
                      aria-label={showFiscalApiKey ? "Ocultar chave" : "Exibir chave"}
                    >
                      {showFiscalApiKey ? (
                        <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </Button>
                  </div>
                </div>
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={savingFiscalApi || !fiscalApiKey.trim()}
                      onClick={() => void salvarChaveFiscal(false)}
                    >
                      {savingFiscalApi ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Salvar no Cofre
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      disabled={
                        testingFiscalApi || (!fiscalApiKey.trim() && !settings.has_fiscalapi_key)
                      }
                      onClick={() => void testarFiscalApi()}
                    >
                      {testingFiscalApi ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      Testar Conexão e Saldo
                    </Button>
                    {settings.has_fiscalapi_key && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-destructive hover:text-destructive"
                        disabled={savingFiscalApi}
                        onClick={() => void salvarChaveFiscal(true)}
                      >
                        Remover Chave
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {fiscalApiTestMsg && (
                <Alert variant={fiscalApiTestMsg.ok ? "default" : "destructive"}>
                  <AlertCircle className="h-4 w-4" />
                  <AlertTitle>
                    {fiscalApiTestMsg.ok ? "FiscalAPI conectada" : "Falha na verificação"}
                  </AlertTitle>
                  <AlertDescription>{fiscalApiTestMsg.text}</AlertDescription>
                </Alert>
              )}
            </section>

            {canEdit && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-5">
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <ShieldCheck className="h-4 w-4" /> Segredos criptografados no servidor
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" disabled={saving || testingEmail}>
                    <Save className="mr-2 h-4 w-4" />
                    {saving ? "Salvando..." : "Salvar configurações"}
                  </Button>
                </div>
              </div>
            )}
          </form>
        )}
      </CardContent>
    </Card>
  );
}
