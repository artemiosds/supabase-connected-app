import {
  alertLevelForDays,
  daysUntilDate,
  type ExpiryAlertLevel,
} from "../../supabase/functions/_shared/expiry-notification";

export type EmailChannelStatus = "unconfigured" | "ready" | "needs_test" | "misconfigured";

export interface TenantEmailConfigInput {
  email_provider?: "none" | "smtp_gateway" | "resend" | string | null | undefined;
  email_from_name?: string | null | undefined;
  email_from_address?: string | null | undefined;
  email_smtp_host?: string | null | undefined;
  email_smtp_port?: number | string | null | undefined;
  email_smtp_security?: string | null | undefined;
  email_smtp_username?: string | null | undefined;
  has_smtp_secret?: boolean | null | undefined;
  has_email_api_secret?: boolean | null | undefined;
  email_last_test_at?: string | null | undefined;
  email_last_test_status?: string | null | undefined;
}

export interface OperationalChannelDiagnostic {
  status: EmailChannelStatus;
  isOperational: boolean;
  providerLabel: string;
  securityLabel: string;
  senderDisplay: string;
  lastTestDescription: string;
  issues: string[];
}

export interface AlertaItemParaSimulacao {
  id: string;
  entityType: "contract" | "supplier_document";
  titulo: string;
  dueOn: string;
  destinatario?: string | null | undefined;
}

export interface AlertaSimuladoItem extends AlertaItemParaSimulacao {
  diasRestantes: number;
  nivel: ExpiryAlertLevel | null;
  elegivelParaEnvio: boolean;
}

export interface ResumoSimulacaoAlertas {
  totalAnalisados: number;
  totalElegiveis: number;
  totalIgnorados: number;
  porNivel: Record<ExpiryAlertLevel, number>;
  itens: AlertaSimuladoItem[];
}

function formatSenderDisplay(
  fromName: string | null | undefined,
  fromAddress: string | null | undefined,
): string {
  const address = (fromAddress ?? "").trim();
  const name = (fromName ?? "").trim();

  if (name && address) {
    return `${name} <${address}>`;
  }
  if (address) {
    return address;
  }
  return "Não definido";
}

function formatLastTestDescription(
  lastTestAt: string | null | undefined,
  lastTestStatus: string | null | undefined,
): string {
  const timestamp = (lastTestAt ?? "").trim();
  if (!timestamp) {
    return "Nenhum teste realizado";
  }
  if (lastTestStatus === "success") {
    return `Último teste aprovado em ${timestamp}`;
  }
  return `Último teste falhou em ${timestamp}`;
}

function hasPassedRecentTest(config: TenantEmailConfigInput): boolean {
  return (
    Boolean((config.email_last_test_at ?? "").trim()) && config.email_last_test_status === "success"
  );
}

function evaluateSmtpGateway(
  config: TenantEmailConfigInput,
  senderDisplay: string,
  lastTestDescription: string,
): OperationalChannelDiagnostic {
  const issues: string[] = [];
  const port = Number(config.email_smtp_port);
  const security = (config.email_smtp_security ?? "").trim().toUpperCase();

  const isTls465 = port === 465 && security === "TLS";
  const isStartTls2525 = port === 2525 && security === "STARTTLS";
  const isValidTransport = isTls465 || isStartTls2525;

  let securityLabel = "Não configurado";
  if (isTls465) {
    securityLabel = "TLS 465";
  } else if (isStartTls2525) {
    securityLabel = "STARTTLS 2525";
  } else if (security || (Number.isFinite(port) && port > 0)) {
    const portText = Number.isFinite(port) && port > 0 ? String(port) : "";
    securityLabel = `${security || "N/A"} ${portText}`.trim();
  }

  if (!(config.email_smtp_host ?? "").trim()) {
    issues.push("Host SMTP não informado.");
  }
  if (!isValidTransport) {
    issues.push("Porta/segurança SMTP inválida (use TLS 465 ou STARTTLS 2525).");
  }
  if (!(config.email_smtp_username ?? "").trim()) {
    issues.push("Usuário SMTP não informado.");
  }
  if (config.has_smtp_secret !== true) {
    issues.push("Senha/segredo SMTP não configurado.");
  }
  if (!(config.email_from_address ?? "").trim()) {
    issues.push("E-mail remetente não informado.");
  }

  let status: EmailChannelStatus;
  if (issues.length > 0) {
    status = "misconfigured";
  } else if (!hasPassedRecentTest(config)) {
    status = "needs_test";
  } else {
    status = "ready";
  }

  return {
    status,
    isOperational: status === "ready",
    providerLabel: "SMTP Gateway",
    securityLabel,
    senderDisplay,
    lastTestDescription,
    issues,
  };
}

