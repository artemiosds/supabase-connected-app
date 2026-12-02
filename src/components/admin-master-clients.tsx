import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, Plus, Search, Sparkles, Users } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  avaliarCotaIa,
  filtrarClientesMaster,
  type AiTenantUsageSummary,
} from "@/lib/admin-master-helper";
import { formatarCnpj } from "@/lib/cnpj";
import type { AiTenantQuota, MasterTenant } from "@/hooks/use-platform-admin";

type TenantRow = MasterTenant;

interface AdminMasterClientsProps {
  tenants: TenantRow[];

  activeUsersByTenant: Record<string, number>;
  aiEnabledByTenant: Record<string, { enabled: boolean }>;
  aiUsageByTenant: Record<string, AiTenantUsageSummary>;
  aiLimitsByTenant: Record<string, AiTenantQuota>;
  onboardingTenantId: string | null;
  statusLabels: Record<string, string>;
  planLabels: Record<string, string>;
  money: (value: number) => string;
  dataCurta: (value: string | null | undefined) => string;
  setTab: (tab: string) => void;
  abrirNovoCliente: () => void;
  abrirEdicao: (tenant: TenantRow) => void;
  atualizarStatus: (tenant: TenantRow, status: "active" | "blocked_billing") => void;
  prorrogarTrial: (tenant: TenantRow, dias: number) => void;
  abrirProvisionamento: (tenant: TenantRow) => void;
  aplicarOnboardingPadrao: (tenant: TenantRow) => void;
}

function statusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "active") return "default";
  if (status === "trial") return "secondary";
  if (status === "blocked_billing" || status === "cancelled") return "destructive";
  return "outline";
}

