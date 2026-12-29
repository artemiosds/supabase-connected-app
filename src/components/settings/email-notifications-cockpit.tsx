import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  BellRing,
  CheckCircle2,
  Loader2,
  Mail,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type {
  EmailChannelStatus,
  OperationalChannelDiagnostic,
  ResumoSimulacaoAlertas,
} from "@/lib/operational-email-helper";
import type { ExpiryAlertLevel } from "../../../supabase/functions/_shared/expiry-notification";

export interface EmailNotificationsCockpitProps {
  diagnostic: OperationalChannelDiagnostic;
  simulacao?: ResumoSimulacaoAlertas | null | undefined;
  onTestarEmail?: ((destinatario: string) => Promise<void> | void) | undefined;
  isTestingEmail?: boolean | undefined;
  testResult?:
    | {
        outcome: "accepted" | "rejected" | "uncertain" | "configuration" | "error";
        message: string;
      }
    | null
    | undefined;
  canEdit?: boolean | undefined;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const STATUS_CONFIG: Record<
  EmailChannelStatus,
  {
    label: string;
    className: string;
    Icon: typeof CheckCircle2;
  }
> = {
  ready: {
    label: "Canal Operacional & Aprovado",
    className: "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
    Icon: CheckCircle2,
  },
  needs_test: {
    label: "Configurado · Teste de Disparo Pendente",
    className: "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-400",
    Icon: AlertTriangle,
  },
  misconfigured: {
    label: "Configuração Incompleta ou Divergente",
    className: "border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-400",
    Icon: XCircle,
  },
  unconfigured: {
    label: "Canal Não Configurado",
    className: "border-border bg-secondary text-secondary-foreground",
    Icon: Mail,
  },
};

const LEVEL_BADGE_CONFIG: Array<{
  level: ExpiryAlertLevel;
  label: string;
  className: string;
}> = [
  {
    level: "overdue",
    label: "Vencidos",
    className: "border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-400",
  },
  {
    level: "due",
    label: "Vence Hoje",
    className: "border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-400",
  },
  {
    level: "30",
    label: "30 dias",
    className: "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-400",
  },
  {
    level: "60",
    label: "60 dias",
    className: "border-sky-500/30 bg-sky-500/15 text-sky-700 dark:text-sky-400",
  },
  {
    level: "90",
    label: "90 dias",
    className: "border-slate-500/30 bg-slate-500/15 text-slate-700 dark:text-slate-300",
  },
  {
    level: "120",
    label: "120 dias",
    className: "border-zinc-400/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  },
  {
    level: "180",
    label: "180 dias",
    className: "border-zinc-400/30 bg-zinc-500/10 text-zinc-700 dark:text-zinc-300",
  },
];

function formatDaysRemaining(dias: number): string {
  if (dias < 0) {
    return `${Math.abs(dias)}d em atraso`;
  }
  if (dias === 0) {
    return "Vence hoje";
  }
  return `${dias}d restantes`;
}

function getTestResultAlertClass(
  outcome: NonNullable<EmailNotificationsCockpitProps["testResult"]>["outcome"],
): string {
  if (outcome === "accepted") {
    return "border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300";
  }
  if (outcome === "error" || outcome === "configuration") {
    return "border-rose-500/30 bg-rose-500/10 text-rose-800 dark:text-rose-300";
  }
  return "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300";
}

export function EmailNotificationsCockpit({
  diagnostic,
  simulacao,
  onTestarEmail,
  isTestingEmail = false,
  testResult,
  canEdit = true,
}: EmailNotificationsCockpitProps) {
  const [destinatario, setDestinatario] = useState("");
  const [validationError, setValidationError] = useState<string | null>(null);

  const statusMeta = STATUS_CONFIG[diagnostic.status];
  const StatusIcon = statusMeta.Icon;

  const isTestDisabled = !canEdit || isTestingEmail || diagnostic.status === "unconfigured";

  const handleSubmitTest = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isTestDisabled || !onTestarEmail) {
      return;
    }
    const email = destinatario.trim();
    if (!EMAIL_PATTERN.test(email)) {
      setValidationError("Informe um endereço de e-mail válido para o teste.");
      return;
    }
    setValidationError(null);
    await onTestarEmail(email);
  };

  const eligibleItems = simulacao ? simulacao.itens.filter((item) => item.elegivelParaEnvio) : [];

