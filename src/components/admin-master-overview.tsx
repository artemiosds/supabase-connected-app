import {
  Activity,
  AlertCircle,
  BarChart3,
  Building2,
  CalendarClock,
  CircleDollarSign,
  Clock3,
  FileText,
  LockKeyhole,
  Users,
  Wallet,
  XCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

type OverviewMetrics = {
  mrr_estimated: number;
  active_clients: number;
  trial_clients: number;
  trials_expiring_7d: number;
  blocked_clients: number;
  suspended_clients: number;
  contracts_total: number;
  processes_total: number;
  suppliers_total: number;
  audit_events_total: number;
  cancelled_clients: number;
};

type OverviewTenant = {
  id: string;
  name: string;
  commercial_status: string;
  trial_ends_at: string | null;
};

type HealthAlert = {
  id: string;
  severity: string;
  tenantName: string;
  title: string;
  detail: string;
  targetTab: string;
};

type RankingRow = {
  tenantId: string;
  tenantName: string;
  planTier: string;
  activeUsers: number;
  maxUsers: number;
  processes: number;
  contracts: number;
  documents: number;
  suppliers: number;
  aiRequests: number;
  aiCostUsd: number;
};

interface AdminMasterOverviewProps {
  metrics: OverviewMetrics;
  tenants: readonly OverviewTenant[];
  dadosGraficoPlano: readonly { nome: string; clientes: number }[];
  dadosGraficoStatus: readonly { status: string; nome: string; quantidade: number }[];
  dadosGraficoFaturamento: readonly {
    mes: string;
    recebido: number;
    pendente: number;
    atrasado: number;
  }[];
  alertasSaude: readonly HealthAlert[];
  rankingSecretarias: readonly RankingRow[];
  trialsExpiring: readonly OverviewTenant[];
  activeUsersByTenant: Record<string, number>;
  aiEnabledByTenant: Record<string, { enabled: boolean }>;
  planLabels: Record<string, string>;
  money: (value: number) => string;
  dataCurta: (value: string | null | undefined) => string;
  setTab: (tab: string) => void;
}

function MetricCard({
  title,
  value,
  subtitle,
  icon: Icon,
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: typeof Wallet;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" aria-hidden />
      </CardHeader>
      <CardContent>
        <p className="text-2xl font-semibold tracking-tight">{value}</p>
        <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
      </CardContent>
    </Card>
  );
}

export function AdminMasterOverview({
  metrics,
  tenants,
  dadosGraficoPlano,
  dadosGraficoStatus,
  dadosGraficoFaturamento,
  alertasSaude,
  rankingSecretarias,
  trialsExpiring,
  activeUsersByTenant,
  aiEnabledByTenant,
  planLabels,
  money,
  dataCurta,
  setTab,
}: AdminMasterOverviewProps) {
  return (
    <>
      <div>
        <h2 className="text-2xl font-semibold tracking-tight">Dashboard Executivo</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Visão consolidada comercial, operacional e de uso de toda a plataforma SaaS.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard
          title="MRR estimado"
          value={money(metrics.mrr_estimated)}
          subtitle="Clientes ativos e adimplentes"
          icon={CircleDollarSign}
        />
        <MetricCard
          title="Clientes ativos"
          value={String(metrics.active_clients)}
          subtitle="Secretarias em operação"
          icon={Building2}
        />
        <MetricCard
          title="Em demonstração"
          value={String(metrics.trial_clients)}
          subtitle={`${metrics.trials_expiring_7d} vencem nos próximos 7 dias`}
          icon={Clock3}
        />
        <MetricCard
          title="Bloqueados / Suspensos"
          value={String(metrics.blocked_clients + metrics.suspended_clients)}
          subtitle={`${metrics.blocked_clients} cobrança · ${metrics.suspended_clients} suspensão`}
          icon={LockKeyhole}
        />
        <MetricCard
          title="Contratos"
          value={String(metrics.contracts_total)}
          subtitle="Volume global registrado"
          icon={FileText}
        />
        <MetricCard
          title="Processos"
          value={String(metrics.processes_total)}
          subtitle="Volume global registrado"
          icon={Activity}
        />
        <MetricCard
          title="Fornecedores"
          value={String(metrics.suppliers_total)}
          subtitle="Cadastros nas Secretarias"
          icon={Users}
        />
        <MetricCard
          title="Cancelados / Auditoria"
          value={String(metrics.audit_events_total)}
          subtitle={`${metrics.cancelled_clients} contas canceladas`}
          icon={XCircle}
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <BarChart3 className="h-4 w-4 text-primary" />
              Distribuição de Clientes por Plano
            </CardTitle>
          </CardHeader>
          <CardContent>
            {tenants.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Nenhum cliente cadastrado para gerar gráfico.
              </p>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={[...dadosGraficoPlano]}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis dataKey="nome" tick={{ fontSize: 12 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(val: unknown) => [String(val), "Clientes"]}
                      contentStyle={{
                        backgroundColor: "var(--background)",
                        borderColor: "var(--border)",
                        fontSize: "12px",
                        borderRadius: "8px",
                      }}
                    />
                    <Bar dataKey="clientes" radius={[4, 4, 0, 0]} fill="#0f766e" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="h-4 w-4 text-primary" />
              Situação Comercial da Base
            </CardTitle>
          </CardHeader>
          <CardContent>
            {dadosGraficoStatus.length === 0 ? (
              <p className="py-12 text-center text-sm text-muted-foreground">
                Nenhum dado disponível.
              </p>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={[...dadosGraficoStatus]}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis dataKey="nome" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(val: unknown) => [String(val), "Secretarias"]}
                      contentStyle={{
                        backgroundColor: "var(--background)",
                        borderColor: "var(--border)",
                        fontSize: "12px",
                        borderRadius: "8px",
                      }}
                    />
                    <Bar dataKey="quantidade" radius={[4, 4, 0, 0]}>
                      {dadosGraficoStatus.map((entry, idx) => (
                        <Cell
                          key={entry.status}
                          fill={
                            entry.status === "active"
                              ? "#10b981"
                              : entry.status === "trial"
                                ? "#0284c7"
                                : entry.status === "blocked_billing"
                                  ? "#ef4444"
                                  : ["#f59e0b", "#64748b"][idx % 2]
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.2fr_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <CircleDollarSign className="h-4 w-4 text-primary" />
              Faturamento Mensal Real (Recebido × A Receber × Em Atraso)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {dadosGraficoFaturamento.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                <p className="text-sm text-muted-foreground">
                  Nenhuma fatura emitida ainda para exibir a evolução financeira.
                </p>
                <Button variant="outline" size="sm" onClick={() => setTab("cobranca")}>
                  Ir para Cobrança e Faturas
                </Button>
              </div>
            ) : (
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={[...dadosGraficoFaturamento]}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis dataKey="mes" tick={{ fontSize: 12 }} />
                    <YAxis tick={{ fontSize: 12 }} />
                    <Tooltip
                      formatter={(val: unknown) => money(Number(val ?? 0))}
                      contentStyle={{
                        backgroundColor: "var(--background)",
                        borderColor: "var(--border)",
                        fontSize: "12px",
                        borderRadius: "8px",
                      }}
                    />
                    <Bar dataKey="recebido" name="Recebido" fill="#10b981" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="pendente" name="A receber" fill="#0284c7" radius={[3, 3, 0, 0]} />
                    <Bar dataKey="atrasado" name="Em atraso" fill="#ef4444" radius={[3, 3, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <AlertCircle className="h-4 w-4 text-primary" />
                Alertas de Saúde da Conta
              </CardTitle>
              <p className="text-xs text-muted-foreground">
                Inadimplência, trials vencendo, limite de usuários e cotas de IA.
              </p>
            </div>
            <Badge variant={alertasSaude.length ? "destructive" : "secondary"}>
              {alertasSaude.length}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {alertasSaude.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                Todas as Secretarias estão saudáveis dentro dos limites contratados.
              </p>
            ) : (
              alertasSaude.slice(0, 6).map((alerta) => (
                <div
                  key={alerta.id}
                  className="flex items-center justify-between gap-3 rounded-lg border p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant={alerta.severity === "high" ? "destructive" : "secondary"}
                        className="text-[10px]"
                      >
                        {alerta.severity === "high" ? "Crítico" : "Atenção"}
                      </Badge>
                      <p className="truncate text-sm font-medium">{alerta.tenantName}</p>
                    </div>
                    <p className="mt-1 text-xs font-medium">{alerta.title}</p>
                    <p className="text-[11px] text-muted-foreground">{alerta.detail}</p>
                  </div>
                  <Button variant="outline" size="sm" onClick={() => setTab(alerta.targetTab)}>
                    Ver
                  </Button>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Activity className="h-4 w-4 text-primary" />
              Ranking de Uso Operacional das Secretarias
            </CardTitle>
            <p className="text-xs text-muted-foreground">
              Engajamento por Secretaria considerando usuários ativos, processos, contratos,
              documentos gerados e requisições de IA.
            </p>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Secretaria</TableHead>
                <TableHead>Plano</TableHead>
                <TableHead>Usuários</TableHead>
                <TableHead>Processos</TableHead>
                <TableHead>Contratos</TableHead>
                <TableHead>Documentos</TableHead>
                <TableHead>Fornecedores</TableHead>
                <TableHead>IA (30d)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rankingSecretarias.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="py-8 text-center text-muted-foreground">
                    Nenhuma Secretaria cadastrada.
                  </TableCell>
                </TableRow>
              ) : (
                rankingSecretarias.slice(0, 10).map((row, index) => (
                  <TableRow key={row.tenantId}>
                    <TableCell className="font-semibold text-muted-foreground">
                      {index + 1}º
                    </TableCell>
                    <TableCell className="font-medium">{row.tenantName}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{planLabels[row.planTier] ?? row.planTier}</Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {row.activeUsers} / {row.maxUsers}
                    </TableCell>
                    <TableCell className="tabular-nums">{row.processes}</TableCell>
                    <TableCell className="tabular-nums">{row.contracts}</TableCell>
                    <TableCell className="tabular-nums">{row.documents}</TableCell>
                    <TableCell className="tabular-nums">{row.suppliers}</TableCell>
                    <TableCell className="tabular-nums text-xs">
                      {row.aiRequests} reqs · US$ {row.aiCostUsd.toFixed(2)}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Clientes que exigem atenção</CardTitle>
              <p className="text-sm text-muted-foreground">
                Demonstrações próximas do fim e contas bloqueadas.
              </p>
            </div>
            <Badge variant={trialsExpiring.length ? "destructive" : "secondary"}>
              {trialsExpiring.length + metrics.blocked_clients}
            </Badge>
          </CardHeader>
          <CardContent className="space-y-3">
            {trialsExpiring.map((tenant) => (
              <div
                key={tenant.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">{tenant.name}</p>
                  <p className="text-xs text-muted-foreground">
                    Demonstração termina em {dataCurta(tenant.trial_ends_at)}
                  </p>
                </div>
                <Badge variant="secondary">Trial próximo do fim</Badge>
              </div>
            ))}
            {tenants
              .filter((tenant) => tenant.commercial_status === "blocked_billing")
              .map((tenant) => (
                <div
                  key={tenant.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/20 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium">{tenant.name}</p>
                    <p className="text-xs text-muted-foreground">Pendência financeira</p>
                  </div>
                  <Badge variant="destructive">Bloqueado</Badge>
                </div>
              ))}
            {trialsExpiring.length === 0 && metrics.blocked_clients === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                Nenhum cliente exige ação imediata.
              </p>
            )}
            <Button variant="outline" size="sm" onClick={() => setTab("clientes")}>
              Abrir gestão de clientes
            </Button>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Resumo operacional</CardTitle>
            <p className="text-sm text-muted-foreground">
              Indicadores rápidos de adoção e governança.
            </p>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-lg border p-3">
              <span className="text-muted-foreground">Total de Secretarias</span>
              <span className="font-semibold tabular-nums">{tenants.length}</span>
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <span className="text-muted-foreground">Usuários ativos nas Secretarias</span>
              <span className="font-semibold tabular-nums">
                {Object.values(activeUsersByTenant).reduce((a, b) => a + b, 0)}
              </span>
            </div>
            <div className="flex items-center justify-between rounded-lg border p-3">
              <span className="text-muted-foreground">Secretarias com IA ativa</span>
              <span className="font-semibold tabular-nums">
                {Object.values(aiEnabledByTenant).filter((a) => a.enabled).length}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </>
  );
}
