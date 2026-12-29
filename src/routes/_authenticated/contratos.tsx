import { RecordAiAction } from "@/components/ai/record-ai-action";
import { CounterValue } from "@/components/counter-value";
import { TestDataVisibilityToggle } from "@/components/test-data-visibility";
import { useTestDataVisibility } from "@/hooks/use-test-data-visibility";
import {
  hasExplicitTestMarker,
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
  Pencil,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ScrollText,
  Download,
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
import { carregarTodasAsPaginas, db, bancoNaoConfigurado } from "@/lib/db";
import { isMissingSchemaError } from "@/lib/schema-fallback";
import { syncContractQuotes } from "@/lib/contract-quote-sync";
import { camposContratoSubstituidos, sugerirDadosContrato } from "@/lib/contract-process-prefill";
import { useTenant } from "@/hooks/use-tenant";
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
    ...(isContractTab(search["aba"]) ? { aba: search["aba"] } : {}),
    ...(search["novo"] === "1" || search["novo"] === 1 ? { novo: 1 as const } : {}),
    ...(search["aditivo"] === "novo" ? { aditivo: "novo" as const } : {}),
    ...(search["renovacao"] === "1" || search["renovacao"] === 1 ? { renovacao: 1 as const } : {}),
    ...(search["saldo"] === "1" || search["saldo"] === 1 ? { saldo: 1 as const } : {}),
    ...(search["historico"] === "1" || search["historico"] === 1 ? { historico: 1 as const } : {}),
  }),
});

type ContractTab = "contratos" | "aditivos" | "renovacoes" | "fiscalizacao";

