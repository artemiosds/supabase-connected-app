import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertOctagon,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  FileText,
  FolderKanban,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { carregarTodasAsPaginas, db } from "@/lib/db";
import { AnimatedList, FlowingMenu, type FlowingMenuItem } from "@/components/ui/primus-motion";
import {
  criticidadeTarefa,
  destinoMinhaTarefa,
  filtrarTarefas,
  type PrazoTarefa,
  montarMinhasTarefas,
  type ContratoMinhaTarefa,
  type FluxoMinhaTarefa,
  type FiscalizacaoMinhaTarefa,
  type DocumentoMinhaTarefa,
  type EtapaMinhaTarefa,
  type ItemSaldoContratoMinhaTarefa,
  type MinhaTarefa,
  type ProcessoMinhaTarefa,
  type TarefaRenovacaoMinhaTarefa,
} from "@/lib/my-tasks";
import { useOperationalRefresh } from "@/hooks/use-operational-refresh";
import {
  hasExplicitTestMarker,
  hasTestMarkerPrefix,
  isTestContract,
  isTestProcess,
  isTestSupplierDocument,
  testSupplierIdSet,
} from "@/lib/test-data-visibility";
import type { Tables } from "@/integrations/supabase/types";

type ContractItemRow = Pick<
  Tables<"contract_items">,
  "id" | "contract_id" | "description" | "quantity_total"
>;
type ContractMovementRow = Pick<
  Tables<"contract_item_movements">,
  "contract_item_id" | "movement_type" | "quantity"
>;

type TaskState = {
  tenantId: string;
  userId: string;
  pending: boolean;
  partial: boolean;
  items: MinhaTarefa[];
  canCreateDocuments: boolean;
  canViewSuppliers: boolean;
  canCreateSuppliers: boolean;
};

const EMPTY: TaskState = {
  tenantId: "",
  userId: "",
  pending: true,
  partial: false,
  items: [],
  canCreateDocuments: false,
  canViewSuppliers: false,
  canCreateSuppliers: false,
};

function verPrazo(dias: number | null): string {
  if (dias === null) return "Ação pendente";
  if (dias < 0) return `Vencido há ${Math.abs(dias)} dia(s)`;
  if (dias === 0) return "Vence hoje";
  return `Vence em ${dias} dia(s)`;
}

function classePrazo(dias: number | null): string {
  const level = criticidadeTarefa(dias);
  if (level === "critical") return "border-destructive/30 bg-destructive/10 text-destructive";
  if (level === "attention") return "border-warning/35 bg-warning/15 text-foreground";
  if (level === "info") return "border-primary/30 bg-primary/10 text-primary";
  return "border-border bg-muted text-muted-foreground";
}

