import { RecordAiAction } from "@/components/ai/record-ai-action";
import { CounterValue } from "@/components/counter-value";
import { TestDataVisibilityToggle } from "@/components/test-data-visibility";
import { useTestDataVisibility } from "@/hooks/use-test-data-visibility";
import {
  hasExplicitTestMarker,
  hasTestMarkerPrefix,
  isTestContract,
  isTestProcess,
  isTestSupplier,
  isTestSupplierDocument,
  partitionTestData,
  testSupplierIdSet,
} from "@/lib/test-data-visibility";
import { useServerPage } from "@/hooks/use-server-page";
import { useSupplierOptions } from "@/hooks/use-supplier-options";
import { usePageDetails } from "@/hooks/use-page-details";
import { ListPagination } from "@/components/list-pagination";
import { SupplierSelect, type SupplierOption } from "@/components/supplier-select";
import { AssigneeSelect, useAssignees } from "@/components/assignee-select";
import { createFileRoute, Link } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertOctagon,
  AlertTriangle,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Clock,
  FilePlus2,
  History,
  ListChecks,
  Pencil,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ScrollText,
  Download,
  Upload,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Ellipsis,
} from "lucide-react";
import { toast } from "sonner";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RECORD_AI_EVENT } from "@/lib/ai-record-review";
import { ReportExportActions } from "@/components/reports/report-export-actions";
import type { CsvColumn } from "@/lib/csv-export";
import {
  ContractFinancialBalancePanel,
  type ContractCommitment,
} from "@/components/contracts/contract-financial-balance-panel";
import { ContractItemsBalance } from "@/components/contracts/contract-items-balance";
import { ContractReadjustmentCalculator } from "@/components/contracts/contract-readjustment-calculator";
import { ContractExtensionDialog } from "@/components/contracts/contract-extension-dialog";
import { PncpComplianceMirrorDialog } from "@/components/procurement/pncp-compliance-mirror-dialog";
import { PncpExportDialog } from "@/components/procurement/pncp-export-dialog";
import { PncpPortfolioComplianceBanner } from "@/components/procurement/pncp-portfolio-compliance-banner";
import { diagnosticarConformidadeContratoPncp } from "@/lib/pncp-compliance-helper";
import { DataQualityPanel } from "@/components/contracts/data-quality-panel";
import { calcularQualidadeDados, type ItemQualidadeDados } from "@/lib/data-quality";
import {
  cancelContractAmendmentDraft,
  carregarTodasAsPaginas,
  db,
  bancoNaoConfigurado,
  formalizeContractAmendment,
  loadContractAmendments,
  loadDataQualityExtraSources,
  saveAmendmentDraft,
  type ContractAmendmentRow,
  type DataQualityExtraSources,
} from "@/lib/db";
import { AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE, isMissingSchemaError } from "@/lib/schema-fallback";
import {
  AMENDMENT_EFFECT_KINDS,
  ROTULOS_STATUS_ADITIVO,
  amendmentEffects,
  amendmentKindForEffects,
  amendmentSummary,
  describeAmendmentEffects,
  formalizedAmendments,
  isCancelledAmendment,
  isDraftAmendment,
  normalizeAmendmentStatus,
  validateAmendmentDraft,
  validateCompositeAmendment,
  type AmendmentEffect,
  type AmendmentEffectKind,
} from "@/lib/amendment-draft";
import { pendenciaResponsavel, rotuloResponsaveis } from "@/lib/contract-responsibility";
import { syncContractQuotes } from "@/lib/contract-quote-sync";
import { mensagemConflitoEdicao } from "@/lib/optimistic-lock";
import { camposContratoSubstituidos, sugerirDadosContrato } from "@/lib/contract-process-prefill";
import { useTenant } from "@/hooks/use-tenant";
import { useContractCapabilities } from "@/hooks/use-contract-capabilities";
import { useAuth } from "@/hooks/use-auth";
import { useFormDraft } from "@/hooks/use-form-draft";
import { saveDraft } from "@/lib/offline-draft-helper";
import { OfflineDraftBanner } from "@/components/common/offline-draft-banner";
import {
  dataHojeLocalISO,
  diasAte,
  formatarData,
  formatarMoeda,
  MODALIDADES,
  nivelAlerta,
  selecionarContratosAVencerEm90Dias,
  numeroDecimal,
  ORIENTACAO_ALERTA,
  paraCaixaAlta,
  ROTULO_ALERTA,
  type NivelAlerta,
} from "@/lib/contratacao";
import {
  ROTULOS_TIPO_ADITIVO,
  calcularLimitesArt125,
  calcularLimiteVigenciaInstrumento,
  validarNovoAditivo,
  type AditivoHistoricoInput,
} from "@/lib/contract-amendments";
import { sugerirProximoNumeroAditivo } from "@/lib/contract-extension-helper";
import {
  avaliarConformidadeHabilitacaoFornecedores,
  type FichaConformidadeFornecedor,
} from "@/lib/document-expiry-cockpit-helper";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const ContractInspectionsPanel = lazy(async () => {
  const module = await import("@/components/contracts/contract-inspections-panel");
  return { default: module.ContractInspectionsPanel };
});
const RenewalWorkspace = lazy(async () => ({
  default: (await import("@/components/contracts/renewal-workspace")).RenewalWorkspace,
}));
const ContractTimelinePanel = lazy(async () => ({
  default: (await import("@/components/contracts/contract-timeline-panel")).ContractTimelinePanel,
}));
const ContractImportDialog = lazy(async () => ({
  default: (await import("@/components/contracts/contract-import-dialog")).ContractImportDialog,
}));

export const Route = createFileRoute("/_authenticated/contratos")({
  head: () => ({
    meta: [
      { title: "Contratos e Atas — Primus Gestão" },
      {
        name: "description",
        content: "Contratos, aditivos e régua de alertas de vencimento de 120, 90, 60 e 30 dias.",
      },
    ],
  }),
  component: Contratos,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["contrato"] === "string" && search["contrato"].length > 0
      ? { contrato: search["contrato"] }
      : {}),
    ...(typeof search["fornecedor"] === "string" && search["fornecedor"].length > 0
      ? { fornecedor: search["fornecedor"] }
      : {}),
    ...(typeof search["processo"] === "string" && search["processo"].length > 0
      ? { processo: search["processo"] }
      : {}),
    ...(isContractTab(search["aba"]) ? { aba: search["aba"] } : {}),
    ...(search["novo"] === "1" || search["novo"] === 1 ? { novo: 1 as const } : {}),
    ...(search["aditivo"] === "novo" ? { aditivo: "novo" as const } : {}),
    ...(search["renovacao"] === "1" || search["renovacao"] === 1 ? { renovacao: 1 as const } : {}),
    ...(search["saldo"] === "1" || search["saldo"] === 1 ? { saldo: 1 as const } : {}),
    ...(search["historico"] === "1" || search["historico"] === 1 ? { historico: 1 as const } : {}),
    ...(search["linhaTempo"] === "1" || search["linhaTempo"] === 1
      ? { linhaTempo: 1 as const }
      : {}),
    ...(isCorrecaoContrato(search["corrigir"]) ? { corrigir: search["corrigir"] } : {}),
    ...(search["voltar"] === "pendencias" ? { voltar: "pendencias" as const } : {}),
  }),
});

type ContractTab = "contratos" | "aditivos" | "renovacoes" | "fiscalizacao" | "qualidade";

/** Pendência que resolve: abre direto no ponto de correção do contrato. */
type CorrecaoContrato = "gestor" | "fiscal" | "empenho" | "saldo" | "pncp";

function isCorrecaoContrato(value: unknown): value is CorrecaoContrato {
  return (
    value === "gestor" ||
    value === "fiscal" ||
    value === "empenho" ||
    value === "saldo" ||
    value === "pncp"
  );
}

function isContractTab(value: unknown): value is ContractTab {
  return (
    value === "contratos" ||
    value === "aditivos" ||
    value === "renovacoes" ||
    value === "fiscalizacao" ||
    value === "qualidade"
  );
}

type Contrato = {
  id: string;
  number: string;
  object: string;
  supplier_id: string | null;
  process_id: string | null;
  modality: string;
  instrument_type: string;
  total_value: number;
  start_date: string;
  end_date: string;
  manager_name: string | null;
  manager_user_id: string | null;
  inspector_name: string | null;
  inspector_user_id: string | null;
  ordinance: string | null;
  status: string;
  notes: string | null;
  pncp_control_number?: string | null;
  pncp_published_at?: string | null;
  pncp_url?: string | null;
  pncp_environment?: string | null;
  /** Versão lida na abertura; trava otimista da edição (A4). */
  updated_at?: string;
};

type ResumoContrato = Omit<Contrato, "notes" | "pncp_url" | "pncp_environment"> & {
  updated_at: string;
};
type DetalheContrato = Pick<Contrato, "id" | "notes" | "pncp_url" | "pncp_environment"> & {
  updated_at: string;
};

type ContratoForm = {
  number: string;
  object: string;
  supplier_id: string;
  process_id: string;
  modality: string;
  instrument_type: string;
  total_value: string;
  start_date: string;
  end_date: string;
  manager_name: string;
  manager_user_id: string;
  inspector_name: string;
  inspector_user_id: string;
  ordinance: string;
  status: string;
  notes: string;
};

const CONTRATO_FORM_VAZIO: ContratoForm = {
  number: "",
  object: "",
  supplier_id: "",
  process_id: "",
  modality: "pregao",
  instrument_type: "contrato",
  total_value: "",
  start_date: "",
  end_date: "",
  manager_name: "",
  manager_user_id: "",
  inspector_name: "",
  inspector_user_id: "",
  ordinance: "",
  status: "vigente",
  notes: "",
};

type Aditivo = ContractAmendmentRow;

type MinutaAditivo = {
  id: string;
  amendment_id: string;
  title: string;
  status: string;
  updated_at: string;
};

type ProcessoOpcao = {
  id: string;
  number: string;
  title: string;
  description?: string | null;
  modality?: string | null;
  result_supplier_id?: string | null;
  result_value?: number | null;
};

const corAlerta: Record<NivelAlerta, string> = {
  vencido: "bg-destructive text-destructive-foreground",
  "30": "bg-destructive/15 text-destructive border-destructive/30",
  "60": "bg-accent text-accent-foreground border-accent",
  "90": "bg-secondary text-secondary-foreground",
  "120": "bg-primary/10 text-primary border-primary/30",
  "180": "bg-muted text-muted-foreground border-border",
  ok: "bg-muted text-muted-foreground",
};

