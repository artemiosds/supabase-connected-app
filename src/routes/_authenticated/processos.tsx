import { RecordAiAction } from "@/components/ai/record-ai-action";
import { ListPagination } from "@/components/list-pagination";
import { useProcessSummaries, type ProcessSummary } from "@/hooks/use-process-page";
import {
  correspondeFiltroRapido,
  filtrarProcessosBase,
  ordenarProcessos,
  profissionaisDosProcessos,
  resumirWorkflow,
  type FiltroRapidoProcesso,
  type OrdenacaoProcesso,
} from "@/lib/process-workflow-board";
import { useTestDataVisibility } from "@/hooks/use-test-data-visibility";
import { useProcessCapabilities } from "@/hooks/use-process-capabilities";
import {
  motivoSemPermissaoProcesso,
  permissaoParaAvancarDe,
  permissaoParaChecklistDe,
  temPermissaoProcesso,
} from "@/lib/process-permissions";
import { alertasDosProcessos, painelDaEquipe, type EventoEquipeProcesso } from "@/lib/process-team";
import { TestDataVisibilityToggle } from "@/components/test-data-visibility";
import { isTestProcess, partitionTestData } from "@/lib/test-data-visibility";
import { StageTransitionDialog } from "@/components/procurement/stage-transition-dialog";
import { ProcessWorkflowCockpit } from "@/components/procurement/process-workflow-cockpit";
import { ProcessEvidencePanel } from "@/components/procurement/process-evidence-panel";
import {
  bloqueiosProvaProcesso,
  EVIDENCIA_VAZIA,
  itensBaixaveisPorDocumentos,
  type EvidenciaProcesso,
  type TipoExcecaoProcesso,
} from "@/lib/process-evidence";
import {
  acaoPrincipalProcesso,
  motivoBloqueioConclusaoProcesso,
  nomeEtapa,
} from "@/lib/process-detail-workflow";
import { AnnualDemandPanel } from "@/components/annual-demand-panel";
import { AssigneeSelect, useAssignees } from "@/components/assignee-select";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { indexProcessChecklist } from "@/lib/process-checklist-index";
import { mensagemConflitoEdicao } from "@/lib/optimistic-lock";
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Columns3,
  List,
  Loader2,
  Plus,
  ClipboardList,
  Search,
  FileText,
  HandHelping,
  Printer,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { ReportExportActions } from "@/components/reports/report-export-actions";
import { imprimirRelatorio, type CsvColumn } from "@/lib/csv-export";
import { carregarTodasAsPaginas, db, bancoNaoConfigurado } from "@/lib/db";
import { isMissingSchemaError } from "@/lib/schema-fallback";
import { isCommercialModuleEnabled } from "@/lib/commercial-access";
import { useTenant } from "@/hooks/use-tenant";
import { useAuth } from "@/hooks/use-auth";
import {
  dataHojeLocalISO,
  ETAPAS,
  etapaAnteriorAplicavel,
  etapasAplicaveisProcesso,
  formatarData,
  formatarMoeda,
  MODALIDADES,
  nomeEtapaModalidade,
  proximaEtapaAplicavel,
  type EtapaId,
} from "@/lib/contratacao";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  type ProcessView,
  isProcessView,
  type Processo,
  type Item,
  comEtapaValida,
  corPrioridade,
} from "@/components/procurement/process-route-types";
import {
  HistoricoPassagensProcesso,
  DocumentosVinculados,
} from "@/components/procurement/process-linked-documents";
import { DadosEstruturados } from "@/components/procurement/process-structured-data";
import { NovoProcesso } from "@/components/procurement/new-process-dialog";

export const Route = createFileRoute("/_authenticated/processos")({
  head: () => ({
    meta: [
      { title: "Processos de contratação — Primus Gestão" },
      {
        name: "description",
        content: "Esteira de processos: DFD, ETP, riscos, Termo de Referência, pesquisa e parecer.",
      },
    ],
  }),
  component: Processos,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["processo"] === "string" && search["processo"].length > 0
      ? { processo: search["processo"] }
      : {}),
    ...(isProcessView(search["visao"]) ? { visao: search["visao"] } : {}),
    ...(search["novo"] === "dfd" ? { novo: "dfd" as const } : {}),
    ...(search["voltar"] === "pendencias" ? { voltar: "pendencias" as const } : {}),
    ...(search["etapa"] === "atual" ? { etapa: "atual" as const } : {}),
    ...(search["fila"] === "comigo" ? { fila: "comigo" as const } : {}),
  }),
});

function Processos() {
  const { selecionado } = useTenant();
  const { session } = useAuth();
  return <ProcessosSecretaria key={JSON.stringify([selecionado?.id, session?.user.id])} />;
}