export function MyTasks({
  tenantId,
  userId,
  showTestData = false,
}: {
  tenantId: string;
  userId: string;
  /** Dados de teste segregados por padrão; a alternância do Painel liga. */
  showTestData?: boolean;
}) {
  const [state, setState] = useState<TaskState>(EMPTY);
  const [filtro, setFiltro] = useState<"todas" | "urgentes" | MinhaTarefa["tipo"]>("todas");
  const [busca, setBusca] = useState("");
  const [prazo, setPrazo] = useState<PrazoTarefa>("todos");
  const [revisao, setRevisao] = useState(0);
  const atualizar = useCallback(() => setRevisao((value) => value + 1), []);

  useEffect(() => {
    let active = true;
    setState({ ...EMPTY, tenantId, userId });
    if (!tenantId || !userId)
      return () => {
        active = false;
      };

    async function load() {
      const [
        processesResult,
        stagesResult,
        contractsResult,
        renewalTasksResult,
        workflowsResult,
        suppliersResult,
        profileResult,
        documentCap,
        supplierCap,
      ] = await Promise.allSettled([
        carregarTodasAsPaginas<ProcessoMinhaTarefa>((start, end) =>
          db
            .from("procurement_processes")
            .select("id,number,title,stage,status,responsible_user_id,responsible_name,due_date")
            .eq("tenant_id", tenantId)
            .neq("status", "arquivado")
            .neq("status", "concluido")
            .order("id")
            .range(start, end),
        ),
        carregarTodasAsPaginas<EtapaMinhaTarefa>((start, end) =>
          db
            .from("process_items")
            .select("process_id,stage,title,is_done,responsible_user_id,responsible_name")
            .eq("tenant_id", tenantId)
            .eq("is_done", false)
            .order("id")
            .range(start, end),
        ),
        carregarTodasAsPaginas<ContratoMinhaTarefa & { object: string | null }>((start, end) =>
          db
            .from("contracts")
            .select(
              "id,number,object,supplier_id,end_date,status,manager_user_id,inspector_user_id",
            )
            .eq("tenant_id", tenantId)
            .eq("status", "vigente")
            .order("id")
            .range(start, end),
        ),
        carregarTodasAsPaginas<TarefaRenovacaoMinhaTarefa>((start, end) =>
          db
            .from("contract_renewal_checklist_items")
            .select("id,contract_id,title,due_date,status,item_key")
            .eq("tenant_id", tenantId)
            .eq("assigned_user_id", userId)
            .in("status", ["pending", "in_progress"])
            .order("due_date", { ascending: true, nullsFirst: false })
            .order("id")
            .range(start, end),
        ),
        carregarTodasAsPaginas<FluxoMinhaTarefa>((start, end) =>
          db
            .from("workflow_instances")
            .select("id,title,template_name,status,assigned_to,due_date")
            .eq("tenant_id", tenantId)
            .eq("assigned_to", userId)
            .eq("status", "em_andamento")
            .order("id")
            .range(start, end),
        ),
        carregarTodasAsPaginas<{ id: string; legal_name: string; trade_name: string | null }>(
          (start, end) =>
            db
              .from("suppliers")
              .select("id,legal_name,trade_name")
              .eq("tenant_id", tenantId)
              .order("id")
              .range(start, end),
        ),
        db.from("profiles").select("full_name").eq("id", userId).maybeSingle(),
        db.rpc("get_document_capabilities", { p_tenant_id: tenantId }),
        db.rpc("get_supplier_capabilities", { p_tenant_id: tenantId }),
      ]);

      const idsFornecedoresTeste = testSupplierIdSet(
        suppliersResult.status === "fulfilled" ? suppliersResult.value : [],
      );
      const processes = (
        processesResult.status === "fulfilled" ? processesResult.value : []
      ).filter((processo) => showTestData || !isTestProcess(processo));
      const idsProcessosVisiveis = new Set(processes.map((processo) => processo.id));
      const stages = (stagesResult.status === "fulfilled" ? stagesResult.value : []).filter(
        (etapa) =>
          showTestData ||
          (idsProcessosVisiveis.has(etapa.process_id) && !hasExplicitTestMarker(etapa.title)),
      );
      const contracts = (
        contractsResult.status === "fulfilled" ? contractsResult.value : []
      ).filter((contrato) => showTestData || !isTestContract(contrato, idsFornecedoresTeste));
      const renewalTasks = (
        renewalTasksResult.status === "fulfilled" ? renewalTasksResult.value : []
      ).filter((tarefa) => showTestData || !hasExplicitTestMarker(tarefa.title));
      const workflows = (
        workflowsResult.status === "fulfilled" ? workflowsResult.value : []
      ).filter(
        (fluxo) =>
          showTestData ||
          (!hasExplicitTestMarker(fluxo.title) && !hasExplicitTestMarker(fluxo.template_name)),
      );
      const fullName =
        profileResult.status === "fulfilled" && !profileResult.value.error
          ? (profileResult.value.data?.full_name ?? null)
          : null;
      const suppliers = Array.from(
        new Set(
          contracts
            .filter((c) => c.manager_user_id === userId || c.inspector_user_id === userId)
            .map((c) => c.supplier_id)
            .filter((id): id is string => !!id),
        ),
      );

      const meusContratos = contracts.filter(
        (contract) => contract.manager_user_id === userId || contract.inspector_user_id === userId,
      );
      let itensSaldo: ItemSaldoContratoMinhaTarefa[] = [];
      let saldoFailed = false;
      if (meusContratos.length > 0) {
        try {
          const contractItems: ContractItemRow[] = [];
          const numeros = new Map(meusContratos.map((contract) => [contract.id, contract.number]));
          for (let index = 0; index < meusContratos.length; index += 100) {
            const ids = meusContratos.slice(index, index + 100).map((contract) => contract.id);
            contractItems.push(
              ...(await carregarTodasAsPaginas<ContractItemRow>((start, end) =>
                db
                  .from("contract_items")
                  .select("id,contract_id,description,quantity_total")
                  .eq("tenant_id", tenantId)
                  .in("contract_id", ids)
                  .order("id")
                  .range(start, end),
              )),
            );
          }
          const movementsByItem = new Map<string, ItemSaldoContratoMinhaTarefa["movements"]>();
          for (let index = 0; index < contractItems.length; index += 100) {
            const ids = contractItems.slice(index, index + 100).map((item) => item.id);
            const movements = await carregarTodasAsPaginas<ContractMovementRow>((start, end) =>
              db
                .from("contract_item_movements")
                .select("contract_item_id,movement_type,quantity")
                .eq("tenant_id", tenantId)
                .in("contract_item_id", ids)
                .order("id")
                .range(start, end),
            );
            for (const movement of movements) {
              const list = movementsByItem.get(movement.contract_item_id) ?? [];
              list.push({
                movement_type: movement.movement_type,
                quantity: Number(movement.quantity),
              });
              movementsByItem.set(movement.contract_item_id, list);
            }
          }
          itensSaldo = contractItems
            .filter((item) => showTestData || !hasTestMarkerPrefix(item.description))
            .map((item) => ({
              contract_id: item.contract_id,
              contract_number: numeros.get(item.contract_id) ?? "",
              item_id: item.id,
              description: item.description,
              quantity_total: Number(item.quantity_total),
              movements: movementsByItem.get(item.id) ?? [],
            }));
        } catch {
          saldoFailed = true;
        }
      }

      let fiscalizacoes: FiscalizacaoMinhaTarefa[] = [];
      let fiscalizacoesFailed = false;
      if (meusContratos.length > 0) {
        try {
          for (let index = 0; index < meusContratos.length; index += 100) {
            const ids = meusContratos.slice(index, index + 100).map((contract) => contract.id);
            fiscalizacoes.push(
              ...(await carregarTodasAsPaginas<FiscalizacaoMinhaTarefa>((start, end) =>
                db
                  .from("contract_inspection_records")
                  .select("id,contract_id,title,record_number,status,defense_deadline")
                  .eq("tenant_id", tenantId)
                  .in("contract_id", ids)
                  .eq("status", "aguardando_defesa")
                  .not("defense_deadline", "is", null)
                  .order("id")
                  .range(start, end),
              )),
            );
          }
        } catch {
          fiscalizacoesFailed = true;
          fiscalizacoes = [];
        }
      }

      let documents: DocumentoMinhaTarefa[] = [];
      let documentsFailed = false;
      if (suppliers.length > 0) {
        try {
          documents = await carregarTodasAsPaginas<DocumentoMinhaTarefa>((start, end) =>
            db
              .from("supplier_documents")
              .select("id,supplier_id,title,document_type,expires_at,status")
              .eq("tenant_id", tenantId)
              .eq("status", "active")
              .in("supplier_id", suppliers)
              .not("expires_at", "is", null)
              .order("id")
              .range(start, end),
          );
        } catch {
          documentsFailed = true;
        }
      }

      fiscalizacoes = fiscalizacoes.filter(
        (registro) =>
          showTestData ||
          (!hasExplicitTestMarker(registro.title) &&
            !hasExplicitTestMarker(registro.record_number)),
      );
      documents = documents.filter(
        (documento) => showTestData || !isTestSupplierDocument(documento, idsFornecedoresTeste),
      );

      if (!active) return;
      const canCreateDocuments =
        documentCap.status === "fulfilled" &&
        !documentCap.value.error &&
        documentCap.value.data?.[0]?.can_create === true;
      const canViewSuppliers =
        supplierCap.status === "fulfilled" &&
        !supplierCap.value.error &&
        supplierCap.value.data?.[0]?.can_view === true;
      const canCreateSuppliers =
        supplierCap.status === "fulfilled" &&
        !supplierCap.value.error &&
        supplierCap.value.data?.[0]?.can_create === true;
      setState({
        tenantId,
        userId,
        pending: false,
        partial:
          processesResult.status === "rejected" ||
          stagesResult.status === "rejected" ||
          contractsResult.status === "rejected" ||
          renewalTasksResult.status === "rejected" ||
          workflowsResult.status === "rejected" ||
          suppliersResult.status === "rejected" ||
          fiscalizacoesFailed ||
          profileResult.status === "rejected" ||
          !!(profileResult.status === "fulfilled" && profileResult.value.error) ||
          documentsFailed ||
          saldoFailed,
        items: montarMinhasTarefas(
          userId,
          fullName,
          processes,
          stages,
          contracts,
          documents,
          new Date(),
          renewalTasks,
          saldoFailed ? [] : itensSaldo,
          workflows,
          fiscalizacoes,
        ),
        canCreateDocuments,
        canViewSuppliers,
        canCreateSuppliers,
      });
    }

    void load().catch(() => {
      if (active) setState({ ...EMPTY, tenantId, userId, pending: false, partial: true });
    });
    return () => {
      active = false;
    };
  }, [tenantId, userId, revisao, showTestData]);

  const current = state.tenantId === tenantId && state.userId === userId ? state : EMPTY;
  useOperationalRefresh(atualizar, !!tenantId && !!userId, current.pending);
  const urgentes = current.items.filter(
    (task) => criticidadeTarefa(task.dias) === "critical",
  ).length;
  const processos = current.items.filter((task) => task.tipo === "processo").length;
  const contratos = current.items.filter((task) => task.tipo === "contrato").length;
  const certidoes = current.items.filter((task) => task.tipo === "certidao").length;
  const renovacoes = current.items.filter((task) => task.tipo === "renovacao").length;
  const saldoCriticoCount = current.items.filter((task) => task.tipo === "saldo_critico").length;
  const atencao = current.items.filter((task) => task.tipo === "saldo_atencao").length;
  const fluxos = current.items.filter((task) => task.tipo === "fluxo").length;
  const fiscalizacoes = current.items.filter((task) => task.tipo === "fiscalizacao").length;
  const filtros = [
    { value: "todas", label: "Todas", count: current.items.length },
    { value: "urgentes", label: "Urgentes", count: urgentes },
    { value: "saldo_critico", label: "Desabastecimento", count: saldoCriticoCount },
    { value: "saldo_atencao", label: "Saldo em atenção", count: atencao },
    { value: "fluxo", label: "Fluxos", count: fluxos },
    { value: "fiscalizacao", label: "Fiscalização", count: fiscalizacoes },
    { value: "processo", label: "Processos", count: processos },
    { value: "contrato", label: "Contratos", count: contratos },
    { value: "certidao", label: "Certidões", count: certidoes },
    { value: "renovacao", label: "Renovações", count: renovacoes },
  ] as const;
  const tarefasVisiveis = useMemo(
    () => filtrarTarefas(current.items, filtro, busca, prazo),
    [current.items, filtro, busca, prazo],
  );

  // O menu mostra somente ações autorizadas pelas RPCs do tenant ativo.
  const quickActions: FlowingMenuItem[] = [
    ...(current.canCreateDocuments
      ? [
          {
            id: "dfd",
            text: "Nova demanda (DFD)",
            description: "Iniciar solicitação",
            href: "/processos?novo=dfd",
            icon: Plus,
            featured: true,
          },
          {
            id: "contract",
            text: "Novo contrato",
            description: "Registrar contratação",
            href: "/contratos?novo=1",
            icon: FilePlus2,
          },
        ]
      : []),
    ...(current.canViewSuppliers
      ? [
          {
            id: "supplier",
            text: "Consultar fornecedor",
            description: "Buscar por CNPJ",
            href: current.canCreateSuppliers ? "/fornecedores?consulta=cnpj" : "/fornecedores",
            icon: Search,
          },
        ]
      : []),
  ];

  return (
    <section className="space-y-4" aria-labelledby="minhas-tarefas-titulo">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.17em] text-primary">
            Sua mesa de trabalho
          </p>
          <h2
            id="minhas-tarefas-titulo"
            tabIndex={-1}
            className="mt-1 scroll-mt-4 text-xl font-semibold tracking-tight sm:text-2xl"
          >
            Minhas Tarefas e Obrigações
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            O que está sob sua responsabilidade, organizado por prioridade.
          </p>
        </div>
        <Badge variant="outline" className="rounded-full bg-card px-3 py-1.5 text-xs font-medium">
          <span
            className="mr-1.5 inline-block size-1.5 rounded-full bg-primary"
            aria-hidden="true"
          />
          {current.pending
            ? "Consultando suas tarefas"
            : `${current.items.length} pendência(s) identificada(s)`}
        </Badge>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.65fr)_minmax(275px,0.85fr)]">
        <div className="min-w-0 overflow-hidden rounded-2xl border border-border/75 bg-card shadow-sm">
          <div className="border-b border-border/70 px-5 py-5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                Visão pessoal
              </p>
              <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                <ShieldCheck className="size-3.5" aria-hidden="true" />
                Secretaria ativa
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 divide-x divide-border/70">
              <div className="pr-3 sm:pr-5">
                <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                  Total de tarefas
                </p>
                <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">
                  {current.pending ? "—" : current.items.length}
                </p>
              </div>
              <div className="px-3 sm:px-5">
                <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">Urgentes</p>
                <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums text-destructive">
                  {current.pending ? "—" : urgentes}
                </p>
              </div>
              <div className="pl-3 sm:pl-5">
                <p className="text-[11px] font-medium text-muted-foreground sm:text-xs">
                  Contratos
                </p>
                <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">
                  {current.pending ? "—" : contratos}
                </p>
              </div>
            </div>
          </div>

          <div className="border-b border-border/70 px-4 py-3 sm:px-6">
            <div className="mb-3 grid min-w-0 gap-2 sm:grid-cols-[1fr_auto_auto]">
              <Input
                aria-label="Pesquisar tarefas"
                type="search"
                data-page-search=""
                aria-keyshortcuts="Control+/ Meta+/"
                placeholder="Buscar por título ou descrição"
                value={busca}
                onChange={(event) => setBusca(event.target.value)}
              />
              <select
                aria-label="Filtrar tarefas por prazo"
                className="h-10 rounded-md border border-input bg-background px-2 text-sm"
                value={prazo}
                onChange={(event) => setPrazo(event.target.value as PrazoTarefa)}
              >
                <option value="todos">Todos os prazos</option>
                <option value="vencidas">Vencidas</option>
                <option value="hoje">Vencem hoje</option>
                <option value="semana">Próximos 7 dias</option>
                <option value="sem_prazo">Sem prazo</option>
              </select>
              <Button
                type="button"
                variant="outline"
                disabled={current.pending}
                onClick={atualizar}
              >
                <RefreshCw aria-hidden />
                Atualizar tarefas
              </Button>
            </div>
            <div
              className="flex flex-wrap gap-1.5 pb-1"
              role="group"
              aria-label="Filtrar tarefas por categoria"
            >
              {filtros.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  aria-pressed={filtro === item.value}
                  onClick={() => setFiltro(item.value)}
                  className={`inline-flex min-h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                    filtro === item.value
                      ? "border-primary bg-primary text-primary-foreground shadow-sm"
                      : "border-transparent bg-muted/60 text-muted-foreground hover:border-border hover:bg-muted hover:text-foreground"
                  }`}
                >
                  {item.label}
                  <span
                    className={`rounded-md px-1.5 py-0.5 text-[10px] tabular-nums ${filtro === item.value ? "bg-primary-foreground/15" : "bg-background/80"}`}
                  >
                    {current.pending ? "—" : item.count}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span role="status" className="text-xs text-muted-foreground">
                {current.pending
                  ? "Atualizando tarefas…"
                  : `Exibindo ${tarefasVisiveis.length} de ${current.items.length} tarefas`}
              </span>
              {(busca || prazo !== "todos" || filtro !== "todas") && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setBusca("");
                    setPrazo("todos");
                    setFiltro("todas");
                  }}
                >
                  Limpar filtros
                </Button>
              )}
            </div>
          </div>

          {current.partial && (
            <div
              role="status"
              className="mx-4 mt-4 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/10 p-3 text-sm text-foreground sm:mx-6"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              Algumas fontes não puderam ser consultadas. A lista pode estar incompleta.
            </div>
          )}

          {current.pending ? (
            <div
              className="flex min-h-52 items-center justify-center gap-3 px-5 py-10 text-sm text-muted-foreground"
              role="status"
            >
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
              Consultando suas responsabilidades…
            </div>
          ) : current.items.length === 0 ? (
            <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
              <div className="flex size-16 items-center justify-center rounded-[20px] border border-success/15 bg-success/10 text-success">
                <CheckCircle2 className="size-8" aria-hidden="true" />
              </div>
              <p className="mt-5 text-lg font-semibold tracking-tight">
                {current.partial
                  ? "Nenhuma pendência disponível"
                  : "Tudo em dia com suas responsabilidades!"}
              </p>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
                {current.partial
                  ? "Não foi possível verificar todas as fontes de informação neste momento."
                  : "As suas pendências aparecerão aqui com os próximos passos."}
              </p>
              {!current.partial && (
                <span className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-success/10 px-3 py-1.5 text-xs font-semibold text-success">
                  <ShieldCheck className="size-3.5" aria-hidden="true" />
                  Sem pendências identificadas
                </span>
              )}
            </div>
          ) : tarefasVisiveis.length === 0 ? (
            <div className="flex min-h-44 flex-col items-center justify-center px-5 py-8 text-center">
              <CheckCircle2 className="size-7 text-primary" aria-hidden="true" />
              <p className="mt-3 font-semibold">Nenhuma tarefa nesta categoria</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Selecione outro filtro para consultar suas responsabilidades.
              </p>
            </div>
          ) : (
            <AnimatedList
              items={tarefasVisiveis}
              ariaLabel="Pendências sob sua responsabilidade"
              maxHeight={540}
              renderItem={(task) => {
                const Icon =
                  task.tipo === "saldo_critico"
                    ? AlertOctagon
                    : task.tipo === "processo"
                      ? FolderKanban
                      : task.tipo === "contrato"
                        ? ClipboardList
                        : task.tipo === "renovacao"
                          ? CalendarClock
                          : FileText;
                const critical = criticidadeTarefa(task.dias) === "critical";
                const attention =
                  task.tipo === "saldo_atencao" || criticidadeTarefa(task.dias) === "attention";
                const detalhe = destinoMinhaTarefa(task);
                return (
                  <div className="group relative bg-card transition-colors hover:bg-muted/25">
                    <div
                      aria-hidden="true"
                      className={`absolute inset-y-0 left-0 w-[3px] ${critical ? "bg-destructive" : attention ? "bg-warning" : "bg-primary/60"}`}
                    />
                    <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:gap-4 sm:px-6">
                      <div
                        className={`flex size-11 shrink-0 items-center justify-center rounded-xl border ${critical ? "border-destructive/15 bg-destructive/10 text-destructive" : "border-primary/10 bg-primary/10 text-primary"}`}
                      >
                        <Icon className="size-5" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold leading-relaxed sm:text-base">
                            {task.titulo}
                          </p>
                          <Badge
                            variant="outline"
                            className={classePrazo(task.tipo === "saldo_atencao" ? 50 : task.dias)}
                          >
                            {task.tipo === "saldo_critico"
                              ? "Saldo crítico"
                              : task.tipo === "saldo_atencao"
                                ? "Saldo em atenção"
                                : verPrazo(task.dias)}
                          </Badge>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground sm:text-sm">
                          {task.descricao}
                        </p>
                        <p className="mt-1 text-[11px] font-medium text-muted-foreground">
                          {task.tipo === "saldo_critico"
                            ? "Risco de desabastecimento na rede"
                            : task.tipo === "saldo_atencao"
                              ? "Planejamento de abastecimento"
                              : task.tipo === "fluxo"
                                ? "Fluxo atribuído"
                                : task.tipo === "fiscalizacao"
                                  ? "Prazo de defesa"
                                  : task.tipo === "processo"
                                    ? "Processo administrativo"
                                    : task.tipo === "contrato"
                                      ? "Gestão e fiscalização"
                                      : task.tipo === "renovacao"
                                        ? "Providência de renovação contratual"
                                        : "Regularidade documental"}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        asChild
                        className="w-full shrink-0 rounded-lg sm:w-auto"
                      >
                        <a href={detalhe} aria-label={`Ver detalhes: ${task.titulo}`}>
                          Ver detalhes
                          <ArrowUpRight className="size-4" aria-hidden="true" />
                        </a>
                      </Button>
                    </div>
                  </div>
                );
              }}
            />
          )}

          <div className="flex items-start gap-2 border-t border-border/70 bg-muted/20 px-5 py-3 text-xs leading-relaxed text-muted-foreground sm:px-6">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
            Pendências visíveis somente conforme seu vínculo e suas permissões na Secretaria
            selecionada.
          </div>
        </div>

        <aside className="space-y-4" aria-label="Atalhos operacionais">
          <div className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-sm">
            <div className="border-b border-border/65 bg-muted/20 px-5 py-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.15em] text-primary">
                Acesso imediato
              </p>
              <h3 className="mt-1 text-lg font-semibold tracking-tight">Ações rápidas</h3>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                Comece as rotinas mais frequentes sem percorrer o menu.
              </p>
            </div>
            <div className="p-3 sm:p-4">
              {quickActions.length > 0 && (
                <FlowingMenu items={quickActions} ariaLabel="Ações rápidas da Secretaria" />
              )}
              {!current.pending && quickActions.length === 0 && (
                <p className="rounded-lg bg-muted/40 px-3 py-4 text-sm leading-relaxed text-muted-foreground">
                  Seus atalhos serão apresentados conforme as permissões atribuídas à sua conta.
                </p>
              )}
              {current.pending && (
                <div
                  className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground"
                  role="status"
                >
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Verificando permissões…
                </div>
              )}
            </div>
          </div>
          <div className="rounded-2xl border border-border/75 bg-muted/25 p-5">
            <div className="flex items-center gap-2">
              <CalendarClock className="size-4 text-primary" aria-hidden="true" />
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                Prioridades por prazo
              </p>
            </div>
            <div className="mt-4 grid gap-3">
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-xs font-medium">
                  <span className="size-2.5 rounded-full bg-destructive" aria-hidden="true" />
                  Crítico · menos de 30 dias
                </span>
                <span className="text-xs font-bold tabular-nums">
                  {current.pending ? "—" : urgentes}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-xs font-medium">
                  <span className="size-2.5 rounded-full bg-warning" aria-hidden="true" />
                  Atenção · 30 a 60 dias
                </span>
                <span className="text-xs font-bold tabular-nums">
                  {current.pending
                    ? "—"
                    : current.items.filter((task) => criticidadeTarefa(task.dias) === "attention")
                        .length}
                </span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="inline-flex items-center gap-2 text-xs font-medium">
                  <span className="size-2.5 rounded-full bg-primary" aria-hidden="true" />
                  Planejamento · 61 a 120 dias
                </span>
                <span className="text-xs font-bold tabular-nums">
                  {current.pending
                    ? "—"
                    : current.items.filter((task) => criticidadeTarefa(task.dias) === "info")
                        .length}
                </span>
              </div>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
