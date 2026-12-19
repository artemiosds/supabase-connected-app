import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Ban,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  ExternalLink,
  GitBranch,
  History,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Play,
  Plus,
  Search,
  Send,
  ShieldAlert,
  Timer,
  Workflow,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AssigneeSelect, useAssignees } from "@/components/assignee-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { db } from "@/lib/db";
import { formatarData } from "@/lib/contratacao";
import {
  calcularSlaInstancia,
  consolidarAnotacoesEtapa,
  filtrarInstanciasFluxo,
  gravarAnotacaoChecklist,
  lerAnotacoesChecklist,
  normalizarTipoEntidade,
  paginarInstanciasFluxo,
  rotuloTipoEntidade,
  WORKFLOW_ENTITY_TYPES,
  type FiltroStatusInstancia,
  type MapaAnotacoesChecklist,
  type NivelSlaFluxo,
  type WorkflowEntityType,
} from "@/lib/custom-workflows";
import type { Tables } from "@/integrations/supabase/types";

type Template = Tables<"workflow_templates">;
type TemplateStep = Tables<"workflow_template_steps">;
type InstanceStep = Tables<"workflow_instance_steps">;
type InstanceStepItem = Tables<"workflow_instance_step_items">;
type Instance = Tables<"workflow_instances">;
type ItemCheck = Tables<"workflow_instance_item_checks">;
type EventRow = Tables<"workflow_instance_events">;

interface Props {
  initialInstanceId?: string | undefined;
  tenantId: string;
  templates: Template[];
  stepsByTemplate: Map<string, TemplateStep[]>;
  instanceStepsByInstance: Map<string, InstanceStep[]>;
  instanceItemsByStep: Map<string, InstanceStepItem[]>;
  instances: Instance[];
  checks: ItemCheck[];
  loading: boolean;
  canCreate: boolean;
  canOperate: boolean;
  onReload: () => Promise<void>;
}

type EntityOption = { id: string; label: string };

const ROTULO_STATUS: Record<string, string> = {
  em_andamento: "Em andamento",
  concluido: "Concluído",
  cancelado: "Cancelado",
};

const ROTULO_EVENTO: Record<string, string> = {
  criado: "Fluxo iniciado",
  avancado: "Etapa avançada",
  concluido: "Fluxo concluído",
  cancelado: "Fluxo cancelado",
  nota: "Observação",
  escalado: "Fluxo escalado ao gestor",
  notificado: "Gestor notificado por e-mail",
  notificacao_falhou: "Falha ao notificar o gestor",
};

const SLA_CLASSES: Record<NivelSlaFluxo, string> = {
  atrasado: "border-destructive/30 bg-destructive/10 text-destructive",
  critico: "border-destructive/30 bg-destructive/10 text-destructive font-medium",
  atencao: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  regular: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  sem_prazo: "border-border bg-muted/60 text-muted-foreground",
};

function rotaVinculo(instance: Instance): { to: string; search?: Record<string, string> } | null {
  if (!instance.entity_id) return null;
  switch (normalizarTipoEntidade(instance.entity_type)) {
    case "processo":
      return { to: "/processos", search: { processo: instance.entity_id } };
    case "fornecedor":
      return { to: "/fornecedores", search: { fornecedor: instance.entity_id } };
    case "documento":
      return { to: "/documentos", search: { documento: instance.entity_id } };
    case "contrato":
      return { to: "/contratos", search: { contrato: instance.entity_id } };
    default:
      return null;
  }
}