function evaluateResend(
  config: TenantEmailConfigInput,
  senderDisplay: string,
  lastTestDescription: string,
): OperationalChannelDiagnostic {
  const issues: string[] = [];

  if (!(config.email_from_address ?? "").trim()) {
    issues.push("E-mail remetente não informado.");
  }
  if (config.has_email_api_secret !== true) {
    issues.push("Chave de API Resend não configurada.");
  }

  let status: EmailChannelStatus;
  if (issues.length > 0) {
    status = "misconfigured";
  } else if (!hasPassedRecentTest(config)) {
    status = "needs_test";
  } else {
    status = "ready";
  }

  return {
    status,
    isOperational: status === "ready",
    providerLabel: "Resend API",
    securityLabel: "API HTTPS",
    senderDisplay,
    lastTestDescription,
    issues,
  };
}

/**
 * Avalia a prontidão operacional do canal de e-mail configurado para o tenant.
 */
export function avaliarCanalEmail(
  config: TenantEmailConfigInput | null | undefined,
): OperationalChannelDiagnostic {
  if (!config || !config.email_provider || config.email_provider === "none") {
    return {
      status: "unconfigured",
      isOperational: false,
      providerLabel: "Não configurado",
      securityLabel: "Não configurado",
      senderDisplay: "Não definido",
      lastTestDescription: "Nenhum teste realizado",
      issues: ["Nenhum provedor de e-mail configurado."],
    };
  }

  const senderDisplay = formatSenderDisplay(config.email_from_name, config.email_from_address);
  const lastTestDescription = formatLastTestDescription(
    config.email_last_test_at,
    config.email_last_test_status,
  );

  if (config.email_provider === "smtp_gateway") {
    return evaluateSmtpGateway(config, senderDisplay, lastTestDescription);
  }

  if (config.email_provider === "resend") {
    return evaluateResend(config, senderDisplay, lastTestDescription);
  }

  return {
    status: "misconfigured",
    isOperational: false,
    providerLabel: config.email_provider,
    securityLabel: "Não configurado",
    senderDisplay,
    lastTestDescription,
    issues: ["Provedor de e-mail não reconhecido."],
  };
}

/**
 * Simula (dry-run) um lote de alertas de vencimento, calculando elegibilidade,
 * nível de urgência e ordenação prioritária sem disparar envios reais.
 */
export function simularLoteAlertasVencimento(
  itens: AlertaItemParaSimulacao[],
  hojeISO: string,
): ResumoSimulacaoAlertas {
  const porNivel: Record<ExpiryAlertLevel, number> = {
    overdue: 0,
    due: 0,
    "30": 0,
    "60": 0,
    "90": 0,
    "120": 0,
    "180": 0,
  };

  let totalElegiveis = 0;

  const simulados: AlertaSimuladoItem[] = itens.map((item) => {
    const diasRestantes = daysUntilDate(item.dueOn, hojeISO);
    const nivel = alertLevelForDays(diasRestantes);
    const elegivelParaEnvio = nivel !== null;

    if (nivel !== null) {
      porNivel[nivel] += 1;
      totalElegiveis += 1;
    }

    return {
      ...item,
      diasRestantes,
      nivel,
      elegivelParaEnvio,
    };
  });

  simulados.sort((a, b) => {
    if (a.elegivelParaEnvio !== b.elegivelParaEnvio) {
      return a.elegivelParaEnvio ? -1 : 1;
    }
    return a.diasRestantes - b.diasRestantes;
  });

  const totalAnalisados = simulados.length;

  return {
    totalAnalisados,
    totalElegiveis,
    totalIgnorados: totalAnalisados - totalElegiveis,
    porNivel,
    itens: simulados,
  };
}
