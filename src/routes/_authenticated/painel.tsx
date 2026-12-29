import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FileText,
  Loader2,
  ShieldCheck,
  Truck,
  Users,
} from "lucide-react";
import { MyTasks } from "@/components/dashboard/my-tasks";
import { ExecutivePipelineCard } from "@/components/dashboard/executive-pipeline-card";
import { ManagerRadarCard } from "@/components/dashboard/manager-radar-card";
import {
  consolidarRadarGestor,
  type ContratoRadarInput,
  type ResumoRadarGestor,
} from "@/lib/manager-radar-helper";
import {
  avaliarProntidaoSecretaria,
  resumirEsteiraProcessos,
  type ProcessoResumoPainel,
  type ResultadoProntidaoSecretaria,
  type ResumoEsteiraPainel,
} from "@/lib/executive-dashboard-helper";
import { useAuth } from "@/hooks/use-auth";
import { useTenant } from "@/hooks/use-tenant";
import { isCommercialModuleEnabled } from "@/lib/commercial-access";
import { dataHojeLocalISO } from "@/lib/contratacao";
import { carregarTodasAsPaginas, db } from "@/lib/db";
import {
  DIAS_PROCESSO_PARADO,
  listarProcessosParados,
  type ProcessoParado,
} from "@/lib/process-stagnation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({ meta: [{ title: "Painel — Primus Gestão" }] }),
  component: Painel,
});

type Indicadores = {
  suppliers: number | null;
  documents: number | null;
  expired: number | null;
  expiring: number | null;
  contractsExpired: number | null;
  contractsExpiring: number | null;
  members: number | null;
  generated: number | null;
  stalledProcesses: ProcessoParado[] | null;
  pipeline: ResumoEsteiraPainel | null;
  prontidao: ResultadoProntidaoSecretaria | null;
};

