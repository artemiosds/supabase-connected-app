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
import { PriceMatrixView } from "@/components/procurement/price-matrix-view";
import { BatchPriceApprovalDialog } from "@/components/procurement/batch-price-approval-dialog";
import { PncpExportDialog } from "@/components/procurement/pncp-export-dialog";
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
  interpretarPassagensProcesso,
  motivoBloqueioConclusaoProcesso,
  nomeEtapa,
} from "@/lib/process-detail-workflow";
import { useFormDraft } from "@/hooks/use-form-draft";
import { OfflineDraftBanner } from "@/components/common/offline-draft-banner";
import {
  calculateItemTotal,
  UNIDADES_SAUDE_PADRAO,
  normalizeHealthUnit,
} from "@/lib/procurement-items-parser";
import { SupplierSelect } from "@/components/supplier-select";
import { AnnualDemandPanel } from "@/components/annual-demand-panel";
import { AssigneeSelect, useAssignees, type AssigneeMember } from "@/components/assignee-select";
import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { indexProcessChecklist } from "@/lib/process-checklist-index";
import { mensagemConflitoEdicao } from "@/lib/optimistic-lock";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  List,
  Loader2,
  Plus,
  Archive,
  ClipboardList,
  Coins,
  Search,
  FileText,
  ExternalLink,
  Eye,
  Download,
  HandHelping,
  Printer,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { ReportExportActions } from "@/components/reports/report-export-actions";
import { imprimirRelatorio, type CsvColumn } from "@/lib/csv-export";
import {
  carregarTodasAsPaginas,
  db,
  bancoNaoConfigurado,
  listTemplateGovernanceOptions,
} from "@/lib/db";
import { isMissingSchemaError } from "@/lib/schema-fallback";
import type { TemplateGovernanceFields } from "@/lib/template-governance";
import { getSignedDownloadUrl } from "@/lib/r2-storage-client";
import { attachQuoteEvidence, validQuoteEvidence } from "@/lib/quote-evidence";
import { isCommercialModuleEnabled } from "@/lib/commercial-access";
import { useTenant } from "@/hooks/use-tenant";
import { useAuth } from "@/hooks/use-auth";
import type { Tables } from "@/integrations/supabase/types";
import { DocumentViewerSheet } from "@/components/documents/document-viewer-sheet";
import {
  filterAndSortTemplatesForContext,
  ROTULOS_CATEGORIA_MODELO,
} from "@/lib/document-templates";
import {
  dataHojeLocalISO,
  ETAPAS,
  etapaAnteriorAplicavel,
  etapasAplicaveisProcesso,
  formatarData,
  formatarMoeda,
  MODALIDADES,
  nomeEtapaModalidade,
  numeroDecimal,
  paraCaixaAlta,
  proximaEtapaAplicavel,
  roteiroDaModalidade,
  type EtapaId,
} from "@/lib/contratacao";
import { LIMITES_LEI_14133 } from "@/lib/tenant-settings-helpers";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Checkbox } from "@/components/ui/checkbox";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  avaliarValidadeCotacoes,
  calcularResumoDePrecos,
  calcularPrecoHomologado,
  analisarDispersaoPrecos,
  contarFontesDistintas,
  expurgarAmostrasInconsistentes,
  gerarCsvMapaDePrecos,
  precoUnitarioComFrete,
  type CotacaoMapa,
  type ItemMapa,
} from "@/lib/pesquisa-precos";

const BatchQuoteDialog = lazy(() =>
  import("@/components/procurement/batch-quote-dialog").then((module) => ({
    default: module.BatchQuoteDialog,
  })),
);
const PublicPriceSearchDialog = lazy(() =>
  import("@/components/procurement/public-price-search-dialog").then((module) => ({
    default: module.PublicPriceSearchDialog,
  })),
);
const SupplierQuotePortalDialog = lazy(() =>
  import("@/components/procurement/supplier-quote-portal-dialog").then((module) => ({
    default: module.SupplierQuotePortalDialog,
  })),
);
const BatchItemsDialog = lazy(() =>
  import("@/components/procurement/batch-items-dialog").then((module) => ({
    default: module.BatchItemsDialog,
  })),
);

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

type ProcessView = "kanban" | "lista";

function isProcessView(value: unknown): value is ProcessView {
  return value === "kanban" || value === "lista";
}

type Processo = {
  id: string;
  number: string;
  title: string;
  description: string | null;
  modality: string;
  stage: EtapaId;
  status: string;
  priority: string;
  requesting_unit: string | null;
  responsible_name: string | null;
  responsible_user_id: string | null;
  estimated_value: number | null;
  due_date: string | null;
  updated_at?: string;
  evidencia?: EvidenciaProcesso;
};
type Item = {
  id: string;
  process_id: string;
  stage: EtapaId;
  title: string;
  is_done: boolean;
  sort_order: number;
  responsible_name: string | null;
  responsible_user_id: string | null;
  due_date: string | null;
  updated_at?: string;
};

function ehEtapa(valor: string): valor is EtapaId {
  return ETAPAS.some((e) => e.id === valor);
}

// O banco tipa `stage` como texto; mantém somente linhas com etapa conhecida.
function comEtapaValida<T extends { stage: string }>(
  linhas: T[],
): (Omit<T, "stage"> & { stage: EtapaId })[] {
  return linhas.flatMap((l) => {
    const { stage } = l;
    return ehEtapa(stage) ? [{ ...l, stage }] : [];
  });
}

const corPrioridade: Record<string, string> = {
  urgente: "bg-destructive/15 text-destructive",
  alta: "bg-accent text-accent-foreground",
  normal: "bg-muted text-muted-foreground",
  baixa: "bg-muted text-muted-foreground",
};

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

const TIPOS_DOCUMENTO_PROCESSO = [
  { value: "dfd", label: "DFD" },
  { value: "etp", label: "ETP" },
  { value: "risk_analysis", label: "Análise de riscos" },
  { value: "risk_matrix", label: "Matriz contratual" },
  { value: "tr", label: "Termo de Referência" },
] as const;

const ROTULOS_TIPO_DOCUMENTO: Record<string, string> = {
  ...ROTULOS_CATEGORIA_MODELO,
  custom: "Documento personalizado",
};

const DOCUMENTOS_POR_PAGINA = 10;

type ModeloProcesso = Pick<
  Tables<"document_templates">,
  | "id"
  | "title"
  | "template_type"
  | "is_active"
  | "availability_scopes"
  | "process_stages"
  | "version"
> &
  TemplateGovernanceFields;