  return (
    <Card className="border-border/70 shadow-xs">
      <CardHeader className="gap-3 border-b border-border/60 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            <CardTitle className="text-base font-semibold">
              Cockpit Operacional de E-mails &amp; Régua de Notificações
            </CardTitle>
          </div>
          <p className="text-sm text-muted-foreground">
            Diagnóstico do canal de saída, validação de entrega e simulação da régua oficial de
            vencimentos.
          </p>
        </div>
        <Badge
          variant="outline"
          className={`shrink-0 gap-1.5 px-2.5 py-1 text-xs font-medium ${statusMeta.className}`}
        >
          <StatusIcon className="h-3.5 w-3.5" />
          {statusMeta.label}
        </Badge>
      </CardHeader>

      <CardContent className="space-y-5 pt-5">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">Provedor</p>
            <p className="mt-1 text-sm font-semibold text-foreground">{diagnostic.providerLabel}</p>
          </div>
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">Protocolo &amp; Cifra</p>
            <p className="mt-1 text-sm font-semibold text-foreground">{diagnostic.securityLabel}</p>
          </div>
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">Remetente Oficial</p>
            <p
              className="mt-1 truncate text-sm font-semibold text-foreground"
              title={diagnostic.senderDisplay}
            >
              {diagnostic.senderDisplay}
            </p>
          </div>
          <div className="rounded-lg border border-border/60 bg-muted/30 p-3">
            <p className="text-xs font-medium text-muted-foreground">Auditoria / Último Teste</p>
            <p className="mt-1 text-sm font-semibold text-foreground">
              {diagnostic.lastTestDescription}
            </p>
          </div>
        </div>

        {diagnostic.issues.length > 0 && (
          <Alert variant="destructive">
            <XCircle className="h-4 w-4" />
            <AlertTitle>Pendências de configuração</AlertTitle>
            <AlertDescription>
              <ul className="mt-1 list-disc space-y-1 pl-4 text-xs">
                {diagnostic.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}

        <div className="space-y-3 rounded-lg border border-border/60 bg-card p-4">
          <div className="space-y-0.5">
            <h4 className="text-sm font-medium text-foreground">Teste de Disparo Rápido</h4>
            <p className="text-xs text-muted-foreground">
              Valide a entrega real e atualize o registro de auditoria do canal.
            </p>
          </div>

          <form
            onSubmit={handleSubmitTest}
            className="flex flex-col gap-2 sm:flex-row sm:items-center"
          >
            <Input
              type="email"
              aria-label="E-mail destinatário para teste"
              placeholder="gestor@municipio.pa.gov.br"
              value={destinatario}
              onChange={(event) => {
                setDestinatario(event.target.value);
                if (validationError) {
                  setValidationError(null);
                }
              }}
              disabled={isTestDisabled}
              className="sm:flex-1"
            />
            <Button
              type="submit"
              size="sm"
              disabled={isTestDisabled || !onTestarEmail}
              className="gap-1.5"
            >
              {isTestingEmail ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Enviar Disparo de Teste
            </Button>
          </form>

          {validationError && (
            <p className="text-xs font-medium text-destructive">{validationError}</p>
          )}

          {testResult && (
            <Alert className={getTestResultAlertClass(testResult.outcome)}>
              <AlertDescription className="text-xs font-medium">
                {testResult.message}
              </AlertDescription>
            </Alert>
          )}
        </div>

        {simulacao && (
          <div className="space-y-3 rounded-lg border border-border/60 bg-muted/20 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <BellRing className="h-4 w-4 text-primary" />
                <h4 className="text-sm font-semibold text-foreground">
                  Simulação Dry-Run da Régua de Alertas
                </h4>
              </div>
              <p className="text-xs text-muted-foreground">
                <span className="font-semibold text-foreground">{simulacao.totalElegiveis}</span>{" "}
                elegíveis para notificação de{" "}
                <span className="font-semibold text-foreground">{simulacao.totalAnalisados}</span>{" "}
                contratos/certidões
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {LEVEL_BADGE_CONFIG.map(({ level, label, className }) => (
                <Badge key={level} variant="outline" className={`gap-1.5 text-xs ${className}`}>
                  <span>{label}</span>
                  <span className="font-bold">{simulacao.porNivel[level]}</span>
                </Badge>
              ))}
            </div>

            {eligibleItems.length > 0 ? (
              <div className="divide-y divide-border/60 overflow-hidden rounded-md border border-border/60 bg-background">
                {eligibleItems.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-col gap-1 px-3 py-2 text-xs sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{item.titulo}</p>
                      <p className="text-muted-foreground">
                        {item.entityType === "contract" ? "Contrato" : "Certidão"} · Destinatário:{" "}
                        {item.destinatario ?? "Gestor padrão do tenant"}
                      </p>
                    </div>
                    <Badge variant="outline" className="w-fit shrink-0 text-xs">
                      {formatDaysRemaining(item.diasRestantes)}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Nenhum item elegível para disparo imediato na janela de 180 dias.
              </p>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