function Painel() {
  const { session } = useAuth();
  const { selecionado, loading: carregandoTenant, bancoPendente, erro: erroTenant } = useTenant();
  const [indicadores, setIndicadores] = useState<Indicadores>({
    suppliers: null,
    documents: null,
    expired: null,
    expiring: null,
    contractsExpired: null,
    contractsExpiring: null,
    members: null,
    generated: null,
    stalledProcesses: null,
    pipeline: null,
    prontidao: null,
  });
  const [loading, setLoading] = useState(false);
  const dashboardHash = useRouterState({ select: (state) => state.location.hash });
  const ultimoDestino = useRef("");
  useEffect(() => {
    if (!dashboardHash) ultimoDestino.current = "";
    if (
      carregandoTenant ||
      loading ||
      !selecionado ||
      !["minhas-tarefas-titulo", "indicadores-titulo", "processos-parados-titulo"].includes(
        dashboardHash,
      )
    )
      return;
    const destino = document.getElementById(dashboardHash);
    if (!destino) return;
    const chave = `${selecionado.id}:${dashboardHash}`;
    if (ultimoDestino.current === chave) return;
    ultimoDestino.current = chave;
    // Do not steal focus if the user has already started working during loading.
    if (document.activeElement?.matches("main input, main textarea, main select")) return;
    destino.focus({ preventScroll: true });
    destino.scrollIntoView({ block: "start" });
  }, [dashboardHash, carregandoTenant, loading, selecionado]);
  const [erro, setErro] = useState<string | null>(null);
  const [radarGestor, setRadarGestor] = useState<ResumoRadarGestor | null>(null);
  const requisicaoRef = useRef(0);

  const moduloFornecedores = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "fornecedores")
    : false;
  const moduloDocumentos = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "documentos")
    : false;
  const moduloProcessos = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "processos")
    : false;

  const carregar = useCallback(async () => {
    const req = ++requisicaoRef.current;
    if (!selecionado?.id) {
      setIndicadores({
        suppliers: null,
        documents: null,
        expired: null,
        expiring: null,
        contractsExpired: null,
        contractsExpiring: null,
        members: null,
        generated: null,
        stalledProcesses: null,
        pipeline: null,
        prontidao: null,
      });
      setRadarGestor(null);
      setErro(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErro(null);
    const agora = new Date();
    const dataLimite = new Date(agora);
    dataLimite.setDate(dataLimite.getDate() + 30);
    const hoje = dataHojeLocalISO(agora);
    const limite = dataHojeLocalISO(dataLimite);
    const cutoffParalisacao = new Date(
      agora.getTime() - DIAS_PROCESSO_PARADO * 86_400_000,
    ).toISOString();

    const okEmpty = Promise.resolve({ error: null, count: null as number | null });

    const [s, d, expired, expiring, cExpired, cExpiring, m, g, tenantRes, complianceRes] =
      await Promise.all([
        moduloFornecedores
          ? db
              .from("suppliers")
              .select("id", { count: "exact", head: true })
              .eq("tenant_id", selecionado.id)
          : okEmpty,
        moduloDocumentos
          ? db
              .from("supplier_documents")
              .select("id", { count: "exact", head: true })
              .eq("tenant_id", selecionado.id)
              .eq("status", "active")
          : okEmpty,
        moduloDocumentos
          ? db
              .from("supplier_documents")
              .select("id", { count: "exact", head: true })
              .eq("tenant_id", selecionado.id)
              .eq("status", "active")
              .not("expires_at", "is", null)
              .lt("expires_at", hoje)
          : okEmpty,
        moduloDocumentos
          ? db
              .from("supplier_documents")
              .select("id", { count: "exact", head: true })
              .eq("tenant_id", selecionado.id)
              .eq("status", "active")
              .not("expires_at", "is", null)
              .gte("expires_at", hoje)
              .lte("expires_at", limite)
          : okEmpty,
        db
          .from("contracts")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", selecionado.id)
          .eq("status", "vigente")
          .lt("end_date", hoje),
        db
          .from("contracts")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", selecionado.id)
          .eq("status", "vigente")
          .gte("end_date", hoje)
          .lte("end_date", limite),
        db
          .from("tenant_memberships")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", selecionado.id)
          .eq("status", "active"),
        moduloDocumentos
          ? db
              .from("generated_documents")
              .select("id", { count: "exact", head: true })
              .eq("tenant_id", selecionado.id)
          : okEmpty,
        db
          .from("tenants")
          .select("trade_name, manager_name, ibge_code")
          .eq("id", selecionado.id)
          .maybeSingle(),
        db
          .from("tenant_procurement_compliance")
          .select("tenant_id")
          .eq("tenant_id", selecionado.id)
          .maybeSingle(),
      ]);

    if (req !== requisicaoRef.current) return;

    // A consulta dos contratos não depende da análise de paralisação dos processos.
    const contratosRadar = carregarTodasAsPaginas<ContratoRadarInput>((from, to) =>
      db
        .from("contracts")
        .select("id, number, end_date, status, total_value")
        .eq("tenant_id", selecionado.id)
        .eq("status", "vigente")
        .order("id")
        .range(from, to),
    ).then(
      (rows) => ({ rows, error: null }),
      (error: unknown) => ({ rows: [], error }),
    );

    let stalledProcesses: ProcessoParado[] | null = null;
    let pipeline: ResumoEsteiraPainel | null = null;
    let processError: string | null = null;

    if (moduloProcessos) {
      try {
        const processosRows = await carregarTodasAsPaginas<ProcessoResumoPainel>((from, to) =>
          db
            .from("procurement_processes")
            .select(
              "id, number, title, stage, status, responsible_user_id, responsible_name, estimated_value, due_date, updated_at",
            )
            .eq("tenant_id", selecionado.id)
            .neq("status", "concluido")
            .neq("status", "arquivado")
            .order("updated_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        );

        if (req !== requisicaoRef.current) return;

        pipeline = resumirEsteiraProcessos(processosRows, session?.user.id);
        const processosParadosCandidatos = processosRows.filter(
          (p) => p.updated_at < cutoffParalisacao,
        );

        if (processosParadosCandidatos.length === 0) {
          stalledProcesses = [];
        } else {
          const ultimas = new Map<string, string>();
          for (let i = 0; i < processosParadosCandidatos.length; i += 100) {
            const grupo = processosParadosCandidatos.slice(i, i + 100);
            const primeiro = grupo[0];
            if (!primeiro) continue;
            const idsChunk = grupo.map((p) => p.id);
            // Os processos estão em ordem cronológica. Datas anteriores não mudam o resultado.
            const chunkRows = await carregarTodasAsPaginas<{
              process_id: string;
              updated_at: string;
            }>((from, to) =>
              db
                .from("process_items")
                .select("process_id, updated_at")
                .eq("tenant_id", selecionado.id)
                .in("process_id", idsChunk)
                .gt("updated_at", primeiro.updated_at)
                .order("id")
                .range(from, to),
            );
            if (req !== requisicaoRef.current) return;
            for (const row of chunkRows) {
              const anterior = ultimas.get(row.process_id);
              if (!anterior || Date.parse(row.updated_at) > Date.parse(anterior)) {
                ultimas.set(row.process_id, row.updated_at);
              }
            }
          }
          const atividades = Array.from(ultimas, ([process_id, updated_at]) => ({
            process_id,
            updated_at,
          }));
          stalledProcesses = listarProcessosParados(processosParadosCandidatos, atividades, agora);
        }
      } catch (err) {
        processError = err instanceof Error ? err.message : String(err);
      }
    }

    if (req !== requisicaoRef.current) return;

    let radarConsolidado: ResumoRadarGestor | null = null;
    try {
      const result = await contratosRadar;
      if (req !== requisicaoRef.current) return;
      if (result.error) throw result.error;
      const contratosRows = result.rows;

      radarConsolidado = consolidarRadarGestor({
        tenant: {
          id: selecionado.id,
          trade_name: tenantRes.data?.trade_name,
          manager_name: tenantRes.data?.manager_name,
          ibge_code: tenantRes.data?.ibge_code,
        },
        contratos: contratosRows,
        processosParadosTotal: stalledProcesses?.length ?? null,
        dataBaseISO: hoje,
      });
    } catch (err) {
      console.error("Falha ao consolidar radar do gestor:", err);
    }
    if (req !== requisicaoRef.current) return;
    setRadarGestor(radarConsolidado);

    const failures = [s, d, expired, expiring, m, g]
      .filter((x) => x.error)
      .map((x) => x.error?.message ?? "");
    if (processError) failures.push(processError);

    const prontidao =
      !tenantRes.error && !complianceRes.error
        ? avaliarProntidaoSecretaria(tenantRes.data, Boolean(complianceRes.data))
        : null;

    setIndicadores({
      suppliers: !moduloFornecedores || s.error ? null : (s.count ?? 0),
      documents: !moduloDocumentos || d.error ? null : (d.count ?? 0),
      expired: !moduloDocumentos || expired.error ? null : (expired.count ?? 0),
      expiring: !moduloDocumentos || expiring.error ? null : (expiring.count ?? 0),
      contractsExpired: cExpired.error ? null : (cExpired.count ?? 0),
      contractsExpiring: cExpiring.error ? null : (cExpiring.count ?? 0),
      members: m.error ? null : (m.count ?? 0),
      generated: !moduloDocumentos || g.error ? null : (g.count ?? 0),
      stalledProcesses,
      pipeline,
      prontidao,
    });
    if (failures.length) {
      setErro("Alguns indicadores não puderam ser consultados com as permissões deste perfil.");
    }
    setLoading(false);
  }, [selecionado?.id, moduloFornecedores, moduloDocumentos, moduloProcessos, session?.user.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  if (carregandoTenant)
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );

  const metricas = [
    {
      label: "Fornecedores cadastrados",
      value: indicadores.suppliers,
      icon: Truck,
      href: "/fornecedores",
      action: "Ver fornecedores",
      helper: "Base cadastral da Secretaria",
    },
    {
      label: "Documentos ativos",
      value: indicadores.documents,
      icon: FileText,
      href: "/documentos",
      action: "Ver documentos",
      helper: "Registros disponíveis",
    },
    {
      label: "Servidores vinculados",
      value: indicadores.members,
      icon: Users,
      href: "/usuarios",
      action: "Ver equipe",
      helper: "Acessos ativos",
    },
    {
      label: "Documentos gerados",
      value: indicadores.generated,
      icon: ClipboardList,
      href: "/documentos",
      action: "Abrir histórico",
      helper: "Produção documental",
    },
  ] as const;

  return (
    <div className="mx-auto w-full max-w-[1480px] space-y-8 pb-10">
      <section className="relative isolate overflow-hidden rounded-[28px] border border-primary/30 bg-primary px-5 py-7 text-primary-foreground shadow-[0_22px_60px_-38px_rgba(0,0,0,0.5)] sm:px-8 sm:py-9 lg:px-10 lg:py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-32 size-[340px] rounded-full border border-primary-foreground/15"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-20 size-[260px] rounded-full border border-primary-foreground/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[-150px] right-1/4 size-[310px] rounded-full bg-primary-foreground/5 blur-3xl"
        />
        <div className="relative grid gap-7 lg:grid-cols-[minmax(0,1.4fr)_minmax(250px,0.6fr)] lg:items-end">
          <div className="max-w-2xl space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary-foreground/20 bg-primary-foreground/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em]">
              <Activity className="size-3.5" aria-hidden="true" />
              Central de operações
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-primary-foreground/75">
                Primus Gestão · Saúde Pública
              </p>
              <h1 className="max-w-xl text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-[2.65rem]">
                Painel
              </h1>
              <p className="mt-2 text-lg font-medium text-primary-foreground/90">
                Seu trabalho, com mais clareza.
              </p>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-primary-foreground/85 sm:text-base">
                Acompanhe as prioridades do dia, os prazos e o andamento da gestão em um só lugar.
              </p>
            </div>
            <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-primary-foreground/15 bg-primary-foreground/10 px-3 py-2 text-sm">
              <Building2 className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate font-medium">
                {selecionado?.nome ?? "Selecione uma Secretaria"}
              </span>
            </div>
          </div>
          {selecionado && (
            <div
              className="rounded-2xl border border-primary-foreground/25 bg-primary-foreground/10 p-5 shadow-inner backdrop-blur-md sm:p-6"
              aria-label="Radar de prazos da Secretaria"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-foreground/80">
                  Radar de prazos
                </p>
                <CalendarClock className="size-4 text-primary-foreground/75" aria-hidden="true" />
              </div>
              <div className="mt-4 grid grid-cols-2 divide-x divide-primary-foreground/20">
                <div className="pr-4">
                  {loading ? (
                    <Skeleton className="h-9 w-14 bg-primary-foreground/20" />
                  ) : (
                    <p className="text-3xl font-bold tabular-nums sm:text-4xl">
                      {indicadores.expired === null && indicadores.contractsExpired === null
                        ? "—"
                        : (indicadores.expired ?? 0) + (indicadores.contractsExpired ?? 0)}
                    </p>
                  )}
                  <p className="mt-1 text-xs leading-relaxed text-primary-foreground/80">
                    Itens vencidos
                  </p>
                  <p className="text-xs text-primary-foreground/90">
                    {indicadores.expired ?? "—"} cert. · {indicadores.contractsExpired ?? "—"}{" "}
                    contr.
                  </p>
                </div>
                <div className="pl-4">
                  {loading ? (
                    <Skeleton className="h-9 w-14 bg-primary-foreground/20" />
                  ) : (
                    <p className="text-3xl font-bold tabular-nums sm:text-4xl">
                      {indicadores.expiring === null && indicadores.contractsExpiring === null
                        ? "—"
                        : (indicadores.expiring ?? 0) + (indicadores.contractsExpiring ?? 0)}
                    </p>
                  )}
                  <p className="mt-1 text-xs leading-relaxed text-primary-foreground/80">
                    Vencem em 30 dias
                  </p>
                  <p className="text-xs text-primary-foreground/90">
                    {indicadores.expiring ?? "—"} cert. · {indicadores.contractsExpiring ?? "—"}{" "}
                    contr.
                  </p>
                </div>
              </div>
              <Button
                asChild
                variant="secondary"
                size="lg"
                className="mt-5 w-full justify-between rounded-xl bg-primary-foreground px-4 text-primary shadow-sm transition-all duration-200 hover:bg-primary-foreground/95 hover:shadow-md active:scale-[0.98]"
              >
                <Link to="/documentos">
                  Consultar vencimentos
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          )}
        </div>
      </section>

      {bancoPendente && (
        <Alert variant="destructive">
          <AlertTitle>Estrutura pendente</AlertTitle>
          <AlertDescription>O banco ainda não está disponível para esta conta.</AlertDescription>
        </Alert>
      )}
      {erroTenant && (
        <Alert variant="destructive">
          <AlertTitle>Falha ao carregar organizações</AlertTitle>
          <AlertDescription>{erroTenant}</AlertDescription>
        </Alert>
      )}
      {!selecionado ? (
        <Alert>
          <AlertTitle>Nenhuma Secretaria selecionada</AlertTitle>
          <AlertDescription>
            O administrador global pode criar uma Secretaria em Organizações. O usuário municipal
            precisa ser vinculado para acessar os módulos.
            {!erroTenant && !bancoPendente && (
              <Button asChild variant="outline" size="sm" className="mt-3">
                <Link to="/cadastro">Solicitar ou acompanhar demonstração</Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {erro && (
            <Alert>
              <AlertTitle>Indicadores parciais</AlertTitle>
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          )}

          {indicadores.prontidao && !indicadores.prontidao.pronta && (
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-semibold">Configuração inicial da Secretaria</h2>
                    <p className="text-sm text-muted-foreground">
                      {indicadores.prontidao.requisitos.length -
                        indicadores.prontidao.pendencias.length}{" "}
                      de {indicadores.prontidao.requisitos.length} requisitos cadastrados.
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link to="/configuracoes">
                      Completar configuração <ArrowUpRight className="size-3.5" aria-hidden />
                    </Link>
                  </Button>
                </div>
                <progress
                  className="h-2 w-full accent-primary"
                  aria-label="Progresso da configuração cadastral"
                  value={
                    indicadores.prontidao.requisitos.length -
                    indicadores.prontidao.pendencias.length
                  }
                  max={indicadores.prontidao.requisitos.length}
                />
                <ul className="grid gap-2 text-sm sm:grid-cols-2">
                  {indicadores.prontidao.requisitos.map((item) => (
                    <li key={item.label} className="flex items-start gap-2">
                      {item.preenchido ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                      ) : (
                        <AlertTriangle
                          className="mt-0.5 size-4 shrink-0 text-amber-600"
                          aria-hidden
                        />
                      )}
                      <span>
                        {item.label}
                        <span className="block text-xs text-muted-foreground">
                          {item.preenchido ? "Cadastrado" : "Pendente"}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  A conferência cadastral não substitui a validação jurídica nem os testes das
                  integrações.
                </p>
              </CardContent>
            </Card>
          )}

          {radarGestor && <ManagerRadarCard radar={radarGestor} loading={loading} />}

          {session?.user.id && (
            <MyTasks
              key={`${selecionado.id}:${session.user.id}`}
              tenantId={selecionado.id}
              userId={session.user.id}
            />
          )}

          {moduloProcessos && indicadores.pipeline && indicadores.pipeline.totalAtivos > 0 && (
            <ExecutivePipelineCard resumo={indicadores.pipeline} />
          )}

          <section aria-labelledby="indicadores-titulo" className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.17em] text-primary">
                  Visão da Secretaria
                </p>
                <h2
                  id="indicadores-titulo"
                  className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl"
                >
                  Indicadores de gestão
                </h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Os principais números da operação, organizados para consulta rápida.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground">
                <Activity className="size-3.5" aria-hidden="true" />
                Dados da Secretaria ativa
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {metricas.map((metrica) => {
                const Icon = metrica.icon;
                return (
                  <Card
                    key={metrica.label}
                    className="group relative overflow-hidden rounded-2xl border-border/70 bg-card/90 shadow-2xs transition-all duration-200 hover:-translate-y-1 hover:border-primary/40 hover:bg-card hover:shadow-md"
                  >
                    <CardContent className="p-5 sm:p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex size-11 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary transition-transform duration-200 group-hover:scale-105 group-hover:bg-primary/15">
                          <Icon className="size-5" aria-hidden="true" />
                        </div>
                        <ArrowUpRight
                          className="size-4 text-muted-foreground/40 transition-all duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
                          aria-hidden="true"
                        />
                      </div>
                      <p className="mt-5 text-xs font-medium text-muted-foreground">
                        {metrica.label}
                      </p>
                      {loading ? (
                        <Skeleton className="my-1 h-8 w-20" />
                      ) : (
                        <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">
                          {metrica.value ?? "—"}
                        </p>
                      )}
                      <div className="mt-4 border-t border-border/60 pt-3">
                        <Link
                          to={metrica.href}
                          className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/5 hover:underline"
                        >
                          {metrica.action}
                          <ArrowRight
                            className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
                            aria-hidden="true"
                          />
                        </Link>
                        <p className="px-1.5 text-xs text-muted-foreground">{metrica.helper}</p>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </section>

          <section
            aria-labelledby="processos-parados-titulo"
            className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-sm"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 bg-muted/20 px-5 py-5 sm:px-7">
              <div className="flex items-center gap-3">
                <div className="flex size-11 items-center justify-center rounded-xl border border-warning/20 bg-warning/10 text-warning">
                  <AlertTriangle className="size-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                    Monitoramento de fluxo
                  </p>
                  <h2
                    id="processos-parados-titulo"
                    className="mt-0.5 text-lg font-semibold tracking-tight"
                  >
                    Processos sem movimentação
                  </h2>
                </div>
              </div>
              <Badge variant="outline" className="bg-card">
                Mais de {DIAS_PROCESSO_PARADO} dias
              </Badge>
            </div>
            <div className="px-5 py-5 sm:px-7">
              {loading ? (
                <div
                  className="space-y-3"
                  role="status"
                  aria-label="Verificando a atividade dos processos"
                >
                  <Skeleton className="h-14 w-full rounded-xl" />
                  <Skeleton className="h-14 w-full rounded-xl" />
                  <Skeleton className="h-14 w-full rounded-xl" />
                </div>
              ) : !moduloProcessos ? (
                <Alert>
                  <AlertTitle>Módulo de processos desativado</AlertTitle>
                  <AlertDescription>
                    Habilite o módulo de Processos no plano desta Secretaria para acompanhar a
                    esteira de contratações e alertas de estagnação.
                  </AlertDescription>
                </Alert>
              ) : indicadores.stalledProcesses === null ? (
                <Alert>
                  <AlertTitle>Alerta indisponível</AlertTitle>
                  <AlertDescription>
                    Não foi possível consultar a atividade dos processos com as permissões atuais.
                  </AlertDescription>
                </Alert>
              ) : indicadores.stalledProcesses.length === 0 ? (
                <EmptyState
                  icon={CheckCircle2}
                  title="Nenhum processo parado"
                  description="Todos os processos administrativos em andamento estão com movimentação recente dentro do prazo legal."
                  className="border-none bg-transparent py-8"
                />
              ) : (
                <div className="space-y-3">
                  {indicadores.stalledProcesses.slice(0, 5).map((processo) => (
                    <div
                      key={processo.id}
                      className="group flex flex-col gap-3 rounded-xl border border-destructive/20 bg-destructive/[0.03] p-4 transition-all duration-200 hover:border-destructive/35 hover:bg-destructive/[0.06] sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-foreground">
                            Processo nº {processo.number}
                          </span>
                          <Badge
                            variant="outline"
                            className="border-destructive/30 bg-destructive/10 font-medium text-destructive shadow-2xs"
                          >
                            {processo.diasSemAtividade} dias sem movimentação
                          </Badge>
                        </div>
                        <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">
                          {processo.title}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground/90">
                          Etapa:{" "}
                          <span className="font-medium text-foreground">{processo.stage}</span>
                          {processo.responsible_name ? (
                            <>
                              {" · Responsável: "}
                              <span className="font-medium text-foreground">
                                {processo.responsible_name}
                              </span>
                            </>
                          ) : (
                            ""
                          )}
                        </p>
                      </div>
                      <Link
                        to="/processos"
                        search={{ processo: processo.id } as never}
                        className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-destructive/20 bg-background/80 px-3 py-1.5 text-xs font-semibold text-destructive shadow-2xs transition-all duration-200 hover:bg-destructive hover:text-destructive-foreground sm:self-center"
                      >
                        Ver processo
                        <ArrowUpRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  ))}
                  <Link
                    to="/processos"
                    className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                  >
                    Todos os processos <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </div>
              )}
            </div>
          </section>
          <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            Informações restritas à Secretaria ativa e às permissões da sua conta. Os indicadores
            refletem os registros acessíveis no momento da consulta.
          </p>
        </>
      )}
    </div>
  );
}