export function AdminMasterClients({
  tenants,

  activeUsersByTenant,
  aiEnabledByTenant,
  aiUsageByTenant,
  aiLimitsByTenant,
  onboardingTenantId,
  statusLabels,
  planLabels,
  money,
  dataCurta,
  setTab,
  abrirNovoCliente,
  abrirEdicao,
  atualizarStatus,
  prorrogarTrial,
  abrirProvisionamento,
  aplicarOnboardingPadrao,
}: AdminMasterClientsProps) {
  const [clienteBusca, setClienteBusca] = useState("");
  const [clienteStatusFiltro, setClienteStatusFiltro] = useState("todos");
  const [clientePlanoFiltro, setClientePlanoFiltro] = useState("todos");
  const [paginaClientes, setPaginaClientes] = useState(1);

  const ITENS_POR_PAGINA = 10;

  const clientesFiltrados = useMemo(
    () =>
      filtrarClientesMaster(tenants, {
        busca: clienteBusca,
        status: clienteStatusFiltro,
        plano: clientePlanoFiltro,
      }),
    [tenants, clienteBusca, clienteStatusFiltro, clientePlanoFiltro],
  );

  const totalPaginas = Math.max(1, Math.ceil(clientesFiltrados.length / ITENS_POR_PAGINA));
  const paginaAtual = Math.min(Math.max(1, paginaClientes), totalPaginas);
  const inicio = (paginaAtual - 1) * ITENS_POR_PAGINA;
  const clientesPaginados = clientesFiltrados.slice(inicio, inicio + ITENS_POR_PAGINA);
  const fim = Math.min(inicio + ITENS_POR_PAGINA, clientesFiltrados.length);

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Clientes e secretarias</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Controle institucional, comercial, usuários ativos, IA e módulos contratados.
          </p>
        </div>
        <Button onClick={abrirNovoCliente}>
          <Plus className="mr-2 h-4 w-4" aria-hidden />
          Novo cliente
        </Button>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border bg-card p-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={clienteBusca}
            onChange={(e) => {
              setClienteBusca(e.target.value);
              setPaginaClientes(1);
            }}
            placeholder="Buscar por Secretaria, município, UF ou CNPJ..."
            className="pl-9"
          />
        </div>
        <Select
          value={clienteStatusFiltro}
          onValueChange={(valor) => {
            setClienteStatusFiltro(valor);
            setPaginaClientes(1);
          }}
        >
          <SelectTrigger className="w-full sm:w-[190px]">
            <SelectValue placeholder="Situação comercial" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todas as situações</SelectItem>
            {Object.entries(statusLabels).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={clientePlanoFiltro}
          onValueChange={(valor) => {
            setClientePlanoFiltro(valor);
            setPaginaClientes(1);
          }}
        >
          <SelectTrigger className="w-full sm:w-[160px]">
            <SelectValue placeholder="Plano" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos os planos</SelectItem>
            {Object.entries(planLabels).map(([k, v]) => (
              <SelectItem key={k} value={k}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Secretaria</TableHead>
                <TableHead>Plano</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>Usuários</TableHead>
                <TableHead>IA</TableHead>
                <TableHead>Mensalidade</TableHead>
                <TableHead>Trial</TableHead>
                <TableHead className="text-right">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {clientesFiltrados.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                    {tenants.length === 0
                      ? "Nenhum cliente cadastrado. Cadastre a primeira Secretaria para iniciar a operação comercial."
                      : "Nenhuma Secretaria encontrada para os filtros aplicados."}
                  </TableCell>
                </TableRow>
              ) : (
                clientesPaginados.map((tenant) => {
                  const activeCount = activeUsersByTenant[tenant.id] ?? 0;
                  const aiStatus = aiEnabledByTenant[tenant.id];
                  const nearLimit = tenant.max_users > 0 && activeCount >= tenant.max_users;

                  return (
                    <TableRow key={tenant.id}>
                      <TableCell className="min-w-[210px]">
                        <p className="font-medium">{tenant.trade_name || tenant.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {tenant.municipality || "Município não informado"}
                          {tenant.state ? ` / ${tenant.state}` : ""}
                          {tenant.cnpj ? ` · ${formatarCnpj(tenant.cnpj)}` : ""}
                        </p>
                      </TableCell>
                      <TableCell>{planLabels[tenant.plan_tier] ?? tenant.plan_tier}</TableCell>
                      <TableCell>
                        <Badge variant={statusVariant(tenant.commercial_status)}>
                          {statusLabels[tenant.commercial_status] ?? tenant.commercial_status}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        <Badge
                          variant={nearLimit ? "destructive" : "outline"}
                          className="tabular-nums"
                        >
                          {activeCount} / {tenant.max_users}
                        </Badge>
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {(() => {
                          const aiUsage = aiUsageByTenant[tenant.id];
                          const aiQuota = aiLimitsByTenant[tenant.id];
                          const quotaStatus = avaliarCotaIa(
                            aiUsage?.costUsd ?? 0,
                            aiUsage?.tokens ?? 0,
                            aiQuota?.monthly_budget_usd,
                            aiQuota?.monthly_token_limit,
                          );
                          return (
                            <div className="space-y-1">
                              <button
                                type="button"
                                onClick={() => setTab("ia")}
                                title="Gerenciar Inteligência Artificial"
                                className="inline-flex items-center"
                              >
                                <Badge variant={aiStatus?.enabled ? "default" : "secondary"}>
                                  <Sparkles className="mr-1 h-3 w-3" aria-hidden />
                                  {aiStatus?.enabled ? "Ativa" : "Inativa"}
                                </Badge>
                              </button>
                              {(aiUsage?.requests || aiQuota?.monthly_budget_usd != null) && (
                                <p className="text-[11px] tabular-nums text-muted-foreground">
                                  US$ {(aiUsage?.costUsd ?? 0).toFixed(2)}
                                  {aiQuota?.monthly_budget_usd != null
                                    ? ` / US$ ${aiQuota.monthly_budget_usd.toFixed(0)}`
                                    : ""}
                                  {quotaStatus.exceeded && (
                                    <span className="ml-1 font-semibold text-destructive">
                                      · Cota atingida
                                    </span>
                                  )}
                                  {quotaStatus.nearLimit && (
                                    <span className="ml-1 font-medium text-amber-600">· 80%+</span>
                                  )}
                                </p>
                              )}
                            </div>
                          );
                        })()}
                      </TableCell>
                      <TableCell>{money(Number(tenant.monthly_fee ?? 0))}</TableCell>
                      <TableCell className="whitespace-nowrap">
                        {tenant.commercial_status === "trial"
                          ? dataCurta(tenant.trial_ends_at)
                          : "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button variant="outline" size="sm" onClick={() => abrirEdicao(tenant)}>
                            Configurar
                          </Button>
                          {tenant.commercial_status === "blocked_billing" ||
                          tenant.commercial_status === "suspended" ? (
                            <Button
                              size="sm"
                              onClick={() => void atualizarStatus(tenant, "active")}
                            >
                              Reativar
                            </Button>
                          ) : tenant.commercial_status !== "cancelled" ? (
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => void atualizarStatus(tenant, "blocked_billing")}
                            >
                              Bloquear
                            </Button>
                          ) : null}
                          <Select
                            onValueChange={(value) => void prorrogarTrial(tenant, Number(value))}
                          >
                            <SelectTrigger
                              className="h-9 w-[110px]"
                              aria-label={`Prorrogar demonstração de ${tenant.name}`}
                            >
                              <SelectValue placeholder="Trial" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="7">+7 dias</SelectItem>
                              <SelectItem value="15">+15 dias</SelectItem>
                              <SelectItem value="30">+30 dias</SelectItem>
                            </SelectContent>
                          </Select>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => abrirProvisionamento(tenant)}
                          >
                            <Users className="h-4 w-4" aria-hidden />
                            <span className="sr-only">Adicionar administrador</span>
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={onboardingTenantId === tenant.id}
                            title="Aplicar papéis padrão (Pregoeiro, Fiscal, Controle Interno) e 6 modelos oficiais"
                            onClick={() => void aplicarOnboardingPadrao(tenant)}
                          >
                            {onboardingTenantId === tenant.id ? (
                              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                            ) : (
                              <Sparkles className="h-4 w-4" aria-hidden />
                            )}
                            <span className="sr-only">Aplicar onboarding padrão</span>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-xs text-muted-foreground">
          Exibindo {clientesFiltrados.length === 0 ? 0 : inicio + 1}–{fim} de{" "}
          {clientesFiltrados.length} cliente(s)
          {totalPaginas > 1 ? ` · página ${paginaAtual} de ${totalPaginas}` : ""}
        </p>
        {totalPaginas > 1 && (
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={paginaAtual <= 1}
              onClick={() => setPaginaClientes((atual) => Math.max(1, atual - 1))}
            >
              <ChevronLeft className="mr-1 h-3.5 w-3.5" aria-hidden />
              Anterior
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={paginaAtual >= totalPaginas}
              onClick={() => setPaginaClientes((atual) => Math.min(totalPaginas, atual + 1))}
            >
              Próxima
              <ChevronRight className="ml-1 h-3.5 w-3.5" aria-hidden />
            </Button>
          </div>
        )}
      </div>
    </>
  );
}