function Contratos() {
  const {
    contrato: contratoParam,
    fornecedor: fornecedorParam,
    processo: processoParam,
    aba: abaParam,
    novo: novoParam,
    aditivo: aditivoParam,
    renovacao: renovacaoParam,
    saldo: saldoParam,
    historico: historicoParam,
    linhaTempo: linhaTempoParam,
    corrigir: corrigirParam,
  } = Route.useSearch();
  const navigateTab = Route.useNavigate();
  const { selecionado } = useTenant();
  const { capabilities: capacidadesContratos } = useContractCapabilities(selecionado?.id);
  // null = ainda carregando/sem resposta: não esconde por incerteza; o
  // backend (RLS/RPC) rejeita a ação negada de qualquer forma.
  const pode = (capacidade: keyof NonNullable<typeof capacidadesContratos>) =>
    capacidadesContratos === null || capacidadesContratos[capacidade];
  const { session } = useAuth();
  const { loadOptions } = useSupplierOptions(session?.user.id);
  const [lista, setLista] = useState<ResumoContrato[]>([]);
  const { showTestData, setShowTestData } = useTestDataVisibility();
  const [fornecedores, setFornecedores] = useState<SupplierOption[]>([]);
  const [processos, setProcessos] = useState<ProcessoOpcao[]>([]);
  const [aditivos, setAditivos] = useState<Aditivo[]>([]);
  const [minutasAditivos, setMinutasAditivos] = useState<MinutaAditivo[]>([]);
  const [empenhos, setEmpenhos] = useState<ContractCommitment[]>([]);
  const [erroEmpenhos, setErroEmpenhos] = useState(false);
  const [erroDocsFornecedores, setErroDocsFornecedores] = useState(false);
  // Fontes extras da qualidade de dados, carregadas sob demanda ao abrir a
  // aba: null = fonte indisponível nesta rodada (degradação graciosa).
  const [qualidadeItens, setQualidadeItens] = useState<DataQualityExtraSources["itens"]>(null);
  const [qualidadeMovimentacoes, setQualidadeMovimentacoes] =
    useState<DataQualityExtraSources["movimentacoes"]>(null);
  const [qualidadeProvidencias, setQualidadeProvidencias] =
    useState<DataQualityExtraSources["providencias"]>(null);
  const [qualidadeTenantCarregado, setQualidadeTenantCarregado] = useState<string | null>(null);
  const [qualidadeCarregando, setQualidadeCarregando] = useState(false);
  const qualidadeRequisicaoRef = useRef(0);
  const correcaoConsumidaRef = useRef<string | null>(null);
  const [erroMinutas, setErroMinutas] = useState(false);
  const [empenhosIndisponiveis, setEmpenhosIndisponiveis] = useState(false);
  const [minutasIndisponiveis, setMinutasIndisponiveis] = useState(false);
  const [docsFornecedores, setDocsFornecedores] = useState<
    Array<{
      id: string;
      supplier_id: string;
      title: string;
      document_type: string | null;
      expires_at: string | null;
    }>
  >([]);
  const [tenantCarregadoId, setTenantCarregadoId] = useState<string | null>(null);
  const requisicaoRef = useRef(0);
  const [historicosAbertos, setHistoricosAbertos] = useState<Record<string, boolean>>({});
  const [linhasTempoAbertas, setLinhasTempoAbertas] = useState<Record<string, boolean>>({});
  const [empenhosAbertos, setEmpenhosAbertos] = useState<Record<string, boolean>>({});
  const [pncpExportAbertoId, setPncpExportAbertoId] = useState<string | null>(null);
  const [exportarCriticosSinais, setExportarCriticosSinais] = useState<Record<string, number>>({});
  const [saldoContratoId, setSaldoContratoId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);
  const [novoAberto, setNovoAberto] = useState(false);
  const [importacaoAberta, setImportacaoAberta] = useState(false);
  const [contratoEditando, setContratoEditando] = useState<Contrato | null>(null);
  const [aditivoDe, setAditivoDe] = useState<ResumoContrato | null>(null);
  // Fase 7: sem a migration, supportsDrafts=false e só o registro
  // formalizado atual aparece; rascunho/composto ficam indisponíveis.
  const [aditivosSuportaRascunho, setAditivosSuportaRascunho] = useState(true);
  const [aditivoEditando, setAditivoEditando] = useState<Aditivo | null>(null);
  const [statusAditivo, setStatusAditivo] = useState("todos");
  const [formalizandoAditivo, setFormalizandoAditivo] = useState<Aditivo | null>(null);
  const [dataFormalizacao, setDataFormalizacao] = useState("");
  const [reformaFormalizacao, setReformaFormalizacao] = useState(false);
  const [consensualFormalizacao, setConsensualFormalizacao] = useState(false);
  const [cancelandoAditivo, setCancelandoAditivo] = useState<Aditivo | null>(null);
  const [motivoCancelamentoAditivo, setMotivoCancelamentoAditivo] = useState("");
  const [acaoAditivoEmCurso, setAcaoAditivoEmCurso] = useState(false);
  const [espelhoPncpContrato, setEspelhoPncpContrato] = useState<Contrato | null>(null);
  const [prorrogacaoDe, setProrrogacaoDe] = useState<Contrato | null>(null);
  const [filtro, setFiltro] = useState<"todos" | "alerta" | "irregular" | NivelAlerta>("todos");
  const [somenteMeus, setSomenteMeus] = useState(false);
  const [semResponsavel, setSemResponsavel] = useState(false);
  const [supplierFilter, setSupplierFilter] = useState("");
  const [initialProcessId, setInitialProcessId] = useState("");
  const [contractFocusId, setContractFocusId] = useState("");
  const scopeRef = useRef({ tenantId: selecionado?.id, userId: session?.user.id });
  scopeRef.current = { tenantId: selecionado?.id, userId: session?.user.id };
  const [aba, setAba] = useState<ContractTab>(abaParam ?? "contratos");
  useEffect(() => {
    setAba(abaParam ?? "contratos");
  }, [abaParam]);
  const [busca, setBusca] = useState("");
  const [tipoAditivo, setTipoAditivo] = useState("todos");
  const temFiltroAtivoContratos =
    busca.trim() !== "" ||
    filtro !== "todos" ||
    somenteMeus ||
    semResponsavel ||
    !!supplierFilter ||
    !!contractFocusId;
  const temFiltroAtivoAditivos =
    busca.trim() !== "" ||
    tipoAditivo !== "todos" ||
    statusAditivo !== "todos" ||
    !!contractFocusId;
  const limparFiltrosContratos = () => {
    setContractFocusId("");
    setSupplierFilter("");
    setBusca("");
    setFiltro("todos");
    setSomenteMeus(false);
    setSemResponsavel(false);
  };
  const limparFiltrosAditivos = () => {
    setContractFocusId("");
    setBusca("");
    setTipoAditivo("todos");
    setStatusAditivo("todos");
  };
  const [seletorAberto, setSeletorAberto] = useState(false);
  const [buscaContrato, setBuscaContrato] = useState("");

  useEffect(() => {
    setSeletorAberto(false);
    setNovoAberto(false);
    setImportacaoAberta(false);
    setContratoEditando(null);
    setContractFocusId("");
    setSupplierFilter("");
    setAditivoDe(null);
    setProrrogacaoDe(null);
    setBusca("");
    setBuscaContrato("");
    setFiltro("todos");
    setSomenteMeus(false);
    setSemResponsavel(false);
    setTipoAditivo("todos");
    setStatusAditivo("todos");
    setLinhasTempoAbertas({});
    setQualidadeTenantCarregado(null);
  }, [selecionado?.id]);

  const carregar = useCallback(async () => {
    const requisicaoAtual = ++requisicaoRef.current;
    const tenantId = selecionado?.id;

    // Esconde os dados anteriores imediatamente e invalida qualquer resposta atrasada.
    setTenantCarregadoId(null);
    setLista([]);
    setFornecedores([]);
    setProcessos([]);
    setAditivos([]);
    setMinutasAditivos([]);
    setEmpenhos([]);
    setErroEmpenhos(false);
    setErroDocsFornecedores(false);
    setErroMinutas(false);
    // Recarregar os dados principais invalida as fontes extras da qualidade:
    // ao voltar à aba (ou após corrigir um dado), a fila é recalculada.
    setQualidadeTenantCarregado(null);
    setEmpenhosIndisponiveis(false);
    setMinutasIndisponiveis(false);
    setDocsFornecedores([]);
    setHistoricosAbertos({});
    setLinhasTempoAbertas({});
    setErro(null);
    setPendente(false);

    if (!tenantId) {
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const [
        contratosRows,
        fornecedoresRows,
        processosRows,
        aditivosRows,
        docsRows,
        minutasRows,
        empenhosRows,
      ] = await Promise.all([
        carregarTodasAsPaginas<ResumoContrato>((inicio, fim) =>
          db
            .from("contracts")
            .select(
              "id,number,object,supplier_id,process_id,modality,instrument_type,total_value,start_date,end_date,manager_name,manager_user_id,inspector_name,inspector_user_id,ordinance,status,pncp_control_number,pncp_published_at,updated_at",
            )
            .eq("tenant_id", tenantId)
            .order("end_date", { ascending: true })
            .order("id")
            .range(inicio, fim),
        ),
        loadOptions(tenantId),
        (async (): Promise<ProcessoOpcao[]> => {
          try {
            return await carregarTodasAsPaginas<ProcessoOpcao>((inicio, fim) =>
              db
                .from("procurement_processes")
                .select("id,number,title,description,modality,result_supplier_id,result_value")
                .eq("tenant_id", tenantId)
                .neq("status", "arquivado")
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(inicio, fim),
            );
          } catch (error) {
            // Antes da migration da Fase 4, resultado ainda não existe.
            if (!isMissingSchemaError(error, ["result_supplier_id", "result_value"])) throw error;
            return carregarTodasAsPaginas<ProcessoOpcao>((inicio, fim) =>
              db
                .from("procurement_processes")
                .select("id,number,title,description,modality")
                .eq("tenant_id", tenantId)
                .neq("status", "arquivado")
                .order("created_at", { ascending: false })
                .order("id", { ascending: false })
                .range(inicio, fim),
            );
          }
        })(),
        loadContractAmendments({ tenantId }),
        carregarTodasAsPaginas<{
          id: string;
          supplier_id: string;
          title: string;
          document_type: string | null;
          expires_at: string | null;
        }>((inicio, fim) =>
          db
            .from("supplier_documents")
            .select("id,supplier_id,title,document_type,expires_at")
            .eq("tenant_id", tenantId)
            .eq("status", "active")
            .order("id")
            .range(inicio, fim),
        ).catch(() => {
          if (requisicaoAtual === requisicaoRef.current) setErroDocsFornecedores(true);
          return [];
        }),
        carregarTodasAsPaginas<MinutaAditivo>((inicio, fim) =>
          db
            .from("generated_documents")
            .select("id,amendment_id,title,status,updated_at")
            .eq("tenant_id", tenantId)
            .not("amendment_id", "is", null)
            .order("updated_at", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ).catch((error) => {
          if (isMissingSchemaError(error, ["amendment_id"])) setMinutasIndisponiveis(true);
          else setErroMinutas(true);
          return [] as MinutaAditivo[];
        }),
        carregarTodasAsPaginas<ContractCommitment>((inicio, fim) =>
          db
            .from("contract_commitments")
            .select("id,contract_id,number,amount,issued_on,status,notes,cancellation_reason")
            .eq("tenant_id", tenantId)
            .order("issued_on", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ).catch((error) => {
          if (isMissingSchemaError(error, ["contract_commitments"])) setEmpenhosIndisponiveis(true);
          else setErroEmpenhos(true);
          return [] as ContractCommitment[];
        }),
      ]);

      if (requisicaoAtual !== requisicaoRef.current) return;
      setLista(contratosRows);
      setFornecedores(fornecedoresRows);
      setProcessos(processosRows);
      setAditivos(aditivosRows.data);
      setAditivosSuportaRascunho(aditivosRows.supportsDrafts);
      setMinutasAditivos(minutasRows);
      setEmpenhos(empenhosRows);
      setDocsFornecedores(docsRows);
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
  }, [selecionado?.id, loadOptions]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  // Abre atalhos do painel e do sino somente após carregar o contexto da Secretaria.
  useEffect(() => {
    if (loading || !selecionado?.id || tenantCarregadoId !== selecionado.id) return;
    const contractId = contratoParam;
    const novoAditivo = aditivoParam === "novo";
    const renovacao = renovacaoParam === 1;
    if (!novoParam && !contractId && !renovacao && !fornecedorParam && !processoParam) return;
    if (renovacao) setAba("renovacoes");
    const supplier = fornecedorParam
      ? fornecedores.find((item) => item.id === fornecedorParam)
      : undefined;
    if (supplier && isTestSupplier(supplier)) setShowTestData(true);
    if (fornecedorParam) {
      setContractFocusId("");
      if (supplier) {
        setSupplierFilter(supplier.id);
        setAba("contratos");
        setBusca("");
        setFiltro("todos");
        setSomenteMeus(false);
      } else {
        setSupplierFilter("");
        toast.error("Fornecedor indisponível nesta Secretaria.");
      }
    } else if (contractId) {
      setSupplierFilter("");
    }
    if (novoParam === 1 && !pendente && !erro && (!fornecedorParam || supplier)) {
      const jaVinculado = processoParam
        ? lista.find((item) => item.process_id === processoParam)
        : undefined;
      if (jaVinculado) {
        // Fim ligado sem duplicar: abre o contrato já vinculado ao processo.
        setContractFocusId(jaVinculado.id);
        setAba("contratos");
        toast.info("Este processo já tem contrato/ata vinculado.");
      } else {
        setContractFocusId("");
        setContratoEditando(null);
        setInitialProcessId(processoParam ?? "");
        setNovoAberto(true);
      }
    }
    if (contractId) {
      const contrato = lista.find((item) => item.id === contractId);
      if (contrato && isTestContract(contrato, testSupplierIdSet(fornecedores))) {
        setShowTestData(true);
      }
      if (!contrato) {
        setContractFocusId("");
        toast.error("O contrato solicitado não está disponível nesta Secretaria.");
      } else {
        setContractFocusId(contrato.id);
        setBusca("");
        setFiltro("todos");
        setSomenteMeus(false);
        setTipoAditivo("todos");
        setStatusAditivo("todos");
        if (abaParam === "fiscalizacao") setAba("fiscalizacao");
        else if (abaParam === "qualidade") setAba("qualidade");
        else if (renovacao) setAba("renovacoes");
        else {
          setAba("contratos");
          if (novoAditivo) {
            if (contrato.status === "arquivado" || contrato.status === "rescindido") {
              toast.error("Este instrumento não pode receber novos aditivos.");
            } else {
              setAditivoDe(contrato);
            }
          }
          if (historicoParam === 1) {
            setHistoricosAbertos((current) => ({ ...current, [contrato.id]: true }));
          }
          if (linhaTempoParam === 1) {
            setLinhasTempoAbertas((current) => ({ ...current, [contrato.id]: true }));
          }
          if (saldoParam === 1) setSaldoContratoId(contrato.id);
          if (corrigirParam && selecionado?.id) {
            const chaveCorrecao = `${contrato.id}:${corrigirParam}`;
            if (correcaoConsumidaRef.current !== chaveCorrecao) {
              correcaoConsumidaRef.current = chaveCorrecao;
              if (corrigirParam === "empenho") {
                setEmpenhosAbertos((atual) => ({ ...atual, [contrato.id]: true }));
              } else if (corrigirParam === "saldo") {
                setEmpenhosAbertos((atual) => ({ ...atual, [contrato.id]: true }));
                setSaldoContratoId(contrato.id);
              } else {
                // Gestor/fiscal/PNCP: detalhe antes de abrir, para não
                // apagar observações/dados que a lista não carrega.
                const tenantIdCorrecao = selecionado.id;
                void (async () => {
                  const { data: detalhe, error: erroDetalhe } = await db
                    .from("contracts")
                    .select("id,notes,pncp_url,pncp_environment,updated_at")
                    .eq("tenant_id", tenantIdCorrecao)
                    .eq("id", contrato.id)
                    .maybeSingle();
                  if (erroDetalhe || !detalhe) {
                    toast.error("Não foi possível abrir o contrato agora. Tente novamente.");
                    return;
                  }
                  const completo: Contrato = {
                    ...contrato,
                    notes: detalhe.notes,
                    pncp_url: detalhe.pncp_url,
                    pncp_environment: detalhe.pncp_environment,
                    updated_at: detalhe.updated_at,
                  };
                  if (corrigirParam === "pncp") setEspelhoPncpContrato(completo);
                  else {
                    setContratoEditando(completo);
                    setNovoAberto(true);
                  }
                })();
              }
            }
          }
        }
      }
    }
    const abaDestino =
      abaParam === "fiscalizacao"
        ? "fiscalizacao"
        : abaParam === "qualidade"
          ? "qualidade"
          : "contratos";
    void navigateTab({
      search: ({ aba: currentTab }) => ({
        ...(renovacao
          ? { aba: "renovacoes" as const }
          : contractId || fornecedorParam
            ? { aba: abaDestino }
            : currentTab
              ? { aba: currentTab }
              : {}),
      }),
      replace: true,
    });
  }, [
    loading,
    selecionado?.id,
    tenantCarregadoId,
    lista,
    fornecedores,
    fornecedorParam,
    processoParam,
    contratoParam,
    abaParam,
    novoParam,
    aditivoParam,
    renovacaoParam,
    saldoParam,
    historicoParam,
    linhaTempoParam,
    corrigirParam,
    pendente,
    erro,
    navigateTab,
    setShowTestData,
  ]);

  const dadosTenantAtual = !!selecionado?.id && tenantCarregadoId === selecionado.id;
  // Segregação de dados de teste: contadores, listas, alertas e exportações
  // derivam das coleções visíveis; a alternância ligada volta tudo.
  const fornecedoresCarregados = useMemo(
    () => (dadosTenantAtual ? fornecedores : []),
    [dadosTenantAtual, fornecedores],
  );
  const idsFornecedoresTeste = useMemo(
    () => testSupplierIdSet(fornecedoresCarregados),
    [fornecedoresCarregados],
  );
  const particaoContratos = useMemo(
    () =>
      partitionTestData(dadosTenantAtual ? lista : [], (contrato) =>
        isTestContract(contrato, idsFornecedoresTeste),
      ),
    [dadosTenantAtual, lista, idsFornecedoresTeste],
  );
  const idsContratosTeste = useMemo(
    () => new Set(particaoContratos.testRecords.map((contrato) => contrato.id)),
    [particaoContratos],
  );
  const particaoAditivos = useMemo(
    () =>
      partitionTestData(
        dadosTenantAtual ? aditivos : [],
        (aditivo) =>
          idsContratosTeste.has(aditivo.contract_id) || hasExplicitTestMarker(aditivo.number),
      ),
    [dadosTenantAtual, aditivos, idsContratosTeste],
  );
  const registrosTesteOcultos = particaoContratos.hiddenCount + particaoAditivos.hiddenCount;
  const listaAtual = useMemo(
    () => (showTestData ? (dadosTenantAtual ? lista : []) : particaoContratos.visible),
    [showTestData, dadosTenantAtual, lista, particaoContratos],
  );
  const contratosFoco = useMemo(
    () => (contractFocusId ? listaAtual.filter((c) => c.id === contractFocusId) : listaAtual),
    [listaAtual, contractFocusId],
  );
  const fornecedoresAtuais = useMemo(
    () =>
      showTestData
        ? fornecedoresCarregados
        : fornecedoresCarregados.filter((item) => !isTestSupplier(item)),
    [showTestData, fornecedoresCarregados],
  );
  const processosAtuais = useMemo(
    () =>
      (dadosTenantAtual ? processos : []).filter((item) => showTestData || !isTestProcess(item)),
    [dadosTenantAtual, processos, showTestData],
  );
  const aditivosAtuais = useMemo(
    () => (showTestData ? (dadosTenantAtual ? aditivos : []) : particaoAditivos.visible),
    [showTestData, dadosTenantAtual, aditivos, particaoAditivos],
  );
  const fornecedorPorId = useMemo(
    () => new Map(fornecedoresAtuais.map((item) => [item.id, item])),
    [fornecedoresAtuais],
  );
  const processoPorId = useMemo(
    () => new Map(processosAtuais.map((item) => [item.id, item])),
    [processosAtuais],
  );
  const contratoPorId = useMemo(() => new Map(listaAtual.map((c) => [c.id, c])), [listaAtual]);
  const porContrato = useMemo(() => {
    const grupos = new Map<string, Aditivo[]>();
    for (const item of aditivosAtuais) {
      const grupo = grupos.get(item.contract_id);
      if (grupo) grupo.push(item);
      else grupos.set(item.contract_id, [item]);
    }
    return grupos;
  }, [aditivosAtuais]);
  const docsFornecedoresAtuais = useMemo(
    () =>
      (dadosTenantAtual ? docsFornecedores : []).filter(
        (doc) => showTestData || !isTestSupplierDocument(doc, idsFornecedoresTeste),
      ),
    [dadosTenantAtual, docsFornecedores, showTestData, idsFornecedoresTeste],
  );
  const fichaPorFornecedor = useMemo(() => {
    const map = new Map<string, FichaConformidadeFornecedor>();
    if (!fornecedoresAtuais.length) return map;
    const fichas = avaliarConformidadeHabilitacaoFornecedores({
      fornecedores: fornecedoresAtuais,
      documentosFornecedor: docsFornecedoresAtuais,
    });
    for (const f of fichas) {
      map.set(f.fornecedorId, f);
    }
    return map;
  }, [fornecedoresAtuais, docsFornecedoresAtuais]);
  // Fase 7: saldo, PNCP, limites e relatórios oficiais só veem formalizados;
  // Central/histórico mostram também em elaboração e cancelados.
  const aditivosFormalizadosAtuais = useMemo(
    () => formalizedAmendments(aditivosAtuais),
    [aditivosAtuais],
  );
  const porContratoFormalizados = useMemo(() => {
    const grupos = new Map<string, Aditivo[]>();
    for (const item of aditivosFormalizadosAtuais) {
      const grupo = grupos.get(item.contract_id);
      if (grupo) grupo.push(item);
      else grupos.set(item.contract_id, [item]);
    }
    return grupos;
  }, [aditivosFormalizadosAtuais]);
  const aditivosDoContrato = (porContrato.get(prorrogacaoDe?.id ?? "") ?? []).filter(
    (item) => !isCancelledAmendment(item),
  );
  const loadingAtual = loading || !dadosTenantAtual;
  const erroAtual = dadosTenantAtual ? erro : null;
  const pendenteAtual = dadosTenantAtual && pendente;

  // --- Qualidade de dados (Fase 5): cálculo sob demanda, sem tabela manual.
  // Itens/movimentações/providências só são buscados ao abrir a aba; fonte que
  // falha entra como null e o tipo correspondente não é avaliado (parcial).
  const carregarFontesQualidade = useCallback(async () => {
    const tenantId = selecionado?.id;
    if (!tenantId) return;
    const requisicao = ++qualidadeRequisicaoRef.current;
    setQualidadeCarregando(true);
    let fontes: DataQualityExtraSources;
    try {
      fontes = await loadDataQualityExtraSources(tenantId);
    } catch {
      // O carregador já converte falha de fonte em null; esta guarda evita
      // loading infinito se algo inesperado escapar dele.
      fontes = { itens: null, movimentacoes: null, providencias: null };
    }
    if (requisicao !== qualidadeRequisicaoRef.current) return;
    setQualidadeItens(fontes.itens);
    setQualidadeMovimentacoes(fontes.movimentacoes);
    setQualidadeProvidencias(fontes.providencias);
    setQualidadeTenantCarregado(tenantId);
    setQualidadeCarregando(false);
  }, [selecionado?.id]);

  useEffect(() => {
    if (
      aba === "qualidade" &&
      dadosTenantAtual &&
      !loadingAtual &&
      !qualidadeCarregando &&
      qualidadeTenantCarregado !== selecionado?.id
    ) {
      void carregarFontesQualidade();
    }
  }, [
    aba,
    dadosTenantAtual,
    loadingAtual,
    qualidadeCarregando,
    qualidadeTenantCarregado,
    selecionado?.id,
    carregarFontesQualidade,
  ]);

  const resultadoQualidade = useMemo(() => {
    if (!dadosTenantAtual || qualidadeTenantCarregado !== selecionado?.id) return null;
    const idsVisiveis = new Set(listaAtual.map((contrato) => contrato.id));
    const itensVisiveis =
      qualidadeItens === null
        ? null
        : qualidadeItens.filter(
            (item) =>
              idsVisiveis.has(item.contract_id) &&
              (showTestData || !hasTestMarkerPrefix(item.description)),
          );
    const idsItensVisiveis = new Set((itensVisiveis ?? []).map((item) => item.id));
    return calcularQualidadeDados({
      contratos: listaAtual,
      fornecedores: fornecedoresAtuais,
      aditivos: aditivosAtuais,
      minutasAditivos: erroMinutas || minutasIndisponiveis ? null : minutasAditivos,
      empenhos: erroEmpenhos || empenhosIndisponiveis ? null : empenhos,
      documentosFornecedor: erroDocsFornecedores ? null : docsFornecedoresAtuais,
      itensContrato: itensVisiveis,
      movimentacoesItens:
        qualidadeMovimentacoes === null
          ? null
          : qualidadeMovimentacoes.filter((movimentacao) =>
              idsItensVisiveis.has(movimentacao.contract_item_id),
            ),
      providenciasRenovacao: qualidadeProvidencias,
    });
  }, [
    dadosTenantAtual,
    qualidadeTenantCarregado,
    selecionado?.id,
    listaAtual,
    fornecedoresAtuais,
    aditivosAtuais,
    erroMinutas,
    minutasIndisponiveis,
    minutasAditivos,
    erroEmpenhos,
    empenhosIndisponiveis,
    empenhos,
    erroDocsFornecedores,
    docsFornecedoresAtuais,
    qualidadeItens,
    qualidadeMovimentacoes,
    qualidadeProvidencias,
    showTestData,
  ]);

  const recalcularQualidade = useCallback(() => {
    // Recarrega os dados principais; o efeito da aba busca as fontes extras e
    // a fila é recalculada — item corrigido sai da fila.
    setQualidadeTenantCarregado(null);
    void carregar();
  }, [carregar]);

  const focarContratoQualidade = (contratoId: string, destino: ContractTab) => {
    setContractFocusId(contratoId);
    setSupplierFilter("");
    setBusca("");
    setFiltro("todos");
    setSomenteMeus(false);
    setSemResponsavel(false);
    setAba(destino);
    void navigateTab({ search: { aba: destino }, replace: true });
  };

  const acaoQualidade = async (item: ItemQualidadeDados) => {
    const contrato = item.contratoId ? contratoPorId.get(item.contratoId) : undefined;
    if (!contrato || !selecionado?.id) {
      toast.error("O contrato desta pendência não está disponível nesta Secretaria.");
      return;
    }
    if (item.acao.kind === "editar_contrato" || item.acao.kind === "espelho_pncp") {
      // Busca o detalhe antes de abrir: editar a partir do resumo apagaria
      // observações e dados do PNCP que a lista não carrega.
      const { data: detalhe, error: erroDetalhe } = await db
        .from("contracts")
        .select("id,notes,pncp_url,pncp_environment,updated_at")
        .eq("tenant_id", selecionado.id)
        .eq("id", contrato.id)
        .maybeSingle();
      if (erroDetalhe || !detalhe) {
        toast.error("Não foi possível abrir o contrato agora. Tente novamente.");
        return;
      }
      const completo: Contrato = {
        ...contrato,
        notes: detalhe.notes,
        pncp_url: detalhe.pncp_url,
        pncp_environment: detalhe.pncp_environment,
        updated_at: detalhe.updated_at,
      };
      if (item.acao.kind === "editar_contrato") {
        setContratoEditando(completo);
        setNovoAberto(true);
      } else {
        setEspelhoPncpContrato(completo);
      }
      return;
    }
    if (item.acao.kind === "registrar_empenho") {
      setEmpenhosAbertos((atual) => ({ ...atual, [contrato.id]: true }));
      focarContratoQualidade(contrato.id, "contratos");
      return;
    }
    if (item.acao.kind === "conferir_saldo") {
      setEmpenhosAbertos((atual) => ({ ...atual, [contrato.id]: true }));
      setSaldoContratoId(contrato.id);
      focarContratoQualidade(contrato.id, "contratos");
      return;
    }
    if (item.acao.kind === "renovacao") {
      focarContratoQualidade(contrato.id, "renovacoes");
      return;
    }
    focarContratoQualidade(contrato.id, "contratos");
  };

  const acaoQualidadeDesabilitada = (item: ItemQualidadeDados): string | null => {
    switch (item.acao.kind) {
      case "editar_contrato":
        return pode("contractsUpdate")
          ? null
          : "Sem permissão para editar contratos (contracts:update).";
      case "espelho_pncp":
        return pode("contractsUpdate")
          ? null
          : "Sem permissão para atualizar o contrato (contracts:update).";
      case "registrar_empenho":
        return pode("commitmentsCreate")
          ? null
          : "Sem permissão para registrar empenhos (commitments:create).";
      case "gerar_minuta":
        if (minutasIndisponiveis)
          return "Vínculo aditivo↔minuta indisponível aguardando migration.";
        if (erroMinutas) return "Minutas indisponíveis no momento.";
        return pode("documentsGenerate")
          ? null
          : "Sem permissão para gerar documentos (documents:generate).";
      default:
        return null;
    }
  };

  const comNivel = useMemo(
    () =>
      listaAtual.map((c) => {
        const dias = diasAte(c.end_date);
        return {
          ...c,
          dias,
          nivel: c.status === "vigente" ? nivelAlerta(dias) : ("ok" as const),
        };
      }),
    [listaAtual],
  );
  const contratosAVencer90Dias = useMemo(
    () => selecionarContratosAVencerEm90Dias(listaAtual),
    [listaAtual],
  );
  const niveis = useMemo(() => {
    const total = new Map<NivelAlerta, number>();
    for (const c of comNivel) total.set(c.nivel, (total.get(c.nivel) ?? 0) + 1);
    return total;
  }, [comNivel]);
  const nomeFornecedor = (id: string | null) => fornecedorPorId.get(id ?? "")?.legal_name ?? "—";
  const normalizar = (texto: string) =>
    texto
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLocaleLowerCase("pt-BR");
  const termosBusca = (texto: string, consulta: string) => {
    if (!consulta.trim()) return true;
    const alvo = normalizar(texto);
    return normalizar(consulta)
      .trim()
      .split(/\s+/)
      .every((termo) => alvo.includes(termo));
  };
  const textoContrato = (contrato: ResumoContrato) =>
    [
      contrato.number,
      contrato.object,
      nomeFornecedor(contrato.supplier_id),
      contrato.manager_name,
      contrato.inspector_name,
      processoPorId.get(contrato.process_id ?? "")?.number,
    ]
      .filter(Boolean)
      .join(" ");
  const paginaContratos = useServerPage(
    comNivel,
    dadosTenantAtual ? selecionado?.id : undefined,
    session?.user.id,
    busca,
    {
      table: "contracts",
      level: filtro,
      mine: somenteMeus,
      semResponsavel,
      supplier: supplierFilter,
      contract: contractFocusId,
      excludeIds: showTestData ? [] : particaoContratos.testRecords.map((item) => item.id),
    },
  );
  const exibidos = paginaContratos.rows;
  const totalSemResponsavel = comNivel.filter(
    (c) => c.status === "vigente" && pendenciaResponsavel(c).semResponsavel,
  ).length;
  const totalIrregularesArt68 = comNivel.filter((c) => {
    const ficha = c.supplier_id ? fichaPorFornecedor.get(c.supplier_id) : undefined;
    return c.status === "vigente" && Boolean(ficha && !ficha.aptoParaEmpenhoPagamento);
  }).length;
  const colunasRelatorio: CsvColumn<(typeof exibidos)[number]>[] = [
    { header: "Número", value: (contrato) => contrato.number },
    {
      header: "Instrumento",
      value: (contrato) =>
        contrato.instrument_type === "ata_registro_precos"
          ? "Ata de Registro de Preços"
          : "Contrato",
    },
    { header: "Objeto", value: (contrato) => contrato.object },
    { header: "Fornecedor", value: (contrato) => nomeFornecedor(contrato.supplier_id) },
    {
      header: "Modalidade",
      value: (contrato) => MODALIDADES[contrato.modality] ?? contrato.modality,
    },
    { header: "Valor total", value: (contrato) => Number(contrato.total_value) },
    { header: "Início", value: (contrato) => contrato.start_date },
    { header: "Fim", value: (contrato) => contrato.end_date },
    { header: "Dias restantes", value: (contrato) => contrato.dias },
    { header: "Status", value: (contrato) => contrato.status },
  ];
  const nomeProcesso = (id: string | null) => {
    const processo = processoPorId.get(id ?? "");
    return processo ? `${processo.number} — ${processo.title}` : null;
  };
  const colunasRelatorio90Dias: CsvColumn<(typeof contratosAVencer90Dias)[number]>[] = [
    { header: "Contrato", value: (contrato) => contrato.number },
    {
      header: "Instrumento",
      value: (contrato) =>
        contrato.instrument_type === "ata_registro_precos"
          ? "Ata de Registro de Preços"
          : "Contrato",
    },
    { header: "Objeto", value: (contrato) => contrato.object },
    { header: "Fornecedor", value: (contrato) => nomeFornecedor(contrato.supplier_id) },
    { header: "Processo", value: (contrato) => nomeProcesso(contrato.process_id) ?? "—" },
    {
      header: "Modalidade",
      value: (contrato) => MODALIDADES[contrato.modality] ?? contrato.modality,
    },
    { header: "Valor total", value: (contrato) => Number(contrato.total_value) },
    { header: "Início da vigência", value: (contrato) => formatarData(contrato.start_date) },
    { header: "Fim da vigência", value: (contrato) => formatarData(contrato.end_date) },
    { header: "Dias restantes", value: (contrato) => diasAte(contrato.end_date) },
    { header: "Gestor", value: (contrato) => contrato.manager_name ?? "—" },
    { header: "Fiscal", value: (contrato) => contrato.inspector_name ?? "—" },
    { header: "Portaria", value: (contrato) => contrato.ordinance ?? "—" },
  ];
  const rotuloTipoAditivo = ROTULOS_TIPO_ADITIVO;
  const vinculados = useMemo(
    () =>
      aditivosAtuais.flatMap((item) => {
        const contrato = contratoPorId.get(item.contract_id);
        return contrato ? [{ id: item.id, item, contrato }] : [];
      }),
    [aditivosAtuais, contratoPorId],
  );
  const paginaAditivos = useServerPage(
    vinculados,
    dadosTenantAtual ? selecionado?.id : undefined,
    session?.user.id,
    busca,
    {
      table: "contract_amendments",
      kind: tipoAditivo,
      contract: contractFocusId,
      ...(aditivosSuportaRascunho ? { status: statusAditivo } : {}),
      excludeIds: showTestData ? [] : particaoAditivos.testRecords.map((item) => item.id),
    },
  );
  // Relatório oficial de aditivos: só formalizados, mesmo com a Central
  // mostrando em elaboração/cancelados.
  const vinculadosFormalizados = useMemo(
    () => vinculados.filter(({ item }) => normalizeAmendmentStatus(item.status) === "formalizado"),
    [vinculados],
  );
  const paginaAditivosExportacao = useServerPage(
    vinculadosFormalizados,
    dadosTenantAtual ? selecionado?.id : undefined,
    session?.user.id,
    busca,
    {
      table: "contract_amendments",
      kind: tipoAditivo,
      contract: contractFocusId,
      ...(aditivosSuportaRascunho ? { status: "formalizado" } : {}),
      excludeIds: showTestData ? [] : particaoAditivos.testRecords.map((item) => item.id),
    },
  );
  const aditivosFiltrados = paginaAditivos.rows;
  const detalhes = usePageDetails<DetalheContrato>({
    resource: "contracts",
    tenantId: dadosTenantAtual ? selecionado?.id : undefined,
    userId: session?.user.id,
    rows: aba === "contratos" ? paginaContratos.rows : [],
    selected: undefined,
    read: (tenant, ids, signal) =>
      db
        .from("contracts")
        .select("id,updated_at,notes,pncp_url,pncp_environment")
        .eq("tenant_id", tenant)
        .in("id", ids)
        .abortSignal(signal),
  });
  const contratosVisiveis = paginaContratos.rows.flatMap((row) => {
    const detalhe = detalhes.data?.get(row.id);
    return detalhe ? [{ ...row, ...detalhe }] : [];
  });
  const colunasAditivos: CsvColumn<(typeof aditivosFiltrados)[number]>[] = [
    { header: "Aditivo", value: ({ item }) => item.number },
    { header: "Contrato", value: ({ contrato }) => contrato.number },
    { header: "Fornecedor", value: ({ contrato }) => nomeFornecedor(contrato.supplier_id) },
    { header: "Tipo", value: ({ item }) => rotuloTipoAditivo[item.kind] ?? item.kind },
    { header: "Assinatura", value: ({ item }) => item.signed_at ?? "" },
    { header: "Nova vigência", value: ({ item }) => item.new_end_date ?? "" },
    { header: "Alteração de valor", value: ({ item }) => Number(item.value_change) },
    { header: "Justificativa", value: ({ item }) => item.notes ?? "" },
  ];

  // Fase 7: formalizar/cancelar exigem amendments:update (backend repete a
  // exigência na RPC); editar rascunho também. Criar rascunho é
  // amendments:create, no diálogo do aditivo.
  async function confirmarFormalizacaoAditivo() {
    if (!formalizandoAditivo || !selecionado || acaoAditivoEmCurso) return;
    const contrato = contratoPorId.get(formalizandoAditivo.contract_id);
    if (!contrato) {
      toast.error("O contrato do aditivo não está disponível nesta Secretaria.");
      return;
    }
    const resumo = amendmentSummary(formalizandoAditivo);
    if (resumo.effects.length > 0) {
      const validacao = validateCompositeAmendment({
        contrato: {
          status: contrato.status,
          instrument_type: contrato.instrument_type,
          start_date: contrato.start_date,
          end_date: contrato.end_date,
          total_value: Number(contrato.total_value),
        },
        aditivosExistentes: (porContrato.get(contrato.id) ?? []).filter(
          (item) => item.id !== formalizandoAditivo.id,
        ),
        numero: formalizandoAditivo.number,
        effects: resumo.effects,
        dataAssinatura: dataFormalizacao,
        observacoes: formalizandoAditivo.notes ?? "",
        isReformaEdificioOuEquipamento: reformaFormalizacao,
        supressaoConsensualConfirmada: consensualFormalizacao,
      });
      if (!validacao.valido) {
        toast.error(validacao.erro ?? "Revise os efeitos antes de formalizar.");
        return;
      }
    }
    setAcaoAditivoEmCurso(true);
    try {
      const { error } = await formalizeContractAmendment({
        p_tenant_id: selecionado.id,
        p_amendment_id: formalizandoAditivo.id,
        p_signed_at: dataFormalizacao,
        p_is_reforma: reformaFormalizacao,
        p_supressao_consensual: consensualFormalizacao,
      });
      if (error) {
        toast.error(
          isMissingSchemaError(error, ["formalize_contract_amendment"])
            ? AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE
            : error.message,
        );
        return;
      }
      toast.success("Aditivo formalizado e efeitos aplicados ao contrato.");
      setFormalizandoAditivo(null);
      await carregar();
    } finally {
      setAcaoAditivoEmCurso(false);
    }
  }

  async function confirmarCancelamentoAditivo() {
    if (!cancelandoAditivo || !selecionado || acaoAditivoEmCurso) return;
    if (motivoCancelamentoAditivo.trim().length < 3) {
      toast.error("Informe o motivo do descarte (mínimo 3 caracteres).");
      return;
    }
    setAcaoAditivoEmCurso(true);
    try {
      const { error } = await cancelContractAmendmentDraft({
        p_tenant_id: selecionado.id,
        p_amendment_id: cancelandoAditivo.id,
        p_reason: motivoCancelamentoAditivo.trim(),
      });
      if (error) {
        toast.error(
          isMissingSchemaError(error, ["cancel_contract_amendment_draft"])
            ? AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE
            : error.message,
        );
        return;
      }
      toast.success("Aditivo em elaboração descartado, com registro do cancelamento.");
      setCancelandoAditivo(null);
      setMotivoCancelamentoAditivo("");
      await carregar();
    } finally {
      setAcaoAditivoEmCurso(false);
    }
  }

  function seloStatusAditivo(item: Aditivo) {
    const status = normalizeAmendmentStatus(item.status);
    return (
      <Badge
        variant={
          status === "rascunho" ? "default" : status === "cancelado" ? "destructive" : "secondary"
        }
      >
        {ROTULOS_STATUS_ADITIVO[status]}
      </Badge>
    );
  }

  function acoesRascunhoAditivo(item: Aditivo, contrato: ResumoContrato) {
    if (!isDraftAmendment(item) || !pode("amendmentsUpdate")) return null;
    return (
      <>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setAditivoEditando(item);
            setAditivoDe(contrato);
          }}
        >
          Editar em elaboração
        </Button>
        <Button
          size="sm"
          onClick={() => {
            setFormalizandoAditivo(item);
            setDataFormalizacao(item.signed_at ?? dataHojeLocalISO());
            setReformaFormalizacao(false);
            setConsensualFormalizacao(false);
          }}
        >
          Formalizar
        </Button>
        <Button
          size="sm"
          variant="ghost"
          onClick={() => {
            setCancelandoAditivo(item);
            setMotivoCancelamentoAditivo("");
          }}
        >
          Descartar
        </Button>
      </>
    );
  }

  if (!selecionado) {
    return <p className="text-muted-foreground">Selecione uma organização no topo da tela.</p>;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="primus-module-title">Contratos e Atas</h1>
          <p className="text-sm text-muted-foreground">
            Régua de alertas: 120, 90, 60 e 30 dias antes do fim da vigência.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {pode("amendmentsCreate") && (
            <Button
              variant="outline"
              onClick={() => {
                setBuscaContrato("");
                setSeletorAberto(true);
              }}
              disabled={pendenteAtual || loadingAtual || !!erroAtual || listaAtual.length === 0}
            >
              <FilePlus2 className="h-4 w-4" /> Novo aditivo
            </Button>
          )}
          {pode("reportsExport") && (
            <ReportExportActions
              label="Contratos e atas"
              title="Contratos e Atas de Registro de Preços"
              filename={`contratos-${new Date().toISOString().slice(0, 10)}`}
              columns={colunasRelatorio}
              rows={exibidos}
              loadRows={paginaContratos.exportRows}
              disabled={loadingAtual || pendenteAtual || !!erroAtual}
              groups={[
                {
                  label: "A vencer em 90 dias",
                  title: "Contratos vigentes a vencer nos próximos 90 dias",
                  filename: `contratos-a-vencer-90-dias-${new Date().toLocaleDateString("sv-SE")}`,
                  columns: colunasRelatorio90Dias,
                  rows: contratosAVencer90Dias,
                  disabled: loadingAtual || pendenteAtual || !!erroAtual,
                } as never,
                {
                  label: "Aditivos / histórico",
                  title: "Relatório de aditivos contratuais",
                  filename: `aditivos-${new Date().toISOString().slice(0, 10)}`,
                  columns: colunasAditivos,
                  rows: vinculadosFormalizados,
                  loadRows: paginaAditivosExportacao.exportRows,
                  disabled: loadingAtual || pendenteAtual || !!erroAtual,
                } as never,
              ]}
            />
          )}
          {(pode("contractsCreate") || pode("commitmentsCreate")) && (
            <Button
              variant="outline"
              onClick={() => setImportacaoAberta(true)}
              disabled={pendenteAtual || loadingAtual || !!erroAtual}
            >
              <Upload className="h-4 w-4" /> Importar planilha
            </Button>
          )}
          {pode("contractsCreate") && (
            <Button
              onClick={() => {
                setContractFocusId("");
                setContratoEditando(null);
                setNovoAberto(true);
              }}
              disabled={pendenteAtual || loadingAtual || !!erroAtual}
            >
              <Plus className="h-4 w-4" /> Novo contrato
            </Button>
          )}
        </div>
      </div>

      {capacidadesContratos !== null && !capacidadesContratos.contractsView && (
        <p className="rounded-md border bg-muted/20 p-3 text-sm text-muted-foreground">
          Seu perfil não tem a permissão de visualizar contratos (contracts:view) nesta Secretaria.
          Peça ao administrador para revisar seu perfil de acesso.
        </p>
      )}

      <TestDataVisibilityToggle
        showTestData={showTestData}
        onShowTestDataChange={setShowTestData}
        hiddenCount={registrosTesteOcultos}
      />
      {contractFocusId && contratoPorId.has(contractFocusId) && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/20 p-3">
          <span className="text-sm font-medium">
            Gestão do instrumento {contratoPorId.get(contractFocusId)?.number}
          </span>
          <Button size="sm" variant="ghost" onClick={() => setContractFocusId("")}>
            Ver todos os instrumentos
          </Button>
          {contratoPorId.get(contractFocusId)?.supplier_id &&
            selecionado.enabled_modules?.["fornecedores"] === true && (
              <Button size="sm" variant="outline" asChild>
                <Link
                  to="/fornecedores"
                  search={{
                    fornecedor: contratoPorId.get(contractFocusId)?.supplier_id ?? "",
                    ficha: 1,
                  }}
                >
                  Voltar à ficha do fornecedor
                </Link>
              </Button>
            )}
        </div>
      )}
      {aba === "contratos" && supplierFilter && fornecedorPorId.has(supplierFilter) && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border p-3">
          <span className="text-sm font-medium">Contratos de {nomeFornecedor(supplierFilter)}</span>
          <Button size="sm" variant="outline" asChild>
            <Link to="/fornecedores" search={{ fornecedor: supplierFilter, ficha: 1 }}>
              Voltar à ficha do fornecedor
            </Link>
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setSupplierFilter("")}>
            Ver todos
          </Button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2 border-b pb-3">
        <Button
          variant={aba === "contratos" ? "default" : "ghost"}
          onClick={() => {
            setAba("contratos");
            setBusca("");
            void navigateTab({
              search: (previous) => ({ ...previous, aba: "contratos" }),
              replace: true,
            });
          }}
        >
          Contratos e atas (
          <CounterValue value={listaAtual.length} loading={loadingAtual} error={!!erroAtual} />)
        </Button>
        <Button
          variant={aba === "aditivos" ? "default" : "ghost"}
          onClick={() => {
            setAba("aditivos");
            setBusca("");
            void navigateTab({
              search: (previous) => ({ ...previous, aba: "aditivos" }),
              replace: true,
            });
          }}
        >
          <History className="h-4 w-4" /> Central de aditivos (
          <CounterValue value={aditivosAtuais.length} loading={loadingAtual} error={!!erroAtual} />)
        </Button>
        <Button
          variant={aba === "renovacoes" ? "default" : "ghost"}
          onClick={() => {
            setAba("renovacoes");
            setBusca("");
            void navigateTab({
              search: (previous) => ({ ...previous, aba: "renovacoes" }),
              replace: true,
            });
          }}
        >
          Central de renovações
        </Button>
        <Button
          variant={aba === "fiscalizacao" ? "default" : "ghost"}
          onClick={() => {
            setAba("fiscalizacao");
            setBusca("");
            void navigateTab({
              search: (previous) => ({ ...previous, aba: "fiscalizacao" }),
              replace: true,
            });
          }}
        >
          <ClipboardCheck className="h-4 w-4" /> Livro de Fiscalização (Art. 117)
        </Button>
        <Button
          variant={aba === "qualidade" ? "default" : "ghost"}
          onClick={() => {
            setAba("qualidade");
            setBusca("");
            void navigateTab({
              search: (previous) => ({ ...previous, aba: "qualidade" }),
              replace: true,
            });
          }}
        >
          <ListChecks className="h-4 w-4" /> Qualidade de dados
          {resultadoQualidade ? ` (${resultadoQualidade.total})` : ""}
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 w-full max-w-lg">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            data-page-search=""
            aria-keyshortcuts="Control+/ Meta+/"
            aria-label={
              aba === "aditivos"
                ? "Pesquisar aditivos"
                : aba === "qualidade"
                  ? "Pesquisar pendências de qualidade de dados"
                  : "Pesquisar contratos"
            }
            placeholder={
              aba === "aditivos"
                ? "Número do aditivo, contrato, fornecedor ou justificativa"
                : aba === "qualidade"
                  ? "Contrato, fornecedor, pendência ou responsável"
                  : "Número, fornecedor, objeto, processo ou responsável"
            }
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        {((aba === "contratos" && temFiltroAtivoContratos) ||
          (aba === "aditivos" && temFiltroAtivoAditivos) ||
          (aba === "qualidade" && busca.trim() !== "")) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={
              aba === "contratos"
                ? limparFiltrosContratos
                : aba === "qualidade"
                  ? () => setBusca("")
                  : limparFiltrosAditivos
            }
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            Limpar filtros
          </Button>
        )}
      </div>

      {pendenteAtual && (
        <Alert>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Dados de contratos indisponíveis</AlertTitle>
          <AlertDescription>
            Não foi possível acessar os dados de contratos no momento. A estrutura do módulo já está
            preparada; verifique a conexão e as permissões de acesso ao banco antes de tentar
            novamente.
          </AlertDescription>
        </Alert>
      )}
      {erroAtual && (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar</AlertTitle>
          <AlertDescription>{erroAtual}</AlertDescription>
        </Alert>
      )}

      {aba === "qualidade" ? (
        capacidadesContratos !== null && !capacidadesContratos.contractsView ? (
          <p className="rounded-md border bg-muted/20 p-3 text-sm text-muted-foreground">
            A fila de qualidade de dados exige a permissão de visualizar contratos (contracts:view)
            nesta Secretaria.
          </p>
        ) : (
          <DataQualityPanel
            resultado={resultadoQualidade}
            loading={
              loadingAtual ||
              qualidadeCarregando ||
              (!resultadoQualidade && !erroAtual && !pendenteAtual)
            }
            erro={
              erroAtual ?? (pendenteAtual ? "Dados de contratos indisponíveis no momento." : null)
            }
            busca={busca}
            userId={session?.user.id}
            ehAdmin={capacidadesContratos?.contractsDelete === true}
            onRecalcular={recalcularQualidade}
            onAcao={(item) => void acaoQualidade(item)}
            acaoDesabilitada={acaoQualidadeDesabilitada}
          />
        )
      ) : aba === "fiscalizacao" ? (
        loadingAtual ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <Suspense fallback={<Loader2 className="h-5 w-5 animate-spin" />}>
            <ContractInspectionsPanel
              key={`${selecionado.id}:${contractFocusId}`}
              tenantId={selecionado.id}
              contractScopeId={contractFocusId}
              userId={session?.user.id}
              userName={
                typeof session?.user.user_metadata?.["full_name"] === "string"
                  ? session.user.user_metadata["full_name"]
                  : session?.user.email
              }
              orgaoNome={selecionado.nome}
              contratos={contratosFoco.map((c) => ({
                id: c.id,
                number: c.number,
                object_description: c.object,
                supplier_name: nomeFornecedor(c.supplier_id),
                supplier_cnpj: fornecedorPorId.get(c.supplier_id ?? "")?.cnpj ?? null,
                responsible_name: c.inspector_name || c.manager_name || null,
                status: c.status,
              }))}
              busca={busca}
            />
          </Suspense>
        )
      ) : aba === "renovacoes" ? (
        loadingAtual ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <Suspense fallback={<Loader2 className="h-5 w-5 animate-spin" />}>
            <RenewalWorkspace
              key={`${selecionado.id}:${contractFocusId}`}
              tenantId={selecionado.id}
              userId={session?.user.id ?? ""}
              contracts={contratosFoco.filter((c) => termosBusca(textoContrato(c), busca))}
              supplierName={nomeFornecedor}
              supplierCnpj={(id) => fornecedorPorId.get(id ?? "")?.cnpj ?? undefined}
              onAmendment={(id) => setAditivoDe(contratoPorId.get(id) ?? null)}
            />
          </Suspense>
        )
      ) : aba === "contratos" ? (
        <>
          {!loadingAtual && (
            <PncpPortfolioComplianceBanner
              contratos={listaAtual.map((c) => ({
                id: c.id,
                numero: c.number,
                modalidade: MODALIDADES[c.modality] ?? c.modality,
                instrumentoTipo: c.instrument_type,
                dataAssinatura: c.start_date,
                numeroControlePncp: c.pncp_control_number,
                dataPublicacaoPncp: c.pncp_published_at,
              }))}
            />
          )}
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {loadingAtual
              ? [1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)
              : (["vencido", "30", "60", "90", "120", "180"] as NivelAlerta[]).map((n) => {
                  const Icone = n === "vencido" ? AlertOctagon : n === "30" ? Clock : CalendarClock;
                  const tomIcone =
                    n === "vencido"
                      ? "border-destructive/20 bg-destructive/10 text-destructive"
                      : n === "30"
                        ? "border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400"
                        : n === "60"
                          ? "border-warning/20 bg-warning/10 text-warning"
                          : n === "90"
                            ? "border-primary/15 bg-primary/10 text-primary"
                            : "border-border bg-muted text-muted-foreground";
                  const tomNumero =
                    n === "vencido"
                      ? "text-destructive"
                      : n === "30"
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-foreground";
                  const bordaHover =
                    n === "vencido"
                      ? "hover:border-destructive/40"
                      : n === "30"
                        ? "hover:border-amber-500/40"
                        : n === "60"
                          ? "hover:border-warning/40"
                          : n === "90"
                            ? "hover:border-primary/40"
                            : "hover:border-border/60";

                  return (
                    <Card
                      key={n}
                      className={`rounded-2xl border-border/70 bg-card/90 shadow-2xs transition-all duration-200 hover:shadow-xs ${bordaHover} ${filtro === n ? "ring-2 ring-primary" : ""}`}
                    >
                      <button
                        type="button"
                        className="w-full text-left rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        aria-pressed={filtro === n}
                        onClick={() => setFiltro(filtro === n ? "todos" : n)}
                      >
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-xs text-muted-foreground">{ROTULO_ALERTA[n]}</p>
                              <p className={`mt-1 text-2xl font-bold tracking-tight ${tomNumero}`}>
                                {niveis.get(n) ?? 0}
                              </p>
                            </div>
                            <div
                              className={`flex size-8 shrink-0 items-center justify-center rounded-lg border ${tomIcone}`}
                            >
                              <Icone className="size-4" aria-hidden="true" />
                            </div>
                          </div>
                        </CardContent>
                      </button>
                    </Card>
                  );
                })}
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={filtro === "todos" ? "default" : "outline"}
              aria-pressed={filtro === "todos"}
              onClick={() => setFiltro("todos")}
            >
              Todos
            </Button>
            <Button
              size="sm"
              variant={filtro === "alerta" ? "default" : "outline"}
              aria-pressed={filtro === "alerta"}
              onClick={() => setFiltro("alerta")}
            >
              Somente com alerta
            </Button>
            {totalIrregularesArt68 > 0 && (
              <Button
                size="sm"
                variant={filtro === "irregular" ? "default" : "outline"}
                aria-pressed={filtro === "irregular"}
                onClick={() => setFiltro(filtro === "irregular" ? "todos" : "irregular")}
              >
                <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
                Certidão irregular ({totalIrregularesArt68})
              </Button>
            )}
            {session?.user.id && (
              <Button
                size="sm"
                variant={somenteMeus ? "secondary" : "outline"}
                aria-pressed={somenteMeus}
                onClick={() => setSomenteMeus((v) => !v)}
              >
                <UserCheck className="mr-1.5 h-3.5 w-3.5" />
                Sob minha gestão/fiscalização
              </Button>
            )}
            <Button
              size="sm"
              variant={semResponsavel ? "secondary" : "outline"}
              aria-pressed={semResponsavel}
              onClick={() => setSemResponsavel((v) => !v)}
            >
              <ShieldAlert className="mr-1.5 h-3.5 w-3.5" />
              Sem responsável ({totalSemResponsavel})
            </Button>
          </div>

          {!loadingAtual && !pendenteAtual && !erroAtual && (
            <p className="text-xs text-muted-foreground" aria-live="polite">
              Exibindo {paginaContratos.total} de {listaAtual.length} contrato(s).
            </p>
          )}

          {paginaContratos.isError || detalhes.isError ? (
            <div role="alert" className="space-y-2">
              <p>Não foi possível carregar os contratos desta página.</p>
              <Button variant="outline" onClick={() => void carregar()}>
                Atualizar lista
              </Button>
            </div>
          ) : loadingAtual || paginaContratos.isLoading || detalhes.isLoading ? (
            <div
              className="space-y-4"
              aria-busy="true"
              aria-label="Carregando contratos da Secretaria"
            >
              <Skeleton className="h-10 w-full max-w-lg rounded-xl" />
              <Skeleton className="h-64 w-full rounded-2xl" />
            </div>
          ) : paginaContratos.total === 0 ? (
            <EmptyState
              icon={ScrollText}
              title={
                listaAtual.length === 0
                  ? "Nenhum contrato cadastrado"
                  : "Nenhum contrato encontrado"
              }
              description={
                listaAtual.length === 0
                  ? "Cadastre o primeiro contrato ou ata para acompanhar vencimentos, aditivos e fiscalização."
                  : "Nenhum contrato corresponde aos filtros. Limpe a pesquisa ou selecione Todos."
              }
              {...(listaAtual.length > 0
                ? {
                    action: {
                      label: "Limpar filtros",
                      icon: RefreshCw,
                      onClick: limparFiltrosContratos,
                    },
                  }
                : !pendenteAtual && !erroAtual && pode("contractsCreate")
                  ? {
                      action: {
                        label: "Novo contrato",
                        icon: Plus,
                        onClick: () => {
                          setContratoEditando(null);
                          setNovoAberto(true);
                        },
                      },
                    }
                  : {})}
            />
          ) : (
            <div className="grid gap-3">
              {contratosVisiveis.map((c) => (
                <Card key={c.id} id={`contrato-${c.id}`}>
                  <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2 pb-2">
                    <div>
                      <CardTitle className="text-base">
                        {c.instrument_type === "ata_registro_precos" ? "Ata" : "Contrato"} nº{" "}
                        {c.number}
                      </CardTitle>
                      <p className="text-sm text-muted-foreground">{c.object}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(() => {
                        const ficha = c.supplier_id
                          ? fichaPorFornecedor.get(c.supplier_id)
                          : undefined;
                        if (!ficha) return null;
                        return ficha.aptoParaEmpenhoPagamento ? (
                          <Badge
                            variant="outline"
                            className="border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                          >
                            <ShieldCheck className="mr-1 h-3 w-3" />
                            Regular (Art. 68)
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            title={ficha.resumoPendencias.join(" · ")}
                            className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                          >
                            <ShieldAlert className="mr-1 h-3 w-3" />
                            Art. 68: {ficha.totalRegulares}/{ficha.totalEssenciais}
                          </Badge>
                        );
                      })()}
                      {c.status === "vigente" &&
                        pendenciaResponsavel(c).rotulos.map((rotulo) => (
                          <Badge
                            key={rotulo}
                            variant="outline"
                            className="border-destructive/30 text-destructive"
                          >
                            {rotulo}
                          </Badge>
                        ))}
                      <Badge variant="outline" className={corAlerta[c.nivel]}>
                        {c.status !== "vigente"
                          ? c.status
                          : c.dias < 0
                            ? `Vencido há ${-c.dias} dia(s)`
                            : `${c.dias} dia(s) restantes`}
                      </Badge>
                      {(() => {
                        const diagPncp = diagnosticarConformidadeContratoPncp({
                          contratoId: c.id,
                          contratoNumero: c.number,
                          modalidade: MODALIDADES[c.modality] ?? c.modality,
                          instrumentoTipo: c.instrument_type,
                          dataAssinatura: c.start_date,
                          numeroControlePncp: c.pncp_control_number,
                          dataPublicacaoPncp: c.pncp_published_at,
                        });
                        const labelPncp =
                          diagPncp.status === "publicado"
                            ? "PNCP: Publicado"
                            : diagPncp.status === "em_prazo"
                              ? "PNCP: No prazo"
                              : diagPncp.status === "atencao_prazo"
                                ? "PNCP: Atenção"
                                : diagPncp.status === "atrasado_critico"
                                  ? "PNCP: Atraso (Art. 94)"
                                  : "PNCP: Pendente";
                        return (
                          <Badge variant={diagPncp.badgeVariant} title={diagPncp.mensagem}>
                            {labelPncp}
                          </Badge>
                        );
                      })()}
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3 text-sm">
                    <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
                      <span>
                        Fornecedor:{" "}
                        {c.supplier_id && selecionado.enabled_modules?.["fornecedores"] === true ? (
                          <Link
                            className="text-primary underline underline-offset-4"
                            to="/fornecedores"
                            search={{ fornecedor: c.supplier_id, ficha: 1 }}
                          >
                            {nomeFornecedor(c.supplier_id)}
                          </Link>
                        ) : (
                          nomeFornecedor(c.supplier_id)
                        )}
                      </span>
                      <span>Modalidade: {MODALIDADES[c.modality] ?? c.modality}</span>
                      <span>
                        Instrumento:{" "}
                        {c.instrument_type === "ata_registro_precos"
                          ? "Ata de Registro de Preços"
                          : "Contrato"}
                      </span>
                      {c.process_id && (
                        <span className="sm:col-span-2">
                          Processo vinculado: {nomeProcesso(c.process_id) ?? "Processo associado"}
                        </span>
                      )}
                      <span>Valor: {formatarMoeda(Number(c.total_value))}</span>
                      <span>
                        Vigência: {formatarData(c.start_date)} a {formatarData(c.end_date)}
                      </span>
                      <span className="sm:col-span-2">
                        {rotuloResponsaveis(c)}
                        {c.ordinance ? ` (Portaria ${c.ordinance})` : ""}
                      </span>
                    </div>
                    {c.nivel !== "ok" && (
                      <p className="rounded-md bg-muted px-3 py-2 text-foreground">
                        {ORIENTACAO_ALERTA[c.nivel]}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
                      {pode("contractsUpdate") && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={c.status === "arquivado"}
                          onClick={() => {
                            setContratoEditando(c);
                            setNovoAberto(true);
                          }}
                        >
                          <Pencil className="h-4 w-4" /> Editar contrato
                        </Button>
                      )}
                      {pode("amendmentsCreate") && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={c.status === "arquivado" || c.status === "rescindido"}
                          aria-label={`Registrar aditivo — ${c.instrument_type === "ata_registro_precos" ? "Ata" : "Contrato"} ${c.number}`}
                          onClick={() => setAditivoDe(c)}
                        >
                          <FilePlus2 className="h-4 w-4" /> Registrar aditivo
                        </Button>
                      )}
                      {pode("contractsView") && (
                        <Button
                          size="sm"
                          variant={linhasTempoAbertas[c.id] ? "secondary" : "outline"}
                          aria-expanded={Boolean(linhasTempoAbertas[c.id])}
                          aria-label={`Linha do tempo — Contrato ${c.number}`}
                          onClick={() =>
                            setLinhasTempoAbertas((atual) => ({ ...atual, [c.id]: !atual[c.id] }))
                          }
                        >
                          <History className="h-4 w-4" /> Linha do tempo
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            size="sm"
                            variant="outline"
                            aria-label={`Mais ações — Contrato ${c.number}`}
                          >
                            <Ellipsis className="h-4 w-4" /> Mais ações
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64">
                          <DropdownMenuItem
                            disabled={
                              !pode("amendmentsCreate") ||
                              c.status !== "vigente" ||
                              c.instrument_type !== "contrato" ||
                              diasAte(c.end_date) <= 0
                            }
                            onSelect={() => setProrrogacaoDe(c)}
                          >
                            Prorrogar vigência
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              setEmpenhosAbertos((atual) => ({ ...atual, [c.id]: true }))
                            }
                          >
                            Registrar / ver empenhos
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              setHistoricosAbertos((atual) => ({
                                ...atual,
                                [c.id]: !atual[c.id],
                              }))
                            }
                          >
                            Histórico de aditivos ({porContrato.get(c.id)?.length ?? 0})
                          </DropdownMenuItem>
                          {selecionado.enabled_modules?.["documentos"] === true && (
                            <DropdownMenuItem asChild>
                              <Link to="/documentos" search={{ contrato: c.id }}>
                                Documentos do contrato
                              </Link>
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem
                            onSelect={() => {
                              setContractFocusId(c.id);
                              setSupplierFilter("");
                              setBusca("");
                              setAba("fiscalizacao");
                              void navigateTab({
                                search: { aba: "fiscalizacao" },
                                replace: true,
                              });
                            }}
                          >
                            Fiscalização
                          </DropdownMenuItem>
                          {c.process_id && (
                            <DropdownMenuItem asChild>
                              <Link to="/processos" search={{ processo: c.process_id }}>
                                Abrir processo relacionado
                              </Link>
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuSeparator />
                          <DropdownMenuLabel>Exportações do contrato</DropdownMenuLabel>
                          <DropdownMenuItem
                            disabled={!pode("reportsExport")}
                            onSelect={() =>
                              setExportarCriticosSinais((atual) => ({
                                ...atual,
                                [c.id]: (atual[c.id] ?? 0) + 1,
                              }))
                            }
                          >
                            Itens críticos (CSV)
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            disabled={!pode("reportsExport")}
                            onSelect={() => setPncpExportAbertoId(c.id)}
                          >
                            Exportar / pré-validar PNCP
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setEspelhoPncpContrato(c)}>
                            Espelho PNCP (Art. 94)
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onSelect={() =>
                              window.dispatchEvent(
                                new CustomEvent(RECORD_AI_EVENT, {
                                  detail: {
                                    feature: "contract_monitoring",
                                    id: c.id,
                                    tenantId: selecionado.id,
                                  },
                                }),
                              )
                            }
                          >
                            Monitoramento com IA
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onSelect={() =>
                              window.dispatchEvent(
                                new CustomEvent(RECORD_AI_EVENT, {
                                  detail: {
                                    feature: "delivery_receiving",
                                    id: c.id,
                                    tenantId: selecionado.id,
                                  },
                                }),
                              )
                            }
                          >
                            Entrega e recebimento com IA
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <PncpExportDialog
                        kind="contract"
                        tenantId={selecionado.id}
                        tenantName={selecionado.nome}
                        hideTrigger
                        open={pncpExportAbertoId === c.id}
                        onOpenChange={(open) => setPncpExportAbertoId(open ? c.id : null)}
                        contract={{
                          id: c.id,
                          number: c.number,
                          object: c.object,
                          instrument_type: c.instrument_type,
                          modality: c.modality,
                          start_date: c.start_date,
                          end_date: c.end_date,
                          total_value: Number(c.total_value),
                          status: c.status,
                          manager_name: c.manager_name,
                          inspector_name: c.inspector_name,
                          ordinance: c.ordinance,
                          process_number: processoPorId.get(c.process_id ?? "")?.number ?? null,
                          supplier_name:
                            fornecedorPorId.get(c.supplier_id ?? "")?.legal_name ?? null,
                          supplier_tax_id: fornecedorPorId.get(c.supplier_id ?? "")?.cnpj ?? null,
                          amendments: (porContratoFormalizados.get(c.id) ?? []).map((item) => ({
                            id: item.id,
                            number: item.number,
                            kind: item.kind,
                            signed_at: item.signed_at ?? "",
                            new_end_date: item.new_end_date,
                            value_change: Number(item.value_change),
                            notes: item.notes,
                          })),
                        }}
                      />
                    </div>
                    {linhasTempoAbertas[c.id] && pode("contractsView") && (
                      <Suspense
                        fallback={
                          <p className="flex items-center gap-2 text-sm text-muted-foreground">
                            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                            Carregando linha do tempo…
                          </p>
                        }
                      >
                        <ContractTimelinePanel
                          key={`${selecionado.id}:${c.id}`}
                          tenantId={selecionado.id}
                          contractId={c.id}
                          contractNumber={c.number}
                          supplierId={c.supplier_id}
                          supplierName={
                            fornecedorPorId.get(c.supplier_id ?? "")?.legal_name ?? null
                          }
                          showTestData={showTestData}
                          canOpenDocuments={selecionado.enabled_modules?.["documentos"] === true}
                          canOpenSupplier={selecionado.enabled_modules?.["fornecedores"] === true}
                          onOpenOriginal={(kind) => {
                            if (kind === "aditivo") {
                              setHistoricosAbertos((atual) => ({ ...atual, [c.id]: true }));
                            } else if (kind === "empenho") {
                              setEmpenhosAbertos((atual) => ({ ...atual, [c.id]: true }));
                            } else if (kind === "ordem") {
                              setSaldoContratoId(c.id);
                            } else {
                              document
                                .getElementById(`contrato-${c.id}`)
                                ?.scrollIntoView({ behavior: "smooth", block: "start" });
                            }
                          }}
                        />
                      </Suspense>
                    )}
                    <ContractFinancialBalancePanel
                      tenantId={selecionado.id}
                      contract={c}
                      amendments={porContratoFormalizados.get(c.id) ?? []}
                      commitments={empenhos.filter((item) => item.contract_id === c.id)}
                      loading={loadingAtual}
                      error={erroEmpenhos}
                      unavailable={empenhosIndisponiveis}
                      onChanged={carregar}
                      forceOpen={empenhosAbertos[c.id] === true}
                      canManageCommitments={pode("commitmentsCreate")}
                    />
                    <ContractItemsBalance
                      autoOpen={saldoContratoId === c.id}
                      exportCriticalItemsSignal={exportarCriticosSinais[c.id] ?? 0}
                      contract={c}
                      tenantId={selecionado.id}
                      userId={session?.user.id ?? ""}
                    />
                    {historicosAbertos[c.id] && (
                      <div
                        id={`historico-aditivos-${c.id}`}
                        className="space-y-2 rounded-lg border bg-muted/20 p-3"
                      >
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Histórico de aditivos do contrato
                        </p>
                        {(porContrato.get(c.id)?.length ?? 0) === 0 ? (
                          <p className="text-sm text-muted-foreground">
                            Nenhum aditivo foi registrado para este contrato.
                          </p>
                        ) : (
                          <ol className="space-y-3">
                            {(porContrato.get(c.id) ?? []).map((item) => {
                              const resumo = amendmentSummary(item);
                              return (
                                <li key={item.id} className="border-l-2 border-primary/30 pl-3">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <p className="text-sm font-medium">{item.number}</p>
                                    <span className="flex flex-wrap gap-1.5">
                                      {seloStatusAditivo(item)}
                                      <Badge variant="outline">{resumo.kindLabel}</Badge>
                                    </span>
                                  </div>
                                  <p className="mt-1 text-xs text-muted-foreground">
                                    {item.signed_at
                                      ? formatarData(item.signed_at)
                                      : "Sem assinatura registrada"}
                                    {resumo.newEndDate
                                      ? ` · Nova vigência até ${formatarData(resumo.newEndDate)}`
                                      : ""}
                                    {resumo.valueChange !== 0
                                      ? ` · Alteração: ${formatarMoeda(resumo.valueChange)}`
                                      : ""}
                                  </p>
                                  {resumo.effects.length > 0 && (
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      {describeAmendmentEffects(resumo.effects).join(" · ")}
                                      {isDraftAmendment(item)
                                        ? " · efeitos ainda sem aplicação no contrato"
                                        : ""}
                                    </p>
                                  )}
                                  {isCancelledAmendment(item) && item.cancellation_reason && (
                                    <p className="mt-1 text-xs text-muted-foreground">
                                      Descartado: {item.cancellation_reason}
                                    </p>
                                  )}
                                  {item.notes && (
                                    <p className="mt-1 whitespace-pre-wrap text-sm">{item.notes}</p>
                                  )}
                                  <div className="mt-2 flex flex-wrap gap-2">
                                    {acoesRascunhoAditivo(item, c)}
                                  </div>
                                </li>
                              );
                            })}
                          </ol>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              ))}
              <ListPagination pagination={paginaContratos} label="Contratos" />
            </div>
          )}
        </>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold">Histórico consolidado de aditivos</h2>
              <p className="text-sm text-muted-foreground">
                Formalizados, em elaboração e descartados, com os contratos vinculados. Em
                elaboração ainda não altera saldo, vigência nem relatórios oficiais.
              </p>
              {!aditivosSuportaRascunho && (
                <p className="mt-1 text-sm text-muted-foreground">
                  {AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE}
                </p>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {aditivosSuportaRascunho && (
                <Select value={statusAditivo} onValueChange={setStatusAditivo}>
                  <SelectTrigger className="w-[200px]" aria-label="Situação do aditivo">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="todos">Todas as situações</SelectItem>
                    <SelectItem value="rascunho">Em elaboração</SelectItem>
                    <SelectItem value="formalizado">Formalizados</SelectItem>
                    <SelectItem value="cancelado">Cancelados</SelectItem>
                  </SelectContent>
                </Select>
              )}
              <Select value={tipoAditivo} onValueChange={setTipoAditivo}>
                <SelectTrigger className="w-[200px]" aria-label="Tipo de aditivo">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos os tipos</SelectItem>
                  {Object.entries(rotuloTipoAditivo).map(([value, label]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {paginaAditivos.isError ? (
            <Button variant="outline" onClick={() => void carregar()}>
              Falha ao consultar aditivos. Atualizar lista
            </Button>
          ) : loadingAtual || paginaAditivos.isLoading ? (
            <div
              className="space-y-4"
              aria-busy="true"
              aria-label="Carregando aditivos da Secretaria"
            >
              <Skeleton className="h-10 w-full max-w-lg rounded-xl" />
              <div className="space-y-3">
                {[1, 2, 3].map((i) => (
                  <Skeleton key={i} className="h-28 w-full rounded-2xl" />
                ))}
              </div>
            </div>
          ) : aditivosFiltrados.length === 0 ? (
            <EmptyState
              icon={History}
              title={
                aditivosAtuais.length === 0
                  ? "Nenhum aditivo registrado"
                  : "Nenhum aditivo encontrado"
              }
              description={
                aditivosAtuais.length === 0
                  ? "Registre prorrogações, reajustes ou apostilamentos vinculados aos contratos da Secretaria."
                  : "Nenhum aditivo corresponde aos filtros aplicados."
              }
              {...(aditivosAtuais.length > 0 && temFiltroAtivoAditivos
                ? {
                    action: {
                      label: "Limpar filtros",
                      icon: RefreshCw,
                      onClick: limparFiltrosAditivos,
                    },
                  }
                : {})}
            />
          ) : (
            <div className="space-y-3">
              {paginaAditivos.rows.map(({ item, contrato }) => {
                const resumo = amendmentSummary(item);
                return (
                  <Card key={item.id}>
                    <CardContent className="space-y-3 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">{item.number}</p>
                          <p className="text-sm text-muted-foreground">
                            Contrato {contrato.number} · {nomeFornecedor(contrato.supplier_id)}
                          </p>
                        </div>
                        <span className="flex flex-wrap gap-1.5">
                          {seloStatusAditivo(item)}
                          <Badge variant="outline">{resumo.kindLabel}</Badge>
                        </span>
                      </div>
                      <div className="grid gap-2 text-sm sm:grid-cols-3">
                        <span>
                          Assinatura: {item.signed_at ? formatarData(item.signed_at) : "—"}
                        </span>
                        <span>
                          Nova vigência: {resumo.newEndDate ? formatarData(resumo.newEndDate) : "—"}
                        </span>
                        <span>Alteração: {formatarMoeda(resumo.valueChange)}</span>
                      </div>
                      {resumo.effects.length > 0 && (
                        <p className="text-sm text-muted-foreground">
                          {describeAmendmentEffects(resumo.effects).join(" · ")}
                          {isDraftAmendment(item)
                            ? " · em elaboração: efeitos ainda sem aplicação"
                            : ""}
                        </p>
                      )}
                      {isCancelledAmendment(item) && item.cancellation_reason && (
                        <p className="text-sm text-muted-foreground">
                          Descartado: {item.cancellation_reason}
                        </p>
                      )}
                      {item.notes && (
                        <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                          {item.notes}
                        </p>
                      )}
                      {(() => {
                        const minuta = minutasAditivos.find(
                          (doc) => doc.amendment_id === item.id && doc.status !== "cancelled",
                        );
                        return (
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={minuta ? "secondary" : "outline"}>
                              {minutasIndisponiveis
                                ? "Minuta: indisponível aguardando migration"
                                : erroMinutas
                                  ? "Minuta: indisponível"
                                  : minuta
                                    ? `Com minuta vinculada · ${minuta.status === "signed" ? "assinada" : "rascunho"}`
                                    : "Sem minuta vinculada"}
                            </Badge>
                            {minuta ? (
                              <Button size="sm" asChild>
                                <Link to="/documentos" search={{ documento: minuta.id }}>
                                  Abrir minuta
                                </Link>
                              </Button>
                            ) : isCancelledAmendment(item) ? null : (
                              <Button
                                size="sm"
                                asChild
                                disabled={
                                  erroMinutas || minutasIndisponiveis || !pode("documentsGenerate")
                                }
                              >
                                <Link
                                  to="/documentos"
                                  search={{ aditivo: item.id, contrato: contrato.id }}
                                >
                                  Gerar minuta deste aditivo
                                </Link>
                              </Button>
                            )}
                          </div>
                        );
                      })()}
                      <div className="flex flex-wrap gap-2">
                        {acoesRascunhoAditivo(item, contrato)}
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setAba("contratos");
                          setFiltro("todos");
                          setContractFocusId(contrato.id);
                          setSupplierFilter("");
                          setSomenteMeus(false);
                          setBusca("");
                          void navigateTab({ search: { aba: "contratos" }, replace: true });
                          setHistoricosAbertos((atual) => ({ ...atual, [contrato.id]: true }));
                        }}
                      >
                        Ver contrato e histórico
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
              <ListPagination pagination={paginaAditivos} label="Aditivos" />
            </div>
          )}
        </div>
      )}

      <Dialog open={seletorAberto && dadosTenantAtual} onOpenChange={setSeletorAberto}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Selecionar contrato para novo aditivo</DialogTitle>
          </DialogHeader>
          <Input
            aria-label="Buscar contrato para aditivo"
            placeholder="Número, fornecedor ou objeto"
            value={buscaContrato}
            onChange={(e) => setBuscaContrato(e.target.value)}
          />
          <div className="max-h-[55vh] space-y-2 overflow-y-auto">
            {listaAtual
              .filter(
                (c) =>
                  (!contractFocusId || c.id === contractFocusId) &&
                  (!supplierFilter || c.supplier_id === supplierFilter) &&
                  c.status !== "arquivado" &&
                  c.status !== "rescindido" &&
                  termosBusca(textoContrato(c), buscaContrato),
              )
              .map((c) => (
                <button
                  type="button"
                  key={c.id}
                  className="w-full rounded-md border p-3 text-left hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => {
                    setSeletorAberto(false);
                    setAditivoDe(c);
                  }}
                >
                  <p className="font-medium">
                    {c.instrument_type === "ata_registro_precos" ? "Ata" : "Contrato"} {c.number} ·{" "}
                    {nomeFornecedor(c.supplier_id)}
                  </p>
                  <p className="text-sm text-muted-foreground">{c.object}</p>
                  <p className="text-xs text-muted-foreground">
                    Vigência atual: {formatarData(c.end_date)}
                  </p>
                </button>
              ))}
            {!listaAtual.some(
              (c) =>
                (!contractFocusId || c.id === contractFocusId) &&
                (!supplierFilter || c.supplier_id === supplierFilter) &&
                c.status !== "arquivado" &&
                c.status !== "rescindido" &&
                termosBusca(textoContrato(c), buscaContrato),
            ) && <p className="p-3 text-sm text-muted-foreground">Nenhum contrato encontrado.</p>}
          </div>
        </DialogContent>
      </Dialog>

      {importacaoAberta && dadosTenantAtual && session?.user.id && (
        <Suspense fallback={null}>
          <ContractImportDialog
            open={importacaoAberta}
            onClose={() => setImportacaoAberta(false)}
            tenantId={selecionado.id}
            userId={session.user.id}
            contracts={lista.map((contrato) => ({
              id: contrato.id,
              number: contrato.number,
              object: contrato.object,
              supplier_id: contrato.supplier_id,
              total_value: Number(contrato.total_value),
              start_date: contrato.start_date,
              end_date: contrato.end_date,
              status: contrato.status,
              modality: contrato.modality,
              instrument_type: contrato.instrument_type,
              isTest: !showTestData && isTestContract(contrato, idsFornecedoresTeste),
            }))}
            suppliers={fornecedores.map((fornecedor) => ({
              id: fornecedor.id,
              legal_name: fornecedor.legal_name,
              trade_name: fornecedor.trade_name,
              cnpj: fornecedor.cnpj,
              city: fornecedor.city,
              isTest: !showTestData && isTestSupplier(fornecedor),
            }))}
            commitments={empenhos.map((empenho) => ({
              id: empenho.id,
              contract_id: empenho.contract_id,
              number: empenho.number,
              amount: Number(empenho.amount),
              issued_on: empenho.issued_on,
              status: empenho.status,
            }))}
            capabilities={{
              contractsCreate: pode("contractsCreate"),
              contractsUpdate: pode("contractsUpdate"),
              commitmentsCreate: pode("commitmentsCreate"),
            }}
            commitmentsUnavailable={empenhosIndisponiveis || erroEmpenhos}
            showTestData={showTestData}
            onImported={carregar}
          />
        </Suspense>
      )}
      <NovoContrato
        aberto={novoAberto}
        contrato={contratoEditando}
        hasAditivos={!!contratoEditando && porContratoFormalizados.has(contratoEditando.id)}
        onFechar={() => {
          setNovoAberto(false);
          setContratoEditando(null);
        }}
        tenantId={selecionado.id}
        userId={session?.user.id ?? ""}
        fornecedores={fornecedoresAtuais}
        initialSupplierId={supplierFilter}
        initialProcessId={initialProcessId}
        processos={processosAtuais}
        onSalvo={carregar}
      />
      {aditivoDe && dadosTenantAtual && session?.user.id && (
        <NovoAditivo
          key={`${selecionado.id}:${session.user.id}:${aditivoDe.id}:${aditivoEditando?.id ?? "novo"}`}
          contrato={aditivoDe}
          aditivosContrato={porContrato.get(aditivoDe.id) ?? []}
          aditivoEditando={aditivoEditando}
          supportsDrafts={aditivosSuportaRascunho}
          canCreateAmendment={pode("amendmentsCreate")}
          canUpdateAmendment={pode("amendmentsUpdate")}
          fichaFornecedor={
            aditivoDe.supplier_id ? (fichaPorFornecedor.get(aditivoDe.supplier_id) ?? null) : null
          }
          onFechar={() => {
            if (
              scopeRef.current.tenantId === selecionado.id &&
              scopeRef.current.userId === session.user.id
            ) {
              setAditivoDe(null);
              setAditivoEditando(null);
            }
          }}
          tenantId={selecionado.id}
          userId={session.user.id}
          onSalvo={() => {
            if (
              scopeRef.current.tenantId !== selecionado.id ||
              scopeRef.current.userId !== session.user.id
            )
              return;
            const id = aditivoDe.id;
            const atualizacao = carregar();
            const requisicaoAtual = requisicaoRef.current;
            void atualizacao.then(() => {
              if (requisicaoRef.current === requisicaoAtual) {
                setHistoricosAbertos((current) => ({ ...current, [id]: true }));
              }
            });
          }}
        />
      )}
      <Dialog
        open={!!formalizandoAditivo}
        onOpenChange={(open) => !open && setFormalizandoAditivo(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Formalizar aditivo {formalizandoAditivo?.number}</DialogTitle>
          </DialogHeader>
          {formalizandoAditivo && (
            <div className="grid gap-4">
              <p className="text-sm text-muted-foreground">
                {describeAmendmentEffects(amendmentSummary(formalizandoAditivo).effects).join(
                  " · ",
                ) || amendmentSummary(formalizandoAditivo).kindLabel}
                . Ao formalizar, os efeitos são aplicados ao contrato e o termo se torna imutável.
              </p>
              <Campo label="Data da assinatura *">
                <Input
                  type="date"
                  required
                  max={dataHojeLocalISO()}
                  value={dataFormalizacao}
                  onChange={(event) => setDataFormalizacao(event.target.value)}
                />
              </Campo>
              {amendmentSummary(formalizandoAditivo).effects.some(
                (efeito) => efeito.kind === "acrescimo",
              ) && (
                <label className="flex items-start gap-2 rounded-md border p-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={reformaFormalizacao}
                    onChange={(event) => setReformaFormalizacao(event.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Reforma de edifício ou equipamento (teto excepcional de 50% do art. 125).
                  </span>
                </label>
              )}
              {amendmentSummary(formalizandoAditivo).effects.some(
                (efeito) => efeito.kind === "supressao",
              ) && (
                <label className="flex items-start gap-2 rounded-md border p-2.5 text-xs">
                  <input
                    type="checkbox"
                    checked={consensualFormalizacao}
                    onChange={(event) => setConsensualFormalizacao(event.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Supressão acima de 25% com acordo consensual formal (art. 124, II), se
                    aplicável.
                  </span>
                </label>
              )}
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setFormalizandoAditivo(null)}
                  disabled={acaoAditivoEmCurso}
                >
                  Voltar
                </Button>
                <Button
                  type="button"
                  onClick={() => void confirmarFormalizacaoAditivo()}
                  disabled={acaoAditivoEmCurso || !dataFormalizacao}
                >
                  {acaoAditivoEmCurso && <Loader2 className="h-4 w-4 animate-spin" />}
                  Formalizar e aplicar efeitos
                </Button>
              </DialogFooter>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={!!cancelandoAditivo}
        onOpenChange={(open) => !open && setCancelandoAditivo(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Descartar aditivo {cancelandoAditivo?.number} em elaboração</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4">
            <p className="text-sm text-muted-foreground">
              O rascunho sai do controle ativo, mas o registro do cancelamento permanece no
              histórico. Nenhum efeito foi aplicado ao contrato.
            </p>
            <Campo label="Motivo do descarte *">
              <Textarea
                rows={3}
                maxLength={500}
                value={motivoCancelamentoAditivo}
                onChange={(event) => setMotivoCancelamentoAditivo(event.target.value)}
                placeholder="Ex.: objeto revisto, termo substituído por outro número"
              />
            </Campo>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCancelandoAditivo(null)}
                disabled={acaoAditivoEmCurso}
              >
                Voltar
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void confirmarCancelamentoAditivo()}
                disabled={acaoAditivoEmCurso}
              >
                {acaoAditivoEmCurso && <Loader2 className="h-4 w-4 animate-spin" />}
                Descartar com registro
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
      <ContractExtensionDialog
        open={!!prorrogacaoDe}
        onOpenChange={(open) => !open && setProrrogacaoDe(null)}
        contrato={prorrogacaoDe}
        supplierName={prorrogacaoDe ? nomeFornecedor(prorrogacaoDe.supplier_id) : undefined}
        aditivosContrato={aditivosDoContrato}
        tenantId={selecionado.id}
        userId={session?.user.id ?? ""}
        onSucesso={() => {
          setProrrogacaoDe(null);
          void carregar();
        }}
        onIrParaRenovacoes={() => {
          if (!prorrogacaoDe) return;
          setProrrogacaoDe(null);
          setAba("renovacoes");
          setContractFocusId(prorrogacaoDe.id);
          setBusca("");
        }}
      />
      {espelhoPncpContrato && (
        <PncpComplianceMirrorDialog
          open={Boolean(espelhoPncpContrato)}
          onOpenChange={(aberto) => {
            if (!aberto) setEspelhoPncpContrato(null);
          }}
          tenantId={selecionado.id}
          tenantName={selecionado.nome}
          tipo="contrato"
          dados={{
            id: espelhoPncpContrato.id,
            numero: espelhoPncpContrato.number,
            objeto: espelhoPncpContrato.object,
            modalidade: MODALIDADES[espelhoPncpContrato.modality] ?? espelhoPncpContrato.modality,
            instrumentoTipo: espelhoPncpContrato.instrument_type,
            dataAssinatura: espelhoPncpContrato.start_date,
            status: espelhoPncpContrato.status,
            pncpControlNumber: espelhoPncpContrato.pncp_control_number,
            pncpPublishedAt: espelhoPncpContrato.pncp_published_at,
            pncpUrl: espelhoPncpContrato.pncp_url,
            pncpEnvironment: espelhoPncpContrato.pncp_environment,
          }}
          onAtualizado={() => {
            void carregar();
            setEspelhoPncpContrato(null);
          }}
        />
      )}
    </div>
  );
}

function NovoContrato(props: {
  aberto: boolean;
  contrato: Contrato | null;
  hasAditivos: boolean;
  onFechar: () => void;
  tenantId: string;
  userId: string;
  fornecedores: SupplierOption[];
  initialSupplierId: string;
  initialProcessId?: string;
  processos: ProcessoOpcao[];
  onSalvo: () => void;
}) {
  const members = useAssignees(props.aberto ? props.tenantId : undefined);
  const [f, setF] = useState<ContratoForm>(CONTRATO_FORM_VAZIO);
  const [salvando, setSalvando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const operacaoRef = useRef(false);
  const contextoRef = useRef({ tenantId: props.tenantId, userId: props.userId });
  contextoRef.current = { tenantId: props.tenantId, userId: props.userId };
  const vinculosAlterados =
    !!props.contrato &&
    (f.process_id !== (props.contrato.process_id ?? "") ||
      f.supplier_id !== (props.contrato.supplier_id ?? ""));
  const formId = props.contrato
    ? `editar_contrato_${props.contrato.id}`
    : props.initialSupplierId
      ? `novo_contrato_fornecedor_${props.initialSupplierId}`
      : "novo_contrato";
  const { isOnline, draftAvailable, lastSavedAt, restoreDraft, discardDraft, clearDraft } =
    useFormDraft({
      tenantId: props.aberto ? props.tenantId : "",
      userId: props.aberto ? props.userId : "",
      formId,
      currentData: f,
      onRestore: (recuperado) => {
        objetoAutomatico.current = "";
        setF(recuperado);
        toast.info("Rascunho de contrato recuperado com sucesso.");
      },
    });
  const objetoAutomatico = useRef("");
  const set = (k: keyof ContratoForm) => (v: string) => setF((current) => ({ ...current, [k]: v }));
  function vincularProcesso(value: string) {
    const process_id = value === "sem_processo" ? "" : value;
    const origem = props.processos.find((item) => item.id === process_id);
    const sugestao = sugerirDadosContrato(origem, MODALIDADES);
    const preencher =
      !props.contrato && (!f.object.trim() || f.object === objetoAutomatico.current);
    objetoAutomatico.current = preencher ? (sugestao?.object ?? "") : "";
    const object = preencher ? objetoAutomatico.current : f.object;
    setF((current) => ({
      ...current,
      process_id,
      object,
      ...(!props.contrato && sugestao?.supplier_id && !current.supplier_id
        ? { supplier_id: sugestao.supplier_id }
        : {}),
      ...(!props.contrato && sugestao?.total_value && !current.total_value
        ? { total_value: sugestao.total_value }
        : {}),
      ...(!props.contrato && sugestao?.modality ? { modality: sugestao.modality } : {}),
    }));
  }

  function vincularPessoa(papel: "manager" | "inspector", uid: string) {
    const chave = `${papel}_user_id` as const;
    const nome = `${papel}_name` as const;
    const perfil = (id: string) => members?.find((m) => m.user_id === id)?.profiles?.full_name;
    setF((atual) => {
      const anterior = perfil(atual[chave]);
      const preencher = !atual[nome].trim() || (!!anterior && atual[nome] === anterior);
      return {
        ...atual,
        [chave]: uid,
        [nome]: preencher ? (perfil(uid)?.slice(0, 180) ?? "") : atual[nome],
      };
    });
  }

  const processoVinculado = props.processos.find((item) => item.id === f.process_id);
  const sugestaoProcesso = sugerirDadosContrato(processoVinculado, MODALIDADES);

  useEffect(() => {
    if (!props.aberto) return;
    objetoAutomatico.current = "";
    const contrato = props.contrato;
    setF(
      contrato
        ? {
            number: contrato.number,
            object: contrato.object,
            supplier_id: contrato.supplier_id ?? "",
            process_id: contrato.process_id ?? "",
            modality: contrato.modality,
            instrument_type: contrato.instrument_type,
            total_value: String(Number(contrato.total_value)),
            start_date: contrato.start_date,
            end_date: contrato.end_date,
            manager_name: contrato.manager_name ?? "",
            manager_user_id: contrato.manager_user_id ?? "",
            inspector_name: contrato.inspector_name ?? "",
            inspector_user_id: contrato.inspector_user_id ?? "",
            ordinance: contrato.ordinance ?? "",
            status: contrato.status,
            notes: contrato.notes ?? "",
          }
        : (() => {
            const origem = props.processos.find((item) => item.id === props.initialProcessId);
            const sugestao = sugerirDadosContrato(origem, MODALIDADES);
            return {
              ...CONTRATO_FORM_VAZIO,
              supplier_id: props.initialSupplierId || sugestao?.supplier_id || "",
              process_id: origem?.id ?? "",
              object: sugestao?.object ?? "",
              modality: sugestao?.modality ?? CONTRATO_FORM_VAZIO.modality,
              total_value: sugestao?.total_value ?? "",
            };
          })(),
    );
    // props.processos fora das dependências: pré-preenchimento só na abertura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.aberto, props.contrato, props.initialSupplierId, props.initialProcessId]);

  function contextoValido() {
    return (
      !!props.userId &&
      contextoRef.current.tenantId === props.tenantId &&
      contextoRef.current.userId === props.userId
    );
  }

  async function sincronizarContrato(
    contractId: string,
    processId: string,
    supplierId: string,
    aposSalvar: boolean,
  ) {
    const prefixo = aposSalvar
      ? "Contrato salvo, mas cotações pendentes: "
      : "Não foi possível concluir a sincronização: ";
    if (!contextoValido()) {
      toast.warning(prefixo + "A Secretaria ou a sessão mudou. Reabra o contrato.");
      return;
    }

    const result = await syncContractQuotes({
      supabase: db,
      tenantId: props.tenantId,
      contractId,
      processId,
      supplierId,
      userId: props.userId,
    });
    if (!result.success) {
      const parcial = result.linkedCount > 0 ? ` (${result.linkedCount} já vinculada(s))` : "";
      toast.warning(prefixo + (result.errorMessage ?? "Falha na consulta.") + parcial);
    } else if (!aposSalvar || result.linkedCount > 0) {
      toast.success(
        result.linkedCount > 0
          ? `${result.linkedCount} cotação(ões) de referência vinculada(s).`
          : "Nenhuma nova cotação elegível para vincular.",
      );
    }
  }

  async function sincronizarManualmente() {
    const contrato = props.contrato;
    if (
      operacaoRef.current ||
      !contrato?.process_id ||
      !contrato.supplier_id ||
      vinculosAlterados ||
      !isOnline
    ) {
      return;
    }

    operacaoRef.current = true;
    setSincronizando(true);
    try {
      await sincronizarContrato(contrato.id, contrato.process_id, contrato.supplier_id, false);
    } finally {
      operacaoRef.current = false;
      setSincronizando(false);
    }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (salvando || sincronizando || operacaoRef.current) return;
    if (!props.userId) {
      toast.error("Não foi possível identificar o usuário da sessão.");
      return;
    }
    if (f.end_date < f.start_date) {
      toast.error("A data final deve ser igual ou posterior à data inicial.");
      return;
    }
    const totalValue = f.total_value.trim() ? numeroDecimal(f.total_value) : 0;
    if (!Number.isFinite(totalValue) || totalValue < 0) {
      toast.error("Informe um valor global válido e não negativo.");
      return;
    }
    if (
      props.contrato &&
      props.hasAditivos &&
      (totalValue !== Number(props.contrato.total_value) || f.end_date !== props.contrato.end_date)
    ) {
      toast.error(
        "Com aditivos registrados, alterações de valor e vigência devem ser feitas por novo aditivo.",
      );
      return;
    }

    operacaoRef.current = true;
    setSalvando(true);
    try {
      const dadosContrato = {
        number: f.number.trim(),
        object: f.object.trim(),
        supplier_id: f.supplier_id || null,
        process_id: f.process_id || null,
        modality: f.modality,
        instrument_type: f.instrument_type,
        total_value: totalValue,
        start_date: f.start_date,
        end_date: f.end_date,
        // Usuário vinculado é a fonte principal; texto livre só sem vínculo.
        manager_name:
          (f.manager_user_id
            ? members?.find((m) => m.user_id === f.manager_user_id)?.profiles?.full_name?.trim()
            : undefined) ||
          f.manager_name.trim() ||
          null,
        ...((f.manager_user_id || props.contrato?.manager_user_id) && {
          manager_user_id: f.manager_user_id || null,
        }),
        inspector_name:
          (f.inspector_user_id
            ? members?.find((m) => m.user_id === f.inspector_user_id)?.profiles?.full_name?.trim()
            : undefined) ||
          f.inspector_name.trim() ||
          null,
        ...((f.inspector_user_id || props.contrato?.inspector_user_id) && {
          inspector_user_id: f.inspector_user_id || null,
        }),
        ordinance: f.ordinance.trim() || null,
        status: f.status,
        notes: f.notes.trim() || null,
        updated_by: props.userId,
      };

      if (props.contrato) {
        // Trava otimista (A4): só grava se o contrato não mudou desde a
        // abertura do formulário. Conflito mantém o formulário e o
        // digitado; nada é sobrescrito em silêncio.
        let consulta = db
          .from("contracts")
          .update(dadosContrato)
          .eq("tenant_id", props.tenantId)
          .eq("id", props.contrato.id);
        if (props.contrato.updated_at)
          consulta = consulta.eq("updated_at", props.contrato.updated_at);
        const { data: updated, error } = await consulta.select("id").maybeSingle();
        if (error) {
          toast.error(error.message);
          return;
        }
        if (!updated) {
          toast.error(
            props.contrato.updated_at
              ? mensagemConflitoEdicao("contrato")
              : "Contrato não encontrado ou sem permissão para atualização.",
          );
          return;
        }
        toast.success("Contrato atualizado. As alterações foram registradas no histórico.");
        if (!f.manager_user_id || !f.inspector_user_id) {
          toast.warning(
            "Contrato salvo com pendência: vincule gestor e fiscal para receberem os alertas de vencimento.",
          );
        }
        if (dadosContrato.process_id && dadosContrato.supplier_id) {
          await sincronizarContrato(
            updated.id,
            dadosContrato.process_id,
            dadosContrato.supplier_id,
            true,
          );
        }
        clearDraft();
        props.onFechar();
        props.onSalvo();
        return;
      }

      const { data: createdContract, error } = await db
        .from("contracts")
        .insert({
          tenant_id: props.tenantId,
          ...dadosContrato,
          created_by: props.userId,
        })
        .select("id")
        .single();
      if (error) {
        toast.error(error.message);
        return;
      }

      clearDraft();
      toast.success("Contrato cadastrado.");
      if (!f.manager_user_id || !f.inspector_user_id) {
        toast.warning(
          "Contrato salvo com pendência: vincule gestor e fiscal para receberem os alertas de vencimento.",
        );
      }
      if (createdContract?.id && dadosContrato.process_id && dadosContrato.supplier_id) {
        await sincronizarContrato(
          createdContract.id,
          dadosContrato.process_id,
          dadosContrato.supplier_id,
          true,
        );
      }
      props.onFechar();
      props.onSalvo();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao salvar o contrato.");
    } finally {
      operacaoRef.current = false;
      setSalvando(false);
    }
  }

  return (
    <Dialog
      open={props.aberto}
      onOpenChange={(open) => !open && !operacaoRef.current && props.onFechar()}
    >
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{props.contrato ? "Editar contrato" : "Novo contrato"}</DialogTitle>
        </DialogHeader>

        <OfflineDraftBanner
          isOnline={isOnline}
          draftDate={draftAvailable?.savedAt ?? null}
          lastSavedAt={lastSavedAt}
          onRestore={restoreDraft}
          onDiscard={discardDraft}
        />

        <form onSubmit={salvar} className="grid gap-4 sm:grid-cols-2">
          <Campo label="Número/ano *">
            <Input
              aria-label="Número/ano *"
              required
              maxLength={60}
              className="uppercase"
              value={f.number}
              onChange={(e) => set("number")(paraCaixaAlta(e.target.value))}
              placeholder="042/2026"
            />
          </Campo>
          <Campo label="Tipo de instrumento">
            <Select
              value={f.instrument_type}
              disabled={!!props.contrato && props.hasAditivos}
              onValueChange={set("instrument_type")}
            >
              <SelectTrigger aria-label="Tipo de instrumento">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="contrato">Contrato</SelectItem>
                <SelectItem value="ata_registro_precos">Ata de Registro de Preços (ARP)</SelectItem>
              </SelectContent>
            </Select>
          </Campo>
          <Campo label="Modalidade">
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
          </Campo>
          <div className="sm:col-span-2">
            <Campo label="Objeto *">
              <Textarea
                aria-label="Objeto *"
                required
                minLength={3}
                maxLength={500}
                className="uppercase"
                value={f.object}
                onChange={(e) => {
                  objetoAutomatico.current = "";
                  set("object")(paraCaixaAlta(e.target.value));
                }}
              />
            </Campo>
          </div>
          <Campo label="Processo de contratação">
            <Select value={f.process_id || "sem_processo"} onValueChange={vincularProcesso}>
              <SelectTrigger aria-label="Processo de contratação">
                <SelectValue placeholder="Vincular a um processo (opcional)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sem_processo">Sem processo vinculado</SelectItem>
                {props.processos.map((processo) => (
                  <SelectItem key={processo.id} value={processo.id}>
                    {processo.number} — {processo.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {!props.contrato && sugestaoProcesso && (
              <div className="mt-2 space-y-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={salvando || sincronizando}
                  onClick={() => {
                    const fields = camposContratoSubstituidos(f, sugestaoProcesso);
                    if (
                      fields.length &&
                      !window.confirm(`Substituir ${fields.join(" e ")} pelos dados do processo?`)
                    )
                      return;
                    setF((current) => ({ ...current, ...sugestaoProcesso }));
                    toast.info("Dados do processo aproveitados. Confira antes de salvar.");
                  }}
                >
                  Aproveitar dados do processo
                </Button>
                <p className="text-xs text-muted-foreground">
                  Sugere objeto e modalidade. Valor, fornecedor e vigência exigem conferência.
                </p>
              </div>
            )}
          </Campo>
          <Campo label="Fornecedor">
            <SupplierSelect
              suppliers={props.fornecedores}
              emptyOption={{ value: "sem_fornecedor", label: "Sem fornecedor vinculado" }}
              value={f.supplier_id || "sem_fornecedor"}
              onValueChange={(value) => set("supplier_id")(value === "sem_fornecedor" ? "" : value)}
            />
          </Campo>
          {props.contrato?.process_id && props.contrato.supplier_id && (
            <div className="space-y-2 rounded-md border p-3 sm:col-span-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={
                  salvando || sincronizando || vinculosAlterados || !isOnline || !props.userId
                }
                onClick={() => void sincronizarManualmente()}
              >
                {sincronizando ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                ) : (
                  <RefreshCw className="h-4 w-4" aria-hidden />
                )}
                Sincronizar cotações do processo
              </Button>
              <p className="text-xs text-muted-foreground">
                {vinculosAlterados
                  ? "Salve os novos vínculos antes de sincronizar."
                  : "Recupere cotações selecionadas e ativas do fornecedor ainda sem contrato."}
              </p>
            </div>
          )}
          <Campo label="Valor global (R$)">
            <Input
              aria-label="Valor global (R$)"
              inputMode="decimal"
              value={f.total_value}
              disabled={!!props.contrato && props.hasAditivos}
              onChange={(e) => set("total_value")(e.target.value)}
            />
          </Campo>
          <Campo label="Início da vigência *">
            <Input
              aria-label="Início da vigência *"
              type="date"
              required
              value={f.start_date}
              onChange={(e) => set("start_date")(e.target.value)}
            />
          </Campo>
          <Campo label="Fim da vigência *">
            <Input
              aria-label="Fim da vigência *"
              type="date"
              required
              min={f.start_date || undefined}
              value={f.end_date}
              disabled={!!props.contrato && props.hasAditivos}
              onChange={(e) => set("end_date")(e.target.value)}
            />
          </Campo>
          <p className="text-xs text-muted-foreground sm:col-span-2">
            Gestor e fiscal são usuários vinculados e recebem os alertas de vencimento
            (180/120/90/60/30 dias). O mesmo usuário pode acumular os dois papéis. É possível salvar
            sem vincular, mas o contrato fica com pendência “sem responsável”.
          </p>
          <Campo label="Usuário vinculado — Gestor">
            <AssigneeSelect
              label="Gestor"
              members={members}
              value={f.manager_user_id}
              onChange={(uid) => vincularPessoa("manager", uid)}
            />
          </Campo>
          <Campo label="Gestor do contrato">
            <Input
              aria-label="Gestor do contrato"
              maxLength={180}
              value={f.manager_name}
              onChange={(e) => set("manager_name")(e.target.value)}
            />
          </Campo>
          <Campo label="Usuário vinculado — Fiscal">
            <AssigneeSelect
              label="Fiscal"
              members={members}
              value={f.inspector_user_id}
              onChange={(uid) => vincularPessoa("inspector", uid)}
            />
          </Campo>
          <Campo label="Fiscal do contrato">
            <Input
              aria-label="Fiscal do contrato"
              maxLength={180}
              value={f.inspector_name}
              onChange={(e) => set("inspector_name")(e.target.value)}
            />
          </Campo>
          <Campo label="Portaria de designação">
            <Input
              aria-label="Portaria de designação"
              maxLength={120}
              value={f.ordinance}
              onChange={(e) => set("ordinance")(e.target.value)}
            />
          </Campo>
          {props.contrato && (
            <Campo label="Situação">
              <Select value={f.status} onValueChange={set("status")}>
                <SelectTrigger aria-label="Situação">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="vigente">Vigente</SelectItem>
                  <SelectItem value="encerrado">Encerrado</SelectItem>
                  <SelectItem value="rescindido">Rescindido</SelectItem>
                  <SelectItem value="arquivado">Arquivado</SelectItem>
                </SelectContent>
              </Select>
            </Campo>
          )}
          <div className="sm:col-span-2">
            <Campo label="Observações">
              <Textarea
                aria-label="Observações"
                rows={3}
                maxLength={5000}
                value={f.notes}
                onChange={(e) => set("notes")(e.target.value)}
              />
            </Campo>
          </div>
          {props.contrato && props.hasAditivos && (
            <Alert className="sm:col-span-2">
              <AlertTitle>Contrato com aditivos registrados</AlertTitle>
              <AlertDescription>
                Valor global e fim de vigência são controlados pelo histórico de aditivos. Registre
                essas alterações pelo botão “Registrar aditivo”.
              </AlertDescription>
            </Alert>
          )}
          {props.contrato && (
            <p className="sm:col-span-2 text-xs text-muted-foreground">
              Fornecedor e processo não podem ser trocados enquanto existirem cotações ou documentos
              vinculados a este contrato. O banco preserva esses vínculos e registra cada alteração.
            </p>
          )}
          <DialogFooter className="primus-form-footer sm:col-span-2">
            <Button
              type="button"
              variant="outline"
              onClick={props.onFechar}
              disabled={salvando || sincronizando}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando || sincronizando}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              {props.contrato ? "Salvar alterações" : "Salvar contrato"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function NovoAditivo(props: {
  contrato: ResumoContrato | null;
  aditivosContrato: Aditivo[];
  aditivoEditando: Aditivo | null;
  supportsDrafts: boolean;
  canCreateAmendment: boolean;
  canUpdateAmendment: boolean;
  fichaFornecedor?: FichaConformidadeFornecedor | null | undefined;
  onFechar: () => void;
  tenantId: string;
  userId: string;
  onSalvo: () => void;
}) {
  const editando = props.aditivoEditando;
  const efeitosIniciais = editando ? amendmentEffects(editando) : [];
  const [numero, setNumero] = useState(
    () =>
      editando?.number ??
      sugerirProximoNumeroAditivo(
        props.aditivosContrato.filter((item) => !isCancelledAmendment(item)),
      ),
  );
  const [tipo, setTipo] = useState(() =>
    editando ? (efeitosIniciais.length > 1 ? "composto" : editando.kind) : "prorrogacao",
  );
  const [efeitosSelecionados, setEfeitosSelecionados] = useState<
    Record<AmendmentEffectKind, boolean>
  >(() => ({
    prorrogacao: efeitosIniciais.some((efeito) => efeito.kind === "prorrogacao"),
    reajuste: efeitosIniciais.some((efeito) => efeito.kind === "reajuste"),
    acrescimo: efeitosIniciais.some((efeito) => efeito.kind === "acrescimo"),
    supressao: efeitosIniciais.some((efeito) => efeito.kind === "supressao"),
  }));
  const [novaData, setNovaData] = useState(
    () => efeitosIniciais.find((efeito) => efeito.kind === "prorrogacao")?.new_end_date ?? "",
  );
  const [dataAssinatura, setDataAssinatura] = useState(
    () => editando?.signed_at ?? dataHojeLocalISO(),
  );
  const valorInicial = (kind: AmendmentEffectKind) => {
    const efeito = efeitosIniciais.find((item) => item.kind === kind);
    return efeito?.value_change ? String(Math.abs(efeito.value_change)).replace(".", ",") : "";
  };
  const [valores, setValores] = useState<Record<"reajuste" | "acrescimo" | "supressao", string>>(
    () => ({
      reajuste: valorInicial("reajuste"),
      acrescimo: valorInicial("acrescimo"),
      supressao: valorInicial("supressao"),
    }),
  );
  const [observacoes, setObservacoes] = useState(() => editando?.notes ?? "");
  const [isReforma, setIsReforma] = useState(false);
  const [supressaoConsensual, setSupressaoConsensual] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const hoje = dataHojeLocalISO();
  const isArp = props.contrato?.instrument_type === "ata_registro_precos";
  const composto = tipo === "composto";

  // A parent refresh must not reset a term while the user is entering it.
  // The dialog is keyed by tenant, user, contract and draft, so each opening
  // has its own state. O rascunho local do navegador só guarda a digitação;
  // "Salvar em elaboração" grava o aditivo rascunho no banco (Fase 7).
  const operacaoRef = useRef(false);
  const registradoRef = useRef(false);
  const contratoId = props.contrato?.id ?? "";
  const rascunho = useMemo(
    () => ({
      numero,
      tipo,
      efeitosSelecionados,
      novaData,
      dataAssinatura,
      valores,
      observacoes,
      isReforma,
      supressaoConsensual,
    }),
    [
      numero,
      tipo,
      efeitosSelecionados,
      novaData,
      dataAssinatura,
      valores,
      observacoes,
      isReforma,
      supressaoConsensual,
    ],
  );
  const inicial = useRef(JSON.stringify(rascunho));
  const alterado = JSON.stringify(rascunho) !== inicial.current;
  const draftData = useMemo(
    () =>
      alterado
        ? rascunho
        : {
            numero: "",
            tipo: "",
            efeitosSelecionados: {
              prorrogacao: false,
              reajuste: false,
              acrescimo: false,
              supressao: false,
            },
            novaData: "",
            dataAssinatura: "",
            valores: { reajuste: "", acrescimo: "", supressao: "" },
            observacoes: "",
            isReforma: false,
            supressaoConsensual: false,
          },
    [alterado, rascunho],
  );
  const { isOnline, draftAvailable, lastSavedAt, restoreDraft, discardDraft, clearDraft } =
    useFormDraft({
      tenantId: props.tenantId,
      userId: props.userId,
      formId: editando ? `aditivo_elaboracao_${editando.id}` : "novo_aditivo",
      entityId: contratoId,
      currentData: draftData,
      debounceMs: 250,
      onRestore: (data) => {
        setNumero(data.numero);
        setTipo(data.tipo);
        setEfeitosSelecionados(data.efeitosSelecionados);
        setNovaData(data.novaData);
        setDataAssinatura(data.dataAssinatura);
        setValores(data.valores);
        setObservacoes(data.observacoes);
        setIsReforma(data.isReforma);
        setSupressaoConsensual(data.supressaoConsensual);
      },
    });

  const draftSnapshot = useRef({ alterado, rascunho });
  draftSnapshot.current = { alterado, rascunho };
  useEffect(() => {
    if (!props.userId || !contratoId) return;
    const persist = () => {
      const atual = draftSnapshot.current;
      if (atual.alterado && !registradoRef.current) {
        saveDraft(
          props.tenantId,
          props.userId,
          editando ? `aditivo_elaboracao_${editando.id}` : "novo_aditivo",
          atual.rascunho,
          contratoId,
        );
      }
    };
    window.addEventListener("pagehide", persist);
    return () => {
      window.removeEventListener("pagehide", persist);
      persist();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.tenantId, props.userId, contratoId]);

  function preservarRascunho() {
    if (!alterado) return true;
    if (
      saveDraft(
        props.tenantId,
        props.userId,
        editando ? `aditivo_elaboracao_${editando.id}` : "novo_aditivo",
        rascunho,
        contratoId,
      )
    )
      return true;
    return window.confirm("Não foi possível guardar o rascunho neste navegador. Deseja sair?");
  }

  function fechar() {
    if (!operacaoRef.current && preservarRascunho()) props.onFechar();
  }

  function montarEfeitos(): AmendmentEffect[] {
    const kinds: AmendmentEffectKind[] = composto
      ? AMENDMENT_EFFECT_KINDS.filter((kind) => efeitosSelecionados[kind])
      : (AMENDMENT_EFFECT_KINDS as readonly string[]).includes(tipo)
        ? [tipo as AmendmentEffectKind]
        : [];
    return kinds.map((kind) => {
      if (kind === "prorrogacao") {
        return { kind, value_change: null, new_end_date: novaData || null };
      }
      const texto = valores[kind].trim();
      const magnitude = texto ? numeroDecimal(texto) : Number.NaN;
      return {
        kind,
        value_change: Number.isFinite(magnitude)
          ? kind === "supressao"
            ? -Math.abs(magnitude)
            : Math.abs(magnitude)
          : null,
        new_end_date: null,
      };
    });
  }

  const efeitos = montarEfeitos();
  const valorNumerico =
    tipo === "reajuste" || tipo === "acrescimo" || tipo === "supressao"
      ? valores[tipo].trim()
        ? numeroDecimal(valores[tipo])
        : Number.NaN
      : Number.NaN;
  const limites = props.contrato
    ? calcularLimitesArt125({
        valorVigenteAtual: Number(props.contrato.total_value),
        aditivos: props.aditivosContrato,
        isReformaEdificioOuEquipamento: isReforma,
      })
    : null;
  const limiteVigencia = props.contrato
    ? calcularLimiteVigenciaInstrumento(props.contrato.start_date, props.contrato.instrument_type)
    : null;

  const valorSupressao = valores.supressao.trim() ? numeroDecimal(valores.supressao) : Number.NaN;
  const temSupressao = composto ? efeitosSelecionados.supressao : tipo === "supressao";
  const temAcrescimo = composto ? efeitosSelecionados.acrescimo : tipo === "acrescimo";
  const temReajuste = composto ? efeitosSelecionados.reajuste : tipo === "reajuste";
  const supressaoUltrapassa25 =
    temSupressao &&
    !!limites?.baseValida &&
    Number.isFinite(valorSupressao) &&
    valorSupressao > 0 &&
    limites.totalSupressoesAbs + valorSupressao > limites.valorMaximoSupressaoUnilateral + 0.01;

  const precisaValor = tipo === "acrescimo" || tipo === "supressao" || tipo === "reajuste";
  const previaValor = efeitos.reduce((soma, efeito) => soma + (efeito.value_change ?? 0), 0);
  const podeSalvarRascunho =
    props.supportsDrafts && (editando ? props.canUpdateAmendment : props.canCreateAmendment);
  const podeFormalizar = editando
    ? props.canUpdateAmendment
    : composto
      ? props.canCreateAmendment && props.canUpdateAmendment
      : props.canCreateAmendment;

  function numeroDuplicado(): boolean {
    return props.aditivosContrato.some(
      (item) =>
        item.id !== editando?.id &&
        !isCancelledAmendment(item) &&
        item.number.trim().toLocaleLowerCase("pt-BR") === numero.trim().toLocaleLowerCase("pt-BR"),
    );
  }

  async function gravarRascunho(): Promise<string | null> {
    if (!props.contrato) return null;
    const { data, error } = await saveAmendmentDraft({
      payload: {
        tenant_id: props.tenantId,
        contract_id: props.contrato.id,
        number: numero.trim(),
        kind: amendmentKindForEffects(efeitos, tipo),
        effects: efeitos,
        signed_at: dataAssinatura || null,
        notes: observacoes.trim() || null,
      },
      userId: props.userId,
      ...(editando ? { amendmentId: editando.id } : {}),
    });
    if (error) {
      toast.error(
        isMissingSchemaError(error, ["status", "effects"])
          ? AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE
          : error.message,
      );
      return null;
    }
    return data?.id ?? editando?.id ?? null;
  }

  async function salvarEmElaboracao() {
    if (!props.contrato || salvando || operacaoRef.current || !isOnline) return;
    const erro = validateAmendmentDraft({
      numero,
      effects: efeitos,
      signedAt: dataAssinatura || null,
    });
    if (erro) {
      toast.error(erro);
      return;
    }
    if (numeroDuplicado()) {
      toast.error("Já existe um termo aditivo com este número neste instrumento.");
      return;
    }
    operacaoRef.current = true;
    setSalvando(true);
    try {
      const id = await gravarRascunho();
      if (!id) return;
      registradoRef.current = true;
      clearDraft();
      toast.success(
        "Aditivo salvo em elaboração. Nenhum efeito foi aplicado ao contrato; formalize quando estiver pronto.",
      );
      props.onFechar();
      props.onSalvo();
    } finally {
      operacaoRef.current = false;
      setSalvando(false);
    }
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!props.contrato || salvando || operacaoRef.current || !isOnline) return;
    if (!props.userId) {
      toast.error("Não foi possível identificar o usuário da sessão.");
      return;
    }

    // Composto ou rascunho existente: formaliza pela RPC (amendments:update),
    // que valida os efeitos e aplica tudo numa transação.
    if (composto || editando) {
      if (!props.supportsDrafts) {
        toast.error(AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE);
        return;
      }
      if (efeitos.length > 0) {
        const validacao = validateCompositeAmendment({
          contrato: {
            status: props.contrato.status,
            instrument_type: props.contrato.instrument_type,
            start_date: props.contrato.start_date,
            end_date: props.contrato.end_date,
            total_value: Number(props.contrato.total_value),
          },
          aditivosExistentes: props.aditivosContrato.filter((item) => item.id !== editando?.id),
          numero,
          effects: efeitos,
          dataAssinatura,
          observacoes,
          isReformaEdificioOuEquipamento: isReforma,
          supressaoConsensualConfirmada: supressaoConsensual,
          hoje,
        });
        if (!validacao.valido) {
          toast.error(validacao.erro ?? "Revise os efeitos do aditivo antes de formalizar.");
          return;
        }
      } else if (
        !dataAssinatura ||
        dataAssinatura > hoje ||
        observacoes.trim().length < 10 ||
        numeroDuplicado()
      ) {
        toast.error(
          "Informe número único, data de assinatura não futura e justificativa com pelo menos 10 caracteres.",
        );
        return;
      }
      operacaoRef.current = true;
      setSalvando(true);
      try {
        const id = await gravarRascunho();
        if (!id) return;
        const { error } = await formalizeContractAmendment({
          p_tenant_id: props.tenantId,
          p_amendment_id: id,
          p_signed_at: dataAssinatura,
          p_is_reforma: isReforma,
          p_supressao_consensual: supressaoConsensual,
        });
        registradoRef.current = true;
        clearDraft();
        if (error) {
          toast.error(`${error.message} O aditivo ficou salvo em elaboração para correção.`);
        } else {
          toast.success("Aditivo formalizado e efeitos aplicados ao contrato.");
        }
        props.onFechar();
        props.onSalvo();
      } finally {
        operacaoRef.current = false;
        setSalvando(false);
      }
      return;
    }

    // Registro formalizado direto (fluxo atual, inclusive sem a migration
    // da Fase 7): efeito único aplicado na inserção.
    const validacao = validarNovoAditivo({
      contrato: {
        status: props.contrato.status,
        instrument_type: props.contrato.instrument_type,
        start_date: props.contrato.start_date,
        end_date: props.contrato.end_date,
        total_value: Number(props.contrato.total_value),
      },
      aditivosExistentes: props.aditivosContrato,
      novoAditivo: {
        numero,
        tipo,
        novaData,
        dataAssinatura,
        ...(Number.isFinite(valorNumerico) ? { valorNumerico } : {}),
        observacoes,
        isReformaEdificioOuEquipamento: isReforma,
        supressaoConsensualConfirmada: supressaoConsensual,
      },
      hoje,
    });

    if (!validacao.valido) {
      toast.error(validacao.erro ?? "Revise os dados do aditivo antes de registrar.");
      return;
    }

    operacaoRef.current = true;
    setSalvando(true);
    try {
      const { error } = await db.from("contract_amendments").insert({
        tenant_id: props.tenantId,
        contract_id: props.contrato.id,
        number: numero.trim(),
        kind: tipo,
        new_end_date: tipo === "prorrogacao" ? novaData || null : null,
        value_change: validacao.valorChange,
        signed_at: dataAssinatura,
        notes: observacoes.trim(),
        created_by: props.userId,
        updated_by: props.userId,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      registradoRef.current = true;
      clearDraft();
      toast.success("Termo registrado e instrumento atualizado no ledger.");
      props.onFechar();
      props.onSalvo();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao registrar o termo aditivo.");
    } finally {
      operacaoRef.current = false;
      setSalvando(false);
    }
  }

  const tiposDisponiveis = Object.entries(ROTULOS_TIPO_ADITIVO).filter(
    ([value]) =>
      !(isArp && value === "acrescimo") && (props.supportsDrafts || value !== "composto"),
  );

  const campoValorEfeito = (kind: "reajuste" | "acrescimo" | "supressao", rotulo: string) => (
    <Campo label={rotulo}>
      <Input
        inputMode="decimal"
        value={valores[kind]}
        onChange={(e) => setValores((atual) => ({ ...atual, [kind]: e.target.value }))}
        aria-label={rotulo}
      />
    </Campo>
  );

  return (
    <Dialog open={!!props.contrato} onOpenChange={(open) => !open && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {editando ? "Aditivo em elaboração" : "Termo aditivo / Apostilamento"} —{" "}
            {isArp ? "Ata" : "Contrato"} {props.contrato?.number}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={salvar} className="grid gap-4">
          <OfflineDraftBanner
            isOnline={isOnline}
            draftDate={draftAvailable?.savedAt ?? null}
            lastSavedAt={lastSavedAt}
            onRestore={restoreDraft}
            onDiscard={discardDraft}
          />
          {!props.supportsDrafts && (
            <Alert>
              <AlertTitle>Em elaboração indisponível</AlertTitle>
              <AlertDescription className="text-xs">
                {AMENDMENT_DRAFT_UNAVAILABLE_MESSAGE}
              </AlertDescription>
            </Alert>
          )}
          {props.fichaFornecedor && !props.fichaFornecedor.aptoParaEmpenhoPagamento && (
            <Alert className="border-amber-500/40 bg-amber-500/10">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              <AlertTitle>Regularidade fiscal pendente (Art. 92, XVI da Lei 14.133)</AlertTitle>
              <AlertDescription className="text-xs">
                Antes de formalizar o termo aditivo/prorrogação, regularize:{" "}
                <strong>{props.fichaFornecedor.resumoPendencias.slice(0, 3).join(" · ")}</strong>.{" "}
                <Link
                  to="/documentos"
                  search={{ fornecedor: props.contrato?.supplier_id ?? undefined }}
                  className="font-semibold text-primary underline"
                  onClick={(event) => {
                    if (operacaoRef.current || !preservarRascunho()) event.preventDefault();
                  }}
                >
                  Verificar documentos do fornecedor
                </Link>
              </AlertDescription>
            </Alert>
          )}
          {props.contrato && (
            <div className="space-y-1.5 rounded-md border bg-muted/30 p-3 text-sm">
              <div className="flex flex-wrap justify-between gap-2">
                <span>
                  Valor vigente:{" "}
                  <strong>{formatarMoeda(Number(props.contrato.total_value))}</strong>
                </span>
                <span>
                  Vigência atual: <strong>{formatarData(props.contrato.end_date)}</strong>
                </span>
              </div>
              {limites?.baseValida && !isArp && (
                <div className="space-y-0.5 border-t pt-1.5 text-xs text-muted-foreground">
                  <p>
                    Base inicial atualizada (art. 125):{" "}
                    <strong className="text-foreground">
                      {formatarMoeda(limites.valorInicialAtualizado)}
                    </strong>
                    {limites.totalReajustesApostilamentos !== 0 &&
                      ` (original ${formatarMoeda(limites.valorOriginalContrato)} + reajustes ${formatarMoeda(limites.totalReajustesApostilamentos)})`}
                  </p>
                  <p>
                    Acréscimos acumulados:{" "}
                    <strong>
                      {limites.percentualAcrescimos.toLocaleString("pt-BR", {
                        maximumFractionDigits: 2,
                      })}
                      %
                    </strong>{" "}
                    (saldo até {limites.limiteAcrescimoPct}%:{" "}
                    {formatarMoeda(limites.saldoAcrescimoDisponivel)}) · Supressões:{" "}
                    <strong>
                      {limites.percentualSupressoes.toLocaleString("pt-BR", {
                        maximumFractionDigits: 2,
                      })}
                      %
                    </strong>
                  </p>
                  <p>Acréscimos e supressões são apurados separadamente, sem compensação (TCU).</p>
                </div>
              )}
              {isArp && (
                <p className="border-t pt-1.5 text-xs text-muted-foreground">
                  Ata de Registro de Preços: limite máximo de vigência de{" "}
                  <strong>
                    {limiteVigencia?.limiteData
                      ? formatarData(limiteVigencia.limiteData)
                      : "24 meses"}
                  </strong>{" "}
                  (art. 84) e vedação de acréscimo de quantitativos (Decreto nº 11.462/2023, art.
                  23).
                </p>
              )}
              {efeitos.length > 0 && previaValor !== 0 && (
                <p className="border-t pt-1.5">
                  Valor após a formalização (prévia):{" "}
                  <strong>{formatarMoeda(Number(props.contrato.total_value) + previaValor)}</strong>
                </p>
              )}
            </div>
          )}
          <Campo label="Número do termo *">
            <Input
              required
              maxLength={60}
              value={numero}
              onChange={(e) => setNumero(e.target.value)}
              placeholder="1º Termo Aditivo"
            />
          </Campo>
          <Campo label="Espécie / Tipo *">
            <Select
              value={tipo}
              onValueChange={(nextTipo) => {
                setTipo(nextTipo);
                setIsReforma(false);
                setSupressaoConsensual(false);
              }}
            >
              <SelectTrigger aria-label="Tipo do termo aditivo">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {tiposDisponiveis.map(([value, label]) => (
                  <SelectItem key={value} value={value}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
          {composto && (
            <fieldset className="grid gap-3 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">Efeitos do mesmo documento</legend>
              <p className="text-xs text-muted-foreground">
                Combine prorrogação, reajuste, acréscimo e supressão. Em elaboração, o efeito pode
                ficar parcial; os efeitos só são aplicados na formalização.
              </p>
              {AMENDMENT_EFFECT_KINDS.filter((kind) => !(isArp && kind === "acrescimo")).map(
                (kind) => (
                  <div key={kind} className="grid gap-2">
                    <label className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={efeitosSelecionados[kind]}
                        onChange={(event) =>
                          setEfeitosSelecionados((atual) => ({
                            ...atual,
                            [kind]: event.target.checked,
                          }))
                        }
                      />
                      {ROTULOS_TIPO_ADITIVO[kind]}
                    </label>
                    {efeitosSelecionados[kind] &&
                      (kind === "prorrogacao" ? (
                        <Campo
                          label={`Nova data final${limiteVigencia?.limiteData ? ` (teto legal: ${formatarData(limiteVigencia.limiteData)})` : ""}`}
                        >
                          <Input
                            type="date"
                            min={props.contrato?.end_date}
                            max={limiteVigencia?.limiteData ?? undefined}
                            value={novaData}
                            onChange={(e) => setNovaData(e.target.value)}
                            aria-label="Nova data final da prorrogação"
                          />
                        </Campo>
                      ) : (
                        campoValorEfeito(kind, `Valor — ${ROTULOS_TIPO_ADITIVO[kind]} (R$)`)
                      ))}
                  </div>
                ),
              )}
            </fieldset>
          )}
          {tipo === "prorrogacao" && (
            <Campo
              label={`Nova data final${limiteVigencia?.limiteData ? ` (teto legal: ${formatarData(limiteVigencia.limiteData)})` : ""}`}
            >
              <Input
                type="date"
                min={props.contrato?.end_date}
                max={limiteVigencia?.limiteData ?? undefined}
                value={novaData}
                onChange={(e) => setNovaData(e.target.value)}
              />
            </Campo>
          )}
          {temReajuste && props.contrato && (
            <ContractReadjustmentCalculator
              valorBase={Number(props.contrato.total_value)}
              onApply={(valorReajuste, memorialCalculo) => {
                setValores((atual) => ({
                  ...atual,
                  reajuste: valorReajuste.toFixed(2).replace(".", ","),
                }));
                setObservacoes((atual) =>
                  atual.trim() ? `${atual.trim()}\n\n${memorialCalculo}` : memorialCalculo,
                );
              }}
            />
          )}
          {precisaValor &&
            campoValorEfeito(
              tipo as "reajuste" | "acrescimo" | "supressao",
              tipo === "reajuste"
                ? "Valor do reajuste / repactuação (R$)"
                : "Valor da alteração (R$)",
            )}
          {temAcrescimo && (
            <label className="flex items-start gap-2 rounded-md border p-2.5 text-xs">
              <input
                type="checkbox"
                checked={isReforma}
                onChange={(event) => setIsReforma(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                O objeto refere-se especificamente a{" "}
                <strong>reforma de edifício ou equipamento</strong> (aplica o teto excepcional de
                50% do art. 125 da Lei nº 14.133/2021).
              </span>
            </label>
          )}
          {supressaoUltrapassa25 && (
            <label className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs">
              <input
                type="checkbox"
                checked={supressaoConsensual}
                onChange={(event) => setSupressaoConsensual(event.target.checked)}
                className="mt-0.5"
              />
              <span>
                A supressão acumulada supera 25%. Confirmo que há{" "}
                <strong>acordo consensual formal com a contratada</strong> (art. 124, II, da Lei nº
                14.133/2021).
              </span>
            </label>
          )}
          <Campo
            label={
              props.supportsDrafts
                ? "Data da assinatura (planejada enquanto em elaboração)"
                : "Data da assinatura *"
            }
          >
            <Input
              type="date"
              value={dataAssinatura}
              onChange={(event) => setDataAssinatura(event.target.value)}
            />
          </Campo>
          <Campo label="Justificativa técnica, fundamento legal e processo (mín. 10 caracteres ao formalizar)">
            <Textarea
              rows={3}
              maxLength={2000}
              value={observacoes}
              onChange={(event) => setObservacoes(event.target.value)}
              placeholder="Informe a justificativa motivada (art. 124), referência do processo e cláusula ou índice aplicado."
            />
          </Campo>
          <DialogFooter className="flex-wrap">
            <Button type="button" variant="outline" onClick={fechar} disabled={salvando}>
              Fechar
            </Button>
            {podeSalvarRascunho && (
              <Button
                type="button"
                variant="secondary"
                onClick={() => void salvarEmElaboracao()}
                disabled={salvando || !isOnline}
              >
                {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
                Salvar em elaboração
              </Button>
            )}
            <Button type="submit" disabled={salvando || !isOnline || !podeFormalizar}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              {editando || composto ? "Formalizar" : "Registrar formalizado"}
            </Button>
          </DialogFooter>
          {!podeFormalizar && (
            <p className="text-xs text-muted-foreground">
              Seu perfil não tem a permissão para{" "}
              {editando || composto
                ? "formalizar (amendments:update)"
                : "registrar (amendments:create)"}{" "}
              aditivos nesta Secretaria.
            </p>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Campo({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      {children}
    </div>
  );
}