function ProcessosSecretaria() {
  const navigate = useNavigate();
  const { selecionado } = useTenant();
  const { session } = useAuth();
  const {
    processo: processoParam,
    visao: visaoParam,
    novo: novoParam,
    etapa: etapaParam,
    fila: filaParam,
  } = Route.useSearch();
  const navigateView = Route.useNavigate();
  const userId = session?.user.id ?? "";
  const [aberto, setAberto] = useState<Processo | null>(null);

  const [revision, setRevision] = useState(0);
  const [itens, setItens] = useState<Item[]>([]);
  const { capabilities: procCaps, fonte: procCapsFonte } = useProcessCapabilities(selecionado?.id);
  const docCaps = {
    can_create: procCaps?.create ?? false,
    can_update: Boolean(
      procCaps && (procCaps.transition || procCaps.opinion || procCaps.authorize),
    ),
  };
  const [salvandoEtapaId, setSalvandoEtapaId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pendente, setPendente] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Fase 1 do workflow: lista de gestão é a entrada; quadro continua a um clique.
  // Link antigo com ?visao=kanban continua respeitado.
  const [visao, setVisao] = useState<ProcessView>(visaoParam ?? "lista");
  useEffect(() => {
    setVisao(visaoParam ?? "lista");
  }, [visaoParam]);
  const [novo, setNovo] = useState(false);
  const [novoViaDfd, setNovoViaDfd] = useState(false);
  const [abertoId, setAbertoId] = useState<string | null>(null);
  const processoParamRef = useRef<string | null>(null);
  const [devolvendoProcesso, setDevolvendoProcesso] = useState<{
    processo: Processo;
    destino: EtapaId;
  } | null>(null);
  const [motivoDevolucao, setMotivoDevolucao] = useState("");
  const [responsavelDevolucao, setResponsavelDevolucao] = useState<string | null>(null);
  const [prazoDevolucao, setPrazoDevolucao] = useState("");
  const acaoLockRef = useRef(false);
  const etapaOriginalRef = useRef<
    Map<string, { responsible_name: string | null; due_date: string | null }>
  >(new Map());
  const members = useAssignees(abertoId || novo ? selecionado?.id : undefined);
  const [dadosAbertos, setDadosAbertos] = useState(false);
  const [transicaoAberta, setTransicaoAberta] = useState(false);
  const [totalItensProcurement, setTotalItensProcurement] = useState(0);
  const [totalDotacoes, setTotalDotacoes] = useState(0);
  const [itensSemPrecoAprovado, setItensSemPrecoAprovado] = useState(0);
  const [docsAssinadosTipos, setDocsAssinadosTipos] = useState<string[]>([]);
  const [evidenciaIndisponivel, setEvidenciaIndisponivel] = useState(false);
  const [contratosVinculadosCount, setContratosVinculadosCount] = useState(0);
  const [excecoesProcesso, setExcecoesProcesso] = useState<TipoExcecaoProcesso[]>([]);
  useEffect(() => {
    let ativo = true;
    if (!abertoId || !selecionado?.id) {
      setTotalItensProcurement(0);
      setTotalDotacoes(0);
      setItensSemPrecoAprovado(0);
      setDocsAssinadosTipos([]);
      setContratosVinculadosCount(0);
      setExcecoesProcesso([]);
      return;
    }
    const tenantId = selecionado.id;
    Promise.all([
      db
        .from("procurement_items")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .eq("process_id", abertoId)
        .eq("is_active", true),
      db
        .from("procurement_budget_allocations")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .eq("process_id", abertoId),
      db
        .from("procurement_price_approvals")
        .select("procurement_item_id", { count: "exact", head: true })
        .eq("status", "approved")
        .eq("tenant_id", tenantId)
        .eq("process_id", abertoId),
      db
        .from("generated_documents")
        .select("document_type, status")
        .eq("tenant_id", tenantId)
        .eq("process_id", abertoId)
        .eq("status", "signed"),
      db
        .from("contracts")
        .select("id", { count: "exact", head: true })
        .eq("tenant_id", tenantId)
        .eq("process_id", abertoId)
        .neq("status", "arquivado"),
      db
        .from("process_stage_exceptions" as never)
        .select("kind")
        .eq("tenant_id", tenantId)
        .eq("process_id", abertoId),
    ]).then(([itemsRes, dotacoesRes, approvalsRes, docsRes, contratosRes, excecoesRes]) => {
      if (!ativo) return;
      const totalItems = itemsRes.error ? 0 : (itemsRes.count ?? 0);
      const totalApprovals = approvalsRes.error ? 0 : (approvalsRes.count ?? 0);
      setTotalItensProcurement(totalItems);
      setTotalDotacoes(dotacoesRes.error ? 0 : (dotacoesRes.count ?? 0));
      setItensSemPrecoAprovado(Math.max(0, totalItems - totalApprovals));
      setDocsAssinadosTipos(
        !docsRes.error && docsRes.data
          ? docsRes.data.map((d) => d.document_type ?? "").filter(Boolean)
          : [],
      );
      setContratosVinculadosCount(contratosRes.error ? 0 : (contratosRes.count ?? 0));
      setExcecoesProcesso(
        !excecoesRes.error && excecoesRes.data
          ? (excecoesRes.data as unknown as { kind: TipoExcecaoProcesso }[]).map((e) => e.kind)
          : [],
      );
    });
    return () => {
      ativo = false;
    };
  }, [abertoId, selecionado?.id, dadosAbertos]);
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "em_andamento" | "concluido">("todos");
  const [filtroEtapa, setFiltroEtapa] = useState<"todas" | EtapaId>("todas");
  const [filtroModalidade, setFiltroModalidade] = useState("todas");
  const [filtroRapido, setFiltroRapido] = useState<FiltroRapidoProcesso>(
    filaParam === "comigo" ? "comigo" : "todos",
  );
  const [filtroProfissional, setFiltroProfissional] = useState("todos");
  const [ordenacao, setOrdenacao] = useState<OrdenacaoProcesso>("prazo");
  const [paginaLista, setPaginaLista] = useState(1);
  const { showTestData, setShowTestData } = useTestDataVisibility();
  const [tenantCarregadoId, setTenantCarregadoId] = useState<string | null>(null);
  const requisicaoRef = useRef(0);

  const carregar = useCallback(async () => {
    const requisicaoAtual = ++requisicaoRef.current;
    const tenantId = selecionado?.id;

    // Não exibe dados da Secretaria anterior enquanto a nova consulta carrega.
    setTenantCarregadoId(null);
    setAberto(null);
    setItens([]);
    setRevision((current) => current + 1);
    setErro(null);
    setPendente(false);

    if (!tenantId) {
      setTenantCarregadoId(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      if (requisicaoAtual !== requisicaoRef.current) return;
      setTenantCarregadoId(tenantId);
    } catch (error) {
      if (requisicaoAtual !== requisicaoRef.current) return;
      const message = error instanceof Error ? error.message : String(error);
      if (bancoNaoConfigurado(message)) setPendente(true);
      else setErro(message);
      setTenantCarregadoId(tenantId);
    } finally {
      if (requisicaoAtual === requisicaoRef.current) setLoading(false);
    }
  }, [selecionado?.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    if (!processoParam) {
      processoParamRef.current = null;
      return;
    }
    if (processoParamRef.current === processoParam) return;
    processoParamRef.current = processoParam;
    setAbertoId(processoParam);
    void navigateView({
      search: ({ processo: _processo, ...previous }) => previous,
      replace: true,
    });
  }, [processoParam, navigateView]);

  useEffect(() => {
    setAberto(null);
    setItens([]);
    if (!abertoId || !tenantCarregadoId || loading) return;
    const controller = new AbortController();
    const { signal } = controller;
    const buscarProcesso = async () => {
      const base =
        "id,number,title,description,modality,stage,status,priority,requesting_unit,responsible_name,responsible_user_id,estimated_value,due_date,updated_at";
      const comProva = await db
        .from("procurement_processes")
        .select(
          `${base},publication_channel,publication_reference,publication_date,result_supplier_id,result_supplier_name,result_value,result_date,result_notes`,
        )
        .eq("tenant_id", tenantCarregadoId)
        .eq("id", abertoId)
        .neq("status", "arquivado")
        .abortSignal(signal)
        .single();
      if (!comProva.error && comProva.data) {
        const d = comProva.data as unknown as Record<string, unknown>;
        return {
          data: {
            ...comProva.data,
            evidencia: {
              publication_channel: (d["publication_channel"] as string | null) ?? null,
              publication_reference: (d["publication_reference"] as string | null) ?? null,
              publication_date: (d["publication_date"] as string | null) ?? null,
              result_supplier_id: (d["result_supplier_id"] as string | null) ?? null,
              result_supplier_name: (d["result_supplier_name"] as string | null) ?? null,
              result_value:
                d["result_value"] === null || d["result_value"] === undefined
                  ? null
                  : Number(d["result_value"]),
              result_date: (d["result_date"] as string | null) ?? null,
              result_notes: (d["result_notes"] as string | null) ?? null,
            } satisfies EvidenciaProcesso,
          },
          error: null,
          indisponivel: false,
        };
      }
      if (!isMissingSchemaError(comProva.error, ["publication_channel", "result_value"])) {
        return { data: null, error: comProva.error, indisponivel: false };
      }
      const semProva = await db
        .from("procurement_processes")
        .select(base)
        .eq("tenant_id", tenantCarregadoId)
        .eq("id", abertoId)
        .neq("status", "arquivado")
        .abortSignal(signal)
        .single();
      return {
        data: semProva.data ? { ...semProva.data, evidencia: EVIDENCIA_VAZIA } : null,
        error: semProva.error,
        indisponivel: true,
      };
    };
    void Promise.all([
      buscarProcesso(),
      carregarTodasAsPaginas((inicio, fim) =>
        db
          .from("process_items")
          .select(
            "id,process_id,stage,title,is_done,sort_order,responsible_name,responsible_user_id,due_date,updated_at",
          )
          .eq("tenant_id", tenantCarregadoId)
          .eq("process_id", abertoId)
          .order("sort_order")
          .order("id")
          .range(inicio, fim)
          .abortSignal(signal),
      ),
    ])
      .then(([result, checklist]) => {
        if (signal.aborted) return;
        if (result.error || !result.data)
          throw result.error ?? new Error("Processo não encontrado.");
        setEvidenciaIndisponivel(result.indisponivel);
        const [row] = comEtapaValida([result.data]);
        if (!row) throw new Error("Etapa desconhecida.");
        setItens(comEtapaValida(checklist));
        setAberto(row);
      })
      .catch(() => {
        if (signal.aborted) return;
        setAbertoId(null);
        toast.error("Não foi possível abrir o processo e seu checklist nesta Secretaria.");
      });
    return () => controller.abort();
  }, [abertoId, tenantCarregadoId, loading, revision]);

  useEffect(() => {
    if (novoParam !== "dfd" || loading || !selecionado?.id || tenantCarregadoId !== selecionado.id)
      return;
    if (!pendente && !erro && docCaps.can_create) {
      setNovoViaDfd(true);
      setNovo(true);
    } else {
      toast.error("Não foi possível iniciar a demanda com as permissões atuais.");
    }
    void navigateView({
      search: ({ novo: _novo, ...previous }) => previous,
      replace: true,
    });
  }, [
    novoParam,
    loading,
    selecionado?.id,
    tenantCarregadoId,
    pendente,
    erro,
    docCaps.can_create,
    navigateView,
  ]);

  useEffect(() => {
    if (filaParam === "comigo") setFiltroRapido("comigo");
  }, [filaParam]);

  const checklistIndex = useMemo(() => indexProcessChecklist(itens), [itens]);
  const checklistDoProcesso = (id: string) => checklistIndex.get(id)?.items ?? [];
  const board = useProcessSummaries(selecionado?.id ?? "", userId, revision);
  const todosProcessos = useMemo(() => board.data ?? [], [board.data]);
  const particaoTeste = useMemo(
    () => partitionTestData(todosProcessos, isTestProcess),
    [todosProcessos],
  );
  const processosVisiveis = showTestData ? todosProcessos : particaoTeste.visible;
  const profissionais = useMemo(
    () => profissionaisDosProcessos(processosVisiveis),
    [processosVisiveis],
  );
  const processosBase = useMemo(
    () =>
      filtrarProcessosBase(processosVisiveis, {
        busca,
        status: filtroStatus,
        etapa: filtroEtapa,
        modalidade: filtroModalidade,
        profissional: filtroProfissional,
      }),
    [processosVisiveis, busca, filtroStatus, filtroEtapa, filtroModalidade, filtroProfissional],
  );
  const resumoWorkflow = useMemo(() => resumirWorkflow(processosBase), [processosBase]);
  const eventosEquipe = useQuery({
    queryKey: ["processos-eventos-equipe", selecionado?.id, revision],
    enabled: Boolean(selecionado?.id),
    queryFn: async (): Promise<EventoEquipeProcesso[]> => {
      const linhas = await carregarTodasAsPaginas((inicio, fim) =>
        db
          .from("audit_events")
          .select("id,action,created_at,details,entity_id")
          .eq("tenant_id", selecionado!.id)
          .eq("entity", "procurement_processes")
          .in("action", ["process.stage_advanced", "process.stage_returned"])
          .order("created_at", { ascending: true })
          .range(inicio, fim),
      );
      return linhas.flatMap((linha) => {
        if (!linha.entity_id) return [];
        const d =
          linha.details && typeof linha.details === "object" && !Array.isArray(linha.details)
            ? (linha.details as Record<string, unknown>)
            : {};
        return [
          {
            id: linha.id,
            processId: linha.entity_id,
            action: linha.action,
            created_at: linha.created_at,
            de: typeof d["from_stage"] === "string" ? d["from_stage"] : null,
            para: typeof d["to_stage"] === "string" ? d["to_stage"] : null,
            responsavelSeguinteId:
              typeof d["next_responsible_user_id"] === "string"
                ? d["next_responsible_user_id"]
                : null,
            devolucao: linha.action === "process.stage_returned",
          },
        ];
      });
    },
  });
  const idsVisiveis = useMemo(
    () => new Set(processosVisiveis.map((row) => row.id)),
    [processosVisiveis],
  );
  const eventosVisiveis = useMemo(
    () => (eventosEquipe.data ?? []).filter((evento) => idsVisiveis.has(evento.processId)),
    [eventosEquipe.data, idsVisiveis],
  );
  const equipe = useMemo(
    () => painelDaEquipe(processosVisiveis, eventosVisiveis),
    [processosVisiveis, eventosVisiveis],
  );
  const alertasEquipe = useMemo(
    () => alertasDosProcessos(processosVisiveis, eventosVisiveis),
    [processosVisiveis, eventosVisiveis],
  );
  const contagemRapida = useMemo(
    () => ({
      todos: processosBase.length,
      comigo: processosBase.filter((r) => correspondeFiltroRapido(r, "comigo", userId)).length,
      sem_responsavel: processosBase.filter((r) =>
        correspondeFiltroRapido(r, "sem_responsavel", userId),
      ).length,
      atrasados: processosBase.filter((r) => correspondeFiltroRapido(r, "atrasados", userId))
        .length,
      parados: processosBase.filter((r) => correspondeFiltroRapido(r, "parados", userId)).length,
      vencendo_semana: processosBase.filter((r) =>
        correspondeFiltroRapido(r, "vencendo_semana", userId),
      ).length,
    }),
    [processosBase, userId],
  );
  const processosFiltrados = useMemo(
    () =>
      ordenarProcessos(
        processosBase.filter((r) => correspondeFiltroRapido(r, filtroRapido, userId)),
        ordenacao,
      ),
    [processosBase, filtroRapido, userId, ordenacao],
  );
  const buscando = board.isLoading || board.isFetching;
  const TAMANHO_PAGINA_LISTA = 25;
  const totalPaginasLista = Math.max(
    1,
    Math.ceil(processosFiltrados.length / TAMANHO_PAGINA_LISTA),
  );
  const paginaAtualLista = Math.min(paginaLista, totalPaginasLista);
  const processosPagina = processosFiltrados.slice(
    (paginaAtualLista - 1) * TAMANHO_PAGINA_LISTA,
    paginaAtualLista * TAMANHO_PAGINA_LISTA,
  );
  useEffect(() => {
    setPaginaLista(1);
  }, [
    busca,
    filtroStatus,
    filtroEtapa,
    filtroModalidade,
    filtroRapido,
    filtroProfissional,
    ordenacao,
    visao,
    showTestData,
  ]);
  // Deep link para processo de teste liga a exibição, como nas outras telas.
  useEffect(() => {
    if (aberto && isTestProcess(aberto) && !showTestData) setShowTestData(true);
  }, [aberto, showTestData, setShowTestData]);
  const etapasBase = filtroEtapa === "todas" ? ETAPAS : ETAPAS.filter((e) => e.id === filtroEtapa);
  // Quadro: etapas com trabalho primeiro (ordem do fluxo entre elas), vazias depois.
  const etapasVisiveis = [...etapasBase].sort((a, b) => {
    const ca = processosFiltrados.filter((r) => r.stage === a.id).length;
    const cb = processosFiltrados.filter((r) => r.stage === b.id).length;
    return Number(cb > 0) - Number(ca > 0);
  });
  const filtrosAtivos =
    !!busca.trim() ||
    filtroStatus !== "todos" ||
    filtroEtapa !== "todas" ||
    filtroModalidade !== "todas" ||
    filtroRapido !== "todos" ||
    filtroProfissional !== "todos";
  const limparFiltros = () => {
    setBusca("");
    setFiltroStatus("todos");
    setFiltroEtapa("todas");
    setFiltroModalidade("todas");
    setFiltroRapido("todos");
    setFiltroProfissional("todos");
  };

  const colunasRelatorio: CsvColumn<ProcessSummary>[] = [
    { header: "Número", value: (p) => p.number },
    { header: "Objeto", value: (p) => p.title },
    { header: "Modalidade", value: (p) => MODALIDADES[p.modality] ?? p.modality },
    { header: "Etapa", value: (p) => `${p.etapaNumero} de ${p.totalEtapas} — ${p.etapaNome}` },
    { header: "Faltam etapas", value: (p) => p.faltamEtapas },
    {
      header: "Roteiro",
      value: (p) => (p.roteiroLegado ? "Completo (legado)" : "Por modalidade"),
    },
    { header: "Situação", value: (p) => (p.concluido ? "Concluído" : "Em andamento") },
    { header: "Responsável atual", value: (p) => p.responsavelAtualNome },
    { header: "Unidade solicitante", value: (p) => p.requesting_unit },
    { header: "Valor estimado", value: (p) => p.estimated_value },
    { header: "Prazo atual", value: (p) => (p.prazoAtual ? formatarData(p.prazoAtual) : null) },
    {
      header: "Alerta",
      value: (p) =>
        p.concluido
          ? null
          : p.atrasado
            ? "Atrasado"
            : p.semResponsavel
              ? "Sem responsável"
              : p.parado
                ? "Parado"
                : p.venceEstaSemana
                  ? "Vence esta semana"
                  : null,
    },
    { header: "Dias sem atividade", value: (p) => p.diasParado },
    { header: "Próxima providência", value: (p) => p.pendenciaPrincipal },
    { header: "Prioridade", value: (p) => p.priority },
  ];

  async function transicionarEtapa(args: {
    processo: Processo;
    destino: EtapaId;
    responsible_name: string | null;
    responsible_user_id: string | null;
    due_date: string | null;
    note: string | null;
  }): Promise<{ ok: boolean; notaGravada: boolean; erro?: string }> {
    if (!selecionado?.id) return { ok: false, notaGravada: false, erro: "Selecione a Secretaria." };
    const { error } = await db.rpc(
      "transition_process_stage" as never,
      {
        p_tenant_id: selecionado.id,
        p_process_id: args.processo.id,
        p_from_stage: args.processo.stage,
        p_to_stage: args.destino,
        p_next_responsible_user_id: args.responsible_user_id,
        p_next_responsible_name: args.responsible_name,
        p_due_date: args.due_date,
        p_note: args.note,
      } as never,
    );
    if (!error) return { ok: true, notaGravada: true };
    if (!isMissingSchemaError(error, ["transition_process_stage"])) {
      // Antes da migration do roteiro por modalidade, o banco só aceita etapa
      // física vizinha; passagem que pula etapa não aplicável fica bloqueada
      // com aviso honesto, sem fingir que tramitou.
      const pulaEtapa =
        Math.abs(
          ETAPAS.findIndex((e) => e.id === args.destino) -
            ETAPAS.findIndex((e) => e.id === args.processo.stage),
        ) > 1;
      if (pulaEtapa && /vizinha|uma etapa por vez/i.test(error.message)) {
        return {
          ok: false,
          notaGravada: false,
          erro: "Esta passagem pula etapas não aplicáveis à modalidade e depende da migration do roteiro por modalidade, ainda não aplicada no banco.",
        };
      }
      return { ok: false, notaGravada: false, erro: error.message };
    }
    // Degradação honesta antes da migration: tramita como hoje, sem fingir
    // que nota/motivo foram gravados no histórico.
    const { data, error: updateError } = await db
      .from("procurement_processes")
      .update({
        stage: args.destino,
        ...(args.responsible_name !== null ? { responsible_name: args.responsible_name } : {}),
        ...(args.responsible_user_id !== null
          ? { responsible_user_id: args.responsible_user_id }
          : {}),
        ...(args.due_date !== null ? { due_date: args.due_date } : {}),
        updated_by: userId,
      })
      .eq("id", args.processo.id)
      .eq("tenant_id", selecionado.id)
      .eq("stage", args.processo.stage)
      .select("id")
      .maybeSingle();
    if (updateError || !data)
      return {
        ok: false,
        notaGravada: false,
        erro: updateError?.message ?? "A etapa mudou ou não está disponível. Atualize o processo.",
      };
    return { ok: true, notaGravada: false };
  }

  async function moverEtapa(
    p: Processo,
    destino: EtapaId | null,
    extras?: {
      responsible_name: string | null;
      responsible_user_id: string | null;
      due_date: string | null;
      note: string | null;
    },
  ) {
    if (!destino || !selecionado?.id || acaoLockRef.current) return;
    const destinoAnteriorPermissao = etapaAnteriorAplicavel(
      p.modality,
      p.stage,
      checklistDoProcesso(p.id),
    );
    const codigoPermissao =
      destino === destinoAnteriorPermissao
        ? "processes:transition"
        : permissaoParaAvancarDe(p.stage);
    const motivoPermissao = motivoSemPermissaoProcesso(procCaps, codigoPermissao);
    if (motivoPermissao) {
      toast.error(motivoPermissao);
      return;
    }

    const destinoAnterior = etapaAnteriorAplicavel(p.modality, p.stage, checklistDoProcesso(p.id));
    if (destino !== destinoAnterior) {
      const bloqueios = bloqueiosProvaProcesso({
        modalidade: p.modality,
        stage: p.stage,
        destino,
        contexto: {
          evidencia: p.evidencia ?? EVIDENCIA_VAZIA,
          excecoes: excecoesProcesso,
          contratosVinculados: contratosVinculadosCount,
          itensSemPrecoAprovado,
          totalDotacoes,
          evidenciaIndisponivel,
        },
      });
      if (bloqueios.length > 0) {
        toast.error(bloqueios[0]);
        return;
      }
    }
    const pendentes = checklistDoProcesso(p.id).filter(
      (item) => item.stage === p.stage && !item.is_done,
    );
    if (
      destino !== etapaAnteriorAplicavel(p.modality, p.stage, checklistDoProcesso(p.id)) &&
      pendentes.length > 0
    ) {
      toast.error(
        `Conclua os ${pendentes.length} item(ns) pendente(s) de "${nomeEtapaModalidade(p.modality, p.stage)}" antes de avançar.`,
      );
      return;
    }

    acaoLockRef.current = true;
    try {
      const resultado = await transicionarEtapa({
        processo: p,
        destino,
        responsible_name: extras?.responsible_name ?? null,
        responsible_user_id: extras?.responsible_user_id ?? null,
        due_date: extras?.due_date ?? null,
        note: extras?.note ?? null,
      });
      if (!resultado.ok) {
        toast.error(resultado.erro ?? "Não foi possível tramitar o processo.");
        return;
      }
      toast.success(`Processo movido para ${nomeEtapaModalidade(p.modality, destino)}.`);
      if (extras?.note && !resultado.notaGravada)
        toast.warning("A nota/motivo ainda não fica gravada no histórico (aguardando migration).");
      void carregar();
    } finally {
      acaoLockRef.current = false;
    }
  }

  async function alternarItem(item: Item) {
    if (!selecionado?.id || acaoLockRef.current) return;
    const motivoChecklist = motivoSemPermissaoProcesso(
      procCaps,
      permissaoParaChecklistDe(item.stage),
    );
    if (motivoChecklist) {
      toast.error(motivoChecklist);
      return;
    }
    acaoLockRef.current = true;
    try {
      let consultaItem = db
        .from("process_items")
        .update({ is_done: !item.is_done, updated_by: userId })
        .eq("id", item.id)
        .eq("tenant_id", selecionado.id);
      if (item.updated_at) consultaItem = consultaItem.eq("updated_at", item.updated_at);
      const { data: itemAtualizado, error } = await consultaItem.select("id").maybeSingle();
      if (error) {
        toast.error(error.message);
        return;
      }
      if (!itemAtualizado) {
        toast.error(mensagemConflitoEdicao("item do checklist"));
        void carregar();
        return;
      }
      setItens((s) => s.map((x) => (x.id === item.id ? { ...x, is_done: !x.is_done } : x)));
    } finally {
      acaoLockRef.current = false;
    }
  }

  async function assumirProcesso(processo: Processo) {
    if (!selecionado?.id || !userId || !docCaps.can_update || acaoLockRef.current) return;
    acaoLockRef.current = true;
    try {
      const meuNome =
        members?.find((m) => m.user_id === userId)?.profiles?.full_name ??
        processo.responsible_name ??
        null;
      let consultaProcesso = db
        .from("procurement_processes")
        .update({
          responsible_user_id: userId,
          responsible_name: meuNome,
          updated_by: userId,
        })
        .eq("id", processo.id)
        .eq("tenant_id", selecionado.id);
      if (processo.updated_at)
        consultaProcesso = consultaProcesso.eq("updated_at", processo.updated_at);
      const { data: processoAtualizado, error } = await consultaProcesso.select("id").maybeSingle();
      if (error) {
        toast.error(error.message);
        return;
      }
      if (!processoAtualizado) {
        toast.error(mensagemConflitoEdicao("processo"));
        void carregar();
        return;
      }
      setAberto((current) =>
        current?.id === processo.id
          ? { ...current, responsible_user_id: userId, responsible_name: meuNome }
          : current,
      );
      toast.success("Você assumiu a condução atual deste processo.");
    } finally {
      acaoLockRef.current = false;
    }
  }

  async function assumirItemChecklist(item: Item) {
    if (!selecionado?.id || !userId || !docCaps.can_update || acaoLockRef.current) return;
    acaoLockRef.current = true;
    try {
      const meuNome =
        members?.find((m) => m.user_id === userId)?.profiles?.full_name ??
        item.responsible_name ??
        null;
      let consultaAssumir = db
        .from("process_items")
        .update({
          responsible_user_id: userId,
          responsible_name: meuNome,
          updated_by: userId,
        })
        .eq("id", item.id)
        .eq("tenant_id", selecionado.id);
      if (item.updated_at) consultaAssumir = consultaAssumir.eq("updated_at", item.updated_at);
      const { data: itemAssumido, error } = await consultaAssumir.select("id").maybeSingle();
      if (error) {
        toast.error(error.message);
        return;
      }
      if (!itemAssumido) {
        toast.error(mensagemConflitoEdicao("item do checklist"));
        void carregar();
        return;
      }
      setItens((s) =>
        s.map((x) =>
          x.id === item.id ? { ...x, responsible_user_id: userId, responsible_name: meuNome } : x,
        ),
      );
      toast.success("Item do checklist assumido.");
    } finally {
      acaoLockRef.current = false;
    }
  }

  async function sincronizarDocsComChecklist(processId: string) {
    if (!selecionado?.id || !docCaps.can_update || acaoLockRef.current) return;
    const { itens: alvos, documentosSemCorrespondencia } = itensBaixaveisPorDocumentos(
      docsAssinadosTipos,
      checklistDoProcesso(processId),
    );
    if (alvos.length === 0) {
      if (documentosSemCorrespondencia > 0)
        toast.warning(
          "Documento(s) assinado(s) sem item correspondente claro no checklist: nada foi baixado.",
        );
      return;
    }
    acaoLockRef.current = true;
    try {
      const ids = alvos.map((a) => a.id);
      const { error } = await db
        .from("process_items")
        .update({ is_done: true, updated_by: userId })
        .in("id", ids)
        .eq("tenant_id", selecionado.id);
      if (error) {
        toast.error(error.message);
        return;
      }
      const idSet = new Set(ids);
      setItens((s) => s.map((x) => (idSet.has(x.id) ? { ...x, is_done: true } : x)));
      toast.success(
        `${alvos.length} item(ns) correspondente(s) concluído(s) via documento(s) assinado(s).`,
      );
      if (documentosSemCorrespondencia > 0)
        toast.warning(
          `${documentosSemCorrespondencia} documento(s) sem correspondência clara não baixaram item algum.`,
        );
    } finally {
      acaoLockRef.current = false;
    }
  }

  async function salvarResponsavelPrazoEtapa(item: Item) {
    if (!selecionado?.id || !docCaps.can_update) return;
    const orig = etapaOriginalRef.current.get(item.id);
    const cleanResp = item.responsible_name?.trim() || null;
    const cleanDue = item.due_date || null;
    if (orig && orig.responsible_name === cleanResp && orig.due_date === cleanDue) {
      return;
    }
    setSalvandoEtapaId(item.id);
    let consultaEtapa = db
      .from("process_items")
      .update({
        responsible_name: cleanResp,
        due_date: cleanDue,
        updated_by: userId,
      })
      .eq("id", item.id)
      .eq("tenant_id", selecionado.id);
    if (item.updated_at) consultaEtapa = consultaEtapa.eq("updated_at", item.updated_at);
    const { data: etapaAtualizada, error } = await consultaEtapa.select("id").maybeSingle();
    setSalvandoEtapaId(null);
    if (error) {
      toast.error("Não foi possível salvar o responsável e o prazo da etapa.");
      void carregar();
      return;
    }
    if (!etapaAtualizada) {
      // Conflito: mantém o digitado na tela, sem recarregar por cima.
      toast.error(mensagemConflitoEdicao("item do checklist"));
      return;
    }
    etapaOriginalRef.current.set(item.id, { responsible_name: cleanResp, due_date: cleanDue });
    toast.success("Responsável e prazo da etapa salvos.");
  }

  async function concluir(p: Processo) {
    if (!selecionado?.id || acaoLockRef.current) return;
    const motivoConcluir = motivoSemPermissaoProcesso(procCaps, "processes:transition");
    if (motivoConcluir) {
      toast.error(motivoConcluir);
      return;
    }
    const pendentes = checklistDoProcesso(p.id).filter((item) => !item.is_done);
    if (pendentes.length > 0) {
      toast.error(
        `Não é possível concluir: ainda existem ${pendentes.length} item(ns) pendente(s) no checklist.`,
      );
      return;
    }

    acaoLockRef.current = true;
    try {
      let consultaConcluir = db
        .from("procurement_processes")
        .update({ status: "concluido", updated_by: userId })
        .eq("id", p.id)
        .eq("tenant_id", selecionado.id)
        .eq("stage", p.stage);
      if (p.updated_at) consultaConcluir = consultaConcluir.eq("updated_at", p.updated_at);
      const { data: processoConcluido, error } = await consultaConcluir.select("id").maybeSingle();
      if (error) {
        toast.error(error.message);
        return;
      }
      if (!processoConcluido) {
        toast.error(mensagemConflitoEdicao("processo"));
        void carregar();
        return;
      }
      toast.success("Processo concluído.");
      setAbertoId(null);
      void carregar();
    } finally {
      acaoLockRef.current = false;
    }
  }

  if (!selecionado) {
    return <p className="text-muted-foreground">Selecione uma organização no topo da tela.</p>;
  }

  if (loading || tenantCarregadoId !== selecionado.id) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Carregando processos da Secretaria">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64 rounded-lg" />
          <Skeleton className="h-4 w-96 rounded-md" />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-14 w-full rounded-xl" />
        <div className="grid gap-2">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  const CartaoProcesso = ({ p, lista = false }: { p: ProcessSummary; lista?: boolean }) => (
    <button
      type="button"
      onClick={() => setAbertoId(p.id)}
      className="group w-full min-w-0 rounded-xl border border-border/70 bg-card p-3.5 text-left text-sm shadow-2xs transition-all duration-200 hover:border-primary/40 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <span className="font-semibold tracking-tight text-foreground">{p.number}</span>
        <span className="flex flex-wrap gap-1">
          {p.atrasado && (
            <Badge
              variant="outline"
              className="rounded-full bg-destructive/15 px-2 py-0.5 text-xs font-medium text-destructive"
            >
              Atrasado
            </Badge>
          )}
          {p.semResponsavel && (
            <Badge
              variant="outline"
              className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
            >
              Sem responsável
            </Badge>
          )}
          {p.parado && (
            <Badge
              variant="outline"
              className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
            >
              Parado há {p.diasParado} dias
            </Badge>
          )}
          {p.concluido ? (
            <Badge
              variant="outline"
              className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-xs font-medium text-emerald-700 dark:text-emerald-300"
            >
              Concluído
            </Badge>
          ) : (
            <Badge
              variant="outline"
              className={`rounded-full px-2 py-0.5 text-xs font-medium ${corPrioridade[p.priority] ?? corPrioridade["normal"]}`}
            >
              {p.priority}
            </Badge>
          )}
        </span>
      </div>
      <p className="mt-1.5 line-clamp-2 text-sm leading-relaxed text-foreground">{p.title}</p>
      <p className="mt-2 text-sm font-medium text-primary">
        Etapa {p.etapaNumero} de {p.totalEtapas} · {p.etapaNome}
        {!p.concluido && (
          <span className="font-normal text-muted-foreground">
            {" "}
            · faltam {p.faltamEtapas} etapa(s)
            {p.totalItensEtapa > 0 &&
              ` · nesta etapa ${p.concluidosEtapa}/${p.totalItensEtapa} itens`}
          </span>
        )}
      </p>
      <div
        className={`mt-2 grid gap-x-4 gap-y-1 text-sm text-muted-foreground ${lista ? "sm:grid-cols-2 lg:grid-cols-4" : ""}`}
      >
        <span>
          <b className="font-medium text-foreground">Modalidade:</b>{" "}
          {MODALIDADES[p.modality] ?? p.modality}
        </span>
        <span>
          <b className="font-medium text-foreground">Valor estimado:</b>{" "}
          {p.estimated_value == null ? "não informado" : formatarMoeda(p.estimated_value)}
        </span>
        <span>
          <b className="font-medium text-foreground">Com:</b>{" "}
          {p.responsavelAtualNome ?? "sem responsável"}
        </span>
        <span>
          <b className="font-medium text-foreground">
            Prazo{p.prazoFonte === "etapa" ? " da etapa" : ""}:
          </b>{" "}
          {p.prazoAtual ? formatarData(p.prazoAtual) : "sem prazo"}
          {p.diasParado !== null && !p.concluido && (
            <> · última atividade há {p.diasParado} dia(s)</>
          )}
        </span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        <b className="font-medium text-foreground">Próxima providência:</b> {p.pendenciaPrincipal}
      </p>
    </button>
  );

  return (
    <div className="space-y-6">
      {isCommercialModuleEnabled(selecionado.enabled_modules, "pca") && (
        <AnnualDemandPanel key={selecionado.id} tenantId={selecionado.id} onConverted={carregar} />
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="primus-module-title">Processos de contratação</h1>
          <p className="text-sm text-muted-foreground">
            Quem está fazendo, em que etapa está e quanto falta para terminar.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ReportExportActions
            title="Processos de contratação"
            filename={`processos-${dataHojeLocalISO()}.csv`}
            columns={colunasRelatorio}
            rows={processosFiltrados}
            loadRows={async () => processosFiltrados}
            disabled={loading || buscando || board.isError}
          />
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const next = visao === "kanban" ? "lista" : "kanban";
              setVisao(next);
              void navigateView({
                search: (previous) => ({ ...previous, visao: next }),
                replace: true,
              });
            }}
          >
            {visao === "kanban" ? <List className="h-4 w-4" /> : <Columns3 className="h-4 w-4" />}
            {visao === "kanban" ? "Ver em lista de gestão" : "Ver em quadro"}
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || buscando || board.isError}
            onClick={() => {
              const filtros = [
                busca.trim() ? `Busca: ${busca.trim()}` : null,
                filtroStatus !== "todos"
                  ? `Situação: ${filtroStatus === "concluido" ? "Concluídos" : "Em andamento"}`
                  : null,
                filtroEtapa !== "todas" ? `Etapa: ${nomeEtapa(filtroEtapa)}` : null,
                filtroModalidade !== "todas"
                  ? `Modalidade: ${MODALIDADES[filtroModalidade] ?? filtroModalidade}`
                  : null,
                filtroProfissional !== "todos"
                  ? `Profissional: ${profissionais.find((prof) => prof.chave === filtroProfissional)?.nome ?? filtroProfissional}`
                  : null,
                filtroRapido !== "todos" ? `Fila: ${filtroRapido.replaceAll("_", " ")}` : null,
                showTestData ? "Com dados de teste" : "Sem dados de teste",
              ].filter((filtro): filtro is string => Boolean(filtro));
              const ok = imprimirRelatorio(
                "Workflow de processos de contratação",
                colunasRelatorio,
                processosFiltrados,
                undefined,
                {
                  subtitle: `${selecionado.nome} — Primus Gestão`,
                  filters: filtros,
                  totals: [
                    { label: "Processos", value: String(processosFiltrados.length) },
                    {
                      label: "Atrasados",
                      value: String(processosFiltrados.filter((row) => row.atrasado).length),
                    },
                    {
                      label: "Sem responsável",
                      value: String(processosFiltrados.filter((row) => row.semResponsavel).length),
                    },
                    {
                      label: "Parados há +8 dias",
                      value: String(processosFiltrados.filter((row) => row.parado).length),
                    },
                  ],
                  notes: [
                    "Responsável e prazo são os da etapa atual; dias sem atividade medem a última movimentação conhecida.",
                  ],
                },
              );
              if (!ok) toast.error("Permita pop-ups para imprimir o relatório.");
            }}
          >
            <Printer className="h-4 w-4" /> Imprimir
          </Button>
          {docCaps.can_create ? (
            <Button onClick={() => setNovo(true)} disabled={pendente}>
              <Plus className="h-4 w-4" /> Novo processo
            </Button>
          ) : (
            procCaps !== null && (
              <span className="flex items-center gap-2">
                <Button
                  disabled
                  title={motivoSemPermissaoProcesso(procCaps, "processes:create") ?? undefined}
                >
                  <Plus className="h-4 w-4" /> Novo processo
                </Button>
                <span className="text-sm text-muted-foreground">
                  {motivoSemPermissaoProcesso(procCaps, "processes:create")}
                </span>
              </span>
            )
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            {
              rotulo: "Em andamento",
              valor: resumoWorkflow.emAndamento,
              acao: () => {
                setFiltroStatus("em_andamento");
                setFiltroRapido("todos");
              },
              ativo: filtroStatus === "em_andamento" && filtroRapido === "todos",
            },
            {
              rotulo: "Atrasados",
              valor: resumoWorkflow.atrasados,
              acao: () => setFiltroRapido(filtroRapido === "atrasados" ? "todos" : "atrasados"),
              ativo: filtroRapido === "atrasados",
            },
            {
              rotulo: "Sem responsável",
              valor: resumoWorkflow.semResponsavel,
              acao: () =>
                setFiltroRapido(filtroRapido === "sem_responsavel" ? "todos" : "sem_responsavel"),
              ativo: filtroRapido === "sem_responsavel",
            },
            {
              rotulo: "Parados há +8 dias",
              valor: resumoWorkflow.parados,
              acao: () => setFiltroRapido(filtroRapido === "parados" ? "todos" : "parados"),
              ativo: filtroRapido === "parados",
            },
            {
              rotulo: "Concluídos",
              valor: resumoWorkflow.concluidos,
              acao: () => {
                setFiltroStatus(filtroStatus === "concluido" ? "todos" : "concluido");
                setFiltroRapido("todos");
              },
              ativo: filtroStatus === "concluido",
            },
          ].map((item) => (
            <button
              key={item.rotulo}
              type="button"
              onClick={item.acao}
              aria-pressed={item.ativo}
              className={`rounded-2xl border border-border/70 bg-card/90 p-4 text-left shadow-2xs transition-all hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${item.ativo ? "ring-2 ring-primary/40" : ""}`}
            >
              <p className="text-xs font-medium text-muted-foreground">{item.rotulo}</p>
              <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-foreground">
                {buscando ? "…" : item.valor}
              </p>
            </button>
          ))}
        </div>
        <div
          className="flex flex-wrap items-center gap-1.5"
          aria-label="Processos em andamento por etapa"
        >
          <span className="text-xs font-medium text-muted-foreground">Onde está o trabalho:</span>
          {resumoWorkflow.gargalo.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => setFiltroEtapa(filtroEtapa === g.id ? "todas" : g.id)}
              aria-pressed={filtroEtapa === g.id}
              className={`rounded-full border px-2.5 py-1 text-xs ${g.total > 0 ? "border-primary/40 bg-primary/5 font-medium text-foreground" : "border-border text-muted-foreground"} ${filtroEtapa === g.id ? "ring-2 ring-primary/40" : ""}`}
            >
              {g.numero}. {g.nome} ({g.total})
            </button>
          ))}
        </div>
        <TestDataVisibilityToggle
          showTestData={showTestData}
          onShowTestDataChange={setShowTestData}
          hiddenCount={particaoTeste.hiddenCount}
        />
      </div>

      {procCapsFonte === "fallback" && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Permissões próprias de processo aguardando migration</AlertTitle>
          <AlertDescription>
            Criar, tramitar, parecer e autorizar ainda seguem as permissões de documentos. A
            segregação por ato passa a valer no banco após a migration da Fase 5 ser aplicada.
          </AlertDescription>
        </Alert>
      )}

      <details className="rounded-lg border bg-card p-3" open>
        <summary className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
          <Users className="h-4 w-4" aria-hidden /> Painel da equipe e alertas
          {alertasEquipe.length > 0 && (
            <Badge variant="secondary">{alertasEquipe.length} alerta(s)</Badge>
          )}
        </summary>
        <div className="mt-3 grid gap-4 lg:grid-cols-2">
          <section aria-label="Processos por profissional" className="min-w-0">
            <h2 className="text-sm font-semibold">Com quem está</h2>
            {buscando ? (
              <p className="mt-2 text-sm text-muted-foreground">Consultando a fila da equipe…</p>
            ) : board.isError ? (
              <p className="mt-2 text-sm text-destructive">
                Não foi possível carregar a fila da equipe agora.
              </p>
            ) : equipe.porProfissional.length === 0 && equipe.semResponsavel === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Nenhum processo em andamento neste recorte.
              </p>
            ) : (
              <ul className="mt-2 divide-y text-sm">
                {equipe.porProfissional.map((linha) => (
                  <li key={linha.chave} className="flex flex-wrap items-baseline gap-x-2 py-1.5">
                    <button
                      type="button"
                      className="font-medium underline-offset-2 hover:underline"
                      onClick={() => setFiltroProfissional(linha.chave)}
                    >
                      {linha.nome}
                    </button>
                    <span className="text-muted-foreground">
                      {linha.total} processo(s)
                      {linha.atrasados > 0 && <> · {linha.atrasados} atrasado(s)</>}
                      {linha.parados > 0 && <> · {linha.parados} parado(s)</>}
                      {linha.vencendoSemana > 0 && (
                        <> · {linha.vencendoSemana} vencendo esta semana</>
                      )}
                    </span>
                  </li>
                ))}
                {equipe.semResponsavel > 0 && (
                  <li className="py-1.5 font-medium text-destructive">
                    Sem responsável: {equipe.semResponsavel} processo(s)
                  </li>
                )}
              </ul>
            )}
            <h2 className="mt-4 text-sm font-semibold">Tempo médio por etapa</h2>
            {eventosEquipe.isLoading ? (
              <p className="mt-2 text-sm text-muted-foreground">Consultando o histórico…</p>
            ) : eventosEquipe.isError ? (
              <p className="mt-2 text-sm text-destructive">
                Não foi possível carregar o histórico de passagem agora.
              </p>
            ) : !equipe.historicoSuficiente ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Histórico insuficiente: ainda não há passagem completa registrada para medir o tempo
                em cada etapa.
              </p>
            ) : (
              <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                {equipe.tempoMedioPorEtapa
                  .filter((tempo) => tempo.amostras > 0)
                  .map((tempo) => (
                    <li key={tempo.id}>
                      {tempo.nome}: <b className="text-foreground">{tempo.diasMedios} dia(s)</b> em
                      média ({tempo.amostras} passagem(ns))
                    </li>
                  ))}
              </ul>
            )}
            {equipe.gargalosDoMes.length > 0 && (
              <>
                <h2 className="mt-4 text-sm font-semibold">Gargalos do mês</h2>
                <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
                  {equipe.gargalosDoMes.map((gargalo) => (
                    <li key={gargalo.id}>
                      {gargalo.nome}: {gargalo.travados} travado(s)
                      {gargalo.devolucoes > 0 && <> · {gargalo.devolucoes} devolução(ões)</>}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          <section aria-label="Alertas de processos" className="min-w-0">
            <h2 className="text-sm font-semibold">Alertas</h2>
            {buscando || eventosEquipe.isLoading ? (
              <p className="mt-2 text-sm text-muted-foreground">Consultando alertas…</p>
            ) : alertasEquipe.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                Nenhum alerta agora: sem atraso, paralisação, prazo próximo ou etapa recém-recebida
                neste recorte.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {alertasEquipe.slice(0, 10).map((alerta) => (
                  <li key={alerta.chave} className="rounded-md border p-2.5 text-sm">
                    <button
                      type="button"
                      className="font-medium underline-offset-2 hover:underline"
                      onClick={() => setAbertoId(alerta.processId)}
                    >
                      {alerta.numero}
                    </button>{" "}
                    <span className="text-muted-foreground">
                      {alerta.mensagem}
                      {alerta.responsavelNome && <> Com: {alerta.responsavelNome}.</>}
                    </span>
                    {alerta.escalarGestor && (
                      <Badge variant="outline" className="ml-2">
                        Escalonado ao gestor
                      </Badge>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              Alerta em tela é imediato. Etapa recebida e processo parado já têm e-mail pela rotina
              existente; prazo e escalonamento ao gestor dependem da migration da Fase 5 e da função
              publicada — sem isso, esses envios não são prometidos.
            </p>
          </section>
        </div>
      </details>

      {pendente && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Dados de processos indisponíveis</AlertTitle>
          <AlertDescription>
            Não foi possível acessar os dados de processos no momento. A estrutura do módulo já está
            preparada; verifique a conexão e as permissões de acesso ao banco antes de tentar
            novamente.
          </AlertDescription>
        </Alert>
      )}
      {erro && (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      <div className="min-w-0 space-y-3 rounded-lg border bg-card p-3">
        <div className="flex min-w-0 flex-wrap gap-3">
          <div className="relative min-w-0 flex-[1_1_14rem]">
            <Search
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={busca}
              onChange={(event) => setBusca(event.target.value)}
              placeholder="Buscar número, objeto, setor ou responsável"
              data-page-search=""
              aria-keyshortcuts="Control+/ Meta+/"
              aria-label="Buscar processos de contratação"
              className="pl-9"
            />
          </div>
          <select
            value={filtroStatus}
            onChange={(event) => setFiltroStatus(event.target.value as typeof filtroStatus)}
            className="h-9 min-w-0 max-w-full flex-[1_1_10rem] rounded-md border border-input bg-background px-3 text-sm xl:flex-none"
            aria-label="Filtrar processos por situação"
          >
            <option value="todos">Todas as situações</option>
            <option value="em_andamento">Em andamento</option>
            <option value="concluido">Concluídos</option>
          </select>
          <select
            value={filtroEtapa}
            onChange={(event) => setFiltroEtapa(event.target.value as typeof filtroEtapa)}
            className="h-9 min-w-0 max-w-full flex-[1_1_10rem] rounded-md border border-input bg-background px-3 text-sm xl:flex-none"
            aria-label="Filtrar processos por etapa"
          >
            <option value="todas">Todas as etapas</option>
            {ETAPAS.map((etapa) => (
              <option key={etapa.id} value={etapa.id}>
                {etapa.nome}
              </option>
            ))}
          </select>
          <select
            value={filtroModalidade}
            onChange={(event) => setFiltroModalidade(event.target.value)}
            className="h-9 min-w-0 max-w-full flex-[1_1_10rem] rounded-md border border-input bg-background px-3 text-sm xl:flex-none"
            aria-label="Filtrar processos por modalidade"
          >
            <option value="todas">Todas as modalidades</option>
            {Object.entries(MODALIDADES).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            value={filtroProfissional}
            onChange={(event) => setFiltroProfissional(event.target.value)}
            className="h-9 min-w-0 max-w-full flex-[1_1_10rem] rounded-md border border-input bg-background px-3 text-sm xl:flex-none"
            aria-label="Filtrar processos por profissional responsável"
          >
            <option value="todos">Todos os profissionais</option>
            {profissionais.map((prof) => (
              <option key={prof.chave} value={prof.chave}>
                {prof.nome} ({prof.total})
              </option>
            ))}
          </select>
          <select
            value={ordenacao}
            onChange={(event) => setOrdenacao(event.target.value as OrdenacaoProcesso)}
            className="h-9 min-w-0 max-w-full flex-[1_1_10rem] rounded-md border border-input bg-background px-3 text-sm xl:flex-none"
            aria-label="Ordenar processos"
          >
            <option value="prazo">Ordenar: prazo</option>
            <option value="parado">Ordenar: parado há mais tempo</option>
            <option value="responsavel">Ordenar: responsável</option>
            <option value="etapa">Ordenar: etapa</option>
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!filtrosAtivos}
            onClick={limparFiltros}
            className="shrink-0 whitespace-nowrap"
          >
            Limpar filtros
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5" aria-label="Filtros rápidos de workflow">
          {(
            [
              ["todos", "Todos"],
              ["comigo", "Comigo"],
              ["sem_responsavel", "Sem responsável"],
              ["atrasados", "Atrasados"],
              ["parados", "Parados há +8 dias"],
              ["vencendo_semana", "Vencendo esta semana"],
            ] as [FiltroRapidoProcesso, string][]
          ).map(([valor, rotulo]) => (
            <button
              key={valor}
              type="button"
              onClick={() => setFiltroRapido(valor)}
              aria-pressed={filtroRapido === valor}
              className={`max-w-full rounded-full border px-3 py-1.5 text-left text-sm ${filtroRapido === valor ? "border-primary bg-primary font-medium text-primary-foreground" : "border-border bg-background text-foreground hover:border-primary/40"}`}
            >
              {rotulo} ({contagemRapida[valor]})
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {buscando
            ? "Consultando processos…"
            : `Exibindo ${processosFiltrados.length} de ${processosVisiveis.length} processo(s)${showTestData ? "" : " (sem dados de teste)"}.`}
        </p>
      </div>

      {buscando || (abertoId && !aberto) ? (
        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
      ) : board.isError ? (
        <Button variant="outline" onClick={() => void board.refetch()}>
          Falha ao consultar processos. Tentar novamente
        </Button>
      ) : processosFiltrados.length === 0 ? (
        processosVisiveis.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="Nenhum processo cadastrado"
            description={
              particaoTeste.hiddenCount > 0 && !showTestData
                ? "Só há processos de teste ocultos. Ligue Mostrar dados de teste para vê-los."
                : "Esta Secretaria ainda não iniciou processos de contratação no sistema."
            }
          />
        ) : (
          <EmptyState
            icon={Search}
            title="Nenhum processo encontrado"
            description="Nenhum processo corresponde aos filtros e termos de pesquisa aplicados."
            action={{
              label: "Limpar filtros",
              onClick: limparFiltros,
            }}
          />
        )
      ) : visao === "kanban" ? (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {etapasVisiveis.map((e) => {
            const daEtapa = processosFiltrados.filter((p) => p.stage === e.id);
            return (
              <div key={e.id} className="w-80 max-w-[85vw] shrink-0 rounded-lg bg-muted/50 p-3">
                <p className="text-sm font-semibold">
                  {ETAPAS.findIndex((etapa) => etapa.id === e.id) + 1}. {e.nome}{" "}
                  <span className="font-normal text-muted-foreground">({daEtapa.length})</span>
                </p>
                <p className="mb-3 text-xs text-muted-foreground">{e.descricao}</p>
                <div className="space-y-2">
                  {daEtapa.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border/60 bg-muted/20 p-4 text-center">
                      <p className="text-xs text-muted-foreground">
                        Sem processos nesta etapa neste recorte
                      </p>
                    </div>
                  ) : (
                    daEtapa.map((p) => <CartaoProcesso key={p.id} p={p} />)
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid gap-2">
          {processosPagina.map((p) => (
            <CartaoProcesso key={p.id} p={p} lista />
          ))}
        </div>
      )}
      {!buscando && visao === "lista" && (
        <ListPagination
          pagination={{
            page: paginaAtualLista,
            totalPages: totalPaginasLista,
            start:
              processosFiltrados.length === 0
                ? 0
                : (paginaAtualLista - 1) * TAMANHO_PAGINA_LISTA + 1,
            end: Math.min(processosFiltrados.length, paginaAtualLista * TAMANHO_PAGINA_LISTA),
            setPage: setPaginaLista,
          }}
          label="Processos"
        />
      )}

      <NovoProcesso
        aberto={novo && docCaps.can_create}
        onFechar={() => {
          setNovo(false);
          setNovoViaDfd(false);
        }}
        tenantId={selecionado.id}
        userId={userId}
        members={members}
        onSalvo={(processoId) => {
          void carregar();
          if (novoViaDfd) {
            void navigate({
              to: "/documentos",
              search: { processo: processoId, tipo: "dfd" },
            });
          }
        }}
      />

      <Dialog
        open={!!aberto}
        onOpenChange={(open) => {
          if (open) return;
          setAbertoId(null);
          setRevision((current) => current + 1);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          {aberto && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {aberto.number} — {aberto.title}
                </DialogTitle>
              </DialogHeader>
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-medium">Análises de IA</summary>
                <div className="mt-2 flex flex-wrap gap-1" aria-label="Análises de IA do processo">
                  <RecordAiAction feature="documents" id={aberto.id} name={aberto.number} />
                  <RecordAiAction feature="price_research" id={aberto.id} name={aberto.number} />
                </div>
              </details>
              <ProcessWorkflowCockpit
                stage={aberto.stage}
                modality={aberto.modality}
                status={aberto.status}
                itensChecklist={checklistDoProcesso(aberto.id)}
                responsibleName={
                  checklistDoProcesso(aberto.id).find((i) => i.stage === aberto.stage && !i.is_done)
                    ?.responsible_name ?? aberto.responsible_name
                }
                responsibleUserId={aberto.responsible_user_id}
                dueDate={
                  checklistDoProcesso(aberto.id).find((i) => i.stage === aberto.stage && !i.is_done)
                    ?.due_date ?? aberto.due_date
                }
                primaryActionLabel={
                  acaoPrincipalProcesso(
                    aberto.stage,
                    checklistDoProcesso(aberto.id).filter(
                      (i) => i.stage === aberto.stage && !i.is_done,
                    ).length,
                    aberto.status,
                    aberto.modality,
                  ).rotulo
                }
                onPrimaryAction={() => {
                  const acao = acaoPrincipalProcesso(
                    aberto.stage,
                    checklistDoProcesso(aberto.id).filter(
                      (i) => i.stage === aberto.stage && !i.is_done,
                    ).length,
                    aberto.status,
                    aberto.modality,
                  );
                  if (acao.tipo === "itens_precos") setDadosAbertos(true);
                  else if (acao.tipo === "avancar") setTransicaoAberta(true);
                  else if (acao.tipo === "concluir") void concluir(aberto);
                  else if (acao.tipo === "prova") {
                    const el = document.getElementById("processo-prova-detalhe");
                    if (el instanceof HTMLDetailsElement) el.open = true;
                    document.getElementById("processo-prova")?.scrollIntoView({ block: "start" });
                  } else if (acao.tipo === "documentos") {
                    const el = document.getElementById("processo-documentos");
                    if (el instanceof HTMLDetailsElement) el.open = true;
                    el?.scrollIntoView({ block: "start" });
                  } else {
                    document
                      .getElementById("processo-etapa-atual")
                      ?.scrollIntoView({ block: "start" });
                  }
                }}
                currentUserId={userId}
                canUpdate={docCaps.can_update}
                docsSincronizaveisCount={
                  itensBaixaveisPorDocumentos(docsAssinadosTipos, checklistDoProcesso(aberto.id))
                    .itens.length
                }
                onAssumirProcesso={() => void assumirProcesso(aberto)}
                onSincronizarDocs={() => void sincronizarDocsComChecklist(aberto.id)}
                onReviewPending={(id) => {
                  const target = document.getElementById(`tarefa-${id}`);
                  target?.focus({ preventScroll: true });
                  target?.scrollIntoView({ block: "center" });
                }}
                onReviewTransition={() => setTransicaoAberta(true)}
              />
              {etapaParam === "atual" && (
                <p className="text-sm text-muted-foreground" role="status">
                  Aberto direto na etapa atual: {nomeEtapa(aberto.stage, aberto.modality)}.
                </p>
              )}
              <div className="grid gap-1 text-sm sm:grid-cols-2">
                <span>
                  Modalidade: {MODALIDADES[aberto.modality]}
                  {etapasAplicaveisProcesso(
                    aberto.modality,
                    aberto.stage,
                    checklistDoProcesso(aberto.id),
                  ).legado && " · roteiro completo (legado)"}
                </span>
                <span>Setor: {aberto.requesting_unit || "—"}</span>
                <span>Responsável: {aberto.responsible_name || "—"}</span>
                <label>
                  Usuário responsável pelo processo
                  <AssigneeSelect
                    label="Responsável pelo processo"
                    value={aberto.responsible_user_id}
                    members={members}
                    onChange={async (value) => {
                      if (!docCaps.can_update || acaoLockRef.current) return;
                      acaoLockRef.current = true;
                      try {
                        let consultaResp = db
                          .from("procurement_processes")
                          .update({ responsible_user_id: value || null, updated_by: userId })
                          .eq("tenant_id", selecionado.id)
                          .eq("id", aberto.id);
                        if (aberto.updated_at)
                          consultaResp = consultaResp.eq("updated_at", aberto.updated_at);
                        const { data, error } = await consultaResp.select("id").maybeSingle();
                        if (!error && !data)
                          return void toast.error(mensagemConflitoEdicao("processo"));
                        if (error || !data)
                          return void toast.error("Não foi possível vincular o responsável.");
                        void carregar();
                      } finally {
                        acaoLockRef.current = false;
                      }
                    }}
                  />
                </label>
                <span>Valor estimado: {formatarMoeda(aberto.estimated_value)}</span>
                <span>Prazo: {formatarData(aberto.due_date)}</span>
                <span>
                  Etapa atual: <b>{nomeEtapaModalidade(aberto.modality, aberto.stage)}</b>
                </span>
              </div>
              <div className="space-y-3">
                {ETAPAS.filter((e) =>
                  etapasAplicaveisProcesso(
                    aberto.modality,
                    aberto.stage,
                    checklistDoProcesso(aberto.id),
                  ).etapas.includes(e.id),
                ).map((e) => {
                  const lista = checklistDoProcesso(aberto.id).filter((i) => i.stage === e.id);
                  const atual = e.id === aberto.stage;
                  const feitos = lista.filter((i) => i.is_done).length;
                  return (
                    <details
                      key={e.id}
                      id={atual ? "processo-etapa-atual" : undefined}
                      open={atual}
                      className={
                        atual ? "rounded-md border border-primary/40 p-3" : "rounded-md border p-3"
                      }
                    >
                      <summary className="cursor-pointer text-sm font-semibold">
                        {atual ? "Etapa atual — " : ""}
                        {nomeEtapaModalidade(aberto.modality, e.id)} · {feitos}/{lista.length} itens
                      </summary>
                      <div className="mt-3 space-y-2">
                        {lista.map((i) => (
                          <div
                            key={i.id}
                            id={`tarefa-${i.id}`}
                            tabIndex={-1}
                            ref={(el) => {
                              if (el && window.location.hash === "#" + el.id)
                                el.scrollIntoView({ block: "center" });
                            }}
                            className="space-y-2 rounded-md border p-3 focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <label className="flex items-start gap-2 text-sm">
                                <Checkbox
                                  checked={i.is_done}
                                  disabled={!docCaps.can_update}
                                  onCheckedChange={() => void alternarItem(i)}
                                  aria-label={`Concluir: ${i.title}`}
                                />
                                <span
                                  className={i.is_done ? "text-muted-foreground line-through" : ""}
                                >
                                  {i.title}
                                </span>
                              </label>
                              {!i.is_done &&
                                docCaps.can_update &&
                                userId &&
                                i.responsible_user_id !== userId && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="ghost"
                                    className="h-6 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
                                    onClick={() => void assumirItemChecklist(i)}
                                  >
                                    <HandHelping className="mr-1 h-3 w-3" />
                                    Assumir
                                  </Button>
                                )}
                            </div>
                            <div className="grid gap-2 pl-7 sm:grid-cols-2">
                              <div className="space-y-1">
                                <AssigneeSelect
                                  label={`Usuário responsável: ${i.title}`}
                                  value={i.responsible_user_id}
                                  members={members}
                                  onChange={async (value) => {
                                    if (!docCaps.can_update || acaoLockRef.current) return;
                                    acaoLockRef.current = true;
                                    try {
                                      let consultaRespItem = db
                                        .from("process_items")
                                        .update({
                                          responsible_user_id: value || null,
                                          updated_by: userId,
                                        })
                                        .eq("tenant_id", selecionado.id)
                                        .eq("id", i.id);
                                      if (i.updated_at)
                                        consultaRespItem = consultaRespItem.eq(
                                          "updated_at",
                                          i.updated_at,
                                        );
                                      const { data, error } = await consultaRespItem
                                        .select("id")
                                        .maybeSingle();
                                      if (!error && !data)
                                        return void toast.error(
                                          mensagemConflitoEdicao("item do checklist"),
                                        );
                                      if (error || !data)
                                        return void toast.error(
                                          "Não foi possível vincular o responsável da tarefa.",
                                        );
                                      setItens((current) =>
                                        current.map((row) =>
                                          row.id === i.id
                                            ? { ...row, responsible_user_id: value || null }
                                            : row,
                                        ),
                                      );
                                    } finally {
                                      acaoLockRef.current = false;
                                    }
                                  }}
                                />
                                <Label htmlFor={`responsavel-${i.id}`}>Responsável</Label>
                                <Input
                                  id={`responsavel-${i.id}`}
                                  maxLength={180}
                                  value={i.responsible_name ?? ""}
                                  onFocus={() => {
                                    if (!etapaOriginalRef.current.has(i.id)) {
                                      etapaOriginalRef.current.set(i.id, {
                                        responsible_name: i.responsible_name?.trim() || null,
                                        due_date: i.due_date || null,
                                      });
                                    }
                                  }}
                                  onChange={(event) =>
                                    setItens((current) =>
                                      current.map((item) =>
                                        item.id === i.id
                                          ? { ...item, responsible_name: event.target.value }
                                          : item,
                                      ),
                                    )
                                  }
                                  onBlur={() => void salvarResponsavelPrazoEtapa(i)}
                                  disabled={salvandoEtapaId === i.id || !docCaps.can_update}
                                />
                              </div>
                              <div className="space-y-1">
                                <Label htmlFor={`prazo-${i.id}`}>Prazo da etapa</Label>
                                <Input
                                  id={`prazo-${i.id}`}
                                  type="date"
                                  value={i.due_date ?? ""}
                                  onFocus={() => {
                                    if (!etapaOriginalRef.current.has(i.id)) {
                                      etapaOriginalRef.current.set(i.id, {
                                        responsible_name: i.responsible_name?.trim() || null,
                                        due_date: i.due_date || null,
                                      });
                                    }
                                  }}
                                  onChange={(event) =>
                                    setItens((current) =>
                                      current.map((item) =>
                                        item.id === i.id
                                          ? { ...item, due_date: event.target.value }
                                          : item,
                                      ),
                                    )
                                  }
                                  onBlur={() => void salvarResponsavelPrazoEtapa(i)}
                                  disabled={salvandoEtapaId === i.id || !docCaps.can_update}
                                />
                              </div>
                            </div>
                            <p className="pl-7 text-xs text-muted-foreground">
                              {salvandoEtapaId === i.id
                                ? "Salvando…"
                                : "Responsável e prazo salvam ao sair do campo."}
                            </p>
                          </div>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </div>
              <details
                id="processo-prova-detalhe"
                className="rounded-md border p-3"
                open={["publicacao", "julgamento", "assinatura", "fiscalizacao"].includes(
                  aberto.stage,
                )}
              >
                <summary className="cursor-pointer text-sm font-semibold">
                  Publicação, resultado e contrato
                </summary>
                <div className="mt-3">
                  <ProcessEvidencePanel
                    key={`${aberto.id}:${JSON.stringify(aberto.evidencia ?? EVIDENCIA_VAZIA)}`}
                    tenantId={selecionado.id}
                    processId={aberto.id}
                    modality={aberto.modality}
                    stage={aberto.stage}
                    status={aberto.status}
                    evidencia={aberto.evidencia ?? EVIDENCIA_VAZIA}
                    evidenciaIndisponivel={evidenciaIndisponivel}
                    canTransition={procCaps?.transition ?? false}
                    canAuthorize={procCaps?.authorize ?? false}
                    onChanged={() => {
                      setRevision((current) => current + 1);
                      void carregar();
                    }}
                  />
                </div>
              </details>
              <details id="processo-documentos" className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  Documentos, anexos e histórico do processo
                </summary>
                <div className="mt-3 space-y-4">
                  <DocumentosVinculados
                    key={`${userId}:${selecionado.id}:${aberto.id}`}
                    userId={userId}
                    aberto={!!aberto}
                    tenantId={selecionado.id}
                    processId={aberto.id}
                    processStage={aberto.stage}
                  />
                  <HistoricoPassagensProcesso
                    tenantId={selecionado.id}
                    processId={aberto.id}
                    members={members}
                  />
                </div>
              </details>
              <div className="flex justify-end">
                <Button variant="outline" onClick={() => setDadosAbertos(true)}>
                  <ClipboardList className="h-4 w-4" /> Itens, preços e orçamento
                </Button>
              </div>
              <DialogFooter className="flex-wrap gap-2">
                {procCaps !== null && aberto.status !== "concluido" && (
                  <>
                    <Button
                      variant="outline"
                      title={
                        motivoSemPermissaoProcesso(procCaps, "processes:transition") ?? undefined
                      }
                      disabled={
                        !temPermissaoProcesso(procCaps, "processes:transition") ||
                        !etapaAnteriorAplicavel(
                          aberto.modality,
                          aberto.stage,
                          checklistDoProcesso(aberto.id),
                        )
                      }
                      onClick={() => {
                        const ant = etapaAnteriorAplicavel(
                          aberto.modality,
                          aberto.stage,
                          checklistDoProcesso(aberto.id),
                        );
                        if (ant) setDevolvendoProcesso({ processo: aberto, destino: ant });
                      }}
                    >
                      <ChevronLeft className="h-4 w-4" /> Devolver
                    </Button>
                    {proximaEtapaAplicavel(
                      aberto.modality,
                      aberto.stage,
                      checklistDoProcesso(aberto.id),
                    ) ? (
                      <Button
                        onClick={() => setTransicaoAberta(true)}
                        disabled={
                          !temPermissaoProcesso(procCaps, permissaoParaAvancarDe(aberto.stage))
                        }
                        title={
                          motivoSemPermissaoProcesso(
                            procCaps,
                            permissaoParaAvancarDe(aberto.stage),
                          ) ?? undefined
                        }
                      >
                        Avançar etapa <ChevronRight className="h-4 w-4" />
                      </Button>
                    ) : (
                      (() => {
                        const motivoBloqueio =
                          motivoSemPermissaoProcesso(procCaps, "processes:transition") ??
                          motivoBloqueioConclusaoProcesso(
                            aberto.stage,
                            checklistDoProcesso(aberto.id),
                            aberto.status,
                          );
                        return (
                          <>
                            {motivoBloqueio && aberto.status !== "concluido" && (
                              <span
                                id="motivo-bloqueio-conclusao"
                                className="self-center text-sm text-muted-foreground"
                              >
                                {motivoBloqueio}
                              </span>
                            )}
                            <Button
                              onClick={() => void concluir(aberto)}
                              disabled={motivoBloqueio !== null}
                              title={motivoBloqueio ?? undefined}
                              aria-describedby={
                                motivoBloqueio && aberto.status !== "concluido"
                                  ? "motivo-bloqueio-conclusao"
                                  : undefined
                              }
                            >
                              Concluir processo
                            </Button>
                          </>
                        );
                      })()
                    )}
                  </>
                )}
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={!!devolvendoProcesso} onOpenChange={(o) => !o && setDevolvendoProcesso(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Confirmar devolução de etapa</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Deseja retornar o processo <strong>{devolvendoProcesso?.processo.number}</strong> para{" "}
            <strong>
              {devolvendoProcesso
                ? nomeEtapaModalidade(
                    devolvendoProcesso.processo.modality,
                    devolvendoProcesso.destino,
                  )
                : ""}
            </strong>
            ?
          </p>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="motivo-devolucao">Motivo da devolução (obrigatório)</Label>
              <Textarea
                id="motivo-devolucao"
                rows={2}
                value={motivoDevolucao}
                onChange={(e) => setMotivoDevolucao(e.target.value)}
                placeholder="Ex.: falta cotação de um item"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Passar para</Label>
                <AssigneeSelect
                  label="Responsável após a devolução"
                  value={responsavelDevolucao}
                  members={members}
                  onChange={(value) => setResponsavelDevolucao(value || null)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="prazo-devolucao">Prazo</Label>
                <Input
                  id="prazo-devolucao"
                  type="date"
                  value={prazoDevolucao}
                  onChange={(e) => setPrazoDevolucao(e.target.value)}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDevolvendoProcesso(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={!motivoDevolucao.trim()}
              onClick={async () => {
                if (!devolvendoProcesso || !motivoDevolucao.trim()) return;
                const { processo, destino } = devolvendoProcesso;
                const nome =
                  members?.find((m) => m.user_id === responsavelDevolucao)?.profiles?.full_name ??
                  null;
                setDevolvendoProcesso(null);
                await moverEtapa(processo, destino, {
                  responsible_name: nome,
                  responsible_user_id: responsavelDevolucao,
                  due_date: prazoDevolucao || null,
                  note: motivoDevolucao.trim(),
                });
                setMotivoDevolucao("");
                setResponsavelDevolucao(null);
                setPrazoDevolucao("");
              }}
            >
              Confirmar devolução
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {aberto && (
        <>
          <DadosEstruturados
            aberto={dadosAbertos}
            onFechar={() => setDadosAbertos(false)}
            tenantId={selecionado.id}
            tenantName={selecionado.nome}
            processId={aberto.id}
            processNumber={aberto.number}
            processTitle={aberto.title}
            processDescription={aberto.description}
            processModality={aberto.modality}
            processStage={aberto.stage}
            processStatus={aberto.status}
            processEstimatedValue={aberto.estimated_value}
            processResponsibleName={aberto.responsible_name}
            userId={userId}
            canCreate={docCaps.can_create}
            canUpdate={docCaps.can_update}
          />
          <StageTransitionDialog
            open={transicaoAberta}
            onOpenChange={setTransicaoAberta}
            processo={aberto}
            itensChecklist={checklistDoProcesso(aberto.id)}
            totalItensProcesso={totalItensProcurement}
            members={members}
            contextoExtra={{
              totalDotacoes,
              itensSemPrecoAprovado,
              prova: {
                evidencia: aberto.evidencia ?? EVIDENCIA_VAZIA,
                excecoes: excecoesProcesso,
                contratosVinculados: contratosVinculadosCount,
                evidenciaIndisponivel,
              },
            }}
            onConfirm={async ({
              destino,
              responsible_name,
              responsible_user_id,
              due_date,
              handoff_note,
            }) => {
              const resultado = await transicionarEtapa({
                processo: aberto,
                destino,
                responsible_name,
                responsible_user_id,
                due_date,
                note: handoff_note,
              });
              if (!resultado.ok) {
                toast.error(resultado.erro ?? "Não foi possível avançar o processo.");
                return false;
              }
              const nomeProxima = nomeEtapaModalidade(aberto.modality, destino);
              toast.success(`Processo avançado para ${nomeProxima} com sucesso.`);
              if (handoff_note && !resultado.notaGravada)
                toast.warning(
                  "A nota de passagem ainda não fica gravada no histórico (aguardando migration).",
                );
              void carregar();
              return true;
            }}
          />
        </>
      )}
    </div>
  );
}