function isContractTab(value: unknown): value is ContractTab {
  return (
    value === "contratos" ||
    value === "aditivos" ||
    value === "renovacoes" ||
    value === "fiscalizacao"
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

type Aditivo = {
  id: string;
  contract_id: string;
  number: string;
  kind: string;
  new_end_date: string | null;
  value_change: number;
  notes: string | null;
  signed_at: string;
  created_at: string;
};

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
};

const corAlerta: Record<NivelAlerta, string> = {
  vencido: "bg-destructive text-destructive-foreground",
  "30": "bg-destructive/15 text-destructive border-destructive/30",
  "60": "bg-accent text-accent-foreground border-accent",
  "90": "bg-secondary text-secondary-foreground",
  "120": "bg-primary/10 text-primary border-primary/30",
  ok: "bg-muted text-muted-foreground",
};

function Contratos() {
  const {
    contrato: contratoParam,
    fornecedor: fornecedorParam,
    aba: abaParam,
    novo: novoParam,
    aditivo: aditivoParam,
    renovacao: renovacaoParam,
    saldo: saldoParam,
    historico: historicoParam,
  } = Route.useSearch();
  const navigateTab = Route.useNavigate();
  const { selecionado } = useTenant();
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
  const [empenhosAbertos, setEmpenhosAbertos] = useState<Record<string, boolean>>({});
  const [pncpExportAbertoId, setPncpExportAbertoId] = useState<string | null>(null);
  const [exportarCriticosSinais, setExportarCriticosSinais] = useState<Record<string, number>>({});
  const [saldoContratoId, setSaldoContratoId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [pendente, setPendente] = useState(false);
  const [novoAberto, setNovoAberto] = useState(false);
  const [contratoEditando, setContratoEditando] = useState<Contrato | null>(null);
  const [aditivoDe, setAditivoDe] = useState<ResumoContrato | null>(null);
  const [espelhoPncpContrato, setEspelhoPncpContrato] = useState<Contrato | null>(null);
  const [prorrogacaoDe, setProrrogacaoDe] = useState<Contrato | null>(null);
  const [filtro, setFiltro] = useState<"todos" | "alerta" | "irregular" | NivelAlerta>("todos");
  const [somenteMeus, setSomenteMeus] = useState(false);
  const [supplierFilter, setSupplierFilter] = useState("");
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
    !!supplierFilter ||
    !!contractFocusId;
  const temFiltroAtivoAditivos =
    busca.trim() !== "" || tipoAditivo !== "todos" || !!contractFocusId;
  const limparFiltrosContratos = () => {
    setContractFocusId("");
    setSupplierFilter("");
    setBusca("");
    setFiltro("todos");
    setSomenteMeus(false);
  };
  const limparFiltrosAditivos = () => {
    setContractFocusId("");
    setBusca("");
    setTipoAditivo("todos");
  };
  const [seletorAberto, setSeletorAberto] = useState(false);
  const [buscaContrato, setBuscaContrato] = useState("");

  useEffect(() => {
    setSeletorAberto(false);
    setNovoAberto(false);
    setContratoEditando(null);
    setContractFocusId("");
    setSupplierFilter("");
    setAditivoDe(null);
    setProrrogacaoDe(null);
    setBusca("");
    setBuscaContrato("");
    setFiltro("todos");
    setSomenteMeus(false);
    setTipoAditivo("todos");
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
    setErroMinutas(false);
    setEmpenhosIndisponiveis(false);
    setMinutasIndisponiveis(false);
    setDocsFornecedores([]);
    setHistoricosAbertos({});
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
        carregarTodasAsPaginas<ProcessoOpcao>((inicio, fim) =>
          db
            .from("procurement_processes")
            .select("id,number,title,description,modality")
            .eq("tenant_id", tenantId)
            .neq("status", "arquivado")
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<Aditivo>((inicio, fim) =>
          db
            .from("contract_amendments")
            .select(
              "id,contract_id,number,kind,new_end_date,value_change,notes,signed_at,created_at",
            )
            .eq("tenant_id", tenantId)
            .order("signed_at", { ascending: false })
            .order("id", { ascending: false })
            .range(inicio, fim),
        ),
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
        ).catch(() => []),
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
      setAditivos(aditivosRows);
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
    if (!novoParam && !contractId && !renovacao && !fornecedorParam) return;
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
      setContractFocusId("");
      setContratoEditando(null);
      setNovoAberto(true);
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
        if (abaParam === "fiscalizacao") setAba("fiscalizacao");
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
          if (saldoParam === 1) setSaldoContratoId(contrato.id);
        }
      }
    }
    const abaDestino = abaParam === "fiscalizacao" ? "fiscalizacao" : "contratos";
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
    contratoParam,
    abaParam,
    novoParam,
    aditivoParam,
    renovacaoParam,
    saldoParam,
    historicoParam,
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
  const aditivosDoContrato = porContrato.get(prorrogacaoDe?.id ?? "") ?? [];
  const loadingAtual = loading || !dadosTenantAtual;
  const erroAtual = dadosTenantAtual ? erro : null;
  const pendenteAtual = dadosTenantAtual && pendente;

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
      supplier: supplierFilter,
      contract: contractFocusId,
      excludeIds: showTestData ? [] : particaoContratos.testRecords.map((item) => item.id),
    },
  );
  const exibidos = paginaContratos.rows;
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
    { header: "Assinatura", value: ({ item }) => item.signed_at },
    { header: "Nova vigência", value: ({ item }) => item.new_end_date ?? "" },
    { header: "Alteração de valor", value: ({ item }) => Number(item.value_change) },
    { header: "Justificativa", value: ({ item }) => item.notes ?? "" },
  ];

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
                rows: vinculados,
                loadRows: paginaAditivos.exportRows,
                disabled: loadingAtual || pendenteAtual || !!erroAtual,
              } as never,
            ]}
          />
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
        </div>
      </div>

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
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 w-full max-w-lg">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            data-page-search=""
            aria-keyshortcuts="Control+/ Meta+/"
            aria-label={aba === "aditivos" ? "Pesquisar aditivos" : "Pesquisar contratos"}
            placeholder={
              aba !== "aditivos"
                ? "Número, fornecedor, objeto, processo ou responsável"
                : "Número do aditivo, contrato, fornecedor ou justificativa"
            }
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
          />
        </div>
        {((aba === "contratos" && temFiltroAtivoContratos) ||
          (aba === "aditivos" && temFiltroAtivoAditivos)) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={aba === "contratos" ? limparFiltrosContratos : limparFiltrosAditivos}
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

      {aba === "fiscalizacao" ? (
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
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {loadingAtual
              ? [1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-24 rounded-2xl" />)
              : (["vencido", "30", "60", "90", "120"] as NivelAlerta[]).map((n) => {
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
                : !pendenteAtual && !erroAtual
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
                        !c.inspector_user_id &&
                        !c.inspector_name?.trim() && (
                          <Badge
                            variant="outline"
                            className="border-destructive/30 text-destructive"
                          >
                            Sem fiscal (Art. 117)
                          </Badge>
                        )}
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
                      <span>Gestor: {c.manager_name || "—"}</span>
                      <span>
                        Fiscal: {c.inspector_name || "—"}
                        {c.ordinance ? ` (Portaria ${c.ordinance})` : ""}
                      </span>
                    </div>
                    {c.nivel !== "ok" && (
                      <p className="rounded-md bg-muted px-3 py-2 text-foreground">
                        {ORIENTACAO_ALERTA[c.nivel]}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-2">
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
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={c.status === "arquivado" || c.status === "rescindido"}
                        aria-label={`Registrar aditivo — ${c.instrument_type === "ata_registro_precos" ? "Ata" : "Contrato"} ${c.number}`}
                        onClick={() => setAditivoDe(c)}
                      >
                        <FilePlus2 className="h-4 w-4" /> Registrar aditivo
                      </Button>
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
                            onSelect={() =>
                              setExportarCriticosSinais((atual) => ({
                                ...atual,
                                [c.id]: (atual[c.id] ?? 0) + 1,
                              }))
                            }
                          >
                            Itens críticos (CSV)
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => setPncpExportAbertoId(c.id)}>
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
                          amendments: (porContrato.get(c.id) ?? []).map((item) => ({
                            id: item.id,
                            number: item.number,
                            kind: item.kind,
                            signed_at: item.signed_at,
                            new_end_date: item.new_end_date,
                            value_change: Number(item.value_change),
                            notes: item.notes,
                          })),
                        }}
                      />
                    </div>
                    <ContractFinancialBalancePanel
                      tenantId={selecionado.id}
                      contract={c}
                      amendments={porContrato.get(c.id) ?? []}
                      commitments={empenhos.filter((item) => item.contract_id === c.id)}
                      loading={loadingAtual}
                      error={erroEmpenhos}
                      unavailable={empenhosIndisponiveis}
                      onChanged={carregar}
                      forceOpen={empenhosAbertos[c.id] === true}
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
                            {(porContrato.get(c.id) ?? []).map((item) => (
                              <li key={item.id} className="border-l-2 border-primary/30 pl-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <p className="text-sm font-medium">{item.number}</p>
                                  <Badge variant="outline">
                                    {rotuloTipoAditivo[item.kind] ?? item.kind}
                                  </Badge>
                                </div>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {formatarData(item.signed_at)}
                                  {item.new_end_date
                                    ? ` · Nova vigência até ${formatarData(item.new_end_date)}`
                                    : ""}
                                  {Number(item.value_change) !== 0
                                    ? ` · Alteração: ${formatarMoeda(Number(item.value_change))}`
                                    : ""}
                                </p>
                                {item.notes && (
                                  <p className="mt-1 whitespace-pre-wrap text-sm">{item.notes}</p>
                                )}
                              </li>
                            ))}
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
                Consulte alterações formalizadas e os contratos vinculados.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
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
              {paginaAditivos.rows.map(({ item, contrato }) => (
                <Card key={item.id}>
                  <CardContent className="space-y-3 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{item.number}</p>
                        <p className="text-sm text-muted-foreground">
                          Contrato {contrato.number} · {nomeFornecedor(contrato.supplier_id)}
                        </p>
                      </div>
                      <Badge variant="outline">{rotuloTipoAditivo[item.kind] ?? item.kind}</Badge>
                    </div>
                    <div className="grid gap-2 text-sm sm:grid-cols-3">
                      <span>Assinatura: {formatarData(item.signed_at)}</span>
                      <span>
                        Nova vigência: {item.new_end_date ? formatarData(item.new_end_date) : "—"}
                      </span>
                      <span>Alteração: {formatarMoeda(Number(item.value_change))}</span>
                    </div>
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
                          ) : (
                            <Button
                              size="sm"
                              asChild
                              disabled={erroMinutas || minutasIndisponiveis}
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
              ))}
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

      <NovoContrato
        aberto={novoAberto}
        contrato={contratoEditando}
        hasAditivos={!!contratoEditando && porContrato.has(contratoEditando.id)}
        onFechar={() => {
          setNovoAberto(false);
          setContratoEditando(null);
        }}
        tenantId={selecionado.id}
        userId={session?.user.id ?? ""}
        fornecedores={fornecedoresAtuais}
        initialSupplierId={supplierFilter}
        processos={processosAtuais}
        onSalvo={carregar}
      />
      {aditivoDe && dadosTenantAtual && session?.user.id && (
        <NovoAditivo
          key={`${selecionado.id}:${session.user.id}:${aditivoDe.id}`}
          contrato={aditivoDe}
          aditivosContrato={porContrato.get(aditivoDe.id) ?? []}
          fichaFornecedor={
            aditivoDe.supplier_id ? (fichaPorFornecedor.get(aditivoDe.supplier_id) ?? null) : null
          }
          onFechar={() => {
            if (
              scopeRef.current.tenantId === selecionado.id &&
              scopeRef.current.userId === session.user.id
            )
              setAditivoDe(null);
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
    setF((current) => ({ ...current, process_id, object }));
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
        : { ...CONTRATO_FORM_VAZIO, supplier_id: props.initialSupplierId },
    );
  }, [props.aberto, props.contrato, props.initialSupplierId]);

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
        manager_name: f.manager_name.trim() || null,
        ...((f.manager_user_id || props.contrato?.manager_user_id) && {
          manager_user_id: f.manager_user_id || null,
        }),
        inspector_name: f.inspector_name.trim() || null,
        ...((f.inspector_user_id || props.contrato?.inspector_user_id) && {
          inspector_user_id: f.inspector_user_id || null,
        }),
        ordinance: f.ordinance.trim() || null,
        status: f.status,
        notes: f.notes.trim() || null,
        updated_by: props.userId,
      };

      if (props.contrato) {
        const { data: updated, error } = await db
          .from("contracts")
          .update(dadosContrato)
          .eq("tenant_id", props.tenantId)
          .eq("id", props.contrato.id)
          .select("id")
          .maybeSingle();
        if (error) {
          toast.error(error.message);
          return;
        }
        if (!updated) {
          toast.error("Contrato não encontrado ou sem permissão para atualização.");
          return;
        }
        toast.success("Contrato atualizado. As alterações foram registradas no histórico.");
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
  aditivosContrato: Array<AditivoHistoricoInput & { number: string }>;
  fichaFornecedor?: FichaConformidadeFornecedor | null | undefined;
  onFechar: () => void;
  tenantId: string;
  userId: string;
  onSalvo: () => void;
}) {
  const [numero, setNumero] = useState(() => sugerirProximoNumeroAditivo(props.aditivosContrato));
  const [tipo, setTipo] = useState("prorrogacao");
  const [novaData, setNovaData] = useState("");
  const [dataAssinatura, setDataAssinatura] = useState(() => dataHojeLocalISO());
  const [valor, setValor] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [isReforma, setIsReforma] = useState(false);
  const [supressaoConsensual, setSupressaoConsensual] = useState(false);
  const [salvando, setSalvando] = useState(false);

  const hoje = dataHojeLocalISO();
  const isArp = props.contrato?.instrument_type === "ata_registro_precos";

  // A parent refresh must not reset a term while the user is entering it.
  // The dialog is keyed by tenant, user and contract, so each opening has its own state.
  const inicial = useRef({ numero, dataAssinatura });
  const operacaoRef = useRef(false);
  const registradoRef = useRef(false);
  const contratoId = props.contrato?.id ?? "";
  const rascunho = useMemo(
    () => ({
      numero,
      tipo,
      novaData,
      dataAssinatura,
      valor,
      observacoes,
      isReforma,
      supressaoConsensual,
    }),
    [numero, tipo, novaData, dataAssinatura, valor, observacoes, isReforma, supressaoConsensual],
  );
  const alterado =
    numero !== inicial.current.numero ||
    tipo !== "prorrogacao" ||
    !!novaData ||
    dataAssinatura !== inicial.current.dataAssinatura ||
    !!valor ||
    !!observacoes ||
    isReforma ||
    supressaoConsensual;
  const draftData = useMemo(
    () =>
      alterado
        ? rascunho
        : {
            numero: "",
            tipo: "",
            novaData: "",
            dataAssinatura: "",
            valor: "",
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
      formId: "novo_aditivo",
      entityId: contratoId,
      currentData: draftData,
      debounceMs: 250,
      onRestore: (data) => {
        setNumero(data.numero);
        setTipo(data.tipo);
        setNovaData(data.novaData);
        setDataAssinatura(data.dataAssinatura);
        setValor(data.valor);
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
        saveDraft(props.tenantId, props.userId, "novo_aditivo", atual.rascunho, contratoId);
      }
    };
    window.addEventListener("pagehide", persist);
    return () => {
      window.removeEventListener("pagehide", persist);
      persist();
    };
  }, [props.tenantId, props.userId, contratoId]);

  function preservarRascunho() {
    if (!alterado) return true;
    if (saveDraft(props.tenantId, props.userId, "novo_aditivo", rascunho, contratoId)) return true;
    return window.confirm("Não foi possível guardar o rascunho neste navegador. Deseja sair?");
  }

  function fechar() {
    if (!operacaoRef.current && preservarRascunho()) props.onFechar();
  }

  const valorNumerico = valor.trim() ? numeroDecimal(valor) : Number.NaN;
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

  const supressaoUltrapassa25 =
    tipo === "supressao" &&
    !!limites?.baseValida &&
    Number.isFinite(valorNumerico) &&
    valorNumerico > 0 &&
    limites.totalSupressoesAbs + valorNumerico > limites.valorMaximoSupressaoUnilateral + 0.01;

  const precisaValor = tipo === "acrescimo" || tipo === "supressao" || tipo === "reajuste";

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!props.contrato || salvando || operacaoRef.current || !isOnline) return;
    if (!props.userId) {
      toast.error("Não foi possível identificar o usuário da sessão.");
      return;
    }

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
      setNumero("");
      setNovaData("");
      setDataAssinatura(dataHojeLocalISO());
      setValor("");
      setObservacoes("");
      setIsReforma(false);
      setSupressaoConsensual(false);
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
    ([value]) => !(isArp && value === "acrescimo"),
  );

  return (
    <Dialog open={!!props.contrato} onOpenChange={(open) => !open && fechar()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            Termo aditivo / Apostilamento — {isArp ? "Ata" : "Contrato"} {props.contrato?.number}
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
              {precisaValor && Number.isFinite(valorNumerico) && valorNumerico > 0 && (
                <p className="border-t pt-1.5">
                  Valor após a alteração (prévia):{" "}
                  <strong>
                    {formatarMoeda(
                      Number(props.contrato.total_value) +
                        (tipo === "supressao" ? -1 : 1) * valorNumerico,
                    )}
                  </strong>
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
          {tipo === "prorrogacao" && (
            <Campo
              label={`Nova data final *${limiteVigencia?.limiteData ? ` (teto legal: ${formatarData(limiteVigencia.limiteData)})` : ""}`}
            >
              <Input
                type="date"
                required
                min={props.contrato?.end_date}
                max={limiteVigencia?.limiteData ?? undefined}
                value={novaData}
                onChange={(e) => setNovaData(e.target.value)}
              />
            </Campo>
          )}
          {tipo === "reajuste" && props.contrato && (
            <ContractReadjustmentCalculator
              valorBase={Number(props.contrato.total_value)}
              onApply={(valorReajuste, memorialCalculo) => {
                setValor(valorReajuste.toFixed(2).replace(".", ","));
                setObservacoes((atual) =>
                  atual.trim() ? `${atual.trim()}\n\n${memorialCalculo}` : memorialCalculo,
                );
              }}
            />
          )}
          {precisaValor && (
            <Campo
              label={
                tipo === "reajuste"
                  ? "Valor do reajuste / repactuação (R$) *"
                  : "Valor da alteração (R$) *"
              }
            >
              <Input
                required
                inputMode="decimal"
                value={valor}
                onChange={(e) => setValor(e.target.value)}
              />
            </Campo>
          )}
          {tipo === "acrescimo" && (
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
          <Campo label="Data da assinatura *">
            <Input
              type="date"
              required
              max={hoje}
              value={dataAssinatura}
              onChange={(event) => setDataAssinatura(event.target.value)}
            />
          </Campo>
          <Campo label="Justificativa técnica, fundamento legal e processo (mín. 10 caracteres) *">
            <Textarea
              rows={3}
              required
              minLength={10}
              maxLength={2000}
              value={observacoes}
              onChange={(event) => setObservacoes(event.target.value)}
              placeholder="Informe a justificativa motivada (art. 124), referência do processo e cláusula ou índice aplicado."
            />
          </Campo>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={fechar} disabled={salvando}>
              Cancelar
            </Button>
            <Button type="submit" disabled={salvando || !isOnline}>
              {salvando && <Loader2 className="h-4 w-4 animate-spin" />}
              Registrar
            </Button>
          </DialogFooter>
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
