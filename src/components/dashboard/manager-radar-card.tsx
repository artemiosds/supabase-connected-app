import { Link } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Clock,
  FileCheck2,
  FileText,
  HeartPulse,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatarMoeda } from "@/lib/contratacao";
import { DIAS_PROCESSO_PARADO } from "@/lib/process-stagnation";
import type { NivelRiscoGestao, ResumoRadarGestor } from "@/lib/manager-radar-helper";

export interface ManagerRadarCardProps {
  radar: ResumoRadarGestor;
  loading?: boolean | undefined;
  onAbrirParecerSaude?: (() => void) | undefined;
}

const RISCO_CONFIG: Record<
  NivelRiscoGestao,
  {
    label: string;
    className: string;
    Icon: typeof ShieldCheck;
  }
> = {
  critico: {
    label: "Risco Crítico Imediato",
    className: "border-rose-500/30 bg-rose-500/15 text-rose-700 dark:text-rose-400",
    Icon: ShieldAlert,
  },
  alerta: {
    label: "Atenção de Gestão",
    className: "border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-amber-400",
    Icon: AlertTriangle,
  },
  estavel: {
    label: "Governança Regular",
    className: "border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400",
    Icon: ShieldCheck,
  },
};

export function ManagerRadarCard({
  radar,
  loading = false,
  onAbrirParecerSaude,
}: ManagerRadarCardProps) {
  if (loading) {
    return (
      <Card data-testid="manager-radar-loading" className="border-border/70 shadow-xs">
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Skeleton className="size-10 rounded-xl" />
              <div className="space-y-1.5">
                <Skeleton className="h-4 w-48" />
                <Skeleton className="h-3 w-72" />
              </div>
            </div>
            <Skeleton className="h-6 w-36 rounded-full" />
          </div>
          <Skeleton className="h-14 w-full rounded-xl" />
          <div className="grid gap-4 lg:grid-cols-3">
            <Skeleton className="h-48 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
            <Skeleton className="h-48 rounded-xl" />
          </div>
        </CardContent>
      </Card>
    );
  }

  const riscoMeta = RISCO_CONFIG[radar.riscoGeral];
  const RiscoIcon = riscoMeta.Icon;

  const saudeInformada = radar.saude.origemDados === "informado";
  const percentualSiopsFmt = radar.saude.siops.percentualAplicado.toFixed(1).replace(".", ",");
  const metaSiopsFmt = radar.saude.siops.metaConstitucional.toFixed(1).replace(".", ",");
  const valorRiscoImediato =
    radar.contratos.vencidos.valorTotal + radar.contratos.dias30.valorTotal;
  const total60a90 = radar.contratos.dias60.total + radar.contratos.dias90.total;
  const valor60a90 = radar.contratos.dias60.valorTotal + radar.contratos.dias90.valorTotal;
  const totalEmDia =
    radar.contratos.dias120.total + radar.contratos.dias180.total + radar.contratos.emDia.total;
  const valorEmDia =
    radar.contratos.dias120.valorTotal +
    radar.contratos.dias180.valorTotal +
    radar.contratos.emDia.valorTotal;

  return (
    <Card className="border-border/80 shadow-xs">
      <CardContent className="space-y-4 p-5">
        {/* Cabeçalho com Termômetro de Risco Executivo */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Activity className="size-5" aria-hidden />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Radar do Gestor Executivo
              </h2>
              <p className="text-xs text-muted-foreground">
                Governança · Saúde (SIOPS/FNS) · Prazos da Lei nº 14.133/2021
              </p>
            </div>
          </div>

          <Badge variant="outline" className={`gap-1.5 px-2.5 py-1 text-xs ${riscoMeta.className}`}>
            <RiscoIcon className="size-3.5" aria-hidden />
            {riscoMeta.label}
          </Badge>
        </div>

        {/* Diagnóstico Executivo em Destaque */}
        <div className="rounded-xl border border-border/70 bg-muted/30 p-3.5 text-xs font-medium leading-relaxed text-foreground/90 sm:text-sm">
          {radar.diagnosticoExecutivo}
        </div>

        {/* Grid de 3 Colunas Executivas */}
        <div className="grid gap-4 lg:grid-cols-3">
          {/* Coluna 1: Saúde & Constitucional (EC nº 29 / SIOPS) */}
          <div className="flex flex-col justify-between space-y-3 rounded-xl border bg-card p-4">
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <HeartPulse className="size-4 text-rose-600 dark:text-rose-400" aria-hidden />
                  Saúde &amp; Constitucional
                </span>
                <Badge variant="secondary" className="text-[10px]">
                  {radar.saude.municipio}
                  {radar.saude.uf ? `/${radar.saude.uf}` : ""} · SIOPS
                </Badge>
              </div>

              <div className="flex items-end justify-between gap-2">
                <div>
                  <p className="text-[11px] text-muted-foreground">Aplicação em ASPS (EC 29)</p>
                  <p className="text-2xl font-bold tracking-tight text-foreground">
                    {saudeInformada ? `${percentualSiopsFmt}%` : "—"}
                  </p>
                </div>
                {!saudeInformada ? (
                  <Badge variant="secondary">Dados não homologados</Badge>
                ) : radar.saude.siops.cumpreLimite ? (
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 bg-emerald-500/15 text-[11px] text-emerald-700 dark:text-emerald-400"
                  >
                    Acima do mínimo informado
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="border-rose-500/30 bg-rose-500/15 text-[11px] text-rose-700 dark:text-rose-400"
                  >
                    Abaixo do Mínimo
                  </Badge>
                )}
              </div>

              <div className="space-y-1 rounded-lg bg-muted/30 p-2.5 text-xs">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <TrendingUp className="size-3" aria-hidden />
                    Mínimo constitucional
                  </span>
                  <span className="font-medium text-foreground">{metaSiopsFmt}%</span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Repasses FNS (anual)</span>
                  <span className="font-semibold text-foreground">
                    {saudeInformada ? formatarMoeda(radar.saude.totalFns) : "—"}
                  </span>
                </div>
              </div>
            </div>

            {onAbrirParecerSaude ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="w-full justify-between text-xs"
                onClick={onAbrirParecerSaude}
              >
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="size-3.5" aria-hidden />
                  Ver Parecer Técnico
                </span>
                <ArrowUpRight className="size-3.5" aria-hidden />
              </Button>
            ) : (
              <Button type="button" size="sm" variant="outline" className="w-full text-xs" asChild>
                <Link to="/documentos" className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5">
                    <FileText className="size-3.5" aria-hidden />
                    Ver Parecer Técnico
                  </span>
                  <ArrowUpRight className="size-3.5" aria-hidden />
                </Link>
              </Button>
            )}
          </div>

          {/* Coluna 2: Contratos em Risco Imediato (Art. 106 da Lei nº 14.133/2021) */}
          <div className="flex flex-col justify-between space-y-3 rounded-xl border bg-card p-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <AlertTriangle
                    className="size-4 text-amber-600 dark:text-amber-400"
                    aria-hidden
                  />
                  Contratos em Risco (Art. 106)
                </span>
                <Badge variant="outline" className="font-mono text-[10px]">
                  {radar.contratos.totalEmRiscoImediato} imediato(s)
                </Badge>
              </div>

              <div>
                <p className="text-[11px] text-muted-foreground">
                  Volume financeiro vencido ou até 30 dias
                </p>
                <p className="text-lg font-bold tracking-tight text-foreground">
                  {formatarMoeda(valorRiscoImediato)}
                </p>
              </div>

              <div className="space-y-1.5 text-xs">
                <div
                  className={`flex items-center justify-between rounded-md px-2 py-1 ${
                    radar.contratos.vencidos.total > 0
                      ? "bg-rose-500/10 font-medium text-rose-700 dark:text-rose-400"
                      : "bg-muted/30 text-muted-foreground"
                  }`}
                >
                  <span>Vencidos ({radar.contratos.vencidos.total})</span>
                  <span>{formatarMoeda(radar.contratos.vencidos.valorTotal)}</span>
                </div>
                <div
                  className={`flex items-center justify-between rounded-md px-2 py-1 ${
                    radar.contratos.dias30.total > 0
                      ? "bg-amber-500/10 font-medium text-amber-700 dark:text-amber-400"
                      : "bg-muted/30 text-muted-foreground"
                  }`}
                >
                  <span>Até 30 dias ({radar.contratos.dias30.total})</span>
                  <span>{formatarMoeda(radar.contratos.dias30.valorTotal)}</span>
                </div>
                <div className="flex items-center justify-between rounded-md bg-muted/30 px-2 py-1 text-muted-foreground">
                  <span>60 a 90 dias ({total60a90})</span>
                  <span>{formatarMoeda(valor60a90)}</span>
                </div>
                <div className="flex items-center justify-between rounded-md bg-muted/30 px-2 py-1 text-muted-foreground">
                  <span>Em dia / &gt; 120d ({totalEmDia})</span>
                  <span>{formatarMoeda(valorEmDia)}</span>
                </div>
              </div>
            </div>

            <Button type="button" size="sm" variant="outline" className="w-full text-xs" asChild>
              <Link to="/contratos" className="flex items-center justify-between">
                <span>Gerenciar Aditivos e Prazos</span>
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </Button>
          </div>

          {/* Coluna 3: Eficiência Operacional & Processos */}
          <div className="flex flex-col justify-between space-y-3 rounded-xl border bg-card p-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                  <FileCheck2 className="size-4 text-primary" aria-hidden />
                  Eficiência &amp; Processos
                </span>
                <Badge variant="secondary" className="text-[10px]">
                  Lei 14.133/2021
                </Badge>
              </div>

              <div className="rounded-lg bg-muted/30 p-3">
                <p className="text-[11px] text-muted-foreground">
                  Contratos Vigentes Sob Gestão ({radar.contratos.totalVigentes})
                </p>
                <p className="text-lg font-bold tracking-tight text-foreground">
                  {formatarMoeda(radar.contratos.valorTotalVigente)}
                </p>
              </div>

              <div className="flex items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <p className="inline-flex items-center gap-1 text-xs font-medium text-foreground">
                    <Clock className="size-3.5 text-muted-foreground" aria-hidden />
                    Processos parados (&gt; {DIAS_PROCESSO_PARADO} dias)
                  </p>
                  <p className="text-lg font-bold text-foreground">
                    {radar.processosParadosTotal ?? "—"}
                  </p>
                </div>
                {radar.processosParadosTotal === null ? (
                  <Badge variant="secondary">Dados indisponíveis</Badge>
                ) : radar.processosParadosTotal > 0 ? (
                  <Badge
                    variant="outline"
                    className="border-amber-500/30 bg-amber-500/15 text-[11px] text-amber-700 dark:text-amber-400"
                  >
                    Requer despacho
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="border-emerald-500/30 bg-emerald-500/15 text-[11px] text-emerald-700 dark:text-emerald-400"
                  >
                    Fluxo em dia
                  </Badge>
                )}
              </div>
            </div>

            <Button type="button" size="sm" variant="outline" className="w-full text-xs" asChild>
              <Link to="/processos" className="flex items-center justify-between">
                <span>Atuar nos Gargalos</span>
                <ArrowRight className="size-3.5" aria-hidden />
              </Link>
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