export function WorkflowInstancesPanel({
  initialInstanceId,
  tenantId,
  templates,
  stepsByTemplate,
  instanceStepsByInstance,
  instanceItemsByStep,
  instances,
  checks,
  loading,
  canCreate,
  canOperate,
  onReload,
}: Props) {
  const members = useAssignees(tenantId);

  const [iniciarAberto, setIniciarAberto] = useState(false);
  const [templateId, setTemplateId] = useState("");
  const [titulo, setTitulo] = useState("");
  const [entityId, setEntityId] = useState("");
  const [entityLabelLivre, setEntityLabelLivre] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [opcoesEntidades, setOpcoesEntidades] = useState<
    Partial<Record<WorkflowEntityType, EntityOption[]>>
  >({});
  const [carregandoEntidades, setCarregandoEntidades] = useState(false);

  const [avancar, setAvancar] = useState<Instance | null>(null);
  const [notaAvanco, setNotaAvanco] = useState("");
  const [proximoResponsavel, setProximoResponsavel] = useState("");
  const [avancando, setAvancando] = useState(false);

  const [cancelar, setCancelar] = useState<Instance | null>(null);
  const [notaCancelamento, setNotaCancelamento] = useState("");
  const [cancelando, setCancelando] = useState(false);

  const [historico, setHistorico] = useState<Instance | null>(null);
  const [eventos, setEventos] = useState<EventRow[]>([]);
  const [carregandoEventos, setCarregandoEventos] = useState(false);
  const [erroEventos, setErroEventos] = useState<string | null>(null);

  const [checklistInstancia, setChecklistInstancia] = useState<Instance | null>(null);
  const [alternandoItemId, setAlternandoItemId] = useState<string | null>(null);
  const [anotacoesChecklist, setAnotacoesChecklist] = useState<MapaAnotacoesChecklist>({});
  const [editandoNotaItemId, setEditandoNotaItemId] = useState<string | null>(null);
  const [textoNotaTemp, setTextoNotaTemp] = useState("");

  const [escalarInstancia, setEscalarInstancia] = useState<Instance | null>(null);
  const [gestorEscalacao, setGestorEscalacao] = useState("");
  const [notaEscalacao, setNotaEscalacao] = useState("");
  const [escalando, setEscalando] = useState(false);

  const [busca, setBusca] = useState("");
  const [instanceId, setInstanceId] = useState(initialInstanceId ?? "");
  const [filtroStatus, setFiltroStatus] = useState<FiltroStatusInstancia>("todos");
  const [filtroResponsavel, setFiltroResponsavel] = useState("todos");
  const [filtroTipo, setFiltroTipo] = useState<WorkflowEntityType | "todos">("todos");
  const [paginaAtual, setPaginaAtual] = useState(1);

  const hoje = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const instanciasFiltradas = useMemo(
    () =>
      filtrarInstanciasFluxo(
        instanceId ? instances.filter((instance) => instance.id === instanceId) : instances,
        {
          busca,
          status: filtroStatus,
          responsavel: filtroResponsavel,
          tipoEntidade: filtroTipo,
        },
        hoje,
      ),
    [instances, instanceId, busca, filtroStatus, filtroResponsavel, filtroTipo, hoje],
  );

  const { itensPaginados, totalPaginas, totalItens, indiceInicio, indiceFim } = useMemo(
    () => paginarInstanciasFluxo(instanciasFiltradas, paginaAtual, 9),
    [instanciasFiltradas, paginaAtual],
  );

  useEffect(() => {
    if (paginaAtual > totalPaginas) setPaginaAtual(totalPaginas);
  }, [paginaAtual, totalPaginas]);

  const temFiltroAtivo =
    Boolean(instanceId) ||
    Boolean(busca.trim()) ||
    filtroStatus !== "todos" ||
    filtroResponsavel !== "todos" ||
    filtroTipo !== "todos";

  function limparFiltros() {
    setInstanceId("");
    setBusca("");
    setFiltroStatus("todos");
    setFiltroResponsavel("todos");
    setFiltroTipo("todos");
    setPaginaAtual(1);
  }

  const checksPorInstancia = useMemo(() => {
    const mapa = new Map<string, Set<string>>();
    for (const check of checks) {
      const conjunto = mapa.get(check.instance_id) ?? new Set<string>();
      conjunto.add(check.item_id);
      mapa.set(check.instance_id, conjunto);
    }
    return mapa;
  }, [checks]);

  const templatesAtivos = useMemo(
    () =>
      templates.filter(
        (template) => template.is_active && (stepsByTemplate.get(template.id)?.length ?? 0) > 0,
      ),
    [templates, stepsByTemplate],
  );
  const templateSelecionado = templatesAtivos.find((template) => template.id === templateId);
  const tipoEntidade = normalizarTipoEntidade(templateSelecionado?.entity_type);

  const nomeMembro = useCallback(
    (userId: string | null | undefined) => {
      if (!userId) return "Aguardando definição";
      return members?.find((membro) => membro.user_id === userId)?.profiles?.full_name || "Membro";
    },
    [members],
  );

  const carregarEntidades = useCallback(
    async (tipo: WorkflowEntityType) => {
      if (tipo === "outro" || opcoesEntidades[tipo]) return;
      setCarregandoEntidades(true);
      try {
        let opcoes: EntityOption[] = [];
        if (tipo === "processo") {
          const { data } = await db
            .from("procurement_processes")
            .select("id,number,title")
            .eq("tenant_id", tenantId)
            .neq("status", "arquivado")
            .order("created_at", { ascending: false })
            .limit(200);
          opcoes = (data ?? []).map((row) => ({
            id: row.id,
            label: `${row.number} — ${row.title}`,
          }));
        } else if (tipo === "contrato") {
          const { data } = await db
            .from("contracts")
            .select("id,number,object")
            .eq("tenant_id", tenantId)
            .order("created_at", { ascending: false })
            .limit(200);
          opcoes = (data ?? []).map((row) => ({
            id: row.id,
            label: `${row.number} — ${row.object}`,
          }));
        } else if (tipo === "fornecedor") {
          const { data } = await db
            .from("suppliers")
            .select("id,legal_name,cnpj")
            .eq("tenant_id", tenantId)
            .order("legal_name")
            .limit(200);
          opcoes = (data ?? []).map((row) => ({
            id: row.id,
            label: `${row.legal_name} · ${row.cnpj}`,
          }));
        } else if (tipo === "documento") {
          const { data } = await db
            .from("generated_documents")
            .select("id,title")
            .eq("tenant_id", tenantId)
            .order("created_at", { ascending: false })
            .limit(200);
          opcoes = (data ?? []).map((row) => ({ id: row.id, label: row.title }));
        }
        setOpcoesEntidades((atuais) => ({ ...atuais, [tipo]: opcoes }));
      } catch {
        setOpcoesEntidades((atuais) => ({ ...atuais, [tipo]: [] }));
        toast.error("Não foi possível carregar os registros para vínculo.");
      } finally {
        setCarregandoEntidades(false);
      }
    },
    [tenantId, opcoesEntidades],
  );

  useEffect(() => {
    if (iniciarAberto && tipoEntidade !== "outro") {
      void carregarEntidades(tipoEntidade);
    }
  }, [iniciarAberto, tipoEntidade, carregarEntidades]);

  function abrirIniciar(template?: Template) {
    const inicial = template ?? templatesAtivos[0];
    setTemplateId(inicial?.id ?? "");
    setTitulo("");
    setEntityId("");
    setEntityLabelLivre("");
    setAssignedTo("");
    setDueDate("");
    setIniciarAberto(true);
  }

  async function iniciarFluxo() {
    if (!templateSelecionado || salvando) return;
    if (titulo.trim().length < 3) {
      toast.error("Informe um título com pelo menos 3 caracteres.");
      return;
    }
    const labelEntidade =
      tipoEntidade === "outro"
        ? entityLabelLivre.trim()
        : (opcoesEntidades[tipoEntidade]?.find((opcao) => opcao.id === entityId)?.label ?? "");

    setSalvando(true);
    try {
      const { error } = await db.rpc("start_workflow_instance", {
        p_tenant_id: tenantId,
        p_template_id: templateSelecionado.id,
        p_title: titulo.trim(),
        ...(entityId && tipoEntidade !== "outro" ? { p_entity_id: entityId } : {}),
        ...(labelEntidade ? { p_entity_label: labelEntidade } : {}),
        ...(assignedTo ? { p_assigned_to: assignedTo } : {}),
        ...(dueDate ? { p_due_date: dueDate } : {}),
      });
      if (error) throw error;
      toast.success("Fluxo iniciado.");
      setIniciarAberto(false);
      await onReload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Não foi possível iniciar o fluxo.");
    } finally {
      setSalvando(false);
    }
  }

  async function confirmarAvanco() {
    if (!avancar || avancando) return;
    setAvancando(true);
    try {
      const { data, error } = await db.rpc("advance_workflow_instance", {
        p_tenant_id: tenantId,
        p_instance_id: avancar.id,
        ...(notaAvanco.trim() ? { p_note: notaAvanco.trim() } : {}),
        ...(proximoResponsavel ? { p_next_assignee: proximoResponsavel } : {}),
      });
      if (error) throw error;
      const resultado = data as { status?: string } | null;
      toast.success(
        resultado?.status === "concluido" ? "Fluxo concluído." : "Etapa avançada com sucesso.",
      );
      setAvancar(null);
      setNotaAvanco("");
      setProximoResponsavel("");
      await onReload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Não foi possível avançar a etapa.");
    } finally {
      setAvancando(false);
    }
  }

  async function confirmarCancelamento() {
    if (!cancelar || cancelando) return;
    setCancelando(true);
    try {
      const { error } = await db.rpc("cancel_workflow_instance", {
        p_tenant_id: tenantId,
        p_instance_id: cancelar.id,
        ...(notaCancelamento.trim() ? { p_note: notaCancelamento.trim() } : {}),
      });
      if (error) throw error;
      toast.success("Fluxo cancelado.");
      setCancelar(null);
      setNotaCancelamento("");
      await onReload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Não foi possível cancelar o fluxo.");
    } finally {
      setCancelando(false);
    }
  }

  async function abrirHistorico(instance: Instance) {
    setHistorico(instance);
    setEventos([]);
    setErroEventos(null);
    setCarregandoEventos(true);
    try {
      const { data, error } = await db
        .from("workflow_instance_events")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("instance_id", instance.id)
        .order("created_at", { ascending: true });
      if (error) throw error;
      setEventos(data ?? []);
    } catch {
      setErroEventos("Não foi possível carregar o histórico deste fluxo.");
    } finally {
      setCarregandoEventos(false);
    }
  }

  async function alternarItem(instance: Instance, itemId: string, checked: boolean) {
    if (alternandoItemId) return;
    setAlternandoItemId(itemId);
    try {
      const { error } = await db.rpc("set_workflow_instance_item_checked", {
        p_tenant_id: tenantId,
        p_instance_id: instance.id,
        p_item_id: itemId,
        p_checked: checked,
      });
      if (error) throw error;
      await onReload();
    } catch (cause) {
      toast.error(
        cause instanceof Error ? cause.message : "Não foi possível atualizar o checklist.",
      );
    } finally {
      setAlternandoItemId(null);
    }
  }

  function abrirChecklist(instance: Instance) {
    setChecklistInstancia(instance);
    setAnotacoesChecklist(lerAnotacoesChecklist(tenantId, instance.id));
    setEditandoNotaItemId(null);
    setTextoNotaTemp("");
  }

  function iniciarNota(itemId: string, texto: string) {
    setEditandoNotaItemId(itemId);
    setTextoNotaTemp(texto);
  }

  function cancelarNota() {
    setEditandoNotaItemId(null);
    setTextoNotaTemp("");
  }

  function salvarNota(itemId: string) {
    if (!checklistInstancia) return;
    const atualizadas = gravarAnotacaoChecklist(
      tenantId,
      checklistInstancia.id,
      itemId,
      textoNotaTemp,
    );
    setAnotacoesChecklist(atualizadas);
    setEditandoNotaItemId(null);
    setTextoNotaTemp("");
  }

  function removerNota(itemId: string) {
    if (!checklistInstancia) return;
    const atualizadas = gravarAnotacaoChecklist(tenantId, checklistInstancia.id, itemId, "");
    setAnotacoesChecklist(atualizadas);
    if (editandoNotaItemId === itemId) {
      setEditandoNotaItemId(null);
      setTextoNotaTemp("");
    }
  }

  function abrirAvanco(instance: Instance) {
    const passos = instanceStepsByInstance.get(instance.id) ?? [];
    const total = Math.max(passos.length, 1);
    const indice = Math.min(instance.current_step_order, total - 1);
    const passo = passos[indice];
    const itens = passo ? (instanceItemsByStep.get(passo.id) ?? []) : [];
    const bloco = consolidarAnotacoesEtapa(itens, lerAnotacoesChecklist(tenantId, instance.id));
    setAvancar(instance);
    setNotaAvanco(bloco ? `Checklist cumprido com as seguintes observações:\n${bloco}` : "");
    setProximoResponsavel(instance.assigned_to ?? "");
  }

  async function confirmarEscalacao() {
    if (!escalarInstancia || !gestorEscalacao || escalando) return;
    setEscalando(true);
    try {
      const { error } = await db.rpc("escalate_workflow_instance", {
        p_tenant_id: tenantId,
        p_instance_id: escalarInstancia.id,
        p_manager_id: gestorEscalacao,
        ...(notaEscalacao.trim() ? { p_note: notaEscalacao.trim() } : {}),
      });
      if (error) throw error;

      const { error: notifyError } = await db.functions.invoke("notify-workflow-escalation", {
        body: { tenant_id: tenantId, instance_id: escalarInstancia.id },
      });
      if (notifyError) {
        toast.warning("Fluxo escalado, mas o e-mail do gestor não foi enviado.");
      } else {
        toast.success("Fluxo escalado ao gestor.");
      }
      setEscalarInstancia(null);
      setGestorEscalacao("");
      setNotaEscalacao("");
      await onReload();
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : "Não foi possível escalar o fluxo.");
    } finally {
      setEscalando(false);
    }
  }

  if (loading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
        {[1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-52 rounded-2xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Acompanhe os fluxos em execução, a etapa atual e o histórico de movimentações.
        </p>
        {canCreate && (
          <Button
            size="sm"
            onClick={() => abrirIniciar()}
            disabled={templatesAtivos.length === 0}
            title={
              templatesAtivos.length === 0
                ? "Crie e ative um modelo com etapas antes de iniciar um fluxo."
                : undefined
            }
          >
            <Play className="mr-1.5 size-3.5" aria-hidden="true" /> Iniciar fluxo
          </Button>
        )}
      </div>

      {instanceId && (
        <div className="flex items-center justify-between gap-2 rounded-lg border p-3 text-sm">
          <span>Fluxo aberto pela Central de Tarefas ou pelo sino.</span>
          <Button type="button" variant="outline" size="sm" onClick={limparFiltros}>
            Ver todos
          </Button>
        </div>
      )}
      {instances.length > 0 && (
        <div className="space-y-3 rounded-2xl border border-border/70 bg-card/90 p-3 shadow-2xs">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                value={busca}
                onChange={(event) => {
                  setBusca(event.target.value);
                  setPaginaAtual(1);
                }}
                placeholder="Buscar por título, modelo ou vínculo..."
                className="pl-9"
                aria-label="Buscar fluxos"
              />
            </div>
            <Select
              value={filtroStatus}
              onValueChange={(valor) => {
                setFiltroStatus(valor as FiltroStatusInstancia);
                setPaginaAtual(1);
              }}
            >
              <SelectTrigger className="sm:w-44" aria-label="Filtrar por status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos</SelectItem>
                <SelectItem value="em_andamento">Em andamento</SelectItem>
                <SelectItem value="atrasados">Atrasados</SelectItem>
                <SelectItem value="criticos">Críticos (≤ 2 dias)</SelectItem>
                <SelectItem value="concluido">Concluídos</SelectItem>
                <SelectItem value="cancelado">Cancelados</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={filtroResponsavel}
              onValueChange={(valor) => {
                setFiltroResponsavel(valor);
                setPaginaAtual(1);
              }}
            >
              <SelectTrigger className="sm:w-48" aria-label="Filtrar por responsável">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os responsáveis</SelectItem>
                <SelectItem value="nao_atribuido">Não atribuído</SelectItem>
                {(members ?? []).map((membro) => (
                  <SelectItem key={membro.user_id} value={membro.user_id}>
                    {membro.profiles?.full_name || "Membro"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={filtroTipo}
              onValueChange={(valor) => {
                setFiltroTipo(valor as WorkflowEntityType | "todos");
                setPaginaAtual(1);
              }}
            >
              <SelectTrigger className="sm:w-44" aria-label="Filtrar por tipo de vínculo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os tipos</SelectItem>
                {WORKFLOW_ENTITY_TYPES.map((tipo) => (
                  <SelectItem key={tipo.id} value={tipo.id}>
                    {tipo.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {temFiltroAtivo && (
              <Button type="button" size="sm" variant="ghost" onClick={limparFiltros}>
                <X className="mr-1.5 size-3.5" aria-hidden="true" /> Limpar
              </Button>
            )}
          </div>
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            Exibindo {indiceInicio}–{indiceFim} de {totalItens} fluxo(s)
            {temFiltroAtivo && (
              <Badge variant="outline" className="rounded-full text-[10px]">
                filtrados
              </Badge>
            )}
          </p>
        </div>
      )}

      {instances.length === 0 ? (
        <EmptyState
          icon={GitBranch}
          title="Nenhum fluxo em execução"
          description="Inicie um fluxo a partir de um modelo ativo para acompanhar etapas, responsáveis e prazos."
          {...(canCreate && templatesAtivos.length > 0
            ? {
                action: {
                  label: "Iniciar fluxo",
                  onClick: () => abrirIniciar(),
                  icon: Play,
                },
              }
            : {})}
        />
      ) : totalItens === 0 ? (
        <EmptyState
          icon={Search}
          title="Nenhum fluxo encontrado"
          description="Tente ajustar os filtros ou o termo de busca."
          action={{ label: "Limpar filtros", onClick: limparFiltros, icon: X }}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {itensPaginados.map((instance) => {
              const passos = instanceStepsByInstance.get(instance.id) ?? [];
              const total = Math.max(passos.length, 1);
              const indice = Math.min(instance.current_step_order, total - 1);
              const passoAtual = passos[indice]?.name ?? "Etapa";
              const percentual = Math.round(((indice + 1) / total) * 100);
              const emAndamento = instance.status === "em_andamento";
              const sla = calcularSlaInstancia(
                instance,
                hoje,
                5,
                passos[indice]?.entered_at ?? null,
              );
              const passo = passos[indice];
              const itensChecklist = passo ? (instanceItemsByStep.get(passo.id) ?? []) : [];
              const marcados = checksPorInstancia.get(instance.id) ?? new Set<string>();
              const itensMarcados = itensChecklist.filter((item) => marcados.has(item.id)).length;
              const pendentes = itensChecklist.filter(
                (item) => item.is_required && !marcados.has(item.id),
              ).length;
              const rota = rotaVinculo(instance);

              return (
                <Card
                  key={instance.id}
                  className="flex flex-col justify-between rounded-2xl border border-border/70 bg-card/90 shadow-2xs transition-all duration-200 hover:border-primary/40 hover:shadow-xs"
                >
                  <CardHeader className="pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <CardTitle className="text-base font-semibold tracking-tight">
                          {instance.title}
                        </CardTitle>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {instance.template_name} · {rotuloTipoEntidade(instance.entity_type)}
                        </p>
                      </div>
                      <Badge
                        variant="outline"
                        className={`shrink-0 rounded-full text-[11px] ${
                          instance.status === "concluido"
                            ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            : instance.status === "cancelado"
                              ? "border-border bg-muted text-muted-foreground"
                              : "border-primary/30 bg-primary/10 text-primary"
                        }`}
                      >
                        {ROTULO_STATUS[instance.status] ?? instance.status}
                      </Badge>
                    </div>
                    {instance.entity_label && (
                      <p className="mt-1.5 line-clamp-1 text-xs text-muted-foreground">
                        Vinculado a:{" "}
                        <span className="text-foreground">{instance.entity_label}</span>
                      </p>
                    )}
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-1.5 text-foreground">
                          <Workflow className="size-3.5 text-primary" aria-hidden="true" />
                          {passoAtual}
                        </span>
                        <span className="tabular-nums text-muted-foreground">
                          {indice + 1}/{total}
                        </span>
                      </div>
                      <Progress value={percentual} className="h-1.5" />
                    </div>

                    <div className="space-y-1 text-[11px] text-muted-foreground">
                      <p>
                        Responsável:{" "}
                        <span className="text-foreground">{nomeMembro(instance.assigned_to)}</span>
                      </p>
                      <p className="flex flex-wrap items-center gap-1.5">
                        <CalendarClock className="size-3.5" aria-hidden="true" />
                        {instance.due_date
                          ? `Prazo: ${formatarData(instance.due_date)}`
                          : "Sem prazo"}
                        {emAndamento && (
                          <Badge
                            variant="outline"
                            className={`ml-1 rounded-full text-[10px] ${SLA_CLASSES[sla.nivel]}`}
                          >
                            {sla.rotulo}
                          </Badge>
                        )}
                        {instance.escalated_at && (
                          <Badge
                            variant="outline"
                            className="ml-1 rounded-full border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                          >
                            Escalado
                          </Badge>
                        )}
                      </p>
                      {emAndamento && (
                        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <Timer className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>
                            {sla.diasNaEtapa === 0
                              ? "Iniciou esta etapa hoje"
                              : `Nesta etapa há ${sla.diasNaEtapa} dia${sla.diasNaEtapa === 1 ? "" : "s"}`}
                          </span>
                          {sla.alertaGargalo && (
                            <Badge
                              variant="outline"
                              className="ml-1 border-amber-500/30 bg-amber-500/10 text-[10px] text-amber-700 dark:text-amber-300"
                              title="Esta etapa está parada há 5 dias ou mais."
                            >
                              Gargalo
                            </Badge>
                          )}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-3">
                      {canOperate && emAndamento && (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={pendentes > 0}
                            title={
                              pendentes > 0
                                ? "Conclua o checklist da etapa antes de avançar."
                                : undefined
                            }
                            onClick={() => abrirAvanco(instance)}
                          >
                            {indice + 1 >= total ? (
                              <>
                                <CheckCircle2 className="mr-1.5 size-3.5" aria-hidden="true" />
                                Concluir
                              </>
                            ) : (
                              <>
                                <Send className="mr-1.5 size-3.5" aria-hidden="true" />
                                Avançar
                              </>
                            )}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            className="text-destructive hover:text-destructive"
                            onClick={() => {
                              setCancelar(instance);
                              setNotaCancelamento("");
                            }}
                          >
                            <Ban className="mr-1.5 size-3.5" aria-hidden="true" />
                            Cancelar
                          </Button>
                        </>
                      )}
                      {canOperate && emAndamento && sla.alertaGargalo && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-amber-500/40 text-amber-700 hover:bg-amber-500/10 dark:text-amber-300"
                          onClick={() => {
                            setEscalarInstancia(instance);
                            setGestorEscalacao("");
                            setNotaEscalacao("");
                          }}
                        >
                          <ShieldAlert className="mr-1.5 size-3.5" aria-hidden="true" />
                          Escalar
                        </Button>
                      )}
                      {itensChecklist.length > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className={
                            pendentes > 0 ? "text-amber-600 dark:text-amber-400" : undefined
                          }
                          onClick={() => abrirChecklist(instance)}
                        >
                          <ClipboardCheck className="mr-1.5 size-3.5" aria-hidden="true" />
                          Checklist {itensMarcados}/{itensChecklist.length}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void abrirHistorico(instance)}
                      >
                        <History className="mr-1.5 size-3.5" aria-hidden="true" />
                        Histórico
                      </Button>
                      {rota && (
                        <Button size="sm" variant="ghost" asChild>
                          <Link to={rota.to as never} search={(rota.search ?? {}) as never}>
                            <ExternalLink className="mr-1.5 size-3.5" aria-hidden="true" />
                            Abrir registro
                          </Link>
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {totalPaginas > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-xs text-muted-foreground">
                Página {paginaAtual} de {totalPaginas}
              </p>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={paginaAtual <= 1}
                  onClick={() => setPaginaAtual((atual) => Math.max(1, atual - 1))}
                >
                  <ChevronLeft className="mr-1 size-3.5" aria-hidden="true" /> Anterior
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={paginaAtual >= totalPaginas}
                  onClick={() => setPaginaAtual((atual) => Math.min(totalPaginas, atual + 1))}
                >
                  Próxima <ChevronRight className="ml-1 size-3.5" aria-hidden="true" />
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <Dialog open={iniciarAberto} onOpenChange={(aberto) => !salvando && setIniciarAberto(aberto)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Iniciar fluxo</DialogTitle>
            <DialogDescription>
              Escolha o modelo, identifique o registro e defina o responsável pela etapa atual.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="instancia-modelo">Modelo de fluxo</Label>
              <Select
                value={templateId}
                onValueChange={(valor) => {
                  setTemplateId(valor);
                  setEntityId("");
                }}
              >
                <SelectTrigger id="instancia-modelo">
                  <SelectValue placeholder="Selecione um modelo ativo" />
                </SelectTrigger>
                <SelectContent>
                  {templatesAtivos.map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="instancia-titulo">Identificação do fluxo</Label>
              <Input
                id="instancia-titulo"
                value={titulo}
                maxLength={200}
                onChange={(event) => setTitulo(event.target.value)}
                placeholder="Ex.: Aquisição de material de escritório"
              />
            </div>

            {templateSelecionado && tipoEntidade !== "outro" && (
              <div className="space-y-1.5">
                <Label htmlFor="instancia-entidade">
                  {tipoEntidade === "processo"
                    ? "Processo vinculado"
                    : tipoEntidade === "contrato"
                      ? "Contrato / Ata vinculado"
                      : tipoEntidade === "fornecedor"
                        ? "Fornecedor vinculado"
                        : "Documento vinculado"}
                </Label>
                <Select value={entityId} onValueChange={setEntityId}>
                  <SelectTrigger id="instancia-entidade">
                    <SelectValue
                      placeholder={
                        carregandoEntidades ? "Carregando registros…" : "Opcional — sem vínculo"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {(opcoesEntidades[tipoEntidade] ?? []).map((opcao) => (
                      <SelectItem key={opcao.id} value={opcao.id}>
                        {opcao.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[11px] text-muted-foreground">
                  Opcional. O vínculo ajuda a localizar o fluxo e a abrir o registro.
                </p>
              </div>
            )}

            {templateSelecionado && tipoEntidade === "outro" && (
              <div className="space-y-1.5">
                <Label htmlFor="instancia-entidade-livre">Referência (opcional)</Label>
                <Input
                  id="instancia-entidade-livre"
                  value={entityLabelLivre}
                  maxLength={200}
                  onChange={(event) => setEntityLabelLivre(event.target.value)}
                  placeholder="Ex.: Chamado nº 1234"
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Responsável pela etapa</Label>
                <AssigneeSelect
                  label="Responsável pela etapa"
                  members={members}
                  value={assignedTo || null}
                  onChange={(valor) => setAssignedTo(valor)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="instancia-prazo">Prazo (opcional)</Label>
                <Input
                  id="instancia-prazo"
                  type="date"
                  value={dueDate}
                  onChange={(event) => setDueDate(event.target.value)}
                />
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setIniciarAberto(false)}
              disabled={salvando}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={() => void iniciarFluxo()}
              disabled={salvando || !templateSelecionado}
            >
              {salvando && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              Iniciar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(avancar)}
        onOpenChange={(aberto) => !aberto && !avancando && setAvancar(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {avancar ? `Movimentar: ${avancar.title}` : "Movimentar fluxo"}
            </DialogTitle>
            <DialogDescription>
              Registre uma observação e, se necessário, defina o responsável pela próxima etapa.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="avanco-nota">Observação (opcional)</Label>
              <Textarea
                id="avanco-nota"
                value={notaAvanco}
                maxLength={2000}
                rows={2}
                onChange={(event) => setNotaAvanco(event.target.value)}
                placeholder="Ex.: Documentação conferida e encaminhada ao setor responsável."
              />
            </div>
            <div className="space-y-1.5">
              <Label>Responsável pela próxima etapa</Label>
              <AssigneeSelect
                label="Responsável pela próxima etapa"
                members={members}
                value={proximoResponsavel || null}
                onChange={(valor) => setProximoResponsavel(valor)}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setAvancar(null)}
              disabled={avancando}
            >
              Voltar
            </Button>
            <Button type="button" onClick={() => void confirmarAvanco()} disabled={avancando}>
              {avancando && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(cancelar)}
        onOpenChange={(aberto) => !aberto && !cancelando && setCancelar(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancelar fluxo</DialogTitle>
            <DialogDescription>
              O fluxo “{cancelar?.title}” será encerrado como cancelado. O histórico é preservado.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label htmlFor="cancelamento-nota">Motivo (opcional)</Label>
            <Textarea
              id="cancelamento-nota"
              value={notaCancelamento}
              maxLength={2000}
              rows={2}
              onChange={(event) => setNotaCancelamento(event.target.value)}
            />
          </div>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setCancelar(null)}
              disabled={cancelando}
            >
              Voltar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void confirmarCancelamento()}
              disabled={cancelando}
            >
              {cancelando && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              Cancelar fluxo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(historico)} onOpenChange={(aberto) => !aberto && setHistorico(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Histórico do fluxo</DialogTitle>
            <DialogDescription>{historico?.title}</DialogDescription>
          </DialogHeader>
          {carregandoEventos ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <Skeleton key={i} className="h-12 w-full rounded-lg" />
              ))}
            </div>
          ) : erroEventos ? (
            <p className="text-sm text-destructive">{erroEventos}</p>
          ) : eventos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Nenhum evento registrado.</p>
          ) : (
            <ol className="space-y-2">
              {eventos.map((evento) => (
                <li
                  key={evento.id}
                  className="rounded-lg border border-border/70 bg-muted/20 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {ROTULO_EVENTO[evento.event_type] ?? evento.event_type}
                    </span>
                    <span className="text-muted-foreground">
                      {new Date(evento.created_at).toLocaleString("pt-BR")}
                    </span>
                  </div>
                  <p className="mt-1 text-muted-foreground">
                    {evento.actor_id ? nomeMembro(evento.actor_id) : "Sistema"}
                    {evento.from_step_order !== null && evento.to_step_order !== null
                      ? ` · etapa ${evento.from_step_order + 1} → ${evento.to_step_order + 1}`
                      : ""}
                  </p>
                  {evento.note && <p className="mt-1 text-foreground">{evento.note}</p>}
                </li>
              ))}
            </ol>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(escalarInstancia)}
        onOpenChange={(aberto) => {
          if (aberto || escalando) return;
          setEscalarInstancia(null);
          setGestorEscalacao("");
          setNotaEscalacao("");
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Escalar gargalo</DialogTitle>
            <DialogDescription>
              Encaminhe o fluxo “{escalarInstancia?.title}” ao gestor para destravar a etapa parada.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Gestor responsável</Label>
              <AssigneeSelect
                label="Gestor responsável"
                members={members}
                value={gestorEscalacao || null}
                onChange={(valor) => setGestorEscalacao(valor)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="escalacao-nota">Observação (opcional)</Label>
              <Textarea
                id="escalacao-nota"
                value={notaEscalacao}
                maxLength={2000}
                rows={2}
                placeholder="Ex.: Etapa parada há 8 dias aguardando parecer."
                onChange={(event) => setNotaEscalacao(event.target.value)}
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEscalarInstancia(null)}
              disabled={escalando}
            >
              Voltar
            </Button>
            <Button
              type="button"
              onClick={() => void confirmarEscalacao()}
              disabled={escalando || !gestorEscalacao}
            >
              {escalando && <Loader2 className="mr-1.5 size-4 animate-spin" aria-hidden="true" />}
              Escalar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(checklistInstancia)}
        onOpenChange={(aberto) => {
          if (aberto || alternandoItemId) return;
          setChecklistInstancia(null);
          setEditandoNotaItemId(null);
          setTextoNotaTemp("");
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Checklist da etapa</DialogTitle>
            <DialogDescription>
              {checklistInstancia?.title} · conclua os itens obrigatórios para avançar.
            </DialogDescription>
          </DialogHeader>
          {(() => {
            if (!checklistInstancia) return null;
            const passos = instanceStepsByInstance.get(checklistInstancia.id) ?? [];
            const total = Math.max(passos.length, 1);
            const indice = Math.min(checklistInstancia.current_step_order, total - 1);
            const passo = passos[indice];
            const itens = passo ? (instanceItemsByStep.get(passo.id) ?? []) : [];
            const marcados = checksPorInstancia.get(checklistInstancia.id) ?? new Set<string>();
            const editavel =
              canOperate && checklistInstancia.status === "em_andamento" && Boolean(passo);

            if (!passo || itens.length === 0) {
              return (
                <p className="text-sm text-muted-foreground">
                  Esta etapa não possui itens de checklist.
                </p>
              );
            }

            return (
              <ul className="space-y-2">
                {itens.map((item) => {
                  const marcado = marcados.has(item.id);
                  const alternando = alternandoItemId === item.id;
                  const anotacao = anotacoesChecklist[item.id];
                  return (
                    <li
                      key={item.id}
                      className="flex items-start gap-2 rounded-lg border border-border/70 bg-muted/20 p-3"
                    >
                      <input
                        type="checkbox"
                        id={`checklist-${item.id}`}
                        className="mt-0.5 size-4 accent-primary"
                        checked={marcado}
                        disabled={!editavel || alternando}
                        onChange={(event) =>
                          void alternarItem(checklistInstancia, item.id, event.target.checked)
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <label
                          htmlFor={`checklist-${item.id}`}
                          className="cursor-pointer text-sm text-foreground"
                        >
                          {item.name}
                          {item.is_required && (
                            <span className="ml-1 text-[10px] text-destructive">obrigatório</span>
                          )}
                        </label>

                        {editandoNotaItemId === item.id ? (
                          <div className="mt-2 space-y-1.5">
                            <Textarea
                              value={textoNotaTemp}
                              maxLength={300}
                              rows={2}
                              aria-label={`Observação do item ${item.name}`}
                              placeholder="Observação ou justificativa (até 300 caracteres)"
                              onChange={(event) => setTextoNotaTemp(event.target.value)}
                            />
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10px] text-muted-foreground">
                                {textoNotaTemp.length}/300
                              </span>
                              <div className="flex gap-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={cancelarNota}
                                >
                                  Cancelar
                                </Button>
                                <Button type="button" size="sm" onClick={() => salvarNota(item.id)}>
                                  <Check className="mr-1 size-3.5" aria-hidden="true" />
                                  Salvar
                                </Button>
                              </div>
                            </div>
                          </div>
                        ) : anotacao ? (
                          <div className="mt-1 flex items-start gap-2">
                            <p className="flex-1 rounded border border-border/40 bg-muted/50 p-1.5 text-xs italic text-muted-foreground">
                              "{anotacao.texto}"
                            </p>
                            <div className="flex shrink-0 gap-0.5">
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6"
                                aria-label="Editar observação"
                                onClick={() => iniciarNota(item.id, anotacao.texto)}
                              >
                                <Pencil className="size-3" aria-hidden="true" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                className="size-6 text-destructive hover:text-destructive"
                                aria-label="Remover observação"
                                onClick={() => removerNota(item.id)}
                              >
                                <X className="size-3" aria-hidden="true" />
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                      {editandoNotaItemId !== item.id && (
                        <Button
                          type="button"
                          size="icon"
                          variant="ghost"
                          className="size-7 shrink-0"
                          aria-label={anotacao ? "Editar observação" : "Adicionar observação"}
                          title={anotacao ? "Editar observação" : "Adicionar observação"}
                          onClick={() => iniciarNota(item.id, anotacao?.texto ?? "")}
                        >
                          {anotacao ? (
                            <MessageSquare className="size-3.5" aria-hidden="true" />
                          ) : (
                            <MessageSquarePlus className="size-3.5" aria-hidden="true" />
                          )}
                        </Button>
                      )}
                      {alternando && (
                        <Loader2
                          className="size-3.5 animate-spin text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
            );
          })()}
        </DialogContent>
      </Dialog>

      <p className="flex items-center gap-2 px-1 text-[11px] text-muted-foreground">
        <Plus className="size-3.5" aria-hidden="true" />
        Fluxos concluídos e cancelados permanecem no histórico para auditoria.
      </p>
    </div>
  );
}