function HistoricoPassagensProcesso(props: {
  tenantId: string;
  processId: string;
  members: AssigneeMember[] | null | undefined;
}) {
  const consulta = useQuery({
    queryKey: ["processo-passagens", props.tenantId, props.processId],
    queryFn: async () => {
      const { data, error } = await db
        .from("audit_events")
        .select("id,action,actor_id,created_at,details,entity,entity_id")
        .eq("tenant_id", props.tenantId)
        .eq("entity", "procurement_processes")
        .eq("entity_id", props.processId)
        .in("action", [
          "process.stage_advanced",
          "process.stage_returned",
          "process.stage_exception",
        ])
        .order("created_at", { ascending: false })
        .limit(100);
      if (error) throw error;
      return interpretarPassagensProcesso(data ?? []);
    },
  });
  const nomeAtor = (id: string | null) =>
    (id && props.members?.find((m) => m.user_id === id)?.profiles?.full_name) || "Usuário";
  return (
    <section aria-label="Histórico de passagem de etapa" className="space-y-2">
      <h3 className="text-sm font-semibold">Histórico de passagem</h3>
      {consulta.isLoading ? (
        <p className="text-sm text-muted-foreground">Carregando histórico…</p>
      ) : consulta.isError ? (
        <p className="text-sm text-destructive">
          Não foi possível carregar o histórico de passagem agora.
        </p>
      ) : (consulta.data ?? []).length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhuma passagem registrada ainda. Avanços e devoluções com nota passam a aparecer aqui
          após a migration do histórico ser aplicada.
        </p>
      ) : (
        <ul className="space-y-2">
          {(consulta.data ?? []).map((evento) => (
            <li key={evento.id} className="rounded-md border p-3 text-sm">
              <b>{evento.devolucao ? "Devolução" : "Avanço"}:</b> {nomeEtapa(evento.de)} →{" "}
              {nomeEtapa(evento.para)} · {new Date(evento.created_at).toLocaleString("pt-BR")} ·{" "}
              {nomeAtor(evento.actor_id)}
              {evento.responsavelSeguinte && <> · passou para {evento.responsavelSeguinte}</>}
              {evento.etapasPuladas.length > 0 && (
                <span className="text-muted-foreground">
                  {" "}
                  · etapas não aplicáveis puladas:{" "}
                  {evento.etapasPuladas.map((id) => nomeEtapa(id)).join(", ")}
                </span>
              )}
              {evento.nota && <p className="mt-1 text-muted-foreground">“{evento.nota}”</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DocumentosVinculados(props: {
  aberto: boolean;
  userId: string;
  tenantId: string;
  processId: string;
  processStage?: string | null;
}) {
  const [pagina, setPagina] = useState(1);
  const [visualizarId, setVisualizarId] = useState<string | null>(null);
  const { tenantId, userId, processId } = props;
  const enabled = props.aberto && Boolean(userId && tenantId && processId);
  const inicio = (pagina - 1) * DOCUMENTOS_POR_PAGINA;
  const lista = useQuery({
    queryKey: ["process-documents", userId, tenantId, processId, pagina],
    enabled,
    retry: false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const { data, error, count } = await db
        .from("generated_documents")
        .select("id,title,document_type,template_version,created_at,status", { count: "exact" })
        .eq("tenant_id", tenantId)
        .eq("process_id", processId)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(inicio, inicio + DOCUMENTOS_POR_PAGINA - 1)
        .abortSignal(signal);
      if (error) throw error;
      return { rows: data, total: count ?? data.length };
    },
  });
  const modelos = useQuery({
    queryKey: ["process-template-options", userId, tenantId],
    enabled,
    staleTime: 30_000,
    gcTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) => {
      try {
        return await carregarTodasAsPaginas<ModeloProcesso>((from, to) =>
          listTemplateGovernanceOptions({ tenantId, from, to, signal }),
        );
      } catch (error) {
        // Sem a migration da Fase 6, lista como antes (modelo ativo).
        if (!isMissingSchemaError(error, ["governance_status", "approved_version"])) throw error;
        return carregarTodasAsPaginas<ModeloProcesso>((from, to) =>
          db
            .from("document_templates")
            .select("id,title,template_type,is_active,availability_scopes,process_stages,version")
            .eq("tenant_id", tenantId)
            .eq("is_active", true)
            .order("title")
            .order("id")
            .range(from, to)
            .abortSignal(signal),
        );
      }
    },
  });
  const previa = useQuery({
    queryKey: ["process-document-preview", userId, tenantId, processId, visualizarId],
    enabled: enabled && !!visualizarId,
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      if (!visualizarId) return null;
      const { data, error } = await db
        .from("generated_documents")
        .select(
          "id,title,document_type,created_at,status,content_snapshot,signed_name,signed_email,signed_at,signed_pdf_sha256",
        )
        .eq("tenant_id", tenantId)
        .eq("process_id", processId)
        .eq("id", visualizarId)
        .abortSignal(signal)
        .single();
      if (error) throw error;
      return data;
    },
  });
  const documentos = lista.data?.rows ?? [];
  const total = lista.data?.total ?? 0;
  const modelosDisponiveis = modelos.data ?? [];

  const statusLabel: Record<string, string> = {
    draft: "Rascunho",
    signed: "Assinado",
    cancelled: "Cancelado",
  };
  const modelosFiltrados = filterAndSortTemplatesForContext(modelosDisponiveis, {
    scope: "processos",
    processStage: props.processStage ?? null,
    status: "active",
    governanceEligibleOnly: true,
  });

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <div>
          <p className="flex items-center gap-2 text-sm font-semibold">
            <FileText className="h-4 w-4 text-primary" aria-hidden />
            Documentos vinculados
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            DFD, ETP, Termo de Referência, pareceres e demais documentos deste processo.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to="/documentos">
              Abrir GED <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </Button>
        </div>
      </div>
      <div className="space-y-3 p-4">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Gerar documento deste processo
          </p>
          <div className="flex flex-wrap gap-2">
            {modelosFiltrados.length > 0
              ? modelosFiltrados.map((modelo) => (
                  <Button
                    key={modelo.id}
                    asChild
                    size="sm"
                    variant={modelo.recommendedForStage ? "secondary" : "outline"}
                    className="min-h-9"
                  >
                    <Link
                      to="/documentos"
                      search={{ processo: props.processId, modeloId: modelo.id } as never}
                      aria-label={`Gerar ${modelo.title} para este processo`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {modelo.title}
                      {modelo.recommendedForStage && (
                        <Badge variant="outline" className="ml-1 text-xs">
                          Etapa atual
                        </Badge>
                      )}
                    </Link>
                  </Button>
                ))
              : TIPOS_DOCUMENTO_PROCESSO.map((tipo) => (
                  <Button key={tipo.value} asChild size="sm" variant="outline" className="min-h-9">
                    <Link
                      to="/documentos"
                      search={{ processo: props.processId, tipo: tipo.value } as never}
                      aria-label={`Gerar ${tipo.label} para este processo`}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden />
                      {tipo.label}
                    </Link>
                  </Button>
                ))}
          </div>
          <p className="text-xs text-muted-foreground">
            A geração exige que o modelo correspondente esteja instalado na Biblioteca-base desta
            Secretaria e que seu perfil tenha permissão para criar documentos.
          </p>
        </div>
        {modelos.isError && (
          <Button size="sm" variant="outline" onClick={() => void modelos.refetch()}>
            Tentar carregar os modelos novamente
          </Button>
        )}
        <div className="border-t pt-3">
          {lista.isPending ? (
            <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Carregando documentos…
            </div>
          ) : lista.isError ? (
            <div role="alert" className="space-y-2 text-sm">
              <p>Não foi possível carregar os documentos deste processo.</p>
              <Button
                size="sm"
                variant="outline"
                onClick={() => (pagina === 1 ? void lista.refetch() : setPagina(1))}
              >
                {pagina === 1 ? "Tentar novamente" : "Voltar à primeira página"}
              </Button>
            </div>
          ) : documentos.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">
              Nenhum documento foi gerado ou vinculado a este processo. Use o GED para escolher um
              modelo e gerar o primeiro documento.
            </p>
          ) : (
            documentos.map((documento) => (
              <div
                key={documento.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{documento.title}</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {ROTULOS_TIPO_DOCUMENTO[documento.document_type] ?? documento.document_type}
                    {documento.template_version ? ` · Modelo v${documento.template_version}` : ""}
                    {" · "}
                    {new Date(documento.created_at).toLocaleString("pt-BR")}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    disabled={previa.isFetching}
                    onClick={() => setVisualizarId(documento.id)}
                    aria-label={`Visualizar ${documento.title}`}
                    title="Visualização rápida"
                  >
                    <Eye className="h-3.5 w-3.5 mr-1" />
                    Visualizar
                  </Button>
                  <Badge variant={documento.status === "signed" ? "default" : "secondary"}>
                    {statusLabel[documento.status] ?? documento.status}
                  </Badge>
                </div>
              </div>
            ))
          )}
          {previa.isFetching && <p role="status">Carregando prévia…</p>}
          {previa.isError && (
            <div role="alert" className="flex items-center gap-2 text-sm">
              Não foi possível abrir o documento.
              <Button size="sm" variant="outline" onClick={() => void previa.refetch()}>
                Tentar novamente
              </Button>
            </div>
          )}
          {total > 0 && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              Exibindo {documentos.length} de {total} documento(s) vinculados a este processo.
            </p>
          )}
          <ListPagination
            label="Documentos vinculados"
            pagination={{
              page: pagina,
              totalPages: Math.ceil(total / DOCUMENTOS_POR_PAGINA),
              start: inicio + 1,
              end: inicio + documentos.length,
              setPage: (page) => {
                setVisualizarId(null);
                setPagina(page);
              },
            }}
          />
        </div>
      </div>

      <DocumentViewerSheet
        documento={previa.data ?? null}
        aberto={Boolean(previa.data)}
        onOpenChange={(aberto) => {
          if (!aberto) setVisualizarId(null);
        }}
        onImprimir={() => window.print()}
      />
    </Card>
  );
}

type ItemCompra = {
  id: string;
  process_id: string;
  line_number: number;
  description: string;
  technical_specification: string | null;
  unit: string;
  quantity: number;
  estimated_unit_price: number | null;
  estimated_total: number | null;
  delivery_location: string | null;
  estimated_price_source: string;
  is_active: boolean;
};

type CotacaoCompra = {
  id: string;
  procurement_item_id: string;
  supplier_id: string | null;
  source_name: string;
  source_type: string;
  supplier_selection_justification: string | null;
  reference_identifier: string | null;
  reference_url: string | null;
  quoted_at: string;
  accessed_at: string | null;
  supplier_response_deadline: string | null;
  supplier_consultation_sent_at: string | null;
  supplier_consultation_response_deadline: string | null;
  quantity: number;
  unit_price: number;
  delivery_cost: number;
  total_price: number | null;
  notes: string | null;
  selected_for_estimate: boolean;
  is_active: boolean;
  justificativa_expurgo: string | null;
  source_tax_id: string | null;
  source_contact_name: string | null;
  source_contact_email: string | null;
  source_contact_phone: string | null;
  source_address: string | null;
  brand_model: string | null;
  delivery_term: string | null;
  payment_terms: string | null;
  warranty_terms: string | null;
  evidence_storage_path: string | null;
  evidence_file_name: string | null;
  evidence_mime_type: string | null;
  evidence_file_size: number | null;
};

type AprovacaoPrecoCompra = {
  id: string;
  procurement_item_id: string;
  method: string;
  method_justification: string;
  exceptional_justification: string | null;
  approved_unit_price: number;
  approved_total_price: number;
  sample_count: number;
  status: string;
  approved_by: string;
  approved_at: string;
};

type ConformidadeCompra = {
  process_id: string;
  funding_source_type: string;
  funding_source_description: string | null;
  transfer_agreement_number: string | null;
  normative_basis: string;
  in65_applicability: string;
  local_regulation_name: string | null;
  local_regulation_reference: string | null;
  legal_review_status: string;
  legal_review_notes: string | null;
  priority_sources_justification: string | null;
  supplier_non_response_record: string | null;
  validated_by: string | null;
  validated_at: string | null;
};

type FornecedorCompra = {
  trade_name: string | null;
  id: string;
  legal_name: string;
  cnpj: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  street: string | null;
  street_number: string | null;
  complement: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  postal_code: string | null;
};

type DotacaoCompra = {
  id: string;
  fiscal_year: number;
  budget_unit: string;
  functional_program: string | null;
  budget_action: string | null;
  expense_nature: string | null;
  funding_source: string | null;
  allocated_amount: number;
  notes: string | null;
  is_active: boolean;
};

function DadosEstruturados(props: {
  aberto: boolean;
  onFechar: () => void;
  tenantId: string;
  tenantName: string;
  processId: string;
  processNumber: string;
  processTitle: string;
  processDescription: string | null;
  processModality: string;
  processStage: string;
  processStatus: string;
  processEstimatedValue: number | null;
  processResponsibleName: string | null;
  userId: string;
  canCreate: boolean;
  canUpdate: boolean;
}) {
  const [items, setItems] = useState<ItemCompra[]>([]);
  const [quotes, setQuotes] = useState<CotacaoCompra[]>([]);
  const [approvals, setApprovals] = useState<AprovacaoPrecoCompra[]>([]);
  const [compliance, setCompliance] = useState<ConformidadeCompra | null>(null);
  const [canApprovePrice, setCanApprovePrice] = useState(false);
  const [canValidateNormativeBasis, setCanValidateNormativeBasis] = useState(false);
  const [budgets, setBudgets] = useState<DotacaoCompra[]>([]);
  const [suppliers, setSuppliers] = useState<FornecedorCompra[]>([]);
  const [evidenceFile, setEvidenceFile] = useState<File | null>(null);
  const dadosReqRef = useRef(0);
  const [approvalForms, setApprovalForms] = useState<
    Record<
      string,
      {
        method: "media" | "mediana" | "menor" | "outro";
        methodJustification: string;
        exceptionalJustification: string;
        otherUnitPrice: string;
      }
    >
  >({});
  const [complianceForm, setComplianceForm] = useState({
    funding_source_type: "unknown",
    funding_source_description: "",
    transfer_agreement_number: "",
    normative_basis: "pending",
    in65_applicability: "pending",
    local_regulation_name: "",
    local_regulation_reference: "",
    legal_review_notes: "",
    priority_sources_justification: "",
    supplier_non_response_record: "",
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [gerandoDossieTce, setGerandoDossieTce] = useState(false);
  const [itemFormOpen, setItemFormOpen] = useState(false);
  const quoteLock = useRef(false);
  const pendingQuote = useRef<{ id: string; scope: string; fingerprint: string } | null>(null);
  const [quoteTarget, setQuoteTarget] = useState<string | null>(null);
  const [budgetFormOpen, setBudgetFormOpen] = useState(false);
  const [mapaAberto, setMapaAberto] = useState(false);
  const [itemArquivando, setItemArquivando] = useState<ItemCompra | null>(null);
  const [dotacaoArquivando, setDotacaoArquivando] = useState<DotacaoCompra | null>(null);

  const emptyItem = {
    description: "",
    technical_specification: "",
    unit: "unidade",
    quantity: "1",
    estimated_unit_price: "",
    delivery_location: "",
  };
  const [itemForm, setItemForm] = useState(emptyItem);
  const [quoteForm, setQuoteForm] = useState({
    supplier_id: "sem_fornecedor",
    source_name: "",
    reference_url: "",
    quoted_at: dataHojeLocalISO(),
    quantity: "1",
    unit_price: "",
    delivery_cost: "0",
    notes: "",
    source_type: "painel_precos",
    supplier_selection_justification: "",
    reference_identifier: "",
    accessed_at: new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16),
    source_tax_id: "",
    source_contact_name: "",
    source_contact_email: "",
    source_contact_phone: "",
    source_address: "",
    brand_model: "",
    delivery_term: "",
    payment_terms: "",
    warranty_terms: "",
    supplier_response_deadline: "",
    supplier_consultation_sent_at: dataHojeLocalISO(),
    supplier_consultation_response_deadline: "",
  });
  const [budgetForm, setBudgetForm] = useState({
    fiscal_year: String(new Date().getFullYear()),
    budget_unit: "",
    functional_program: "",
    budget_action: "",
    expense_nature: "",
    funding_source: "",
    allocated_amount: "",
    notes: "",
  });

  const carregarDados = useCallback(async () => {
    const req = ++dadosReqRef.current;
    if (!props.aberto) {
      setEvidenceFile(null);
      return;
    }
    setLoading(true);

    try {
      const [
        itemRows,
        budgetRows,
        supplierRows,
        approvalRows,
        processComplianceResult,
        tenantComplianceResult,
        capabilityResult,
      ] = await Promise.all([
        carregarTodasAsPaginas<ItemCompra>((inicio, fim) =>
          db
            .from("procurement_items")
            .select("*")
            .eq("tenant_id", props.tenantId)
            .eq("process_id", props.processId)
            .eq("is_active", true)
            .order("line_number")
            .order("id")
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<DotacaoCompra>((inicio, fim) =>
          db
            .from("procurement_budget_allocations")
            .select("*")
            .eq("tenant_id", props.tenantId)
            .eq("process_id", props.processId)
            .eq("is_active", true)
            .order("fiscal_year", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<FornecedorCompra>((inicio, fim) =>
          db
            .from("suppliers")
            .select(
              "id,legal_name,trade_name,cnpj,contact_name,contact_email,contact_phone,street,street_number,complement,neighborhood,city,state,postal_code",
            )
            .eq("tenant_id", props.tenantId)
            .order("legal_name")
            .order("id")
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<AprovacaoPrecoCompra>((inicio, fim) =>
          db
            .from("procurement_price_approvals")
            .select("*")
            .eq("tenant_id", props.tenantId)
            .eq("process_id", props.processId)
            .order("approved_at", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ),
        db
          .from("procurement_process_compliance")
          .select("*")
          .eq("tenant_id", props.tenantId)
          .eq("process_id", props.processId)
          .maybeSingle(),
        db
          .from("tenant_procurement_compliance")
          .select("*")
          .eq("tenant_id", props.tenantId)
          .maybeSingle(),
        db.rpc("get_procurement_price_capabilities", { p_tenant_id: props.tenantId }),
      ]);
      if (req !== dadosReqRef.current) return;
      if (processComplianceResult.error) throw processComplianceResult.error;
      if (tenantComplianceResult.error) throw tenantComplianceResult.error;
      if (capabilityResult.error) throw capabilityResult.error;
      setApprovals(approvalRows);
      setCompliance(processComplianceResult.data);
      setCanApprovePrice(Boolean(capabilityResult.data?.[0]?.can_approve_price));
      setCanValidateNormativeBasis(
        Boolean(capabilityResult.data?.[0]?.can_validate_normative_basis),
      );
      const processCompliance = processComplianceResult.data;
      const tenantCompliance = tenantComplianceResult.data;
      setComplianceForm({
        funding_source_type: processCompliance?.funding_source_type ?? "unknown",
        funding_source_description: processCompliance?.funding_source_description ?? "",
        transfer_agreement_number: processCompliance?.transfer_agreement_number ?? "",
        normative_basis:
          processCompliance?.normative_basis ?? tenantCompliance?.normative_basis ?? "pending",
        in65_applicability:
          processCompliance?.in65_applicability ??
          tenantCompliance?.in65_applicability ??
          "pending",
        local_regulation_name:
          processCompliance?.local_regulation_name ?? tenantCompliance?.local_regulation_name ?? "",
        local_regulation_reference:
          processCompliance?.local_regulation_reference ??
          tenantCompliance?.local_regulation_reference ??
          "",
        legal_review_notes: processCompliance?.legal_review_notes ?? "",
        priority_sources_justification: processCompliance?.priority_sources_justification ?? "",
        supplier_non_response_record: processCompliance?.supplier_non_response_record ?? "",
      });

      const itemIds = itemRows.map((item) => item.id);
      const quoteRows: CotacaoCompra[] = [];
      // Keep PostgREST URL filters bounded even when a process contains many items.
      for (let inicio = 0; inicio < itemIds.length; inicio += 100) {
        const itemIdsPagina = itemIds.slice(inicio, inicio + 100);
        const quotesPage = await carregarTodasAsPaginas<CotacaoCompra>((from, to) =>
          db
            .from("procurement_price_quotes")
            .select("*")
            .eq("tenant_id", props.tenantId)
            .in("procurement_item_id", itemIdsPagina)
            .order("quoted_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        );
        quoteRows.push(...quotesPage);
      }

      if (req !== dadosReqRef.current) return;
      setItems(itemRows);
      setQuotes(quoteRows);
      setBudgets(budgetRows);
      setSuppliers(supplierRows);
    } catch (error) {
      if (req !== dadosReqRef.current) return;
      setItems([]);
      setQuotes([]);
      setBudgets([]);
      setSuppliers([]);
      setApprovals([]);
      setCompliance(null);
      setCanApprovePrice(false);
      setCanValidateNormativeBasis(false);
      toast.error(
        error instanceof Error ? error.message : "Falha ao carregar os dados da contratação.",
      );
    } finally {
      if (req === dadosReqRef.current) setLoading(false);
    }
  }, [props.aberto, props.tenantId, props.processId]);

  useEffect(() => {
    void carregarDados();
  }, [carregarDados]);

  async function salvarItem(event: React.FormEvent) {
    event.preventDefault();
    if (!props.canCreate) {
      toast.error("Seu perfil não possui permissão para cadastrar itens nesta Secretaria.");
      return;
    }
    const quantity = numeroDecimal(itemForm.quantity);
    const unitPrice = itemForm.estimated_unit_price.trim()
      ? numeroDecimal(itemForm.estimated_unit_price)
      : null;
    if (!Number.isFinite(quantity) || quantity <= 0) {
      toast.error("Informe uma quantidade maior que zero.");
      return;
    }
    if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0)) {
      toast.error("O preço unitário estimado é inválido.");
      return;
    }
    setSaving(true);
    let error: { code?: string; message: string } | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: lastRow, error: lastErr } = await db
        .from("procurement_items")
        .select("line_number")
        .eq("tenant_id", props.tenantId)
        .eq("process_id", props.processId)
        .order("line_number", { ascending: false })
        .limit(1);
      if (lastErr) {
        error = lastErr;
        break;
      }
      const nextLineNumber = (lastRow?.[0]?.line_number ?? 0) + 1;
      const insertRes = await db.from("procurement_items").insert({
        tenant_id: props.tenantId,
        process_id: props.processId,
        line_number: nextLineNumber,
        description: itemForm.description.trim(),
        technical_specification: itemForm.technical_specification.trim() || null,
        unit: normalizeHealthUnit(itemForm.unit),
        quantity,
        estimated_unit_price: unitPrice,
        delivery_location: itemForm.delivery_location.trim() || null,
        created_by: props.userId,
        updated_by: props.userId,
      });
      error = insertRes.error;
      if (!error || error.code !== "23505") break;
    }
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setItemForm(emptyItem);
    setItemFormOpen(false);
    toast.success("Item de contratação cadastrado.");
    await carregarDados();
  }

  async function salvarCotacao(event: React.FormEvent) {
    event.preventDefault();
    if (!quoteTarget || saving || quoteLock.current) return;
    quoteLock.current = true;
    try {
      await registrarCotacao(quoteTarget);
    } catch {
      toast.error("Não foi possível confirmar a cotação. Confira a conexão e tente novamente.");
    } finally {
      quoteLock.current = false;
      setSaving(false);
    }
  }

  async function registrarCotacao(itemId: string) {
    const quoteQuantity = numeroDecimal(quoteForm.quantity);
    const unitPrice = numeroDecimal(quoteForm.unit_price);
    const deliveryCost = numeroDecimal(quoteForm.delivery_cost || "0");
    if (
      !Number.isFinite(quoteQuantity) ||
      quoteQuantity <= 0 ||
      !Number.isFinite(unitPrice) ||
      unitPrice < 0 ||
      !Number.isFinite(deliveryCost) ||
      deliveryCost < 0
    ) {
      toast.error("Informe quantidade, preço e frete válidos.");
      return;
    }
    if (quoteForm.reference_url && !/^https:\/\//i.test(quoteForm.reference_url.trim())) {
      toast.error("A referência da cotação deve usar HTTPS.");
      return;
    }
    const item = items.find((entry) => entry.id === itemId);
    const supplier = suppliers.find((entry) => entry.id === quoteForm.supplier_id);
    if (
      quoteForm.source_type === "fornecedor" &&
      quoteForm.supplier_selection_justification.trim().length < 10
    ) {
      toast.error("Justifique a escolha do fornecedor consultado (mínimo de 10 caracteres).");
      return;
    }
    if (
      quoteForm.source_type === "fornecedor" &&
      (!quoteForm.supplier_consultation_sent_at ||
        !quoteForm.supplier_consultation_response_deadline ||
        quoteForm.supplier_consultation_response_deadline < quoteForm.supplier_consultation_sent_at)
    ) {
      toast.error("Informe a data de envio e um prazo de resposta válido para o fornecedor.");
      return;
    }
    if (quoteForm.source_type === "fornecedor" && !evidenceFile) {
      toast.error("Anexe a proposta formal do fornecedor antes de registrar a cotação.");
      return;
    }
    if (evidenceFile && !validQuoteEvidence(evidenceFile)) {
      toast.error("Envie um PDF, DOC, DOCX, XLS, XLSX, JPG ou PNG não vazio de até 20 MB.");
      return;
    }
    const payload = {
      tenant_id: props.tenantId,
      procurement_item_id: itemId,
      supplier_id: quoteForm.supplier_id === "sem_fornecedor" ? null : quoteForm.supplier_id,
      source_name: quoteForm.source_name.trim() || supplier?.legal_name || "",
      source_type: quoteForm.source_type,
      supplier_selection_justification:
        quoteForm.source_type === "fornecedor"
          ? quoteForm.supplier_selection_justification.trim()
          : null,
      reference_identifier: quoteForm.reference_identifier.trim() || null,
      reference_url: quoteForm.reference_url.trim() || null,
      quoted_at: quoteForm.quoted_at,
      accessed_at: quoteForm.accessed_at ? new Date(quoteForm.accessed_at).toISOString() : null,
      supplier_response_deadline: quoteForm.supplier_response_deadline || null,
      supplier_consultation_sent_at:
        quoteForm.source_type === "fornecedor" ? quoteForm.supplier_consultation_sent_at : null,
      supplier_consultation_response_deadline:
        quoteForm.source_type === "fornecedor"
          ? quoteForm.supplier_consultation_response_deadline
          : null,
      source_tax_id: quoteForm.source_tax_id.trim() || supplier?.cnpj || null,
      source_contact_name: quoteForm.source_contact_name.trim() || supplier?.contact_name || null,
      source_contact_email:
        quoteForm.source_contact_email.trim() || supplier?.contact_email || null,
      source_contact_phone:
        quoteForm.source_contact_phone.trim() || supplier?.contact_phone || null,
      source_address:
        quoteForm.source_address.trim() ||
        [
          supplier?.street,
          supplier?.street_number,
          supplier?.complement,
          supplier?.neighborhood,
          supplier?.city,
          supplier?.state,
          supplier?.postal_code,
        ]
          .filter(Boolean)
          .join(", ") ||
        null,
      brand_model: quoteForm.brand_model.trim() || null,
      delivery_term: quoteForm.delivery_term.trim() || null,
      payment_terms: quoteForm.payment_terms.trim() || null,
      warranty_terms: quoteForm.warranty_terms.trim() || null,
      quantity: quoteQuantity,
      unit_price: unitPrice,
      delivery_cost: deliveryCost,
      notes: quoteForm.notes.trim() || null,
      created_by: props.userId,
      updated_by: props.userId,
    };
    const scope = JSON.stringify([props.tenantId, props.userId, itemId]);
    const fingerprint = JSON.stringify(payload);
    const pending = pendingQuote.current;
    const previous = pending?.scope === scope ? pending : null;
    const id = previous?.id ?? crypto.randomUUID();
    setSaving(true);
    const findQuote = () =>
      db
        .from("procurement_price_quotes")
        .select("id")
        .eq("tenant_id", props.tenantId)
        .eq("procurement_item_id", itemId)
        .eq("created_by", props.userId)
        .eq("id", id)
        .maybeSingle();

    // Uma tentativa sem confirmação conserva o UUID até a reconciliação.
    let confirmed = false;
    if (previous) {
      const check = await findQuote();
      if (check.error) throw check.error;
      confirmed = Boolean(check.data);
      if (confirmed && previous.fingerprint !== fingerprint) {
        pendingQuote.current = null;
        setQuoteTarget(null);
        setEvidenceFile(null);
        toast.warning("A cotação anterior foi salva. Confira os dados antes de incluir outra.");
        await carregarDados();
        return;
      }
    }
    if (!confirmed) {
      pendingQuote.current = { id, scope, fingerprint };
      const result = await db
        .from("procurement_price_quotes")
        .insert({ ...payload, id })
        .select("id")
        .single();
      if (result.error) {
        if (result.error.code !== "23505" && /^[A-Z0-9]{5}$/.test(result.error.code)) {
          pendingQuote.current = null;
          toast.error(result.error.message);
          return;
        }
        const check = await findQuote();
        if (!check.data) throw result.error;
      }
    }
    pendingQuote.current = null;
    let evidenceWarning: string | null = null;
    if (evidenceFile) {
      try {
        await attachQuoteEvidence(
          props.tenantId,
          props.userId,
          itemId,
          id,
          evidenceFile,
          quoteForm.source_type === "fornecedor",
        );
      } catch (uploadErr) {
        evidenceWarning =
          uploadErr instanceof Error ? uploadErr.message : "Falha ao enviar o comprovante.";
      }
    }
    setQuoteTarget(null);
    setEvidenceFile(null);
    setQuoteForm({
      supplier_id: "sem_fornecedor",
      source_name: "",
      reference_url: "",
      quoted_at: dataHojeLocalISO(),
      quantity: String(item?.quantity ?? 1),
      unit_price: "",
      delivery_cost: "0",
      notes: "",
      source_type: "painel_precos",
      supplier_selection_justification: "",
      reference_identifier: "",
      accessed_at: new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
        .toISOString()
        .slice(0, 16),
      supplier_response_deadline: "",
      supplier_consultation_sent_at: dataHojeLocalISO(),
      supplier_consultation_response_deadline: "",
      source_tax_id: "",
      source_contact_name: "",
      source_contact_email: "",
      source_contact_phone: "",
      source_address: "",
      brand_model: "",
      delivery_term: "",
      payment_terms: "",
      warranty_terms: "",
    });
    if (evidenceWarning) {
      toast.warning(`Cotação salva. ${evidenceWarning}`);
    } else {
      toast.success("Cotação registrada com rastreabilidade da fonte.");
    }
    await carregarDados();
  }

  async function exportarMapa(formato: "docx" | "pdf" | "workflow") {
    setSaving(true);
    try {
      const { buildDocxFromText, generateDocx, docxToModel, renderPdf } =
        await import("@/lib/docx-engine");
      const { carregarTimbradoSecretaria } = await import("@/lib/document-branding");
      const { buildPriceMatrix, isApproved } = await import("@/lib/price-matrix-helper");
      const { data: tenant, error } = await db
        .from("tenants")
        .select("name")
        .eq("id", props.tenantId)
        .single();
      if (error) throw error;
      const { data: profile, error: profileError } = await db
        .from("profiles")
        .select("full_name")
        .eq("id", props.userId)
        .single();
      if (profileError) throw profileError;
      const branding = await carregarTimbradoSecretaria(props.tenantId, tenant.name);
      const clean = (value: unknown) => String(value ?? "Não informado").replace(/[\t\r\n]/g, " ");
      const activeItems = items.filter((item) => item.is_active);
      const currentApprovals = approvals.filter((approval) => approval.status === "approved");
      const allItemsApproved =
        activeItems.length > 0 &&
        activeItems.every(
          (item) =>
            item.estimated_price_source === "approved" &&
            currentApprovals.some((approval) => approval.procurement_item_id === item.id),
        );
      const normativeValidated = compliance?.legal_review_status === "validated";
      const mapaPronto = allItemsApproved && normativeValidated;
      const fundingSourceLabels: Record<string, string> = {
        own_resources: "Recursos próprios do ente",
        federal_transfer: "Transferência da União",
        state_transfer: "Transferência estadual",
        other_transfer: "Outra transferência voluntária",
        mixed: "Recursos de origens mistas",
      };
      const fundingSourceLabel =
        fundingSourceLabels[compliance?.funding_source_type ?? ""] ??
        "Origem dos recursos não informada";
      const basisLabel =
        compliance?.normative_basis === "in65_2021"
          ? "IN SEGES/ME nº 65/2021"
          : compliance?.normative_basis === "local_regulation"
            ? `Regulamentação local: ${compliance.local_regulation_name ?? "não informada"} — ${compliance.local_regulation_reference ?? "referência pendente"}`
            : compliance?.normative_basis === "other"
              ? "Outro enquadramento normativo"
              : "Enquadramento normativo pendente";
      const applicabilityLabel =
        compliance?.in65_applicability === "applicable"
          ? "IN 65 aplicável"
          : compliance?.in65_applicability === "adopted"
            ? "IN 65 adotada pelo órgão"
            : compliance?.in65_applicability === "not_applicable"
              ? "IN 65 declarada não aplicável — ver justificativa"
              : "Aplicabilidade pendente de análise";
      const lines = [
        "MAPA COMPARATIVO DE PREÇOS — PESQUISA E ESTIMATIVA",
        mapaPronto
          ? "Situação: preços dos itens aprovados e enquadramento normativo validado especificamente para este processo."
          : "RASCUNHO — NÃO HOMOLOGADO — PENDENTE DE APROVAÇÃO DOS PREÇOS E/OU VALIDAÇÃO NORMATIVA.",
        `Processo: ${props.processNumber}`,
        `Órgão: ${tenant.name}`,
        `Emitido em: ${new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })} (Brasília)`,
        `Responsável pela emissão: ${profile.full_name}`,
        `Origem dos recursos: ${fundingSourceLabel}`,
        `Descrição da fonte/programa: ${clean(compliance?.funding_source_description)}`,
        `Convênio/instrumento de transferência: ${clean(compliance?.transfer_agreement_number)}`,
        `Base normativa declarada: ${basisLabel}`,
        `Aplicabilidade da IN 65/2021: ${applicabilityLabel}`,
        `Validação normativa: ${normativeValidated ? "Validada pela autoridade registrada no sistema em " + formatarData(compliance?.validated_at ?? "") : "Pendente de validação da assessoria/autoridade competente"}`,
        compliance?.legal_review_notes
          ? `Observações jurídicas: ${clean(compliance.legal_review_notes)}`
          : "",
        compliance?.priority_sources_justification
          ? `Justificativa para não priorizar os parâmetros I e II do art. 5º: ${clean(compliance.priority_sources_justification)}`
          : "",
        compliance?.supplier_non_response_record
          ? `Fornecedores consultados sem proposta: ${clean(compliance.supplier_non_response_record)}`
          : "",
        "Critério de análise: as cotações ativas compõem a série de preços; os alertas estatísticos são subsídios de análise e não excluem automaticamente valores.",
        "Fórmula de preço efetivo: (preço unitário × quantidade cotada + frete) ÷ quantidade cotada. Total aprovado: preço unitário aprovado × quantidade prevista do item.",
      ].filter(Boolean);
      const matrix = buildPriceMatrix(activeItems, quotes);
      const money = (value: number | null) => (value === null ? "—" : formatarMoeda(value));
      if (matrix.columns.length) {
        lines.push(
          "",
          "QUADRO SINTÉTICO COMPARATIVO — PROPOSTAS POR FORNECEDOR",
          "Preços unitários efetivos com frete. O menor valor é indicado por asterisco. Cotações distintas da mesma fonte são preservadas.",
        );
        // Keep the matrix readable in A4 landscape, even with many sources.
        const columnsPerTable = 3;
        for (let offset = 0; offset < matrix.columns.length; offset += columnsPerTable) {
          const columns = matrix.columns.slice(offset, offset + columnsPerTable);
          lines.push(
            "",
            `FONTES ${offset + 1} A ${offset + columns.length} DE ${matrix.columns.length}`,
            [
              "Item",
              "Descrição",
              "Qtd",
              "Unid",
              ...columns.map((column) => clean(column.label)),
              "Menor Cotado",
              "Situação",
            ].join("\t"),
          );
          for (const row of matrix.rows) {
            lines.push(
              [
                row.item.line_number,
                row.item.description,
                row.item.quantity,
                row.item.unit,
                ...columns.map(
                  (column) =>
                    row.cells[column.id]
                      ?.map(
                        (cell) =>
                          money(cell.price) + (cell.price === row.summary.menor ? " *" : ""),
                      )
                      .join(" / ") ?? "—",
                ),
                money(row.summary.menor),
                isApproved(row.item, currentApprovals) ? "APROVADO" : "PENDENTE",
              ]
                .map(clean)
                .join("\t"),
            );
          }
        }
      }
      lines.push(
        "",
        "INDICADORES ESTATÍSTICOS POR ITEM",
        ["Item", "Menor", "Mediana", "Média", "CV amostral", "Amostras"].join("\t"),
      );
      for (const row of matrix.rows) {
        const cv = row.summary.coeficienteVariacao;
        lines.push(
          [
            row.item.line_number,
            money(row.summary.menor),
            money(row.summary.mediana),
            money(row.summary.media),
            cv === null ? "—" : cv.toFixed(2) + "%" + (cv > 25 ? " (alerta)" : ""),
            row.summary.quantidade,
          ].join("\t"),
        );
      }
      let approvedCents = 0;
      lines.push(
        "",
        "CONSOLIDAÇÃO DOS VALORES DE REFERÊNCIA / HOMOLOGADOS",
        ["Item", "Descrição", "Qtd", "Unid", "Método", "Unitário Homologado", "Total do Item"].join(
          "\t",
        ),
      );
      for (const item of activeItems) {
        const approval = isApproved(item, currentApprovals)
          ? currentApprovals.find((entry) => entry.procurement_item_id === item.id)
          : undefined;
        if (approval) approvedCents += Math.round(approval.approved_total_price * 100);
        lines.push(
          [
            item.line_number,
            item.description,
            item.quantity,
            item.unit,
            approval?.method.toUpperCase() ?? "PENDENTE",
            approval ? formatarMoeda(approval.approved_unit_price) : "Pendente",
            approval ? formatarMoeda(approval.approved_total_price) : "Pendente",
          ]
            .map(clean)
            .join("\t"),
        );
      }
      lines.push(
        [
          allItemsApproved ? "TOTAL GERAL DO PROCESSO" : "TOTAL PARCIAL APROVADO",
          "",
          "",
          "",
          "",
          "",
          formatarMoeda(approvedCents / 100),
        ].join("\t"),
      );
      if (!allItemsApproved)
        lines.push(
          "O total homologado integral permanece pendente até a aprovação dos preços de todos os itens ativos.",
        );

      for (const item of activeItems) {
        const rows = quotes
          .filter((quote) => quote.procurement_item_id === item.id && quote.is_active)
          .sort(
            (a, b) =>
              (precoUnitarioComFrete(a) ?? Infinity) - (precoUnitarioComFrete(b) ?? Infinity),
          );
        const archived = quotes.filter(
          (quote) => quote.procurement_item_id === item.id && !quote.is_active,
        );
        const summary = calcularResumoDePrecos(rows);
        const approval = currentApprovals.find((entry) => entry.procurement_item_id === item.id);
        const signals = expurgarAmostrasInconsistentes(rows);
        const dispersion = analisarDispersaoPrecos(
          rows.map(precoUnitarioComFrete).filter((value): value is number => value !== null),
        );
        lines.push(
          "",
          `ITEM ${item.line_number} — ${clean(item.description)}`,
          `Especificação: ${clean(item.technical_specification)}`,
          `Unidade: ${item.unit} · Quantidade prevista: ${item.quantity} · Local de entrega: ${clean(item.delivery_location)}`,
          `Preço unitário atualmente registrado: ${formatarMoeda(item.estimated_unit_price)} · Total do item: ${formatarMoeda(item.estimated_total)}`,
          `Situação do preço: ${approval ? "APROVADO" : "PENDENTE DE APROVAÇÃO"}`,
          `Cotações ativas consideradas: ${summary.quantidade}`,
        );
        if (approval) {
          lines.push(
            `Método aprovado: ${approval.method}`,
            `Justificativa do método: ${clean(approval.method_justification)}`,
            `Preço unitário aprovado: ${formatarMoeda(approval.approved_unit_price)}`,
            `Preço total aprovado: ${formatarMoeda(approval.approved_total_price)}`,
            `Aprovado em: ${formatarData(approval.approved_at)} · Responsável autenticado: ${approval.approved_by}`,
            `Amostras consideradas na aprovação: ${approval.sample_count}`,
            ...(approval.exceptional_justification
              ? [
                  `Justificativa excepcional para menos de três preços: ${clean(approval.exceptional_justification)}`,
                ]
              : []),
          );
        } else {
          lines.push(
            "Método e valor homologado: pendentes. A mediana abaixo é apenas referência estatística, não preço aprovado.",
          );
        }
        lines.push(
          "COMPARATIVO DOS PREÇOS EFETIVOS",
          [
            "Fonte",
            "Data",
            "Quantidade",
            "Preço unitário",
            "Frete total",
            "Preço total",
            "Unitário com frete",
          ].join("\t"),
        );
        for (const quote of rows) {
          lines.push(
            [
              quote.source_name,
              formatarData(quote.quoted_at),
              quote.quantity,
              formatarMoeda(quote.unit_price),
              formatarMoeda(quote.delivery_cost),
              formatarMoeda(quote.total_price),
              formatarMoeda(precoUnitarioComFrete(quote)),
            ]
              .map(clean)
              .join("\t"),
          );
        }

        lines.push(
          "FORMALIZAÇÃO DA CONSULTA A FORNECEDORES",
          ["Fornecedor", "Envio da solicitação", "Prazo concedido para resposta"].join("\t"),
        );
        const formalSupplierQuotes = rows.filter((quote) => quote.source_type === "fornecedor");
        if (formalSupplierQuotes.length === 0) {
          lines.push("Não houve pesquisa direta com fornecedores neste item.");
        } else {
          for (const quote of formalSupplierQuotes) {
            lines.push(
              [
                quote.source_name,
                quote.supplier_consultation_sent_at
                  ? formatarData(quote.supplier_consultation_sent_at)
                  : "",
                quote.supplier_consultation_response_deadline
                  ? formatarData(quote.supplier_consultation_response_deadline)
                  : "",
              ]
                .map(clean)
                .join("\t"),
            );
          }
        }

        lines.push(
          "IDENTIFICAÇÃO E RASTREABILIDADE DAS FONTES",
          [
            "Fonte",
            "Tipo",
            "Identificador",
            "CPF/CNPJ",
            "Acesso à fonte",
            "Validade",
            "Referência eletrônica",
          ].join("\t"),
        );
        for (const quote of rows) {
          const supplier = suppliers.find((entry) => entry.id === quote.supplier_id);
          lines.push(
            [
              quote.source_name,
              quote.source_type,
              quote.reference_identifier,
              quote.source_tax_id ?? supplier?.cnpj,
              quote.accessed_at ? new Date(quote.accessed_at).toLocaleString("pt-BR") : "",
              quote.supplier_response_deadline
                ? formatarData(quote.supplier_response_deadline)
                : "",
              quote.reference_url,
            ]
              .map(clean)
              .join("\t"),
          );
        }

        lines.push(
          "JUSTIFICATIVA DA ESCOLHA DOS FORNECEDORES",
          ["Fornecedor", "Justificativa documentada"].join("\t"),
        );
        const directSupplierQuotes = rows.filter((quote) => quote.source_type === "fornecedor");
        if (directSupplierQuotes.length === 0) {
          lines.push("Não foram utilizadas cotações diretas de fornecedores neste item.");
        } else {
          for (const quote of directSupplierQuotes) {
            lines.push(
              [quote.source_name, quote.supplier_selection_justification].map(clean).join("\t"),
            );
          }
        }

        lines.push(
          "CONDIÇÕES COMERCIAIS E COMPROVANTES",
          [
            "Fonte",
            "Marca/modelo",
            "Entrega",
            "Pagamento",
            "Garantia",
            "Comprovante",
            "Observações",
          ].join("\t"),
        );
        for (const quote of rows) {
          lines.push(
            [
              quote.source_name,
              quote.brand_model,
              quote.delivery_term,
              quote.payment_terms,
              quote.warranty_terms,
              [
                quote.evidence_file_name,
                quote.evidence_mime_type,
                quote.evidence_file_size ? `${quote.evidence_file_size} bytes` : "",
              ]
                .filter(Boolean)
                .join(" / "),
              quote.notes,
            ]
              .map(clean)
              .join("\t"),
          );
        }

        lines.push(
          "CONTATOS DAS FONTES",
          ["Fonte", "Responsável", "E-mail", "Telefone", "Endereço"].join("\t"),
        );
        for (const quote of rows) {
          const supplier = suppliers.find((entry) => entry.id === quote.supplier_id);
          lines.push(
            [
              quote.source_name,
              quote.source_contact_name ?? supplier?.contact_name,
              quote.source_contact_email ?? supplier?.contact_email,
              quote.source_contact_phone ?? supplier?.contact_phone,
              quote.source_address ??
                [
                  supplier?.street,
                  supplier?.street_number,
                  supplier?.complement,
                  supplier?.neighborhood,
                  supplier?.city,
                  supplier?.state,
                  supplier?.postal_code,
                ]
                  .filter(Boolean)
                  .join(", "),
            ]
              .map(clean)
              .join("\t"),
          );
        }

        for (const quote of rows) {
          const signal = signals.find((entry) => entry.cotacao.id === quote.id);
          if (signal?.motivos.length) {
            lines.push(
              `Alerta estatístico para análise humana — ${clean(quote.source_name)}: ${signal.motivos.join("; ")}`,
            );
          }
        }
        lines.push("COTAÇÕES EXPURGADAS — PRESERVADAS PARA RASTREABILIDADE");
        if (archived.length === 0) {
          lines.push("Nenhuma cotação expurgada deste item.");
        } else {
          for (const quote of archived) {
            lines.push(
              `Fonte: ${quote.source_name} · Tipo: ${quote.source_type} · Data: ${formatarData(quote.quoted_at)} · Unitário efetivo: ${formatarMoeda(precoUnitarioComFrete(quote))} · Motivo do expurgo: ${clean(quote.justificativa_expurgo)} · Comprovante: ${clean(quote.evidence_file_name)}`,
            );
          }
        }
        lines.push(
          `Menor preço ativo: ${formatarMoeda(summary.menor)} · Média: ${formatarMoeda(summary.media)} · Mediana: ${formatarMoeda(summary.mediana)} · CV amostral: ${summary.coeficienteVariacao?.toFixed(2) ?? "não calculável"}%.`,
          dispersion.dispersaoExcessiva
            ? "ALERTA: coeficiente de variação superior a 25%; revisar fontes, comparabilidade e justificativas."
            : "Dispersão: sem alerta de CV superior a 25% nesta amostra.",
        );
      }
      lines.push(
        "",
        "DECLARAÇÃO DE CONFORMIDADE E ENCERRAMENTO DA PESQUISA",
        "Referência legal: art. 23 da Lei Federal nº 14.133/2021; IN SEGES/ME nº 65/2021 quando aplicável, ou regulamentação local pertinente.",
        mapaPronto
          ? "Os preços dos itens e o enquadramento normativo constam como aprovados no sistema. A metodologia, as justificativas e as fontes estão registradas nas seções anteriores. A declaração de conformidade e o encerramento dependem de conferência e assinatura pelos responsáveis."
          : "RASCUNHO — pesquisa pendente de aprovação dos preços e/ou validação normativa. A declaração de conformidade e o encerramento não estão formalizados.",
        "",
        "___________________________________________________",
        `Identificação para conferência: ${clean(profile.full_name)} (responsável pela emissão)`,
        "Responsável pela Pesquisa de Preços",
        "",
        "___________________________________________________",
        "Autoridade Competente / Ordenador de Despesas",
        "Data: _____/_____/________",
      );
      if (formato === "workflow") {
        const { data, error } = await db
          .from("generated_documents")
          .insert({
            tenant_id: props.tenantId,
            process_id: props.processId,
            title: `Mapa comparativo — ${props.processNumber}`,
            content_snapshot: lines.join("\n"),
            process_snapshot: { document_kind: "price_map" },
            status: "draft",
          })
          .select("id")
          .single();
        if (error) throw error;
        if (!mapaPronto) {
          toast.warning(
            "Rascunho criado. A tramitação será liberada após aprovar todos os preços e validar o enquadramento normativo.",
          );
        } else {
          toast.success(
            "Mapa completo gerado como rascunho para conferência e aprovação independente.",
          );
        }
        window.location.assign("/documentos?documento=" + encodeURIComponent(data.id));
        return;
      }
      const generated = await generateDocx({
        template: await buildDocxFromText(
          lines.join("\n"),
          mapaPronto ? "MAPA COMPARATIVO DE PREÇOS" : "RASCUNHO — MAPA COMPARATIVO DE PREÇOS",
          "landscape",
        ),
        values: {},
        items: [],
        branding,
      });
      const bytes =
        formato === "docx"
          ? generated.bytes
          : await renderPdf(
              { ...(await docxToModel(generated.bytes)), footerText: [] },
              {
                branding,
                title: mapaPronto ? "Mapa comparativo" : "Rascunho — mapa comparativo",
                useTemplatePageSize: true,
              },
            );
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], {
          type:
            formato === "pdf"
              ? "application/pdf"
              : "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `mapa-${props.processNumber.replace(/[^a-z0-9_-]/gi, "-")}.${formato}`;
      a.click();
      URL.revokeObjectURL(url);
      if (!mapaPronto) {
        toast.warning(
          "Arquivo exportado como RASCUNHO. A aprovação do preço e a validação normativa continuam pendentes.",
        );
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o mapa.");
    } finally {
      setSaving(false);
    }
  }

  async function exportarDossieTceProcesso() {
    setGerandoDossieTce(true);
    try {
      const { buildDocxFromText, generateDocx, docxToModel, renderPdf } =
        await import("@/lib/docx-engine");
      const { carregarTimbradoSecretaria } = await import("@/lib/document-branding");
      const { calcularResumoDossieProcesso, buildProcessDossierDocumentText } =
        await import("@/lib/process-dossier-pdf-helper");

      const [tenantRes, profileRes, processRes, contractsRes] = await Promise.all([
        db.from("tenants").select("name").eq("id", props.tenantId).single(),
        db.from("profiles").select("full_name").eq("id", props.userId).single(),
        db
          .from("procurement_processes")
          .select("number,title,modality,status,created_at,responsible_name")
          .eq("id", props.processId)
          .eq("tenant_id", props.tenantId)
          .single(),
        db
          .from("contracts")
          .select("number,supplier_id,start_date,end_date,total_value,status")
          .eq("process_id", props.processId)
          .eq("tenant_id", props.tenantId),
      ]);

      if (tenantRes.error) throw tenantRes.error;
      if (profileRes.error) throw profileRes.error;
      if (processRes.error) throw processRes.error;

      const branding = await carregarTimbradoSecretaria(props.tenantId, tenantRes.data.name);
      const supplierById = new Map(suppliers.map((s) => [s.id, s]));

      const fundingSourceLabels: Record<string, string> = {
        own_resources: "Recursos próprios do ente",
        federal_transfer: "Transferência da União",
        state_transfer: "Transferência estadual",
        other_transfer: "Outra transferência voluntária",
        mixed: "Recursos de origens mistas",
      };
      const fundingSourceLabel =
        fundingSourceLabels[compliance?.funding_source_type ?? ""] ??
        compliance?.funding_source_description ??
        "Recursos Ordinários de Saúde";

      const basisLabel =
        compliance?.normative_basis === "in65_2021"
          ? "Lei nº 14.133/2021 & IN SEGES/ME nº 65/2021"
          : compliance?.normative_basis === "local_regulation" && compliance?.local_regulation_name
            ? `Lei nº 14.133/2021 & ${compliance.local_regulation_name}`
            : "Lei Federal nº 14.133/2021";

      const activeItems = items.filter((item) => item.is_active);
      const currentApprovals = approvals.filter((a) => a.status === "approved");

      const dossierItems = activeItems.map((item) => {
        const approval = currentApprovals.find((a) => a.procurement_item_id === item.id);
        const itemQuotes = quotes
          .filter((q) => q.procurement_item_id === item.id && q.is_active)
          .sort(
            (a, b) =>
              (precoUnitarioComFrete(a) ?? Number.POSITIVE_INFINITY) -
              (precoUnitarioComFrete(b) ?? Number.POSITIVE_INFINITY),
          );
        const winnerQuote =
          itemQuotes.find((q) => q.selected_for_estimate) ?? itemQuotes[0] ?? null;
        const winnerSupplier = winnerQuote?.supplier_id
          ? supplierById.get(winnerQuote.supplier_id)
          : undefined;

        const estimatedPrice = Number(item.estimated_unit_price) || 0;
        const winnerEffectivePrice = winnerQuote ? precoUnitarioComFrete(winnerQuote) : null;
        const approvedPrice =
          approval?.approved_unit_price ?? winnerEffectivePrice ?? estimatedPrice;

        return {
          itemNumber: item.line_number,
          description: item.description,
          unit: item.unit,
          quantity: Number(item.quantity) || 0,
          estimatedPrice,
          approvedPrice: Number(approvedPrice) || 0,
          winnerSupplierName: winnerSupplier?.legal_name ?? winnerQuote?.source_name ?? null,
          winnerSupplierCnpj: winnerSupplier?.cnpj || winnerQuote?.source_tax_id || null,
        };
      });

      const quoteGroupMap = new Map<
        string,
        {
          supplierName: string;
          supplierCnpj: string;
          itemIds: Set<string>;
          totalQuotedValue: number;
        }
      >();
      for (const q of quotes.filter((row) => row.is_active)) {
        const sup = q.supplier_id ? supplierById.get(q.supplier_id) : undefined;
        const key = q.supplier_id ?? q.source_name;
        const supplierName = sup?.legal_name ?? q.source_name;
        const supplierCnpj = sup?.cnpj || q.source_tax_id || "Não informado";
        if (!quoteGroupMap.has(key)) {
          quoteGroupMap.set(key, {
            supplierName,
            supplierCnpj,
            itemIds: new Set(),
            totalQuotedValue: 0,
          });
        }
        const entry = quoteGroupMap.get(key)!;
        entry.itemIds.add(q.procurement_item_id);
        entry.totalQuotedValue +=
          Number(
            q.total_price ??
              Number(q.quantity) * Number(q.unit_price) + Number(q.delivery_cost || 0),
          ) || 0;
      }

      const dossierQuotes = Array.from(quoteGroupMap.values()).map((q) => ({
        supplierName: q.supplierName,
        supplierCnpj: q.supplierCnpj,
        quotedItemsCount: q.itemIds.size,
        totalQuotedValue: q.totalQuotedValue,
      }));

      const dossierContracts = (contractsRes.data ?? []).map((c) => {
        const sup = c.supplier_id ? supplierById.get(c.supplier_id) : undefined;
        return {
          number: c.number,
          supplierName: sup?.legal_name ?? "Fornecedor não identificado",
          supplierCnpj: sup?.cnpj || "Não informado",
          startDate: c.start_date ? formatarData(c.start_date) : "—",
          endDate: c.end_date ? formatarData(c.end_date) : "—",
          totalValue: Number(c.total_value) || 0,
          status: c.status,
        };
      });

      const summary = calcularResumoDossieProcesso(dossierItems, dossierContracts.length);
      const docText = buildProcessDossierDocumentText({
        process: {
          number: processRes.data.number,
          title: processRes.data.title,
          modality: MODALIDADES[processRes.data.modality] ?? processRes.data.modality,
          status: processRes.data.status,
          createdAt: formatarData(processRes.data.created_at),
          responsibleName: processRes.data.responsible_name,
          legalBasis: basisLabel,
          fundingSource: fundingSourceLabel,
        },
        items: dossierItems,
        quotes: dossierQuotes,
        contracts: dossierContracts,
        summary,
        generatedBy: profileRes.data.full_name || "Servidor Responsável",
      });

      const generated = await generateDocx({
        template: await buildDocxFromText(
          docText,
          `DOSSIÊ TCE — PROCESSO ${props.processNumber}`,
          "landscape",
        ),
        values: {},
        items: [],
        branding,
      });

      const pdfBytes = await renderPdf(
        { ...(await docxToModel(generated.bytes)), footerText: [] },
        {
          branding,
          title: `Dossiê TCE — Processo ${props.processNumber}`,
          useTemplatePageSize: true,
        },
      );

      const url = URL.createObjectURL(
        new Blob([new Uint8Array(pdfBytes)], { type: "application/pdf" }),
      );
      const a = document.createElement("a");
      a.href = url;
      a.download = `Dossie_TCE_Processo_${props.processNumber.replace(/[^a-zA-Z0-9_-]+/g, "_")}.pdf`;
      a.click();
      URL.revokeObjectURL(url);

      toast.success("Dossiê TCE do Processo gerado com sucesso!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o Dossiê TCE.");
    } finally {
      setGerandoDossieTce(false);
    }
  }
  async function abrirComprovanteCotacao(quote: CotacaoCompra) {
    if (!quote.evidence_storage_path) return;
    try {
      if (quote.source_type === "fornecedor") {
        const { data } = await db.storage
          .from("gfs-private-documents")
          .createSignedUrl(quote.evidence_storage_path, 60);
        if (data?.signedUrl) {
          window.open(data.signedUrl, "_blank", "noopener,noreferrer");
          return;
        }
      }
      const signedUrl = await getSignedDownloadUrl({
        storagePath: quote.evidence_storage_path,
        tenantId: props.tenantId,
        fallbackToLegacyOnMissing: true,
      });
      window.open(signedUrl, "_blank", "noopener,noreferrer");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Comprovante indisponível para consulta.");
    }
  }

  async function anexarComprovanteCotacao(quote: CotacaoCompra, file: File) {
    if (!props.canUpdate || saving || !quote.is_active || quote.evidence_storage_path) return;
    setSaving(true);
    try {
      await attachQuoteEvidence(
        props.tenantId,
        props.userId,
        quote.procurement_item_id,
        quote.id,
        file,
        quote.source_type === "fornecedor",
      );
      toast.success("Comprovante anexado à cotação.");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível anexar o comprovante.",
      );
    } finally {
      setSaving(false);
      await carregarDados();
    }
  }

  function renderComprovante(quote: CotacaoCompra) {
    if (quote.evidence_storage_path) {
      return (
        <button
          type="button"
          className="block text-xs text-primary underline"
          onClick={() => void abrirComprovanteCotacao(quote)}
        >
          Comprovante: {quote.evidence_file_name}
        </button>
      );
    }
    if (!props.canUpdate && quote.source_type !== "fornecedor") return null;
    return (
      <div className="space-y-1 text-xs">
        {quote.source_type === "fornecedor" && <p className="font-medium">Proposta pendente</p>}
        {props.canUpdate && (
          <label className="block">
            Anexar comprovante (até 20 MB)
            <Input
              type="file"
              disabled={saving}
              aria-label={`Anexar comprovante de ${quote.source_name}`}
              accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void anexarComprovanteCotacao(quote, file);
              }}
            />
          </label>
        )}
      </div>
    );
  }

  async function selecionarCotacao(quote: CotacaoCompra) {
    if (!props.canUpdate || saving) {
      toast.error("Operação indisponível ou sem permissão.");
      return;
    }
    setSaving(true);
    try {
      const { error } = await db.rpc("select_procurement_price_quote", {
        p_tenant_id: props.tenantId,
        p_item_id: quote.procurement_item_id,
        p_quote_id: quote.id,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      toast.success("Cotação selecionada como referência e preço estimado atualizado.");
      await carregarDados();
    } finally {
      setSaving(false);
    }
  }

  async function aprovarPreco(item: ItemCompra) {
    if (!canApprovePrice) {
      toast.error("Seu perfil não possui autorização para aprovar o preço estimado.");
      return;
    }
    const form = approvalForms[item.id] ?? {
      method: "mediana" as const,
      methodJustification: "",
      exceptionalJustification: "",
      otherUnitPrice: "",
    };
    const activeQuotes = quotes.filter(
      (quote) => quote.procurement_item_id === item.id && quote.is_active,
    );
    let otherPrice: number | undefined;
    if (form.method === "outro") {
      otherPrice = numeroDecimal(form.otherUnitPrice);
      if (!Number.isFinite(otherPrice) || otherPrice < 0) {
        toast.error("Informe o preço unitário do método alternativo.");
        return;
      }
    }
    try {
      const distinctSources = contarFontesDistintas(activeQuotes);
      const preview = calcularPrecoHomologado(form.method, activeQuotes, item.quantity, otherPrice);
      if (
        (preview.quantidadeAmostras < 3 || distinctSources < 3) &&
        form.exceptionalJustification.trim().length < 10
      ) {
        toast.error(
          "Com menos de três fontes distintas de pesquisa, registre a justificativa excepcional (mínimo de 10 caracteres).",
        );
        return;
      }
      const minimumMethodJustification = form.method === "outro" ? 20 : 10;
      if (form.methodJustification.trim().length < minimumMethodJustification) {
        toast.error(
          `Justifique a escolha do método (mínimo de ${minimumMethodJustification} caracteres).`,
        );
        return;
      }
      setSaving(true);
      const { error } = await db.rpc("approve_procurement_item_price", {
        p_tenant_id: props.tenantId,
        p_item_id: item.id,
        p_method: form.method,
        p_method_justification: form.methodJustification.trim(),
        ...(form.exceptionalJustification.trim()
          ? { p_exceptional_justification: form.exceptionalJustification.trim() }
          : {}),
        ...(otherPrice !== undefined ? { p_other_unit_price: otherPrice } : {}),
      });
      setSaving(false);
      if (error) throw error;
      toast.success(
        `Preço aprovado: ${formatarMoeda(preview.precoUnitarioAprovado)} por unidade; total ${formatarMoeda(preview.precoTotalAprovado)}.`,
      );
      await carregarDados();
    } catch (error) {
      setSaving(false);
      toast.error(error instanceof Error ? error.message : "Não foi possível aprovar o preço.");
    }
  }

  async function salvarConformidadeNormativa() {
    if (!canApprovePrice && !canValidateNormativeBasis) {
      toast.error("Seu perfil não pode validar o enquadramento normativo.");
      return;
    }
    const legalNotes = complianceForm.legal_review_notes.trim();
    if (complianceForm.supplier_non_response_record.trim().length < 10) {
      toast.error(
        "Registre os fornecedores consultados sem proposta ou declare que não houve fornecedores sem resposta (mínimo de 10 caracteres).",
      );
      return;
    }
    const hasPriorityPriceSources = quotes.some(
      (quote) =>
        quote.is_active &&
        ["painel_precos", "banco_precos_saude", "contratacoes_publicas"].includes(
          quote.source_type,
        ),
    );
    if (
      !hasPriorityPriceSources &&
      complianceForm.priority_sources_justification.trim().length < 20
    ) {
      toast.error(
        "Justifique a impossibilidade de priorizar o Painel oficial, Banco de Preços em Saúde ou contratações públicas similares (mínimo de 20 caracteres).",
      );
      return;
    }
    const transferFunding = [
      "federal_transfer",
      "state_transfer",
      "other_transfer",
      "mixed",
    ].includes(complianceForm.funding_source_type);
    if (complianceForm.funding_source_type === "unknown") {
      toast.error("Identifique a origem dos recursos deste processo antes de validar.");
      return;
    }
    if (
      transferFunding &&
      !complianceForm.funding_source_description.trim() &&
      !complianceForm.transfer_agreement_number.trim()
    ) {
      toast.error("Informe o programa, a fonte ou o instrumento de transferência dos recursos.");
      return;
    }
    if (
      complianceForm.normative_basis === "local_regulation" &&
      (!complianceForm.local_regulation_name.trim() ||
        !complianceForm.local_regulation_reference.trim())
    ) {
      toast.error("Informe o nome e a referência oficial do regulamento local.");
      return;
    }
    if (
      complianceForm.in65_applicability === "adopted" &&
      complianceForm.normative_basis !== "local_regulation"
    ) {
      toast.error(
        "A adoção local da IN 65 exige a identificação do regulamento municipal ou estadual.",
      );
      return;
    }
    if (
      complianceForm.in65_applicability === "not_applicable" &&
      (complianceForm.normative_basis === "in65_2021" || legalNotes.length < 20)
    ) {
      toast.error(
        "Para declarar a IN 65 não aplicável, selecione outro fundamento e registre justificativa jurídica (mínimo de 20 caracteres).",
      );
      return;
    }
    if (complianceForm.normative_basis === "other" && legalNotes.length < 10) {
      toast.error("Descreva o fundamento normativo alternativo (mínimo de 10 caracteres).");
      return;
    }
    setSaving(true);
    const { error } = await db.from("procurement_process_compliance").upsert(
      {
        tenant_id: props.tenantId,
        process_id: props.processId,
        funding_source_type: complianceForm.funding_source_type,
        funding_source_description: complianceForm.funding_source_description.trim() || null,
        transfer_agreement_number: complianceForm.transfer_agreement_number.trim() || null,
        normative_basis: complianceForm.normative_basis,
        in65_applicability: complianceForm.in65_applicability,
        local_regulation_name: complianceForm.local_regulation_name.trim() || null,
        local_regulation_reference: complianceForm.local_regulation_reference.trim() || null,
        legal_review_status: "validated",
        legal_review_notes: complianceForm.legal_review_notes.trim() || null,
        priority_sources_justification:
          complianceForm.priority_sources_justification.trim() || null,
        supplier_non_response_record: complianceForm.supplier_non_response_record.trim(),
        updated_by: props.userId,
      },
      { onConflict: "tenant_id,process_id" },
    );
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Enquadramento normativo registrado para este processo.");
    await carregarDados();
  }

  async function arquivarCotacao(quote: CotacaoCompra) {
    const justificativa = window.prompt("Justificativa para excluir esta cotação da pesquisa:");
    if (!justificativa?.trim()) return;
    setSaving(true);
    const { error } = await db
      .from("procurement_price_quotes")
      .update({
        is_active: false,
        selected_for_estimate: false,
        justificativa_expurgo: justificativa.trim(),
        updated_by: props.userId,
      })
      .eq("id", quote.id)
      .eq("tenant_id", props.tenantId);
    setSaving(false);
    if (error) toast.error(error.message);
    else {
      toast.success("Cotação arquivada.");
      await carregarDados();
    }
  }

  async function arquivarItem(item: ItemCompra) {
    if (quotes.some((quote) => quote.procurement_item_id === item.id && quote.is_active)) {
      toast.error("Arquive primeiro as cotações deste item para preservar a pesquisa de preços.");
      return;
    }
    setSaving(true);
    const { error } = await db
      .from("procurement_items")
      .update({ is_active: false, updated_by: props.userId })
      .eq("id", item.id)
      .eq("tenant_id", props.tenantId);
    setSaving(false);
    if (error) toast.error(error.message);
    else {
      toast.success("Item arquivado.");
      await carregarDados();
    }
  }

  async function salvarDotacao(event: React.FormEvent) {
    event.preventDefault();
    const amount = numeroDecimal(budgetForm.allocated_amount);
    const year = Number(budgetForm.fiscal_year);
    if (
      !Number.isInteger(year) ||
      year < 2000 ||
      year > 2200 ||
      !Number.isFinite(amount) ||
      amount < 0
    ) {
      toast.error("Informe exercício e valor orçamentário válidos.");
      return;
    }
    setSaving(true);
    const { error } = await db.from("procurement_budget_allocations").insert({
      tenant_id: props.tenantId,
      process_id: props.processId,
      fiscal_year: year,
      budget_unit: budgetForm.budget_unit.trim(),
      functional_program: budgetForm.functional_program.trim() || null,
      budget_action: budgetForm.budget_action.trim() || null,
      expense_nature: budgetForm.expense_nature.trim() || null,
      funding_source: budgetForm.funding_source.trim() || null,
      allocated_amount: amount,
      notes: budgetForm.notes.trim() || null,
      created_by: props.userId,
      updated_by: props.userId,
    });
    setSaving(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    setBudgetFormOpen(false);
    setBudgetForm({
      fiscal_year: String(new Date().getFullYear()),
      budget_unit: "",
      functional_program: "",
      budget_action: "",
      expense_nature: "",
      funding_source: "",
      allocated_amount: "",
      notes: "",
    });
    toast.success("Dotação orçamentária cadastrada.");
    await carregarDados();
  }

  async function arquivarDotacao(allocation: DotacaoCompra) {
    setSaving(true);
    const { error } = await db
      .from("procurement_budget_allocations")
      .update({ is_active: false, updated_by: props.userId })
      .eq("id", allocation.id)
      .eq("tenant_id", props.tenantId);
    setSaving(false);
    if (error) toast.error(error.message);
    else {
      toast.success("Alocação orçamentária arquivada.");
      await carregarDados();
    }
  }

  const totalEstimadoItens = items.reduce(
    (total, item) => total + (Number(item.estimated_total) || 0),
    0,
  );
  const totalOrcamentario = budgets.reduce(
    (total, entry) => total + Number(entry.allocated_amount || 0),
    0,
  );

  const singleItemTotal = itemForm.estimated_unit_price.trim()
    ? calculateItemTotal(
        numeroDecimal(itemForm.quantity),
        numeroDecimal(itemForm.estimated_unit_price),
      )
    : null;
  if (!props.aberto) return null;

  return (
    <Dialog open={props.aberto} onOpenChange={(open) => !open && props.onFechar()}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>Composição da contratação — {props.processNumber}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-3">
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Itens ativos</p>
              <p className="text-2xl font-semibold">{items.length}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Total estimado dos itens</p>
              <p className="text-2xl font-semibold">{formatarMoeda(totalEstimadoItens)}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <p className="text-xs text-muted-foreground">Dotações ativas</p>
              <p className="text-2xl font-semibold">{formatarMoeda(totalOrcamentario)}</p>
            </CardContent>
          </Card>
        </div>
        {totalEstimadoItens > 0 && totalOrcamentario < totalEstimadoItens && (
          <Alert className="border-amber-400/60 bg-amber-500/10 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 text-amber-600" />
            <AlertTitle className="text-xs font-semibold">
              Adequação orçamentária pendente (Lei nº 14.133/2021, art. 18, caput e art. 150)
            </AlertTitle>
            <AlertDescription className="text-xs">
              {totalOrcamentario === 0
                ? `Nenhuma dotação registrada para cobrir o valor estimado de ${formatarMoeda(totalEstimadoItens)}.`
                : `As dotações ativas somam ${formatarMoeda(totalOrcamentario)}, abaixo do total estimado dos itens (${formatarMoeda(totalEstimadoItens)}).`}
            </AlertDescription>
          </Alert>
        )}
        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin" />
          </div>
        ) : (
          <Tabs defaultValue="items" className="w-full">
            <TabsList>
              <TabsTrigger value="items">
                <ClipboardList className="h-4 w-4" /> Itens e preços
              </TabsTrigger>
              <TabsTrigger value="budget">
                <Coins className="h-4 w-4" /> Orçamento
              </TabsTrigger>
            </TabsList>
            <TabsContent value="items" className="space-y-4">
              <div className="flex flex-wrap justify-end gap-2">
                <Suspense fallback={<Loader2 className="h-4 w-4 animate-spin" />}>
                  <BatchItemsDialog
                    key={JSON.stringify([props.tenantId, props.processId, props.userId])}
                    tenantId={props.tenantId}
                    processId={props.processId}
                    userId={props.userId}
                    canCreate={props.canCreate}
                    onSaved={carregarDados}
                  />
                  <BatchQuoteDialog
                    key={props.tenantId + props.processId}
                    tenantId={props.tenantId}
                    processId={props.processId}
                    userId={props.userId}
                    items={items}
                    suppliers={suppliers}
                    canManage={props.canCreate && props.canUpdate}
                    onSaved={carregarDados}
                  />
                  <PublicPriceSearchDialog
                    key={`${props.tenantId}-${props.processId}-public-prices`}
                    tenantId={props.tenantId}
                    userId={props.userId}
                    items={items}
                    canImport={props.canCreate}
                    onSaved={carregarDados}
                  />
                  <SupplierQuotePortalDialog
                    key={`${props.tenantId}-${props.processId}-portal`}
                    tenantId={props.tenantId}
                    processId={props.processId}
                    processNumber={props.processNumber}
                    processTitle={`Processo nº ${props.processNumber}`}
                    userId={props.userId}
                    itemsCount={items.filter((item) => item.is_active).length}
                    suppliers={suppliers}
                    onSaved={carregarDados}
                  />
                </Suspense>
                <Button
                  variant="outline"
                  onClick={() => setMapaAberto(true)}
                  disabled={quotes.length === 0}
                >
                  Mapa comparativo ({quotes.length})
                </Button>
                {props.canCreate && (
                  <Button onClick={() => setItemFormOpen((value) => !value)} variant="outline">
                    <Plus className="h-4 w-4" /> Adicionar item
                  </Button>
                )}
              </div>
              {itemFormOpen && (
                <Card>
                  <CardContent className="pt-4">
                    <form onSubmit={salvarItem} className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1 sm:col-span-2">
                        <Label>Descrição do item *</Label>
                        <Input
                          required
                          minLength={3}
                          maxLength={500}
                          value={itemForm.description}
                          onChange={(event) =>
                            setItemForm((current) => ({
                              ...current,
                              description: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <Label>Especificação técnica</Label>
                        <Textarea
                          rows={2}
                          value={itemForm.technical_specification}
                          onChange={(event) =>
                            setItemForm((current) => ({
                              ...current,
                              technical_specification: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Unidade *</Label>
                        <Input
                          required
                          maxLength={30}
                          value={itemForm.unit}
                          onChange={(event) =>
                            setItemForm((current) => ({ ...current, unit: event.target.value }))
                          }
                        />
                        <div className="flex flex-wrap gap-1">
                          {UNIDADES_SAUDE_PADRAO.map((unit) => (
                            <button
                              type="button"
                              key={unit}
                              onClick={() => setItemForm((current) => ({ ...current, unit }))}
                              className="rounded-full border px-2 py-1 text-xs hover:bg-muted"
                            >
                              {unit}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label>Quantidade *</Label>
                        <Input
                          required
                          inputMode="decimal"
                          value={itemForm.quantity}
                          onChange={(event) =>
                            setItemForm((current) => ({ ...current, quantity: event.target.value }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Preço unitário estimado (R$)</Label>
                        <Input
                          inputMode="decimal"
                          value={itemForm.estimated_unit_price}
                          onChange={(event) =>
                            setItemForm((current) => ({
                              ...current,
                              estimated_unit_price: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Local de entrega</Label>
                        <Input
                          value={itemForm.delivery_location}
                          onChange={(event) =>
                            setItemForm((current) => ({
                              ...current,
                              delivery_location: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <p className="text-sm font-medium sm:col-span-2" aria-live="polite">
                        Total estimado do item:{" "}
                        {singleItemTotal !== null && Number.isFinite(singleItemTotal)
                          ? formatarMoeda(singleItemTotal)
                          : "Informe quantidade e preço unitário"}
                      </p>
                      <div className="flex justify-end gap-2 sm:col-span-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setItemFormOpen(false)}
                        >
                          Cancelar
                        </Button>
                        <Button type="submit" disabled={saving}>
                          {saving ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Plus className="h-4 w-4" />
                          )}{" "}
                          Salvar item
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              )}
              {items.length === 0 ? (
                <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
                  Nenhum item estruturado foi informado para este processo.
                </div>
              ) : (
                <div className="space-y-3">
                  {items.map((item) => {
                    const itemQuotes = quotes.filter(
                      (quote) => quote.procurement_item_id === item.id && quote.is_active,
                    );
                    const archivedQuotes = quotes.filter(
                      (quote) => quote.procurement_item_id === item.id && !quote.is_active,
                    );
                    const itemApproval = approvals.find(
                      (approval) =>
                        approval.procurement_item_id === item.id && approval.status === "approved",
                    );
                    return (
                      <Card key={item.id}>
                        <CardContent className="space-y-3 pt-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold">
                                {item.line_number}. {item.description}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {item.estimated_price_source === "approved"
                                  ? "Preço estimado aprovado"
                                  : item.estimated_price_source === "quote_reference"
                                    ? "Preço de referência provisório"
                                    : item.estimated_price_source === "none"
                                      ? "Preço pendente de nova apuração"
                                      : "Preço informado manualmente"}
                                {item.estimated_unit_price !== null
                                  ? ` · ${formatarMoeda(item.estimated_unit_price)} / ${item.unit}`
                                  : ""}
                              </p>
                              {item.technical_specification && (
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {item.technical_specification}
                                </p>
                              )}
                              <p className="mt-1 text-xs text-muted-foreground">
                                {item.quantity} {item.unit} · Unitário:{" "}
                                {formatarMoeda(item.estimated_unit_price)} · Total:{" "}
                                {formatarMoeda(item.estimated_total)}
                              </p>
                              {item.delivery_location && (
                                <p className="text-xs text-muted-foreground">
                                  Entrega: {item.delivery_location}
                                </p>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setQuoteTarget(item.id);
                                  setQuoteForm((current) => ({
                                    ...current,
                                    quantity: String(item.quantity),
                                  }));
                                }}
                              >
                                <Search className="h-4 w-4" /> Nova cotação
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => {
                                  if (
                                    quotes.some(
                                      (quote) =>
                                        quote.procurement_item_id === item.id && quote.is_active,
                                    )
                                  ) {
                                    toast.error(
                                      "Arquive primeiro as cotações deste item para preservar a pesquisa de preços.",
                                    );
                                    return;
                                  }
                                  setItemArquivando(item);
                                }}
                                disabled={saving}
                                aria-label="Arquivar item"
                              >
                                <Archive className="h-4 w-4" />
                              </Button>
                            </div>
                          </div>
                          {quoteTarget === item.id && (
                            <form
                              onSubmit={salvarCotacao}
                              className="grid gap-3 rounded-md border bg-muted/20 p-3 sm:grid-cols-2"
                            >
                              <div className="space-y-1 sm:col-span-2">
                                <Label>Fonte da cotação / fornecedor *</Label>
                                <Input
                                  required
                                  value={quoteForm.source_name}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      source_name: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Fornecedor cadastrado (opcional)</Label>
                                <SupplierSelect
                                  suppliers={suppliers}
                                  emptyOption={{
                                    value: "sem_fornecedor",
                                    label: "Outra fonte de mercado",
                                  }}
                                  value={quoteForm.supplier_id}
                                  onValueChange={(value) => {
                                    const supplier = suppliers.find((entry) => entry.id === value);
                                    if (value === "sem_fornecedor") {
                                      setQuoteForm((current) => ({
                                        ...current,
                                        supplier_id: "sem_fornecedor",
                                        source_type:
                                          current.source_type === "fornecedor"
                                            ? "painel_precos"
                                            : current.source_type,
                                        source_name:
                                          current.supplier_id !== "sem_fornecedor"
                                            ? ""
                                            : current.source_name,
                                        source_tax_id:
                                          current.supplier_id !== "sem_fornecedor"
                                            ? ""
                                            : current.source_tax_id,
                                        source_contact_name:
                                          current.supplier_id !== "sem_fornecedor"
                                            ? ""
                                            : current.source_contact_name,
                                        source_contact_email:
                                          current.supplier_id !== "sem_fornecedor"
                                            ? ""
                                            : current.source_contact_email,
                                        source_contact_phone:
                                          current.supplier_id !== "sem_fornecedor"
                                            ? ""
                                            : current.source_contact_phone,
                                        source_address:
                                          current.supplier_id !== "sem_fornecedor"
                                            ? ""
                                            : current.source_address,
                                      }));
                                      return;
                                    }
                                    setQuoteForm((current) => ({
                                      ...current,
                                      supplier_id: value,
                                      source_type: "fornecedor",
                                      source_name: supplier?.legal_name ?? current.source_name,
                                      source_tax_id: supplier?.cnpj || current.source_tax_id,
                                      source_contact_name: supplier
                                        ? (supplier.contact_name ?? "")
                                        : current.source_contact_name,
                                      source_contact_email: supplier
                                        ? (supplier.contact_email ?? "")
                                        : current.source_contact_email,
                                      source_contact_phone: supplier
                                        ? (supplier.contact_phone ?? "")
                                        : current.source_contact_phone,
                                      source_address: supplier
                                        ? [
                                            supplier.street,
                                            supplier.street_number,
                                            supplier.complement,
                                            supplier.neighborhood,
                                            supplier.city,
                                            supplier.state,
                                            supplier.postal_code,
                                          ]
                                            .filter(Boolean)
                                            .join(", ")
                                        : current.source_address,
                                    }));
                                  }}
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Tipo de fonte *</Label>
                                <Select
                                  value={quoteForm.source_type}
                                  onValueChange={(value) =>
                                    setQuoteForm((current) => ({ ...current, source_type: value }))
                                  }
                                >
                                  <SelectTrigger>
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="painel_precos">
                                      Painel oficial de preços
                                    </SelectItem>
                                    <SelectItem value="contratacoes_publicas">
                                      Contratações públicas / PNCP
                                    </SelectItem>
                                    <SelectItem value="midia_especializada">
                                      Mídia especializada
                                    </SelectItem>
                                    <SelectItem value="site_especializado">
                                      Site especializado
                                    </SelectItem>
                                    <SelectItem value="fornecedor">
                                      Cotação direta de fornecedor
                                    </SelectItem>
                                    <SelectItem value="nota_fiscal_eletronica">
                                      Nota fiscal eletrônica
                                    </SelectItem>
                                    <SelectItem value="banco_precos_saude">
                                      Banco de Preços em Saúde
                                    </SelectItem>
                                    <SelectItem value="outro">Outra fonte identificável</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="space-y-1">
                                <Label>Identificador da fonte / PNCP / NF</Label>
                                <Input
                                  value={quoteForm.reference_identifier}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      reference_identifier: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Data e hora de acesso à fonte</Label>
                                <Input
                                  type="datetime-local"
                                  required={[
                                    "painel_precos",
                                    "contratacoes_publicas",
                                    "midia_especializada",
                                    "site_especializado",
                                    "banco_precos_saude",
                                    "nota_fiscal_eletronica",
                                  ].includes(quoteForm.source_type)}
                                  value={quoteForm.accessed_at}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      accessed_at: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              {quoteForm.source_type === "fornecedor" && (
                                <>
                                  <div className="space-y-1">
                                    <Label>Data do envio da solicitação formal *</Label>
                                    <Input
                                      type="date"
                                      required
                                      value={quoteForm.supplier_consultation_sent_at}
                                      onChange={(event) =>
                                        setQuoteForm((current) => ({
                                          ...current,
                                          supplier_consultation_sent_at: event.target.value,
                                        }))
                                      }
                                    />
                                  </div>
                                  <div className="space-y-1">
                                    <Label>Prazo concedido para resposta *</Label>
                                    <Input
                                      type="date"
                                      required
                                      min={quoteForm.supplier_consultation_sent_at}
                                      value={quoteForm.supplier_consultation_response_deadline}
                                      onChange={(event) =>
                                        setQuoteForm((current) => ({
                                          ...current,
                                          supplier_consultation_response_deadline:
                                            event.target.value,
                                        }))
                                      }
                                    />
                                  </div>
                                  <div className="space-y-1 sm:col-span-2">
                                    <Label>Justificativa da escolha deste fornecedor *</Label>
                                    <Textarea
                                      required
                                      minLength={10}
                                      rows={2}
                                      value={quoteForm.supplier_selection_justification}
                                      onChange={(event) =>
                                        setQuoteForm((current) => ({
                                          ...current,
                                          supplier_selection_justification: event.target.value,
                                        }))
                                      }
                                      placeholder="Registre o critério objetivo da escolha do fornecedor consultado, conforme art. 3º, VIII, e art. 5º, IV, da IN 65/2021."
                                    />
                                  </div>
                                </>
                              )}
                              <div className="space-y-1">
                                <Label>Prazo de validade da proposta</Label>
                                <Input
                                  type="date"
                                  value={quoteForm.supplier_response_deadline}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      supplier_response_deadline: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>
                                  {quoteForm.source_type === "fornecedor"
                                    ? "CPF/CNPJ do fornecedor (opcional no registro)"
                                    : "CPF/CNPJ da fonte"}
                                </Label>
                                <Input
                                  value={quoteForm.source_tax_id}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      source_tax_id: event.target.value,
                                    }))
                                  }
                                />
                                {quoteForm.source_type === "fornecedor" && (
                                  <p className="text-xs text-muted-foreground">
                                    Sem documento, a cotação pode ser registrada, mas não homologada
                                    como proposta formal.
                                  </p>
                                )}
                              </div>
                              <div className="space-y-1">
                                <Label>
                                  {quoteForm.source_type === "fornecedor"
                                    ? "Responsável pela proposta *"
                                    : "Responsável / contato"}
                                </Label>
                                <Input
                                  required={quoteForm.source_type === "fornecedor"}
                                  value={quoteForm.source_contact_name}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      source_contact_name: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>
                                  {quoteForm.source_type === "fornecedor"
                                    ? "E-mail de contato *"
                                    : "E-mail de contato"}
                                </Label>
                                <Input
                                  type="email"
                                  required={quoteForm.source_type === "fornecedor"}
                                  value={quoteForm.source_contact_email}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      source_contact_email: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>
                                  {quoteForm.source_type === "fornecedor"
                                    ? "Telefone de contato *"
                                    : "Telefone de contato"}
                                </Label>
                                <Input
                                  required={quoteForm.source_type === "fornecedor"}
                                  value={quoteForm.source_contact_phone}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      source_contact_phone: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1 sm:col-span-2">
                                <Label>
                                  {quoteForm.source_type === "fornecedor"
                                    ? "Endereço do fornecedor *"
                                    : "Endereço da fonte / fornecedor"}
                                </Label>
                                <Input
                                  required={quoteForm.source_type === "fornecedor"}
                                  value={quoteForm.source_address}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      source_address: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Marca / modelo</Label>
                                <Input
                                  value={quoteForm.brand_model}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      brand_model: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Prazo de entrega</Label>
                                <Input
                                  value={quoteForm.delivery_term}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      delivery_term: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Condições de pagamento</Label>
                                <Input
                                  value={quoteForm.payment_terms}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      payment_terms: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Garantia</Label>
                                <Input
                                  value={quoteForm.warranty_terms}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      warranty_terms: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1 sm:col-span-2">
                                <Label>
                                  {quoteForm.source_type === "fornecedor"
                                    ? "Proposta formal / comprovante obrigatório (PDF, DOCX, XLSX ou imagem · até 20 MB)"
                                    : "Comprovante da cotação (PDF, DOCX, XLSX ou imagem · até 20 MB)"}
                                </Label>
                                <Input
                                  type="file"
                                  required={quoteForm.source_type === "fornecedor"}
                                  accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png"
                                  onChange={(event) =>
                                    setEvidenceFile(event.target.files?.[0] ?? null)
                                  }
                                />
                                {evidenceFile && (
                                  <p className="text-xs text-muted-foreground">
                                    {evidenceFile.name}
                                  </p>
                                )}
                              </div>
                              <div className="space-y-1">
                                <Label>Data da cotação *</Label>
                                <Input
                                  type="date"
                                  required
                                  value={quoteForm.quoted_at}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      quoted_at: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Quantidade cotada *</Label>
                                <Input
                                  required
                                  inputMode="decimal"
                                  value={quoteForm.quantity}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      quantity: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Preço unitário (R$) *</Label>
                                <Input
                                  required
                                  inputMode="decimal"
                                  value={quoteForm.unit_price}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      unit_price: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Frete (R$)</Label>
                                <Input
                                  inputMode="decimal"
                                  value={quoteForm.delivery_cost}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      delivery_cost: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1">
                                <Label>Referência HTTPS</Label>
                                <Input
                                  type="url"
                                  placeholder="https://"
                                  value={quoteForm.reference_url}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      reference_url: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="space-y-1 sm:col-span-2">
                                <Label>Observações</Label>
                                <Textarea
                                  rows={2}
                                  value={quoteForm.notes}
                                  onChange={(event) =>
                                    setQuoteForm((current) => ({
                                      ...current,
                                      notes: event.target.value,
                                    }))
                                  }
                                />
                              </div>
                              <div className="flex justify-end gap-2 sm:col-span-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => {
                                    setQuoteTarget(null);
                                    setEvidenceFile(null);
                                  }}
                                >
                                  Cancelar
                                </Button>
                                <Button type="submit" disabled={saving}>
                                  Salvar cotação
                                </Button>
                              </div>
                            </form>
                          )}
                          {itemQuotes.length > 0 && (
                            <div className="border-t pt-3">
                              <p className="mb-2 text-xs font-semibold text-muted-foreground">
                                PESQUISA DE PREÇOS ({itemQuotes.length})
                              </p>
                              <div className="space-y-2">
                                {itemQuotes.map((quote) => (
                                  <div
                                    key={quote.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/30 p-2"
                                  >
                                    <div className="min-w-0">
                                      <p className="text-sm font-medium">
                                        {quote.source_name}{" "}
                                        {quote.selected_for_estimate && (
                                          <Badge variant="secondary">Referência escolhida</Badge>
                                        )}
                                      </p>
                                      <p className="text-xs text-muted-foreground">
                                        {formatarData(quote.quoted_at)} · {quote.quantity} un. ·
                                        Unitário {formatarMoeda(quote.unit_price)} · Total{" "}
                                        {formatarMoeda(quote.total_price ?? 0)}
                                      </p>
                                      {renderComprovante(quote)}
                                      {quote.reference_url && (
                                        <a
                                          href={quote.reference_url}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="text-xs text-primary underline"
                                        >
                                          Consultar fonte
                                        </a>
                                      )}
                                    </div>
                                    <div className="flex gap-1">
                                      {!quote.selected_for_estimate && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => void selecionarCotacao(quote)}
                                          disabled={saving}
                                        >
                                          Usar como referência
                                        </Button>
                                      )}
                                      <Button
                                        size="icon"
                                        variant="ghost"
                                        onClick={() => void arquivarCotacao(quote)}
                                        disabled={saving}
                                        aria-label="Arquivar cotação"
                                      >
                                        <Archive className="h-4 w-4" />
                                      </Button>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {archivedQuotes.length > 0 && (
                            <div className="rounded-md border border-dashed p-3">
                              <p className="mb-2 text-xs font-semibold text-muted-foreground">
                                HISTÓRICO DE COTAÇÕES EXPURGADAS ({archivedQuotes.length})
                              </p>
                              <div className="space-y-2">
                                {archivedQuotes.map((quote) => (
                                  <div key={quote.id} className="rounded bg-muted/30 p-2 text-xs">
                                    <p className="font-medium">
                                      {quote.source_name} · {formatarData(quote.quoted_at)}
                                    </p>
                                    <p className="text-muted-foreground">
                                      Motivo do expurgo:{" "}
                                      {quote.justificativa_expurgo || "Não registrado"}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}
                          {itemApproval && (
                            <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3 text-xs">
                              <p className="font-semibold">Preço estimado aprovado</p>
                              <p>
                                Método: {itemApproval.method} · Unitário:{" "}
                                {formatarMoeda(itemApproval.approved_unit_price)} · Total:{" "}
                                {formatarMoeda(itemApproval.approved_total_price)}
                              </p>
                              <p className="text-muted-foreground">
                                Aprovado em {formatarData(itemApproval.approved_at)} ·{" "}
                                {itemApproval.sample_count} amostra(s)
                              </p>
                            </div>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}
            </TabsContent>
            <TabsContent value="budget" className="space-y-4">
              <div className="flex justify-end">
                <Button variant="outline" onClick={() => setBudgetFormOpen((value) => !value)}>
                  <Plus className="h-4 w-4" /> Adicionar dotação
                </Button>
              </div>
              {budgetFormOpen && (
                <Card>
                  <CardContent className="pt-4">
                    <form onSubmit={salvarDotacao} className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label>Exercício *</Label>
                        <Input
                          type="number"
                          min={2000}
                          max={2200}
                          required
                          value={budgetForm.fiscal_year}
                          onChange={(event) =>
                            setBudgetForm((current) => ({
                              ...current,
                              fiscal_year: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Unidade orçamentária *</Label>
                        <Input
                          required
                          value={budgetForm.budget_unit}
                          onChange={(event) =>
                            setBudgetForm((current) => ({
                              ...current,
                              budget_unit: event.target.value,
                            }))
                          }
                        />
                      </div>
                      {(
                        [
                          ["functional_program", "Programa funcional"],
                          ["budget_action", "Ação orçamentária"],
                          ["expense_nature", "Natureza da despesa"],
                          ["funding_source", "Fonte de recurso"],
                        ] as const
                      ).map(([key, label]) => (
                        <div className="space-y-1" key={key}>
                          <Label>{label}</Label>
                          <Input
                            value={budgetForm[key]}
                            onChange={(event) =>
                              setBudgetForm((current) => ({
                                ...current,
                                [key]: event.target.value,
                              }))
                            }
                          />
                        </div>
                      ))}
                      <div className="space-y-1">
                        <Label>Valor alocado (R$) *</Label>
                        <Input
                          required
                          inputMode="decimal"
                          value={budgetForm.allocated_amount}
                          onChange={(event) =>
                            setBudgetForm((current) => ({
                              ...current,
                              allocated_amount: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <Label>Observações</Label>
                        <Textarea
                          rows={2}
                          value={budgetForm.notes}
                          onChange={(event) =>
                            setBudgetForm((current) => ({ ...current, notes: event.target.value }))
                          }
                        />
                      </div>
                      <div className="flex justify-end gap-2 sm:col-span-2">
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => setBudgetFormOpen(false)}
                        >
                          Cancelar
                        </Button>
                        <Button type="submit" disabled={saving}>
                          Salvar dotação
                        </Button>
                      </div>
                    </form>
                  </CardContent>
                </Card>
              )}
              {budgets.length === 0 ? (
                <div className="rounded-md border p-6 text-center text-sm text-muted-foreground">
                  Nenhuma alocação orçamentária registrada.
                </div>
              ) : (
                <div className="space-y-2">
                  {budgets.map((entry) => (
                    <Card key={entry.id}>
                      <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
                        <div>
                          <p className="font-medium">
                            {entry.fiscal_year} · {entry.budget_unit}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {[
                              entry.functional_program,
                              entry.budget_action,
                              entry.expense_nature,
                              entry.funding_source,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                          {entry.notes && (
                            <p className="text-xs text-muted-foreground">{entry.notes}</p>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <strong>{formatarMoeda(entry.allocated_amount)}</strong>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setDotacaoArquivando(entry)}
                            disabled={saving}
                            aria-label="Arquivar dotação"
                          >
                            <Archive className="h-4 w-4" />
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={props.onFechar}>
            Fechar
          </Button>
        </DialogFooter>
        <Dialog open={mapaAberto} onOpenChange={setMapaAberto}>
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-5xl">
            <DialogHeader>
              <DialogTitle>Mapa comparativo de preços — {props.processNumber}</DialogTitle>
            </DialogHeader>
            <p className="text-sm text-muted-foreground">
              Mapa com memória de cálculo, histórico de expurgos, documentos comprobatórios e
              aprovação do preço estimado por item.
            </p>
            <Alert>
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Enquadramento normativo exige validação do órgão</AlertTitle>
              <AlertDescription>
                A aplicabilidade da IN SEGES/ME nº 65/2021 deve ser analisada em cada contratação
                conforme a origem dos recursos e a regulamentação local. O sistema não substitui o
                parecer jurídico da Administração.
              </AlertDescription>
            </Alert>
            <Card>
              <CardContent className="space-y-3 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      Enquadramento normativo e origem dos recursos deste processo
                    </p>
                    <p className="text-xs text-muted-foreground">
                      A aplicabilidade é validada individualmente para esta contratação; o perfil da
                      Secretaria serve apenas como referência inicial.
                    </p>
                  </div>
                  <Badge
                    variant={
                      compliance?.legal_review_status === "validated" ? "default" : "destructive"
                    }
                  >
                    {compliance?.legal_review_status === "validated"
                      ? "Validado"
                      : "Pendente de validação"}
                  </Badge>
                </div>
                {canApprovePrice || canValidateNormativeBasis ? (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1">
                        <Label>Origem dos recursos do processo *</Label>
                        <Select
                          value={complianceForm.funding_source_type}
                          onValueChange={(value) =>
                            setComplianceForm((current) => ({
                              ...current,
                              funding_source_type: value,
                            }))
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="unknown">Ainda não identificada</SelectItem>
                            <SelectItem value="own_resources">Recursos próprios do ente</SelectItem>
                            <SelectItem value="federal_transfer">Transferência da União</SelectItem>
                            <SelectItem value="state_transfer">Transferência estadual</SelectItem>
                            <SelectItem value="other_transfer">
                              Outra transferência voluntária
                            </SelectItem>
                            <SelectItem value="mixed">Recursos de origens mistas</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>Programa / descrição da fonte de recursos</Label>
                        <Input
                          value={complianceForm.funding_source_description}
                          onChange={(event) =>
                            setComplianceForm((current) => ({
                              ...current,
                              funding_source_description: event.target.value,
                            }))
                          }
                          placeholder="Programa, ação orçamentária ou origem do repasse"
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <Label>Convênio / termo / instrumento de transferência</Label>
                        <Input
                          value={complianceForm.transfer_agreement_number}
                          onChange={(event) =>
                            setComplianceForm((current) => ({
                              ...current,
                              transfer_agreement_number: event.target.value,
                            }))
                          }
                        />
                      </div>
                      <div className="space-y-1">
                        <Label>Base normativa declarada</Label>
                        <Select
                          value={complianceForm.normative_basis}
                          onValueChange={(value) =>
                            setComplianceForm((current) => ({ ...current, normative_basis: value }))
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending">Pendente de enquadramento</SelectItem>
                            <SelectItem value="in65_2021">IN SEGES/ME nº 65/2021</SelectItem>
                            <SelectItem value="local_regulation">
                              Regulamentação municipal/local
                            </SelectItem>
                            <SelectItem value="other">Outro fundamento normativo</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-1">
                        <Label>Aplicabilidade da IN 65/2021</Label>
                        <Select
                          value={complianceForm.in65_applicability}
                          onValueChange={(value) =>
                            setComplianceForm((current) => ({
                              ...current,
                              in65_applicability: value,
                            }))
                          }
                        >
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="pending">Pendente de análise</SelectItem>
                            <SelectItem value="applicable">Aplicável ao órgão/recursos</SelectItem>
                            <SelectItem value="adopted">
                              Adotada por regulamentação local
                            </SelectItem>
                            <SelectItem value="not_applicable">
                              Não aplicável (exige justificativa)
                            </SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {complianceForm.normative_basis === "local_regulation" && (
                        <>
                          <div className="space-y-1">
                            <Label>Nome do regulamento local *</Label>
                            <Input
                              required
                              value={complianceForm.local_regulation_name}
                              onChange={(event) =>
                                setComplianceForm((current) => ({
                                  ...current,
                                  local_regulation_name: event.target.value,
                                }))
                              }
                            />
                          </div>
                          <div className="space-y-1">
                            <Label>Referência legal / publicação *</Label>
                            <Input
                              required
                              value={complianceForm.local_regulation_reference}
                              onChange={(event) =>
                                setComplianceForm((current) => ({
                                  ...current,
                                  local_regulation_reference: event.target.value,
                                }))
                              }
                            />
                          </div>
                        </>
                      )}
                      {!quotes.some(
                        (quote) =>
                          quote.is_active &&
                          ["painel_precos", "banco_precos_saude", "contratacoes_publicas"].includes(
                            quote.source_type,
                          ),
                      ) && (
                        <div className="space-y-1 sm:col-span-2">
                          <Label>
                            Justificativa para não priorizar fontes públicas prioritárias *
                          </Label>
                          <Textarea
                            rows={2}
                            minLength={20}
                            value={complianceForm.priority_sources_justification}
                            onChange={(event) =>
                              setComplianceForm((current) => ({
                                ...current,
                                priority_sources_justification: event.target.value,
                              }))
                            }
                            placeholder="Explique por que não foi possível utilizar Painel de Preços, Banco de Preços em Saúde ou contratações públicas similares (art. 5º, § 1º, IN 65/2021)."
                          />
                        </div>
                      )}
                      <div className="space-y-1 sm:col-span-2">
                        <Label>
                          Fornecedores consultados que não apresentaram proposta (ou declaração de
                          inexistência) *
                        </Label>
                        <Textarea
                          required
                          minLength={10}
                          rows={3}
                          value={complianceForm.supplier_non_response_record}
                          onChange={(event) =>
                            setComplianceForm((current) => ({
                              ...current,
                              supplier_non_response_record: event.target.value,
                            }))
                          }
                          placeholder="Liste fornecedor, data da consulta, canal e prazo de resposta; se nenhum deixou de responder, declare expressamente."
                        />
                      </div>
                      <div className="space-y-1 sm:col-span-2">
                        <Label>Fundamentação e observações da análise jurídica</Label>
                        <Textarea
                          rows={3}
                          value={complianceForm.legal_review_notes}
                          onChange={(event) =>
                            setComplianceForm((current) => ({
                              ...current,
                              legal_review_notes: event.target.value,
                            }))
                          }
                          placeholder="Registre a origem dos recursos, a norma local aplicável ou a justificativa de não aplicabilidade."
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {compliance?.validated_at && (
                        <p className="text-xs text-muted-foreground">
                          Última validação: {formatarData(compliance.validated_at)} · usuário
                          autenticado {compliance.validated_by}
                        </p>
                      )}
                      <Button
                        type="button"
                        onClick={() => void salvarConformidadeNormativa()}
                        disabled={
                          saving ||
                          complianceForm.funding_source_type === "unknown" ||
                          complianceForm.normative_basis === "pending" ||
                          complianceForm.in65_applicability === "pending"
                        }
                      >
                        Registrar validação normativa
                      </Button>
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Seu perfil pode consultar a situação, mas somente a autoridade com permissão de
                    aprovação de preços pode registrar a validação normativa.
                  </p>
                )}
              </CardContent>
            </Card>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const csv = gerarCsvMapaDePrecos(
                    props.processNumber,
                    items as ItemMapa[],
                    quotes as CotacaoMapa[],
                  );
                  const url = URL.createObjectURL(
                    new Blob([csv], { type: "text/csv;charset=utf-8" }),
                  );
                  const link = document.createElement("a");
                  link.href = url;
                  link.download = `mapa-comparativo-${props.processNumber.replace(/[^a-zA-Z0-9_-]+/g, "-") || "processo"}.csv`;
                  link.click();
                  URL.revokeObjectURL(url);
                }}
              >
                Exportar mapa para Excel (CSV)
              </Button>
              <Button disabled={saving} onClick={() => void exportarMapa("pdf")}>
                Gerar mapa PDF
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={saving || gerandoDossieTce}
                onClick={() => void exportarDossieTceProcesso()}
                title="Gerar Dossiê Consolidado de Prestação de Contas (TCE) em PDF timbrado"
              >
                <FileText className="mr-2 h-4 w-4" />
                {gerandoDossieTce ? "Gerando Dossiê..." : "Dossiê TCE do Processo (PDF)"}
              </Button>
              <PncpExportDialog
                kind="process"
                tenantId={props.tenantId}
                tenantName={props.tenantName}
                process={{
                  id: props.processId,
                  number: props.processNumber,
                  title: props.processTitle,
                  description: props.processDescription,
                  modality: props.processModality,
                  stage: props.processStage,
                  status: props.processStatus,
                  estimated_value: props.processEstimatedValue,
                  responsible_name: props.processResponsibleName,
                  items: items.map((it) => ({
                    line_number: it.line_number,
                    description: it.description,
                    unit: it.unit,
                    quantity: it.quantity,
                    estimated_unit_price: it.estimated_unit_price,
                    estimated_total: it.estimated_total,
                  })),
                }}
              />
              <Button disabled={saving} onClick={() => void exportarMapa("docx")}>
                Gerar mapa DOCX
              </Button>
              <Button disabled={saving} onClick={() => void exportarMapa("workflow")}>
                Encaminhar mapa para aprovação e assinatura
              </Button>
              <BatchPriceApprovalDialog
                tenantId={props.tenantId}
                processId={props.processId}
                items={items}
                quotes={quotes}
                approvals={approvals}
                canApprovePrice={canApprovePrice}
                in65Applicable={
                  compliance?.legal_review_status === "validated" &&
                  (compliance?.in65_applicability === "applicable" ||
                    compliance?.in65_applicability === "adopted")
                }
                onSaved={carregarDados}
              />
            </div>
            <Tabs defaultValue="detail">
              <TabsList className="h-auto flex-wrap">
                <TabsTrigger value="matrix">Quadro Sintético (Matriz)</TabsTrigger>
                <TabsTrigger value="detail">Detalhamento por Item</TabsTrigger>
              </TabsList>
              <TabsContent value="matrix">
                <PriceMatrixView items={items} quotes={quotes} approvals={approvals} />
              </TabsContent>
              <TabsContent value="detail" className="space-y-3">
                {items.map((item) => {
                  const rows = quotes
                    .filter((q) => q.procurement_item_id === item.id && q.is_active)
                    .sort(
                      (a, b) =>
                        (precoUnitarioComFrete(a) ?? Infinity) -
                        (precoUnitarioComFrete(b) ?? Infinity),
                    );
                  const resumo = calcularResumoDePrecos(rows);
                  const archivedRows = quotes.filter(
                    (q) => q.procurement_item_id === item.id && !q.is_active,
                  );
                  const itemApproval = approvals.find(
                    (approval) =>
                      approval.procurement_item_id === item.id && approval.status === "approved",
                  );
                  const approvalForm = approvalForms[item.id] ?? {
                    method: "mediana" as const,
                    methodJustification: "",
                    exceptionalJustification: "",
                    otherUnitPrice: "",
                  };
                  let approvalPreview: ReturnType<typeof calcularPrecoHomologado> | null = null;
                  try {
                    if (rows.length > 0) {
                      approvalPreview = calcularPrecoHomologado(
                        approvalForm.method,
                        rows,
                        item.quantity,
                        approvalForm.method === "outro"
                          ? numeroDecimal(approvalForm.otherUnitPrice)
                          : undefined,
                      );
                    }
                  } catch {
                    approvalPreview = null;
                  }
                  const sinais = expurgarAmostrasInconsistentes(rows);
                  const distinctSourcesCount = contarFontesDistintas(rows);
                  const validadeCotacoes = avaliarValidadeCotacoes(rows);
                  const dispersao = analisarDispersaoPrecos(
                    rows.map(precoUnitarioComFrete).filter((v): v is number => v !== null),
                  );
                  return (
                    <section key={item.id} className="space-y-2 rounded-lg border p-3">
                      <div className="flex flex-wrap justify-between gap-2">
                        <h3 className="font-semibold">
                          {item.line_number}. {item.description}
                        </h3>
                        <Badge variant="outline">{resumo.quantidade} cotação(ões) válidas</Badge>
                      </div>
                      {rows.length === 0 ? (
                        <p className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
                          Nenhuma cotação ativa registrada para este item.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[1180px] text-sm">
                            <thead className="text-left text-muted-foreground">
                              <tr>
                                <th className="p-2">Fornecedor / fonte</th>
                                <th className="p-2">Tipo / CNPJ</th>
                                <th className="p-2">Referência</th>
                                <th className="p-2">Cotação / acesso</th>
                                <th className="p-2 text-right">Unitário</th>
                                <th className="p-2 text-right">Frete</th>
                                <th className="p-2 text-right">Total</th>
                                <th className="p-2 text-right">Efetivo</th>
                                <th className="p-2">Condições / comprovante</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((q) => {
                                const supplier = suppliers.find(
                                  (entry) => entry.id === q.supplier_id,
                                );
                                const signals = sinais.find((entry) => entry.cotacao.id === q.id);
                                return (
                                  <tr key={q.id} className="border-t align-top">
                                    <td className="p-2">
                                      {q.source_name}
                                      {q.source_type === "fornecedor" &&
                                        q.supplier_selection_justification && (
                                          <p className="mt-1 max-w-[240px] whitespace-normal text-xs text-muted-foreground">
                                            Escolha do fornecedor:{" "}
                                            {q.supplier_selection_justification}
                                          </p>
                                        )}
                                      {q.selected_for_estimate && (
                                        <Badge className="ml-2" variant="secondary">
                                          Referência escolhida
                                        </Badge>
                                      )}
                                      {signals?.motivos.map((reason) => (
                                        <p key={reason} className="mt-1 text-xs text-amber-700">
                                          {reason}
                                        </p>
                                      ))}
                                    </td>
                                    <td className="p-2">
                                      <p>{q.source_type.replaceAll("_", " ")}</p>
                                      <p className="text-xs text-muted-foreground">
                                        {q.source_tax_id ||
                                          supplier?.cnpj ||
                                          "CNPJ/CPF não informado"}
                                      </p>
                                    </td>
                                    <td className="p-2">
                                      <p>{q.reference_identifier || "—"}</p>
                                      <button
                                        type="button"
                                        className="text-xs text-primary underline"
                                        disabled={q.selected_for_estimate || saving}
                                        aria-pressed={q.selected_for_estimate}
                                        onClick={() => void selecionarCotacao(q)}
                                      >
                                        {q.selected_for_estimate
                                          ? "Referência selecionada"
                                          : "Selecionar referência"}
                                      </button>
                                    </td>
                                    <td className="p-2">
                                      <p>{formatarData(q.quoted_at)}</p>
                                      <p className="text-xs text-muted-foreground">
                                        Acesso:{" "}
                                        {q.accessed_at
                                          ? new Date(q.accessed_at).toLocaleString("pt-BR")
                                          : "Não registrado"}
                                      </p>
                                      {q.source_type === "fornecedor" && (
                                        <p className="text-xs text-muted-foreground">
                                          Solicitação:{" "}
                                          {q.supplier_consultation_sent_at
                                            ? formatarData(q.supplier_consultation_sent_at)
                                            : "Não registrada"}{" "}
                                          · Resposta até:{" "}
                                          {q.supplier_consultation_response_deadline
                                            ? formatarData(
                                                q.supplier_consultation_response_deadline,
                                              )
                                            : "Não informado"}
                                        </p>
                                      )}
                                    </td>
                                    <td className="p-2 text-right">
                                      {formatarMoeda(q.unit_price)}
                                    </td>
                                    <td className="p-2 text-right">
                                      {formatarMoeda(q.delivery_cost)}
                                    </td>
                                    <td className="p-2 text-right font-medium">
                                      {formatarMoeda(q.total_price ?? 0)}
                                    </td>
                                    <td className="p-2 text-right">
                                      {formatarMoeda(precoUnitarioComFrete(q))}
                                    </td>
                                    <td className="p-2">
                                      <p className="max-w-[260px] whitespace-normal text-xs">
                                        {[
                                          q.brand_model,
                                          q.delivery_term,
                                          q.payment_terms,
                                          q.warranty_terms,
                                        ]
                                          .filter(Boolean)
                                          .join(" · ") || "Condições não detalhadas"}
                                      </p>
                                      <div className="mt-1 flex flex-wrap gap-2">
                                        {q.reference_url && (
                                          <a
                                            className="text-xs text-primary underline"
                                            href={q.reference_url}
                                            target="_blank"
                                            rel="noreferrer"
                                          >
                                            Consultar fonte
                                          </a>
                                        )}
                                        {renderComprovante(q)}
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      )}
                      {archivedRows.length > 0 && (
                        <div className="rounded-md border border-dashed p-3">
                          <p className="mb-2 text-xs font-semibold text-muted-foreground">
                            COTAÇÕES EXPURGADAS — HISTÓRICO PRESERVADO ({archivedRows.length})
                          </p>
                          <div className="space-y-2">
                            {archivedRows.map((quote) => (
                              <div
                                key={quote.id}
                                className="flex flex-wrap justify-between gap-2 rounded bg-muted/30 p-2 text-xs"
                              >
                                <div>
                                  <p className="font-medium">
                                    {quote.source_name} · {formatarData(quote.quoted_at)}
                                  </p>
                                  <p className="text-muted-foreground">
                                    Tipo: {quote.source_type.replaceAll("_", " ")} · Unitário
                                    efetivo: {formatarMoeda(precoUnitarioComFrete(quote))}
                                  </p>
                                  <p className="text-amber-800">
                                    Justificativa do expurgo:{" "}
                                    {quote.justificativa_expurgo || "Não registrada"}
                                  </p>
                                </div>
                                {quote.evidence_storage_path && (
                                  <button
                                    type="button"
                                    className="text-primary underline"
                                    onClick={() => void abrirComprovanteCotacao(quote)}
                                  >
                                    Consultar comprovante
                                  </button>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                      {dispersao.dispersaoExcessiva && (
                        <p
                          role="status"
                          className="rounded border border-amber-400 bg-amber-50 p-3 text-amber-950"
                        >
                          Dispersão superior a 25%. Revise as fontes e justifique as exclusões antes
                          da homologação.
                        </p>
                      )}
                      {(rows.length < 3 || distinctSourcesCount < 3) && (
                        <p className="text-amber-700">
                          {distinctSourcesCount < rows.length
                            ? `Apenas ${distinctSourcesCount} fonte(s) distinta(s) entre ${rows.length} cotação(ões): a IN 65/2021 exige justificativa da autoridade competente para menos de três fontes distintas.`
                            : "Menos de três cotações: exige análise e justificativa da equipe."}
                        </p>
                      )}
                      {validadeCotacoes.expiradas.length > 0 && (
                        <p className="rounded border border-amber-400/60 bg-amber-50 p-2 text-xs text-amber-950">
                          {validadeCotacoes.expiradas.length} cotação(ões) ultrapassa(m) o prazo da
                          IN SEGES/ME nº 65/2021 (12 meses para painéis/NFs ou 6 meses para
                          fornecedor/mídia):{" "}
                          {validadeCotacoes.expiradas
                            .map((item) => `${item.sourceName} (${formatarData(item.quotedAt)})`)
                            .join(", ")}
                          .
                        </p>
                      )}
                      <p>
                        Referência estatística (mediana, não homologada):{" "}
                        {formatarMoeda(resumo.mediana)}
                      </p>
                      {itemApproval && (
                        <Alert>
                          <AlertTitle>Preço estimado aprovado</AlertTitle>
                          <AlertDescription>
                            Método: {itemApproval.method} · Unitário:{" "}
                            {formatarMoeda(itemApproval.approved_unit_price)} · Total:{" "}
                            {formatarMoeda(itemApproval.approved_total_price)} · Aprovado em{" "}
                            {formatarData(itemApproval.approved_at)}.
                          </AlertDescription>
                        </Alert>
                      )}
                      {canApprovePrice || canValidateNormativeBasis ? (
                        <div className="space-y-3 rounded-lg border p-3">
                          <div>
                            <p className="font-semibold">Aprovação do preço estimado</p>
                            <p className="text-xs text-muted-foreground">
                              A aprovação é por item e fica registrada com método, justificativa,
                              amostras e responsável.
                            </p>
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div className="space-y-1">
                              <Label>Método estatístico</Label>
                              <Select
                                value={approvalForm.method}
                                onValueChange={(value) =>
                                  setApprovalForms((current) => ({
                                    ...current,
                                    [item.id]: {
                                      ...approvalForm,
                                      method: value as "media" | "mediana" | "menor" | "outro",
                                    },
                                  }))
                                }
                              >
                                <SelectTrigger>
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="media">Média aritmética</SelectItem>
                                  <SelectItem value="mediana">Mediana</SelectItem>
                                  <SelectItem value="menor">Menor preço</SelectItem>
                                  <SelectItem value="outro">Outro critério justificado</SelectItem>
                                </SelectContent>
                              </Select>
                            </div>
                            {approvalForm.method === "outro" && (
                              <div className="space-y-1">
                                <Label>Preço unitário aprovado (R$)</Label>
                                <Input
                                  inputMode="decimal"
                                  value={approvalForm.otherUnitPrice}
                                  onChange={(event) =>
                                    setApprovalForms((current) => ({
                                      ...current,
                                      [item.id]: {
                                        ...approvalForm,
                                        otherUnitPrice: event.target.value,
                                      },
                                    }))
                                  }
                                />
                              </div>
                            )}
                            <div className="space-y-1 sm:col-span-2">
                              <Label>
                                Justificativa da escolha do método * (mínimo de{" "}
                                {approvalForm.method === "outro" ? 20 : 10} caracteres)
                              </Label>
                              <Textarea
                                rows={2}
                                value={approvalForm.methodJustification}
                                onChange={(event) =>
                                  setApprovalForms((current) => ({
                                    ...current,
                                    [item.id]: {
                                      ...approvalForm,
                                      methodJustification: event.target.value,
                                    },
                                  }))
                                }
                                placeholder="Explique por que o método é adequado à série de preços e ao objeto."
                              />
                            </div>
                            {(rows.length < 3 || distinctSourcesCount < 3) && (
                              <div className="space-y-1 sm:col-span-2">
                                <Label>
                                  Justificativa excepcional para menos de três fontes distintas *
                                </Label>
                                <Textarea
                                  rows={2}
                                  value={approvalForm.exceptionalJustification}
                                  onChange={(event) =>
                                    setApprovalForms((current) => ({
                                      ...current,
                                      [item.id]: {
                                        ...approvalForm,
                                        exceptionalJustification: event.target.value,
                                      },
                                    }))
                                  }
                                  placeholder="Registre a impossibilidade de obter três preços de fontes distintas e a fundamentação para prosseguir."
                                />
                              </div>
                            )}
                          </div>
                          {approvalPreview && (
                            <p className="text-sm">
                              Prévia do método:{" "}
                              <strong>
                                {formatarMoeda(approvalPreview.precoUnitarioAprovado)}
                              </strong>{" "}
                              por unidade · total{" "}
                              <strong>{formatarMoeda(approvalPreview.precoTotalAprovado)}</strong> ·
                              {approvalPreview.quantidadeAmostras} amostra(s)
                            </p>
                          )}
                          <div className="flex justify-end">
                            <Button
                              type="button"
                              disabled={saving || rows.length === 0 || !approvalPreview}
                              onClick={() => void aprovarPreco(item)}
                            >
                              Registrar aprovação do preço
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          A aprovação do preço depende de perfil com permissão específica da
                          Secretaria.
                        </p>
                      )}
                      <dl className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
                        <div>
                          <dt className="text-muted-foreground">Menor unitário c/ frete</dt>
                          <dd className="font-semibold">{formatarMoeda(resumo.menor)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Média</dt>
                          <dd className="font-semibold">{formatarMoeda(resumo.media)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Mediana</dt>
                          <dd className="font-semibold">{formatarMoeda(resumo.mediana)}</dd>
                        </div>
                        <div>
                          <dt className="text-muted-foreground">Coeficiente de variação</dt>
                          <dd className="font-semibold">
                            {resumo.coeficienteVariacao === null
                              ? "Não calculável"
                              : new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 }).format(
                                  resumo.coeficienteVariacao,
                                ) + "%"}
                          </dd>
                        </div>
                      </dl>
                      <p className="text-xs text-muted-foreground">
                        Frete rateado pela quantidade cotada. O mapa não exclui valores
                        automaticamente; a análise e justificativa permanecem sob responsabilidade
                        da equipe. Referência escolhida:{" "}
                        {rows.find((q) => q.selected_for_estimate)?.source_name ?? "Não definida"}.
                      </p>
                    </section>
                  );
                })}
              </TabsContent>
            </Tabs>
            <DialogFooter>
              <Button variant="outline" onClick={() => setMapaAberto(false)}>
                Fechar mapa
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </DialogContent>

      <AlertDialog
        open={itemArquivando !== null}
        onOpenChange={(open) => {
          if (!open) setItemArquivando(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar item do processo?</AlertDialogTitle>
            <AlertDialogDescription>
              O item{" "}
              <span className="font-medium text-foreground">
                {itemArquivando?.description ?? ""}
              </span>{" "}
              será inativado na lista do processo {props.processNumber}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const alvo = itemArquivando;
                setItemArquivando(null);
                if (alvo) void arquivarItem(alvo);
              }}
            >
              Arquivar item
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={dotacaoArquivando !== null}
        onOpenChange={(open) => {
          if (!open) setDotacaoArquivando(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Arquivar dotação orçamentária?</AlertDialogTitle>
            <AlertDialogDescription>
              A alocação na unidade{" "}
              <span className="font-medium text-foreground">
                {dotacaoArquivando?.budget_unit ?? ""}
              </span>{" "}
              será inativada neste processo.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const alvo = dotacaoArquivando;
                setDotacaoArquivando(null);
                if (alvo) void arquivarDotacao(alvo);
              }}
            >
              Arquivar dotação
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}

function NovoProcesso(props: {
  aberto: boolean;
  onFechar: () => void;
  tenantId: string;
  userId: string;
  members?: AssigneeMember[] | null | undefined;
  onSalvo: (processoId: string) => void;
}) {
  const vazio = {
    number: "",
    title: "",
    description: "",
    modality: "pregao",
    priority: "normal",
    requesting_unit: "",
    responsible_name: "",
    responsible_user_id: "",
    estimated_value: "",
    due_date: "",
  };
  const [f, setF] = useState(vazio);
  const { isOnline, draftAvailable, lastSavedAt, restoreDraft, discardDraft, clearDraft } =
    useFormDraft({
      tenantId: props.aberto ? props.tenantId : "",
      userId: props.aberto ? props.userId : "",
      formId: "novo_processo",
      currentData: f,
      onRestore: (recuperado) => {
        setF(recuperado);
        toast.info("Rascunho recuperado com sucesso.");
      },
    });
  const [salvando, setSalvando] = useState(false);
  const set = (k: keyof typeof vazio) => (v: string) => setF((s) => ({ ...s, [k]: v }));
  const setUpper = (k: keyof typeof vazio) => (v: string) =>
    setF((s) => ({ ...s, [k]: paraCaixaAlta(v) }));
  function atribuirResponsavel(uid: string) {
    const membro = props.members?.find((m) => m.user_id === uid);
    setF((s) => ({
      ...s,
      responsible_user_id: uid,
      responsible_name: membro?.profiles?.full_name
        ? paraCaixaAlta(membro.profiles.full_name)
        : s.responsible_name,
    }));
  }
  const valorPreview = f.estimated_value.trim() ? numeroDecimal(f.estimated_value) : null;
  const alertaDispensa =
    f.modality === "dispensa" &&
    valorPreview !== null &&
    Number.isFinite(valorPreview) &&
    valorPreview > LIMITES_LEI_14133.dispensaComprasServicos;

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (salvando) return;
    const valorEstimado = f.estimated_value.trim() ? numeroDecimal(f.estimated_value) : null;
    if (valorEstimado !== null && (!Number.isFinite(valorEstimado) || valorEstimado < 0)) {
      toast.error("Informe um valor estimado válido e não negativo.");
      return;
    }

    setSalvando(true);
    try {
      const { data: processId, error } = await db.rpc("create_procurement_process_with_checklist", {
        p_tenant_id: props.tenantId,
        p_number: paraCaixaAlta(f.number.trim()),
        p_title: paraCaixaAlta(f.title.trim()),
        p_modality: f.modality,
        p_priority: f.priority,
        ...(f.description.trim() ? { p_description: paraCaixaAlta(f.description.trim()) } : {}),
        ...(f.requesting_unit.trim()
          ? { p_requesting_unit: paraCaixaAlta(f.requesting_unit.trim()) }
          : {}),
        ...(f.responsible_name.trim()
          ? { p_responsible_name: paraCaixaAlta(f.responsible_name.trim()) }
          : {}),
        ...(valorEstimado !== null ? { p_estimated_value: valorEstimado } : {}),
        ...(f.due_date ? { p_due_date: f.due_date } : {}),
      });
      if (error || !processId) {
        toast.error(error?.message ?? "Não foi possível criar o processo.");
        return;
      }

      let responsavelVinculado = true;
      if (f.responsible_user_id) {
        const { error: respError } = await db
          .from("procurement_processes")
          .update({ responsible_user_id: f.responsible_user_id, updated_by: props.userId })
          .eq("id", processId)
          .eq("tenant_id", props.tenantId);
        if (respError) {
          responsavelVinculado = false;
        }
      }

      // Conferência honesta do roteiro gravado: antes da migration do
      // roteiro por modalidade, o banco semeia o checklist completo e o
      // processo é tratado como legado — a tela avisa em vez de fingir.
      const { data: itensCriados } = await db
        .from("process_items")
        .select("stage")
        .eq("tenant_id", props.tenantId)
        .eq("process_id", processId);
      const roteiro = roteiroDaModalidade(f.modality);
      const nasceuLegado = (itensCriados ?? []).some(
        (item) => !roteiro.etapas.includes(item.stage as EtapaId),
      );
      if (!responsavelVinculado) {
        toast.warning("Processo criado, mas não foi possível vincular o responsável selecionado.");
      } else if (nasceuLegado) {
        toast.warning(
          "Processo criado com roteiro completo: a migration do roteiro por modalidade ainda não foi aplicada no banco.",
        );
      } else {
        toast.success(
          `Processo criado com o roteiro de ${MODALIDADES[f.modality] ?? f.modality} (${roteiro.etapas.length} etapas).`,
        );
      }
      clearDraft();
      setF(vazio);
      props.onSalvo(processId);
      props.onFechar();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível criar o processo.");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Dialog open={props.aberto} onOpenChange={(o) => !o && props.onFechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Novo processo de contratação</DialogTitle>
        </DialogHeader>
        <OfflineDraftBanner
          isOnline={isOnline}
          draftDate={draftAvailable?.savedAt ?? null}
          lastSavedAt={lastSavedAt}
          onRestore={restoreDraft}
          onDiscard={discardDraft}
        />
        <form onSubmit={salvar} className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="novo-processo-numero">Nº do processo *</Label>
            <Input
              id="novo-processo-numero"
              required
              className="uppercase"
              value={f.number}
              onChange={(e) => setUpper("number")(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Modalidade</Label>
            <Select value={f.modality} onValueChange={set("modality")}>
              <SelectTrigger aria-label="Modalidade">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(MODALIDADES).map(([k, v]) => (
                  <SelectItem key={k} value={k}>
                    {v}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div
            className="rounded-md border bg-muted/30 p-3 text-sm sm:col-span-2"
            aria-label="Roteiro previsto da modalidade"
          >
            <p className="font-medium">
              Roteiro de {MODALIDADES[f.modality] ?? f.modality}:{" "}
              {roteiroDaModalidade(f.modality).etapas.length} etapas
            </p>
            <p className="mt-1 text-muted-foreground">
              {roteiroDaModalidade(f.modality)
                .etapas.map((etapa) => nomeEtapaModalidade(f.modality, etapa))
                .join(" → ")}
            </p>
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="novo-processo-objeto">Objeto *</Label>
            <Input
              id="novo-processo-objeto"
              required
              minLength={3}
              className="uppercase"
              value={f.title}
              onChange={(e) => setUpper("title")(e.target.value)}
              placeholder="AQUISIÇÃO DE MEDICAMENTOS DA FARMÁCIA BÁSICA"
            />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <Label htmlFor="novo-processo-justificativa">Justificativa</Label>
            <Textarea
              id="novo-processo-justificativa"
              className="uppercase"
              value={f.description}
              onChange={(e) => setUpper("description")(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="novo-processo-setor">Setor requisitante</Label>
            <Input
              id="novo-processo-setor"
              list="unidades-saude-padrao-proc"
              className="uppercase"
              placeholder="ESCOLHA OU DIGITE O SETOR"
              value={f.requesting_unit}
              onChange={(e) => setUpper("requesting_unit")(e.target.value)}
            />
            <datalist id="unidades-saude-padrao-proc">
              {UNIDADES_SAUDE_PADRAO.map((u) => (
                <option key={u} value={paraCaixaAlta(u)} />
              ))}
            </datalist>
          </div>
          <div className="grid gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label>Responsável</Label>
              {props.members?.some((m) => m.user_id === props.userId) &&
                f.responsible_user_id !== props.userId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => atribuirResponsavel(props.userId)}
                  >
                    Atribuir a mim
                  </Button>
                )}
            </div>
            {props.members && props.members.length > 0 ? (
              <AssigneeSelect
                label="Responsável pelo processo"
                value={f.responsible_user_id || null}
                members={props.members}
                onChange={atribuirResponsavel}
              />
            ) : (
              <Input
                aria-label="Responsável pelo processo"
                className="uppercase"
                value={f.responsible_name}
                onChange={(e) => setUpper("responsible_name")(e.target.value)}
              />
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="novo-processo-valor">Valor estimado (R$)</Label>
            <Input
              id="novo-processo-valor"
              inputMode="decimal"
              value={f.estimated_value}
              onChange={(e) => set("estimated_value")(e.target.value)}
            />
            {alertaDispensa && (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                Atenção: valor supera o teto de dispensa para compras/serviços (R${" "}
                {LIMITES_LEI_14133.dispensaComprasServicos.toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                })}{" "}
                — Decreto nº 12.343/2024).
              </p>
            )}
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="novo-processo-prazo">Prazo desejado</Label>
            <Input
              id="novo-processo-prazo"
              type="date"
              value={f.due_date}
              onChange={(e) => set("due_date")(e.target.value)}
            />
          </div>
          <div className="grid gap-1.5">
            <Label>Prioridade</Label>
            <Select value={f.priority} onValueChange={set("priority")}>
              <SelectTrigger aria-label="Prioridade">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="baixa">Baixa</SelectItem>
                <SelectItem value="normal">Normal</SelectItem>
                <SelectItem value="alta">Alta</SelectItem>
                <SelectItem value="urgente">Urgente</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <DialogFooter className="primus-form-footer sm:col-span-2">
            <Button type="button" variant="outline" onClick={props.onFechar}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />} Criar processo
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
