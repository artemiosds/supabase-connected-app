import { RecordAiAction } from "@/components/ai/record-ai-action";
import { CounterValue } from "@/components/counter-value";
import { TestDataVisibilityToggle } from "@/components/test-data-visibility";
import { useTestDataVisibility } from "@/hooks/use-test-data-visibility";
import {
  isTestContract,
  isTestSupplier,
  partitionTestData,
  testSupplierIdSet,
} from "@/lib/test-data-visibility";
import { supplierPrefill } from "@/lib/supplier-prefill";
import { useServerPage } from "@/hooks/use-server-page";
import { useSupplierOptions } from "@/hooks/use-supplier-options";
import { usePageDetails } from "@/hooks/use-page-details";
import { ListPagination } from "@/components/list-pagination";
import { SupplierStateCity } from "@/components/supplier-address";
import { lookupCep, normalizeCep } from "@/lib/cep";
import { classifySupplierCnae } from "@/lib/supplier-cnae-classifier";
import {
  parseSupplierVerification,
  serializeSupplierVerification,
  type SupplierVerification,
} from "@/lib/supplier-verification";
import { SupplierProfile } from "@/components/supplier-profile";
import { clearSupplierAutofill, fillEmptySupplierFields } from "@/lib/supplier-autofill";
import { createFileRoute, Link } from "@tanstack/react-router";
import { formatarMoeda } from "@/lib/contratacao";
import { calculateSupplierFinancialBalance } from "@/lib/contract-financial-balance";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  Check,
  CheckCircle2,
  Download,
  ContactRound,
  ExternalLink,
  FileDown,
  FileText,
  History,
  Loader2,
  Pencil,
  Plus,
  Scale,
  Search,
  ShieldCheck,
  WandSparkles,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ReportExportActions } from "@/components/reports/report-export-actions";
import { FichaFornecedor } from "@/components/suppliers/supplier-profile";
import { SupplierSanctionDosimetryForm } from "@/components/suppliers/supplier-sanction-dosimetry-form";
import { MonitoramentoDocumentalFornecedores } from "@/components/suppliers/supplier-document-monitor";
import type { CsvColumn } from "@/lib/csv-export";
import { carregarTodasAsPaginas, db, bancoNaoConfigurado } from "@/lib/db";
import { isMissingSchemaError } from "@/lib/schema-fallback";
import { mensagemConflitoEdicao } from "@/lib/optimistic-lock";
import { useTenant } from "@/hooks/use-tenant";
import { useAuth } from "@/hooks/use-auth";
import { useFormDraft } from "@/hooks/use-form-draft";
import { OfflineDraftBanner } from "@/components/common/offline-draft-banner";
import { formatarCnpj, normalizarCnpj, validarCnpj } from "@/lib/cnpj";
import {
  downloadComprovanteCadastralDocx,
  downloadComprovanteCadastralPdf,
} from "@/lib/supplier-cnpj-comprovante-pdf";
import { validarInscricaoEstadual } from "@/lib/inscricao-estadual";
import {
  cnpjDivergente,
  mapCnpjProvider,
  type CnpjLookupData,
} from "../../../supabase/functions/_shared/cnpj-mapping.ts";
import type { Tables, TablesInsert } from "@/integrations/supabase/types";
import { getSanctionDisplayStatus, isSanctionCurrentlyEffective } from "@/lib/supplier-sanctions";
import { baixarCsvHistoricoSancoes } from "@/lib/supplier-sanctions-csv-export";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_authenticated/fornecedores")({
  head: () => ({
    meta: [
      { title: "Fornecedores — Primus Gestão" },
      {
        name: "description",
        content: "Cadastro e consulta de fornecedores da Secretaria selecionada.",
      },
    ],
  }),
  component: Fornecedores,
  validateSearch: (search: Record<string, unknown>) => ({
    ...(typeof search["fornecedor"] === "string" && search["fornecedor"].length > 0
      ? { fornecedor: search["fornecedor"] }
      : {}),
    ...(search["ficha"] === "1" || search["ficha"] === 1 ? { ficha: 1 as const } : {}),
    ...(search["voltar"] === "pendencias" ? { voltar: "pendencias" as const } : {}),
    ...(search["consulta"] === "cnpj" ? { consulta: "cnpj" as const } : {}),
    ...(search["consulta"] === "cnpj" && typeof search["preenchimento"] === "string"
      ? { preenchimento: search["preenchimento"] }
      : {}),
  }),
});

type Fornecedor = Tables<"suppliers">;
type ResumoFornecedor = Pick<
  Fornecedor,
  "id" | "tenant_id" | "legal_name" | "trade_name" | "cnpj" | "status" | "category" | "updated_at"
>;
type SancaoFornecedor = Tables<"supplier_sanctions">;
type ResumoSancaoFornecedor = Pick<
  SancaoFornecedor,
  "id" | "supplier_id" | "start_date" | "end_date" | "status"
>;
type Categoria =
  | "medicamentos"
  | "materiais_hospitalares"
  | "equipamentos"
  | "servicos"
  | "alimentacao"
  | "transporte"
  | "outros";

type Capacidades = {
  can_view: boolean;
  can_create: boolean;
  can_update: boolean;
  can_deactivate: boolean;
};

type FormularioFornecedor = {
  automaticFields: string[];
  cnpj: string;
  legal_name: string;
  trade_name: string;
  category: Categoria;
  contact_name: string;
  contact_phone: string;
  contact_email: string;
  website: string;
  postal_code: string;
  street: string;
  street_number: string;
  complement: string;
  neighborhood: string;
  city: string;
  state: string;
  inscricao_estadual: string;
  notes: string;
};

const FORMULARIO_VAZIO: FormularioFornecedor = {
  automaticFields: [],
  cnpj: "",
  legal_name: "",
  trade_name: "",
  category: "outros",
  contact_name: "",
  contact_phone: "",
  contact_email: "",
  website: "",
  postal_code: "",
  street: "",
  street_number: "",
  complement: "",
  neighborhood: "",
  city: "",
  state: "",
  inscricao_estadual: "",
  notes: "",
};

const CATEGORIAS: { value: Categoria; label: string }[] = [
  { value: "medicamentos", label: "Medicamentos" },
  { value: "materiais_hospitalares", label: "Materiais hospitalares" },
  { value: "equipamentos", label: "Equipamentos" },
  { value: "servicos", label: "Serviços" },
  { value: "alimentacao", label: "Alimentação" },
  { value: "transporte", label: "Transporte" },
  { value: "outros", label: "Outros" },
];

function Fornecedores() {
  const {
    fornecedor: fornecedorParam,
    ficha: fichaParam,
    consulta: consultaParam,
    preenchimento,
  } = Route.useSearch();
  const navigateShortcut = Route.useNavigate();
  const fornecedorParamRef = useRef<string | null>(null);
  const { selecionado, bancoPendente } = useTenant();
  const { session } = useAuth();
  const { clearOptions } = useSupplierOptions(session?.user.id);
  const [fornecedores, setFornecedores] = useState<ResumoFornecedor[]>([]);
  const { showTestData, setShowTestData } = useTestDataVisibility();
  const [tenantCarregadoId, setTenantCarregadoId] = useState<string | null>(null);
  const [capacidades, setCapacidades] = useState<Capacidades>({
    can_view: false,
    can_create: false,
    can_update: false,
    can_deactivate: false,
  });
  const [profileId, setProfileId] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState<"todos" | "active" | "inactive">("todos");
  const [filtroCategoria, setFiltroCategoria] = useState<"todas" | Categoria>("todas");
  const [loading, setLoading] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState(false);
  const [editando, setEditando] = useState<Fornecedor | null>(null);
  const [formulario, setFormulario] = useState<FormularioFornecedor>(FORMULARIO_VAZIO);
  const [verification, setVerification] = useState<SupplierVerification | null>(null);
  const [comparison, setComparison] = useState<CnpjLookupData | null>(null);
  const [chosenFields, setChosenFields] = useState<string[]>([]);
  const [cepStatus, setCepStatus] = useState("");
  const cepRequest = useRef(0);
  const [consultandoCnpj, setConsultandoCnpj] = useState(false);
  const [consultaCnpj, setConsultaCnpj] = useState<CnpjLookupData | null>(null);
  const [baixandoComprovanteCnpj, setBaixandoComprovanteCnpj] = useState<"pdf" | "docx" | null>(
    null,
  );
  const consultaCnpjRef = useRef(0);
  const ultimoCnpjConsultadoRef = useRef("");
  const [resumosSancoes, setResumosSancoes] = useState<ResumoSancaoFornecedor[]>([]);
  const [saldoBruto, setSaldoBruto] = useState<{
    contratos: Array<{
      id: string;
      supplier_id: string | null;
      number: string;
      object: string | null;
      total_value: number;
      status: string;
    }>;
    empenhos: Array<{ contract_id: string; amount: number; status: string }>;
  }>({ contratos: [], empenhos: [] });
  const [somenteComContrato, setSomenteComContrato] = useState(false);
  const [saldoIndisponivel, setSaldoIndisponivel] = useState<"migration" | "error" | null>(null);
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [fornecedorSancoes, setFornecedorSancoes] = useState<Fornecedor | null>(null);
  const [sancoesAberto, setSancoesAberto] = useState(false);
  const [dosimetriaAberta, setDosimetriaAberta] = useState(false);
  const [baixandoSancaoId, setBaixandoSancaoId] = useState<string | null>(null);
  const [sancoes, setSancoes] = useState<SancaoFornecedor[]>([]);
  const [sancaoRevogando, setSancaoRevogando] = useState<SancaoFornecedor | null>(null);
  const [carregandoSancoes, setCarregandoSancoes] = useState(false);
  const [salvandoSancao, setSalvandoSancao] = useState(false);
  const contextoSancoesRef = useRef({ tenantId: selecionado?.id, userId: session?.user.id });
  contextoSancoesRef.current = { tenantId: selecionado?.id, userId: session?.user.id };
  const requisicaoSancoesRef = useRef(0);
  const [escopoSancoesCarregado, setEscopoSancoesCarregado] = useState<string | null>(null);
  const escopoSancoes = JSON.stringify([selecionado?.id, session?.user.id, fornecedorSancoes?.id]);
  const [formSancao, setFormSancao] = useState({
    measure: "",
    reason: "",
    legal_basis: "",
    reference_number: "",
    start_date: "",
    end_date: "",
  });

  const requisicaoRef = useRef(0);

  const formId = editando ? `editar_fornecedor_${editando.id}` : "novo_fornecedor";
  const { isOnline, draftAvailable, lastSavedAt, restoreDraft, discardDraft, clearDraft } =
    useFormDraft({
      tenantId: aberto && selecionado?.id ? selecionado.id : "",
      userId: aberto && session?.user?.id ? session.user.id : "",
      formId,
      currentData: formulario as unknown as Record<string, unknown>,
      onRestore: (recuperado) => {
        setFormulario(recuperado as unknown as FormularioFornecedor);
        toast.info("Rascunho do fornecedor recuperado com sucesso.");
      },
    });

  const carregar = useCallback(async () => {
    const requisicaoAtual = ++requisicaoRef.current;
    const tenantId = selecionado?.id;
    setTenantCarregadoId(null);
    setFornecedores([]);
    setFichaId(null);
    setResumosSancoes([]);
    setSaldoBruto({ contratos: [], empenhos: [] });
    setCapacidades({
      can_view: false,
      can_create: false,
      can_update: false,
      can_deactivate: false,
    });
    setErro(null);

    if (!tenantId) {
      setTenantCarregadoId(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setSaldoIndisponivel(null);
    try {
      const { data: permissoes, error: erroPermissoes } = await db.rpc(
        "get_supplier_capabilities",
        { p_tenant_id: tenantId },
      );
      if (erroPermissoes) throw erroPermissoes;
      if (requisicaoAtual !== requisicaoRef.current) return;
      const acesso = permissoes?.[0] ?? {
        can_view: false,
        can_create: false,
        can_update: false,
        can_deactivate: false,
      };
      setCapacidades(acesso);

      if (!acesso.can_view) {
        setFornecedores([]);
        setTenantCarregadoId(tenantId);
        return;
      }

      const [todosFornecedores, todosResumos, contratosVigentes, empenhos] = await Promise.all([
        carregarTodasAsPaginas<ResumoFornecedor>((inicio, fim) =>
          db
            .from("suppliers")
            .select("id,tenant_id,legal_name,trade_name,cnpj,status,category,updated_at")
            .eq("tenant_id", tenantId)
            .order("legal_name")
            .order("id")
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<ResumoSancaoFornecedor>((inicio, fim) =>
          db
            .from("supplier_sanctions")
            .select("id,supplier_id,start_date,end_date,status")
            .eq("tenant_id", tenantId)
            .order("start_date", { ascending: false })
            .order("supplier_id")
            .order("id")
            .range(inicio, fim),
        ).catch(() => []),
        carregarTodasAsPaginas<{
          id: string;
          supplier_id: string | null;
          number: string;
          object: string | null;
          total_value: number;
          status: string;
        }>((inicio, fim) =>
          db
            .from("contracts")
            .select("id,supplier_id,number,object,total_value,status")
            .eq("tenant_id", tenantId)
            .eq("status", "vigente")
            .not("supplier_id", "is", null)
            .order("id")
            .range(inicio, fim),
        ).catch(() => []),
        carregarTodasAsPaginas<{ contract_id: string; amount: number; status: string }>(
          (inicio, fim) =>
            db
              .from("contract_commitments")
              .select("contract_id,amount,status")
              .eq("tenant_id", tenantId)
              .order("id")
              .range(inicio, fim),
        ).catch((error) => {
          setSaldoIndisponivel(
            isMissingSchemaError(error, ["contract_commitments"]) ? "migration" : "error",
          );
          return [] as { contract_id: string; amount: number; status: string }[];
        }),
      ]);
      if (requisicaoAtual !== requisicaoRef.current) return;
      setFornecedores(todosFornecedores);
      setResumosSancoes(todosResumos);
      setSaldoBruto({ contratos: contratosVigentes, empenhos });
      setTenantCarregadoId(tenantId);
    } catch (e) {
      if (requisicaoAtual !== requisicaoRef.current) return;
      const mensagem = e instanceof Error ? e.message : String(e);
      setFornecedores([]);
      if (bancoNaoConfigurado(mensagem)) {
        setErro(
          "A estrutura de fornecedores ainda não está disponível. Atualize a página em instantes.",
        );
      } else {
        setErro(mensagem);
      }
      setTenantCarregadoId(tenantId);
    } finally {
      if (requisicaoAtual === requisicaoRef.current) setLoading(false);
    }
  }, [selecionado?.id]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  useEffect(() => {
    if (!fornecedorParam) {
      fornecedorParamRef.current = null;
      return;
    }
    if (fornecedorParamRef.current === fornecedorParam) return;
    const encontrado = fornecedores.find(
      (fornecedor) => fornecedor.id === fornecedorParam && fornecedor.tenant_id === selecionado?.id,
    );
    if (encontrado) {
      if (isTestSupplier(encontrado)) setShowTestData(true);
      fornecedorParamRef.current = fornecedorParam;
      if (fichaParam === 1) setFichaId(encontrado.id);
      else setProfileId(encontrado.id);
      void navigateShortcut({
        search: ({ fornecedor: _fornecedor, ficha: _ficha, ...previous }) => previous,
        replace: true,
      });
    }
  }, [
    fornecedorParam,
    fichaParam,
    fornecedores,
    selecionado?.id,
    navigateShortcut,
    setShowTestData,
  ]);

  const filtrosAtivos =
    !!busca.trim() || filtroStatus !== "todos" || filtroCategoria !== "todas" || somenteComContrato;

  function limparFiltros() {
    setBusca("");
    setFiltroStatus("todos");
    setFiltroCategoria("todas");
    setSomenteComContrato(false);
  }

  const contratosPorFornecedor = useMemo(() => {
    const idsTeste = testSupplierIdSet(fornecedores);
    const map: Record<
      string,
      {
        count: number;
        total: number;
        committed: number;
        available: number | null;
        incomplete: number;
      }
    > = {};
    const porFornecedor = new Map<string, typeof saldoBruto.contratos>();
    for (const c of saldoBruto.contratos) {
      if (!c.supplier_id) continue;
      if (!showTestData && isTestContract(c, idsTeste)) continue;
      porFornecedor.set(c.supplier_id, [...(porFornecedor.get(c.supplier_id) ?? []), c]);
    }
    for (const [supplierId, contratos] of porFornecedor) {
      const saldo = calculateSupplierFinancialBalance(
        contratos.map((c) => ({
          status: c.status,
          currentContractValue: Number(c.total_value || 0),
          commitments: saldoBruto.empenhos.filter((item) => item.contract_id === c.id),
        })),
      );
      map[supplierId] = {
        count: saldo.activeContracts,
        total: saldo.contractedValue,
        committed: saldo.committedValue,
        available: saldo.availableValue,
        incomplete: saldo.incompleteContracts,
      };
    }
    return map;
  }, [saldoBruto, fornecedores, showTestData]);
  const particaoTeste = partitionTestData(fornecedores, isTestSupplier);
  const fornecedoresVisiveis = showTestData ? fornecedores : particaoTeste.visible;
  const paginaFornecedores = useServerPage(
    fornecedoresVisiveis,
    capacidades.can_view && tenantCarregadoId === selecionado?.id ? selecionado?.id : undefined,
    session?.user.id,
    busca,
    {
      table: "suppliers",
      status: filtroStatus,
      category: filtroCategoria,
      contracted: somenteComContrato,
      // Segregação na consulta paginada: página, total e exportação fecham.
      excludeIds: showTestData ? [] : particaoTeste.testRecords.map((item) => item.id),
    },
  );

  const detalhes = usePageDetails<Fornecedor>({
    resource: "suppliers",
    tenantId:
      capacidades.can_view && tenantCarregadoId === selecionado?.id ? selecionado?.id : undefined,
    userId: session?.user.id,
    rows: paginaFornecedores.rows,
    selected: fornecedores.find((row) => row.id === (fichaId ?? profileId)),
    read: (tenant, ids, signal) =>
      db.from("suppliers").select("*").eq("tenant_id", tenant).in("id", ids).abortSignal(signal),
  });
  const profile = detalhes.data?.get(profileId ?? "");
  const fornecedorFicha = detalhes.data?.get(fichaId ?? "") ?? null;
  const visiveis = paginaFornecedores.rows.flatMap((row) => {
    const registro = detalhes.data?.get(row.id);
    return registro ? [registro] : [];
  });

  function abrirNovo() {
    consultaCnpjRef.current += 1;
    ultimoCnpjConsultadoRef.current = "";
    setConsultandoCnpj(false);
    setEditando(null);
    setVerification(null);
    setComparison(null);
    setFormulario(FORMULARIO_VAZIO);
    setConsultaCnpj(null);
    setAberto(true);
  }

  useEffect(() => {
    if (loading || !selecionado?.id || tenantCarregadoId !== selecionado.id) return;
    if (consultaParam !== "cnpj") return;
    const value = supplierPrefill(selecionado.id, preenchimento);
    const existing = value
      ? fornecedores.find((row) => normalizarCnpj(row.cnpj) === normalizarCnpj(value))
      : undefined;
    if (existing) {
      setProfileId(existing.id);
    } else if (capacidades.can_create) {
      abrirNovo();
      if (value) setFormulario({ ...FORMULARIO_VAZIO, cnpj: value });
    } else {
      toast.error("Seu perfil não possui permissão para iniciar a consulta pelo cadastro.");
    }
    void navigateShortcut({
      search: ({ consulta: _consulta, preenchimento: _key, ...previous }) => previous,
      replace: true,
    });
  }, [
    loading,
    selecionado?.id,
    tenantCarregadoId,
    capacidades.can_create,
    consultaParam,
    preenchimento,
    fornecedores,
    navigateShortcut,
  ]);

  function abrirEdicao(fornecedor: Fornecedor) {
    consultaCnpjRef.current += 1;
    ultimoCnpjConsultadoRef.current = "";
    setConsultandoCnpj(false);
    setConsultaCnpj(null);
    setEditando(fornecedor);
    setVerification(parseSupplierVerification(fornecedor.notes).verification);
    setComparison(null);
    setFormulario({
      automaticFields: [],
      cnpj: formatarCnpj(fornecedor.cnpj),
      legal_name: fornecedor.legal_name,
      trade_name: fornecedor.trade_name ?? "",
      category: fornecedor.category as Categoria,
      contact_name: fornecedor.contact_name ?? "",
      contact_phone: fornecedor.contact_phone ?? "",
      contact_email: fornecedor.contact_email ?? "",
      website: fornecedor.website ?? "",
      postal_code: fornecedor.postal_code ?? "",
      street: fornecedor.street ?? "",
      street_number: fornecedor.street_number ?? "",
      complement: fornecedor.complement ?? "",
      neighborhood: fornecedor.neighborhood ?? "",
      city: fornecedor.city ?? "",
      state: fornecedor.state ?? "",
      inscricao_estadual: "",
      notes: parseSupplierVerification(fornecedor.notes).notes,
    });
    setAberto(true);
  }

  function atualizarCampo<K extends keyof FormularioFornecedor>(
    campo: K,
    valor: FormularioFornecedor[K],
  ) {
    if (campo === "postal_code") cepRequest.current += 1;
    if (campo === "cnpj") {
      setVerification(null);
      setComparison(null);
      // Invalida qualquer consulta anterior assim que o usuário altera o documento.
      // Isso evita que uma resposta atrasada exiba sucesso para um CNPJ diferente.
      consultaCnpjRef.current += 1;
      ultimoCnpjConsultadoRef.current = "";
      setConsultandoCnpj(false);
      setConsultaCnpj(null);
    }
    setFormulario((atual) => {
      if (
        campo === "postal_code" &&
        normalizeCep(String(valor)) !== normalizeCep(atual.postal_code)
      ) {
        const addressFields = ["street", "neighborhood", "city", "state"];
        const next = {
          ...atual,
          postal_code: String(valor),
          automaticFields: atual.automaticFields.filter((key) => !addressFields.includes(key)),
        };
        for (const key of atual.automaticFields.filter((key) => addressFields.includes(key)))
          Object.assign(next, { [key]: "" });
        return next;
      }
      if (campo === "cnpj" && normalizarCnpj(String(valor)) !== normalizarCnpj(atual.cnpj)) {
        return { ...clearSupplierAutofill(atual), cnpj: String(valor) };
      }
      return {
        ...atual,
        [campo]: valor,
        automaticFields: atual.automaticFields.filter((key) => key !== campo),
      };
    });
  }

  useEffect(() => {
    consultaCnpjRef.current += 1;
    cepRequest.current += 1;
    setAberto(false);
    setEditando(null);
    setVerification(null);
    setComparison(null);
    setConsultaCnpj(null);
  }, [selecionado?.id]);
  const consultarCnpj = useCallback(
    async (valor: string) => {
      const cnpj = normalizarCnpj(valor);
      if (!validarCnpj(cnpj)) return;
      const requisicao = ++consultaCnpjRef.current;
      // Marca a tentativa antes da rede para impedir loops; botão manual permite nova tentativa.
      ultimoCnpjConsultadoRef.current = cnpj;
      setConsultandoCnpj(true);
      setConsultaCnpj(null);

      const aplicarDados = (dados: CnpjLookupData) => {
        setFormulario((atual) => {
          if (normalizarCnpj(atual.cnpj) !== cnpj) return atual;
          const preenchimento = {
            legal_name: dados.legal_name ?? "",
            trade_name: dados.trade_name ?? "",
            street: dados.street ?? "",
            street_number: dados.street_number ?? "",
            complement: dados.complement ?? "",
            neighborhood: dados.neighborhood ?? "",
            postal_code: dados.postal_code ?? "",
            city: dados.city ?? "",
            state: dados.state ?? "",
            contact_phone: dados.contact_phone ?? "",
            contact_email: dados.contact_email ?? "",
            website: dados.website ?? "",
          };
          return fillEmptySupplierFields(atual, preenchimento);
        });
        setConsultaCnpj(dados);
      };

      try {
        let dados: CnpjLookupData | null = null;
        try {
          const { data, error: consultaErro } = await db.functions.invoke("lookup-cnpj", {
            body: { cnpj },
          });
          if (consultaErro) throw consultaErro;
          const resposta = data?.data as CnpjLookupData | undefined;
          if (!resposta?.legal_name || cnpjDivergente(resposta, cnpj)) {
            throw new Error("Resposta inválida da consulta.");
          }
          dados = resposta;
        } catch {
          // Fallback público: o navegador respeita CORS de cada provedor; falha em um não impede o próximo.
          const providers = [
            {
              name: "BrasilAPI",
              url: `https://brasilapi.com.br/api/cnpj/v1/${encodeURIComponent(cnpj)}`,
            },
            { name: "Minha Receita", url: `https://minhareceita.org/${encodeURIComponent(cnpj)}` },
          ];
          for (const provider of providers) {
            try {
              const response = await fetch(provider.url, {
                headers: { Accept: "application/json" },
                signal: AbortSignal.timeout(6500),
              });
              if (!response.ok) continue;
              const raw = (await response.json()) as Record<string, unknown>;
              const mapped = mapCnpjProvider(raw, provider.name);
              if (!mapped.legal_name || cnpjDivergente(mapped, cnpj)) continue;
              dados = mapped;
              break;
            } catch {
              // CORS, timeout ou indisponibilidade: tenta a próxima fonte.
            }
          }
        }

        if (requisicao !== consultaCnpjRef.current) return;
        if (!dados) throw new Error("PUBLIC_SOURCES_UNAVAILABLE");
        const metadata: SupplierVerification = {
          consultado_em: dados.consulted_at,
          situacao: dados.registration_status ?? "Não informada",
          fonte: (dados.sources.join(", ") || dados.source).slice(0, 150),
          qsa_count: dados.partners.length,
          cnpj,
        };
        setVerification(metadata);
        if (editando) {
          setConsultaCnpj(dados);
          setComparison(dados);
          setChosenFields([]);
        } else aplicarDados(dados);
        toast.success("Dados cadastrais e societários localizados com sucesso.");
      } catch {
        if (requisicao === consultaCnpjRef.current) {
          toast.info(
            "Não foi possível carregar os dados automaticamente pelas bases abertas da Receita. Você pode preencher os campos manualmente e salvar o fornecedor.",
          );
        }
      } finally {
        if (requisicao === consultaCnpjRef.current) setConsultandoCnpj(false);
      }
    },
    [editando],
  );

  useEffect(() => {
    if (!aberto || editando) return;
    const cnpj = normalizarCnpj(formulario.cnpj);
    if (!validarCnpj(cnpj) || cnpj === ultimoCnpjConsultadoRef.current) return;
    const timer = window.setTimeout(() => void consultarCnpj(cnpj), 700);
    return () => window.clearTimeout(timer);
  }, [aberto, editando, formulario.cnpj, consultarCnpj]);

  useEffect(() => {
    if (!aberto) return;
    const code = normalizeCep(formulario.postal_code);
    if (code.length !== 8) return;
    const request = ++cepRequest.current;
    const timer = setTimeout(() => {
      setCepStatus("Consultando CEP…");
      void lookupCep(code)
        .then((address) => {
          if (request !== cepRequest.current) return;
          setFormulario((current) => {
            if (normalizeCep(current.postal_code) !== code) return current;
            return fillEmptySupplierFields(current, {
              street: address.street,
              neighborhood: address.neighborhood,
              city: address.city,
              state: address.state,
            });
          });
          setCepStatus("Endereço localizado. Confira os dados antes de salvar.");
        })
        .catch(() => {
          if (request === cepRequest.current)
            setCepStatus("CEP indisponível. Preencha o endereço manualmente.");
        });
    }, 500);
    return () => {
      clearTimeout(timer);
      cepRequest.current += 1;
    };
  }, [aberto, formulario.postal_code]);

  const comparisonFields = [
    "legal_name",
    "trade_name",
    "street",
    "street_number",
    "complement",
    "neighborhood",
    "postal_code",
    "city",
    "state",
    "contact_phone",
    "contact_email",
    "website",
  ] as const;
  const fieldNames: Record<(typeof comparisonFields)[number], string> = {
    legal_name: "Razão social",
    trade_name: "Nome fantasia",
    street: "Logradouro",
    street_number: "Número",
    complement: "Complemento",
    neighborhood: "Bairro",
    postal_code: "CEP",
    city: "Município",
    state: "UF",
    contact_phone: "Telefone",
    contact_email: "E-mail",
    website: "Site",
  };
  function applyComparison() {
    if (
      !comparison ||
      normalizarCnpj(formulario.cnpj) !==
        normalizarCnpj(verification?.cnpj ?? comparison.cnpj ?? "")
    )
      return;
    setFormulario((current) => {
      const next = { ...current, automaticFields: [...current.automaticFields] };
      for (const field of comparisonFields) {
        if (chosenFields.includes(field) && comparison[field]) {
          next[field] = comparison[field] ?? "";
          if (!next.automaticFields.includes(field)) next.automaticFields.push(field);
        }
      }
      return next;
    });
    setComparison(null);
  }
  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (!selecionado) return;
    setErro(null);

    const cnpj = normalizarCnpj(formulario.cnpj);
    if (cnpj && !validarCnpj(cnpj)) {
      setErro("Informe um CNPJ válido ou deixe o campo em branco.");
      return;
    }
    if (formulario.contact_email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formulario.contact_email)) {
      setErro("Informe um e-mail de contato válido.");
      return;
    }
    if (formulario.state && !/^[A-Za-z]{2}$/.test(formulario.state)) {
      setErro("Informe a UF com duas letras.");
      return;
    }

    if (
      consultaCnpj?.legal_name &&
      formulario.legal_name.trim().toLocaleUpperCase("pt-BR") !==
        consultaCnpj.legal_name.trim().toLocaleUpperCase("pt-BR") &&
      !window.confirm(
        "A razão social informada difere da consulta deste CNPJ. Deseja manter a razão social digitada?",
      )
    )
      return;
    if (
      editando &&
      normalizarCnpj(editando.cnpj) !== cnpj &&
      !window.confirm(
        "Você está alterando o CNPJ de um fornecedor já cadastrado. Os vínculos existentes continuarão neste registro. Confirma a correção da identificação?",
      )
    )
      return;
    let savedNotes: string;
    try {
      savedNotes = serializeSupplierVerification(
        formulario.notes.trim(),
        cnpj &&
          verification &&
          (verification.cnpj === cnpj ||
            (!verification.cnpj && editando && normalizarCnpj(editando.cnpj) === cnpj))
          ? verification
          : null,
      );
    } catch (error) {
      setErro(error instanceof Error ? error.message : "Revise as observações.");
      return;
    }
    const payload = {
      tenant_id: selecionado.id,
      cnpj,
      legal_name: formulario.legal_name.trim(),
      trade_name: formulario.trade_name.trim() || null,
      category: formulario.category,
      contact_name: formulario.contact_name.trim() || null,
      contact_phone: formulario.contact_phone.trim() || null,
      contact_email: formulario.contact_email.trim() || null,
      website: formulario.website.trim() || null,
      postal_code: formulario.postal_code.trim() || null,
      street: formulario.street.trim() || null,
      street_number: formulario.street_number.trim() || null,
      complement: formulario.complement.trim() || null,
      neighborhood: formulario.neighborhood.trim() || null,
      city: formulario.city.trim() || null,
      state: formulario.state.trim().toUpperCase() || null,
      notes: savedNotes || null,
    };

    setSalvando(true);
    try {
      const resultado = editando
        ? await db
            .from("suppliers")
            .update(payload)
            .eq("id", editando.id)
            .eq("tenant_id", selecionado.id)
            .eq("updated_at", editando.updated_at)
            .select("id")
            .maybeSingle()
        : await db.from("suppliers").insert(payload).select("id").single();
      if (resultado.error) throw resultado.error;
      if (!resultado.data) throw new Error(mensagemConflitoEdicao("fornecedor"));
      const novoFornecedorId = editando ? null : resultado.data.id;
      toast.success(editando ? "Fornecedor atualizado." : "Fornecedor cadastrado.");
      clearDraft();
      setAberto(false);
      setEditando(null);
      setFormulario(FORMULARIO_VAZIO);
      clearOptions(selecionado.id);
      const atualizacao = carregar();
      const requisicaoAtual = requisicaoRef.current;
      await atualizacao;
      if (novoFornecedorId && requisicaoAtual === requisicaoRef.current) {
        setFichaId(novoFornecedorId);
      }
    } catch (e) {
      const mensagem = e instanceof Error ? e.message : String(e);
      setErro(
        mensagem.includes("suppliers_tenant_cnpj_unique")
          ? "Já existe um fornecedor com este CNPJ nesta Secretaria."
          : mensagem,
      );
    } finally {
      setSalvando(false);
    }
  }

  async function alternarStatus(fornecedor: Fornecedor) {
    if (!selecionado || !capacidades.can_deactivate) return;
    const novoStatus = fornecedor.status === "active" ? "inactive" : "active";
    const { data: atualizado, error: erroAtualizacao } = await db
      .from("suppliers")
      .update({ status: novoStatus })
      .eq("id", fornecedor.id)
      .eq("tenant_id", selecionado.id)
      .eq("updated_at", fornecedor.updated_at)
      .select("id")
      .maybeSingle();
    if (erroAtualizacao) {
      toast.error(erroAtualizacao.message);
      return;
    }
    if (!atualizado) {
      toast.error(mensagemConflitoEdicao("fornecedor"));
      await carregar();
      return;
    }
    toast.success(novoStatus === "inactive" ? "Fornecedor inativado." : "Fornecedor reativado.");
    clearOptions(selecionado.id);
    await carregar();
  }

  const hojeIso = new Date().toLocaleDateString("en-CA");
  const fornecedoresComSancaoVigente = useMemo(
    () =>
      new Set(
        resumosSancoes
          .filter((sancao) => isSanctionCurrentlyEffective(sancao, hojeIso))
          .map((sancao) => sancao.supplier_id),
      ),
    [resumosSancoes, hojeIso],
  );

  const colunasRelatorio: CsvColumn<ResumoFornecedor>[] = [
    { header: "CNPJ", value: (item) => item.cnpj },
    { header: "Razão social", value: (item) => item.legal_name },
    { header: "Nome fantasia", value: (item) => item.trade_name },
    {
      header: "Categoria",
      value: (item) =>
        CATEGORIAS.find((categoria) => categoria.value === item.category)?.label ?? item.category,
    },
    { header: "Status", value: (item) => (item.status === "active" ? "Ativo" : "Inativo") },
    {
      header: "Sanção vigente",
      value: (item) => (fornecedoresComSancaoVigente.has(item.id) ? "Sim" : "Não"),
    },
    {
      header: "Contratos vigentes",
      value: (item) => contratosPorFornecedor[item.id]?.count ?? 0,
    },
  ];

  async function abrirHistoricoSancoes(fornecedor: Fornecedor) {
    if (!selecionado || !capacidades.can_view || fornecedor.tenant_id !== selecionado.id) return;
    const requisicao = ++requisicaoSancoesRef.current;
    const tenantId = selecionado.id;
    const userId = session?.user.id;
    setEscopoSancoesCarregado(null);
    setFornecedorSancoes(fornecedor);
    setSancoes([]);
    setFormSancao({
      measure: "",
      reason: "",
      legal_basis: "",
      reference_number: "",
      start_date: new Date().toLocaleDateString("en-CA"),
      end_date: "",
    });
    setSancoesAberto(true);
    setCarregandoSancoes(true);
    const { data, error: erroConsulta } = await db
      .from("supplier_sanctions")
      .select(
        "id,tenant_id,supplier_id,measure,reason,legal_basis,reference_number,start_date,end_date,status,created_by,updated_by,created_at,updated_at",
      )
      .eq("tenant_id", selecionado.id)
      .eq("supplier_id", fornecedor.id)
      .order("start_date", { ascending: false })
      .order("id");
    if (
      requisicao !== requisicaoSancoesRef.current ||
      contextoSancoesRef.current.tenantId !== tenantId ||
      contextoSancoesRef.current.userId !== userId
    ) {
      return;
    }
    if (erroConsulta) {
      toast.error(
        "O histórico de sanções não está disponível. Verifique se a migration foi aplicada.",
      );
      setSancoes([]);
    } else {
      setSancoes(data ?? []);
      setEscopoSancoesCarregado(JSON.stringify([tenantId, userId, fornecedor.id]));
    }
    setCarregandoSancoes(false);
  }

  const podeExportarSancoes =
    sancoesAberto &&
    !carregandoSancoes &&
    !salvandoSancao &&
    !!session?.user.id &&
    !!selecionado?.id &&
    tenantCarregadoId === selecionado.id &&
    capacidades.can_view &&
    fornecedorSancoes?.tenant_id === selecionado.id &&
    escopoSancoesCarregado === escopoSancoes &&
    sancoes.length > 0 &&
    sancoes.every(
      (sancao) =>
        sancao.tenant_id === selecionado.id && sancao.supplier_id === fornecedorSancoes.id,
    );

  function exportarHistoricoSancoes() {
    if (!podeExportarSancoes || !fornecedorSancoes) return;
    try {
      baixarCsvHistoricoSancoes({ fornecedor: fornecedorSancoes, sancoes, hojeIso });
      toast.success("Histórico de sanções exportado com sucesso!");
    } catch {
      toast.error("Não foi possível exportar o histórico de sanções. Tente novamente.");
    }
  }

  async function registrarSancao(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    if (!selecionado || !fornecedorSancoes || !capacidades.can_update) return;
    const payload: TablesInsert<"supplier_sanctions"> = {
      tenant_id: selecionado.id,
      supplier_id: fornecedorSancoes.id,
      measure: formSancao.measure.trim(),
      reason: formSancao.reason.trim(),
      legal_basis: formSancao.legal_basis.trim() || null,
      reference_number: formSancao.reference_number.trim() || null,
      start_date: formSancao.start_date,
      end_date: formSancao.end_date || null,
    };
    setSalvandoSancao(true);
    const { data, error: erroGravacao } = await db
      .from("supplier_sanctions")
      .insert(payload)
      .select(
        "id,tenant_id,supplier_id,measure,reason,legal_basis,reference_number,start_date,end_date,status,created_by,updated_by,created_at,updated_at",
      )
      .single();
    setSalvandoSancao(false);
    if (erroGravacao) {
      toast.error("Não foi possível registrar a medida. Confira os dados e as permissões.");
      return;
    }
    setSancoes((atuais) => [data, ...atuais]);
    setResumosSancoes((atuais) => [
      {
        id: data.id,
        supplier_id: data.supplier_id,
        start_date: data.start_date,
        end_date: data.end_date,
        status: data.status,
      },
      ...atuais,
    ]);
    setFormSancao({
      measure: "",
      reason: "",
      legal_basis: "",
      reference_number: "",
      start_date: new Date().toLocaleDateString("en-CA"),
      end_date: "",
    });
    toast.success("Medida registrada no histórico desta Secretaria.");
  }

  async function revogarSancao(sancao: SancaoFornecedor) {
    if (!selecionado || !capacidades.can_update) return;
    const { data, error: erroAtualizacao } = await db
      .from("supplier_sanctions")
      .update({ status: "revoked" })
      .eq("id", sancao.id)
      .eq("tenant_id", selecionado.id)
      .select("id")
      .maybeSingle();
    if (erroAtualizacao || !data) {
      toast.error("Não foi possível revogar a medida. Atualize o histórico e tente novamente.");
      return;
    }
    setSancoes((atuais) =>
      atuais.map((atual) => (atual.id === sancao.id ? { ...atual, status: "revoked" } : atual)),
    );
    setResumosSancoes((atuais) =>
      atuais.map((atual) => (atual.id === sancao.id ? { ...atual, status: "revoked" } : atual)),
    );
    toast.success("Medida revogada. O evento foi registrado na auditoria.");
  }

  if (bancoPendente) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Estrutura inicial pendente</AlertTitle>
        <AlertDescription>
          O cadastro de fornecedores depende da estrutura multitenant da plataforma.
        </AlertDescription>
      </Alert>
    );
  }

  if (loading || (selecionado && tenantCarregadoId !== selecionado.id)) {
    return (
      <div
        className="space-y-6"
        aria-busy="true"
        aria-label="Carregando fornecedores da Secretaria"
      >
        <div className="space-y-2">
          <Skeleton className="h-8 w-48 rounded-lg" />
          <Skeleton className="h-4 w-96 rounded-md" />
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {[1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-14 w-full rounded-xl" />
        <Skeleton className="h-72 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="primus-module-title">Fornecedores</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Cadastro e acompanhamento dos fornecedores da Secretaria selecionada.
          </p>
          {selecionado && (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Building2 className="h-3.5 w-3.5" aria-hidden />
              Dados vinculados a{" "}
              <strong className="font-medium text-foreground">{selecionado.nome}</strong>
            </p>
          )}
        </div>
        <ReportExportActions
          title={`Fornecedores — ${selecionado?.nome ?? "Secretaria"}`}
          filename={`fornecedores-${new Date().toISOString().slice(0, 10)}.csv`}
          columns={colunasRelatorio}
          rows={paginaFornecedores.rows}
          loadRows={paginaFornecedores.exportRows}
          disabled={loading || !capacidades.can_view}
        />
        {capacidades.can_create && (
          <Button onClick={abrirNovo} disabled={!selecionado}>
            <Plus className="h-4 w-4" aria-hidden />
            Novo fornecedor
          </Button>
        )}
      </div>

      {!selecionado ? (
        <Alert>
          <AlertTitle>Selecione uma Secretaria</AlertTitle>
          <AlertDescription>
            Escolha uma Secretaria no seletor superior para consultar os fornecedores vinculados a
            ela.
          </AlertDescription>
        </Alert>
      ) : erro ? (
        <Alert variant="destructive">
          <AlertTitle>Não foi possível carregar os fornecedores</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      ) : !loading && !capacidades.can_view ? (
        <Alert>
          <ShieldCheck className="h-4 w-4" aria-hidden />
          <AlertTitle>Acesso não autorizado</AlertTitle>
          <AlertDescription>
            Seu usuário não possui permissão para consultar fornecedores desta Secretaria. Solicite
            acesso ao administrador local.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <TestDataVisibilityToggle
            showTestData={showTestData}
            onShowTestDataChange={setShowTestData}
            hiddenCount={particaoTeste.hiddenCount}
          />
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="group flex items-center justify-between rounded-2xl border border-border/70 bg-card/90 p-4 shadow-2xs transition-all duration-200 hover:border-primary/40 hover:shadow-xs">
              <div>
                <p className="text-xs font-medium text-muted-foreground">Fornecedores Exibidos</p>
                <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-foreground">
                  <CounterValue
                    value={paginaFornecedores.total}
                    loading={loading || paginaFornecedores.isLoading}
                    error={paginaFornecedores.isError}
                  />
                </p>
              </div>
              <div className="flex size-10 items-center justify-center rounded-xl border border-primary/20 bg-primary/5 text-primary">
                <Building2 className="size-5" aria-hidden="true" />
              </div>
            </div>

            <button
              type="button"
              onClick={() => setFiltroStatus(filtroStatus === "active" ? "todos" : "active")}
              aria-pressed={filtroStatus === "active"}
              className={`group flex w-full items-center justify-between rounded-2xl border border-border/70 bg-card/90 p-4 text-left shadow-2xs transition-all duration-200 hover:border-emerald-500/40 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${filtroStatus === "active" ? "ring-2 ring-emerald-500/40" : ""}`}
            >
              <div>
                <p className="text-xs font-medium text-muted-foreground">Cadastros Ativos</p>
                <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400">
                  <CounterValue
                    value={fornecedoresVisiveis.filter((f) => f.status === "active").length}
                    loading={loading}
                    error={!!erro}
                  />
                </p>
              </div>
              <div className="flex size-10 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-5" aria-hidden="true" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setFiltroStatus(filtroStatus === "inactive" ? "todos" : "inactive")}
              aria-pressed={filtroStatus === "inactive"}
              className={`group flex w-full items-center justify-between rounded-2xl border border-border/70 bg-card/90 p-4 text-left shadow-2xs transition-all duration-200 hover:border-muted-foreground/40 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${filtroStatus === "inactive" ? "ring-2 ring-muted-foreground/40" : ""}`}
            >
              <div>
                <p className="text-xs font-medium text-muted-foreground">Inativos / Suspensos</p>
                <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-muted-foreground">
                  <CounterValue
                    value={fornecedoresVisiveis.filter((f) => f.status === "inactive").length}
                    loading={loading}
                    error={!!erro}
                  />
                </p>
              </div>
              <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-muted/40 text-muted-foreground">
                <AlertCircle className="size-5" aria-hidden="true" />
              </div>
            </button>
          </div>

          <MonitoramentoDocumentalFornecedores
            key={selecionado?.id}
            tenantId={selecionado?.id ?? ""}
            enabled={selecionado?.enabled_modules["documentos"] === true}
            fornecedores={fornecedoresVisiveis}
            onAbrirFicha={(id) => {
              const fornecedor = fornecedores.find((item) => item.id === id);
              if (fornecedor) setFichaId(fornecedor.id);
            }}
          />

          <div className="flex flex-col gap-3 rounded-lg border bg-card p-3 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search
                className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Pesquisar por razão social, nome fantasia ou CNPJ"
                className="pl-9"
                data-page-search=""
                aria-keyshortcuts="Control+/ Meta+/"
                aria-label="Pesquisar fornecedores"
              />
            </div>
            <select
              value={filtroStatus}
              onChange={(e) => setFiltroStatus(e.target.value as typeof filtroStatus)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              aria-label="Filtrar por situação"
            >
              <option value="todos">Todas as situações</option>
              <option value="active">Ativos</option>
              <option value="inactive">Inativos</option>
            </select>
            <select
              value={filtroCategoria}
              onChange={(e) => setFiltroCategoria(e.target.value as typeof filtroCategoria)}
              className="h-9 rounded-md border border-input bg-background px-3 text-sm"
              aria-label="Filtrar por categoria"
            >
              <option value="todas">Todas as categorias</option>
              {CATEGORIAS.map((categoria) => (
                <option key={categoria.value} value={categoria.value}>
                  {categoria.label}
                </option>
              ))}
            </select>
            <Button
              type="button"
              size="sm"
              variant={somenteComContrato ? "secondary" : "outline"}
              onClick={() => setSomenteComContrato((v) => !v)}
            >
              Com contrato vigente
            </Button>
            {filtrosAtivos && (
              <Button type="button" size="sm" variant="ghost" onClick={limparFiltros}>
                Limpar filtros
              </Button>
            )}
          </div>
          <p className="text-xs text-muted-foreground" aria-live="polite">
            Exibindo{" "}
            <CounterValue
              value={paginaFornecedores.total}
              loading={loading || paginaFornecedores.isLoading}
              error={paginaFornecedores.isError}
            />{" "}
            de <CounterValue value={fornecedoresVisiveis.length} loading={loading} error={!!erro} />{" "}
            fornecedor(es).
          </p>

          <div className="overflow-hidden rounded-lg border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Fornecedor</TableHead>
                  <TableHead className="hidden md:table-cell">CNPJ</TableHead>
                  <TableHead className="hidden sm:table-cell">Categoria</TableHead>
                  <TableHead>Situação</TableHead>
                  <TableHead className="text-right">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginaFornecedores.isError || detalhes.isError ? (
                  <TableRow>
                    <TableCell colSpan={5} className="p-4">
                      Não foi possível carregar os cadastros desta página.{" "}
                      <Button variant="outline" onClick={() => void carregar()}>
                        Atualizar lista
                      </Button>
                    </TableCell>
                  </TableRow>
                ) : loading || paginaFornecedores.isLoading || detalhes.isLoading ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-12 text-center">
                      <Loader2
                        className="mx-auto h-5 w-5 animate-spin text-muted-foreground"
                        aria-hidden
                      />
                    </TableCell>
                  </TableRow>
                ) : paginaFornecedores.total === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="p-4">
                      {fornecedoresVisiveis.length === 0 ? (
                        <EmptyState
                          icon={Building2}
                          title="Nenhum fornecedor cadastrado"
                          description="Esta Secretaria ainda não possui fornecedores registrados no sistema."
                          {...(capacidades.can_create
                            ? {
                                action: {
                                  label: "Novo fornecedor",
                                  onClick: abrirNovo,
                                  icon: Plus,
                                },
                              }
                            : {})}
                        />
                      ) : (
                        <EmptyState
                          icon={Search}
                          title="Nenhum fornecedor encontrado"
                          description="Nenhum cadastro corresponde aos filtros e termos de pesquisa aplicados."
                          action={{
                            label: "Limpar filtros",
                            onClick: limparFiltros,
                          }}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                ) : (
                  visiveis.map((fornecedor) => (
                    <TableRow key={fornecedor.id}>
                      <TableCell>
                        <button
                          type="button"
                          className="text-left font-medium text-primary underline-offset-4 hover:underline"
                          onClick={() => setProfileId(fornecedor.id)}
                        >
                          {fornecedor.legal_name}
                        </button>
                        {parseSupplierVerification(fornecedor.notes).verification && (
                          <p className="text-xs text-muted-foreground">
                            Consultado em{" "}
                            {new Date(
                              parseSupplierVerification(fornecedor.notes).verification!
                                .consultado_em,
                            ).toLocaleDateString("pt-BR")}{" "}
                            · {parseSupplierVerification(fornecedor.notes).verification!.situacao}
                          </p>
                        )}
                        {fornecedor.trade_name && (
                          <p className="text-xs text-muted-foreground">{fornecedor.trade_name}</p>
                        )}
                        <p className="mt-1 text-xs text-muted-foreground md:hidden">
                          {formatarCnpj(fornecedor.cnpj) || "Não informado"}
                        </p>
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                        {formatarCnpj(fornecedor.cnpj) || "Não informado"}
                      </TableCell>
                      <TableCell className="hidden text-sm sm:table-cell">
                        {CATEGORIAS.find((c) => c.value === fornecedor.category)?.label ?? "Outros"}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant={fornecedor.status === "active" ? "secondary" : "outline"}>
                            {fornecedor.status === "active" ? "Ativo" : "Inativo"}
                          </Badge>
                          {contratosPorFornecedor[fornecedor.id] && (
                            <Link to="/contratos" search={{ fornecedor: fornecedor.id }}>
                              <Badge
                                variant="outline"
                                className="border-primary/35 bg-primary/10 text-primary hover:bg-primary/20"
                              >
                                {contratosPorFornecedor[fornecedor.id]!.count} contrato(s) ·
                                contratado{" "}
                                {formatarMoeda(contratosPorFornecedor[fornecedor.id]!.total)} ·
                                saldo{" "}
                                {saldoIndisponivel === "migration"
                                  ? "— indisponível aguardando migration"
                                  : saldoIndisponivel === "error"
                                    ? "— erro ao carregar empenhos"
                                    : contratosPorFornecedor[fornecedor.id]!.available === null
                                      ? "— base de empenhos incompleta"
                                      : formatarMoeda(
                                          contratosPorFornecedor[fornecedor.id]!.available!,
                                        )}
                              </Badge>
                            </Link>
                          )}
                          {fornecedoresComSancaoVigente.has(fornecedor.id) && (
                            <Badge variant="destructive">Sanção vigente</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <RecordAiAction
                            feature="supplier_documents"
                            id={fornecedor.id}
                            name={fornecedor.legal_name}
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setFichaId(fornecedor.id)}
                            aria-label={`Abrir ficha 360º de ${fornecedor.legal_name}`}
                          >
                            <ContactRound className="mr-1 h-4 w-4" aria-hidden />
                            Ficha 360º
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => void abrirHistoricoSancoes(fornecedor)}
                            aria-label={`Consultar sanções de ${fornecedor.legal_name}`}
                          >
                            <History className="h-4 w-4" aria-hidden />
                          </Button>
                          {capacidades.can_update && (
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => abrirEdicao(fornecedor)}
                              aria-label={`Editar ${fornecedor.legal_name}`}
                            >
                              <Pencil className="h-4 w-4" aria-hidden />
                            </Button>
                          )}
                          {capacidades.can_deactivate && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => void alternarStatus(fornecedor)}
                            >
                              {fornecedor.status === "active" ? "Inativar" : "Reativar"}
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          <ListPagination pagination={paginaFornecedores} label="Fornecedores" />
          <p className="text-xs text-muted-foreground">
            A pesquisa abrange toda a Secretaria. O banco valida as permissões de acesso.
          </p>
        </>
      )}

      {profile && selecionado && tenantCarregadoId === selecionado.id && capacidades.can_view && (
        <SupplierProfile
          key={profile.id}
          supplier={profile}
          modules={selecionado.enabled_modules}
          category={CATEGORIAS.find((c) => c.value === profile.category)?.label ?? "Outros"}
          onClose={() => setProfileId(null)}
        />
      )}

      <Dialog
        open={aberto}
        onOpenChange={(valor) => {
          if (!salvando) setAberto(valor);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editando ? "Editar fornecedor" : "Cadastrar fornecedor"}</DialogTitle>
            <DialogDescription>
              {selecionado?.nome}. O registro ficará isolado nesta Secretaria.
            </DialogDescription>
          </DialogHeader>

          <OfflineDraftBanner
            isOnline={isOnline}
            draftDate={draftAvailable?.savedAt ?? null}
            lastSavedAt={lastSavedAt}
            onRestore={restoreDraft}
            onDiscard={discardDraft}
          />

          <form onSubmit={salvar} className="space-y-5">
            <nav aria-label="Seções do cadastro de fornecedor" className="flex flex-wrap gap-1">
              {[
                ["cnpj", "CNPJ"],
                ["razao", "Empresa"],
                ["responsavel", "Contato"],
                ["cep", "Endereço"],
                ["observacoes", "Observações"],
              ].map(([campo, nome]) => (
                <Button
                  key={campo}
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => document.getElementById(`fornecedor-${campo}`)?.focus()}
                >
                  {nome}
                </Button>
              ))}
            </nav>
            <div className="grid gap-4 sm:grid-cols-2">
              <div
                className={consultaCnpj ? "min-w-0 space-y-2 sm:col-span-2" : "min-w-0 space-y-2"}
              >
                <Label htmlFor="fornecedor-cnpj">CNPJ (opcional)</Label>
                <Input
                  id="fornecedor-cnpj"
                  value={formulario.cnpj}
                  onChange={(e) => atualizarCampo("cnpj", formatarCnpj(e.target.value))}
                  placeholder="00.000.000/0000-00"
                  autoComplete="off"
                  className={consultaCnpj ? "sm:max-w-md" : undefined}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs text-muted-foreground">
                    Preencha apenas se disponível. Aceita CNPJ numérico e alfanumérico.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={consultandoCnpj || !validarCnpj(formulario.cnpj)}
                    onClick={() => void consultarCnpj(formulario.cnpj)}
                  >
                    {consultandoCnpj && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                    {consultandoCnpj ? "Consultando..." : "Consultar e preencher"}
                  </Button>
                </div>
                {(consultaCnpj?.registration_status ||
                  (consultaCnpj &&
                    (consultaCnpj.mei_optante === true ||
                      (consultaCnpj.simples_optante !== null &&
                        consultaCnpj.simples_optante !== undefined)))) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {consultaCnpj?.registration_status && (
                      <Badge
                        variant="outline"
                        className={
                          /ATIVA/i.test(consultaCnpj.registration_status)
                            ? "border-emerald-600 text-emerald-700"
                            : /SUSPENSA/i.test(consultaCnpj.registration_status)
                              ? "border-amber-600 text-amber-700"
                              : /INAPTA|BAIXADA|NULA/i.test(consultaCnpj.registration_status)
                                ? "border-destructive text-destructive"
                                : "border-muted-foreground text-muted-foreground"
                        }
                      >
                        Situação cadastral: {consultaCnpj.registration_status}
                      </Badge>
                    )}
                    {consultaCnpj &&
                      (consultaCnpj.mei_optante === true ||
                        (consultaCnpj.simples_optante !== null &&
                          consultaCnpj.simples_optante !== undefined)) && (
                        <Badge
                          variant="outline"
                          className={
                            consultaCnpj.mei_optante || consultaCnpj.simples_optante
                              ? "border-emerald-600 text-emerald-700"
                              : "border-muted-foreground text-muted-foreground"
                          }
                        >
                          {consultaCnpj.mei_optante
                            ? "MEI (SIMEI — LC 123/2006)"
                            : consultaCnpj.simples_optante
                              ? "Simples Nacional (LC 123/2006)"
                              : "Regime Normal (Não optante Simples)"}
                        </Badge>
                      )}
                  </div>
                )}
                {consultaCnpj && (
                  <details
                    open
                    className="@container min-w-0 rounded-md border bg-muted/20 p-3 text-sm"
                  >
                    <summary className="cursor-pointer font-medium [overflow-wrap:anywhere]">
                      Comprovante de Inscrição e de Situação Cadastral + QSA (Padrão RFB)
                    </summary>
                    <div className="mt-3 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded border bg-background p-2.5">
                        <div className="min-w-0 space-y-0.5">
                          <p className="text-xs font-semibold uppercase tracking-wide text-foreground">
                            República Federativa do Brasil · Cadastro Nacional da Pessoa Jurídica
                          </p>
                          <p className="text-xs text-muted-foreground">
                            Fonte(s): {consultaCnpj.sources.join(", ") || consultaCnpj.source} ·
                            Consulta em{" "}
                            {new Date(consultaCnpj.consulted_at).toLocaleString("pt-BR")}
                          </p>
                        </div>
                        <div className="flex max-w-full flex-wrap gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            disabled={baixandoComprovanteCnpj !== null}
                            onClick={async () => {
                              setBaixandoComprovanteCnpj("pdf");
                              try {
                                await downloadComprovanteCadastralPdf({
                                  data: consultaCnpj,
                                  tenantId: selecionado?.id ?? "",
                                  tenantName: selecionado?.nome ?? "Órgão Contratante",
                                });
                                toast.success("Comprovante Cadastral e QSA exportado em PDF.");
                              } catch (err) {
                                toast.error(
                                  err instanceof Error
                                    ? err.message
                                    : "Falha ao gerar PDF do comprovante.",
                                );
                              } finally {
                                setBaixandoComprovanteCnpj(null);
                              }
                            }}
                          >
                            {baixandoComprovanteCnpj === "pdf" ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Baixar PDF Oficial
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={baixandoComprovanteCnpj !== null}
                            onClick={async () => {
                              setBaixandoComprovanteCnpj("docx");
                              try {
                                await downloadComprovanteCadastralDocx({
                                  data: consultaCnpj,
                                  tenantName: selecionado?.nome ?? "Órgão Contratante",
                                });
                                toast.success("Comprovante Cadastral e QSA exportado em DOCX.");
                              } catch (err) {
                                toast.error(
                                  err instanceof Error
                                    ? err.message
                                    : "Falha ao gerar DOCX do comprovante.",
                                );
                              } finally {
                                setBaixandoComprovanteCnpj(null);
                              }
                            }}
                          >
                            {baixandoComprovanteCnpj === "docx" ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <FileText className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Baixar DOCX
                          </Button>
                          <Button type="button" size="sm" variant="outline" asChild>
                            <a
                              href={`https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/cnpjreva_solicitacao.asp?cnpj=${normalizarCnpj(consultaCnpj.cnpj ?? "")}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
                              Portal RFB (c/ CAPTCHA)
                            </a>
                          </Button>
                        </div>
                      </div>

                      <div className="grid gap-2 rounded border bg-background p-2.5 @md:grid-cols-2 @2xl:grid-cols-3">
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Número de Inscrição
                          </p>
                          <p className="font-mono font-semibold [overflow-wrap:anywhere]">
                            {formatarCnpj(consultaCnpj.cnpj ?? "")} ·{" "}
                            {normalizarCnpj(consultaCnpj.cnpj ?? "").slice(8, 12) === "0001"
                              ? "MATRIZ"
                              : "FILIAL"}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Data de Abertura
                          </p>
                          <p>{consultaCnpj.opening_date ?? "—"}</p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Situação Cadastral
                          </p>
                          <p className="font-medium">
                            {consultaCnpj.registration_status ?? "—"}
                            {consultaCnpj.registration_status_date
                              ? ` (${consultaCnpj.registration_status_date})`
                              : ""}
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-2 rounded border bg-background p-2.5 @md:grid-cols-2">
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Nome Empresarial (Razão Social)
                          </p>
                          <p className="font-medium [overflow-wrap:anywhere]">
                            {consultaCnpj.legal_name ?? "—"}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Nome de Fantasia · Porte
                          </p>
                          <p className="[overflow-wrap:anywhere]">
                            {[consultaCnpj.trade_name ?? "********", consultaCnpj.company_size]
                              .filter(Boolean)
                              .join(" · ")}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Natureza Jurídica
                          </p>
                          <p className="[overflow-wrap:anywhere]">
                            {consultaCnpj.legal_nature ?? "—"}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Capital Social · Simples / MEI
                          </p>
                          <p className="[overflow-wrap:anywhere]">
                            {[
                              consultaCnpj.share_capital === null
                                ? null
                                : consultaCnpj.share_capital.toLocaleString("pt-BR", {
                                    style: "currency",
                                    currency: "BRL",
                                  }),
                              consultaCnpj.mei_optante
                                ? `MEI${consultaCnpj.mei_data_opcao ? ` (desde ${consultaCnpj.mei_data_opcao})` : ""}`
                                : consultaCnpj.simples_optante === true
                                  ? `Simples Nacional${consultaCnpj.simples_data_opcao ? ` (desde ${consultaCnpj.simples_data_opcao})` : ""}`
                                  : consultaCnpj.simples_optante === false
                                    ? "Não optante pelo Simples"
                                    : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Endereço Completo (Logradouro, Bairro, CEP, Município/UF)
                          </p>
                          <p className="[overflow-wrap:anywhere]">
                            {[
                              [
                                consultaCnpj.street,
                                consultaCnpj.street_number,
                                consultaCnpj.complement,
                              ]
                                .filter(Boolean)
                                .join(", "),
                              consultaCnpj.neighborhood,
                              consultaCnpj.postal_code ? `CEP ${consultaCnpj.postal_code}` : null,
                              [consultaCnpj.city, consultaCnpj.state].filter(Boolean).join("/"),
                            ]
                              .filter(Boolean)
                              .join(" — ") || "—"}
                          </p>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs uppercase text-muted-foreground">
                            Telefone · E-mail · Motivo da Situação
                          </p>
                          <p className="[overflow-wrap:anywhere]">
                            {[
                              consultaCnpj.contact_phone,
                              consultaCnpj.contact_email,
                              consultaCnpj.registration_status_reason,
                            ]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </p>
                        </div>
                        {consultaCnpj.main_activity && (
                          <div className="min-w-0 @md:col-span-2">
                            <p className="text-xs uppercase text-muted-foreground">
                              Atividade Econômica Principal (CNAE)
                            </p>
                            <p className="[overflow-wrap:anywhere]">
                              {[
                                consultaCnpj.main_activity.code,
                                consultaCnpj.main_activity.description,
                              ]
                                .filter(Boolean)
                                .join(" — ")}
                            </p>
                          </div>
                        )}
                      </div>

                      {consultaCnpj.secondary_activities.length > 0 && (
                        <div className="rounded border bg-background p-2.5">
                          <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">
                            Atividades Econômicas Secundárias (
                            {consultaCnpj.secondary_activities.length})
                          </p>
                          <ul className="list-inside list-disc space-y-1 text-xs">
                            {consultaCnpj.secondary_activities.map((item, index) => (
                              <li key={item.code ?? index} className="[overflow-wrap:anywhere]">
                                {[item.code, item.description].filter(Boolean).join(" — ")}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                      <div>
                        <p className="mb-1 text-xs font-medium uppercase text-muted-foreground">
                          Quadro de Sócios e Administradores (QSA) — {consultaCnpj.partners.length}{" "}
                          registro(s)
                        </p>
                        {consultaCnpj.partners.length ? (
                          <ul className="grid gap-2 @md:grid-cols-2">
                            {consultaCnpj.partners.map((partner, index) => (
                              <li key={index} className="min-w-0 rounded border bg-background p-2">
                                <p className="font-medium [overflow-wrap:anywhere]">
                                  {partner.name}
                                </p>
                                {(partner.qualification || partner.age_range) && (
                                  <p className="text-xs text-muted-foreground">
                                    {[partner.qualification, partner.age_range]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </p>
                                )}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="text-xs text-muted-foreground">
                            A fonte consultada não retornou dados de QSA.
                          </p>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Espelho cadastral estruturado no padrão RFB com timbre da Secretaria. O
                        portal oficial da Receita Federal exige CAPTCHA interativo humano; para
                        certidões fiscais/trabalhistas oficiais utilize a aba{" "}
                        <strong>Regularidade</strong>.
                      </p>
                    </div>
                  </details>
                )}
              </div>
              {comparison && (
                <section
                  className="space-y-2 rounded border p-3 sm:col-span-2"
                  aria-label="Comparação cadastral"
                >
                  <h3 className="font-semibold">Compare os dados antes de atualizar</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr>
                          <th>Aplicar</th>
                          <th>Campo</th>
                          <th>Dado atual cadastrado</th>
                          <th>Dado na consulta</th>
                        </tr>
                      </thead>
                      <tbody>
                        {comparisonFields
                          .filter(
                            (field) => comparison[field] && comparison[field] !== formulario[field],
                          )
                          .map((field) => (
                            <tr key={field}>
                              <td>
                                <input
                                  type="checkbox"
                                  aria-label={"Atualizar " + fieldNames[field]}
                                  checked={chosenFields.includes(field)}
                                  onChange={(e) =>
                                    setChosenFields((current) =>
                                      e.target.checked
                                        ? [...current, field]
                                        : current.filter((key) => key !== field),
                                    )
                                  }
                                />
                              </td>
                              <td>{fieldNames[field]}</td>
                              <td className="break-words p-2">{formulario[field] || "—"}</td>
                              <td className="break-words p-2">{comparison[field]}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                  <Button type="button" disabled={!chosenFields.length} onClick={applyComparison}>
                    Aplicar atualização cadastral
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setComparison(null)}>
                    Manter dados atuais
                  </Button>
                </section>
              )}
              {consultaCnpj?.main_activity?.code && (
                <Button
                  type="button"
                  variant="outline"
                  className="h-auto whitespace-normal sm:col-span-2"
                  onClick={() =>
                    atualizarCampo(
                      "category",
                      classifySupplierCnae(consultaCnpj.main_activity?.code),
                    )
                  }
                >
                  <WandSparkles className="h-4 w-4 shrink-0" aria-hidden /> Categoria sugerida pelo
                  CNAE:{" "}
                  {
                    CATEGORIAS.find(
                      (c) => c.value === classifySupplierCnae(consultaCnpj.main_activity?.code),
                    )?.label
                  }{" "}
                  · Confirmar
                </Button>
              )}
              {verification && (
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  Última consulta:{" "}
                  {new Date(verification.consultado_em).toLocaleDateString("pt-BR")} ·{" "}
                  {verification.situacao}. A verificação será gravada ao salvar.
                </p>
              )}
              <div className="space-y-2">
                <Label htmlFor="fornecedor-categoria">Categoria *</Label>
                <select
                  id="fornecedor-categoria"
                  value={formulario.category}
                  onChange={(e) => atualizarCampo("category", e.target.value as Categoria)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
                >
                  {CATEGORIAS.map((categoria) => (
                    <option key={categoria.value} value={categoria.value}>
                      {categoria.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="fornecedor-razao">Razão social *</Label>
                <Input
                  id="fornecedor-razao"
                  required
                  minLength={2}
                  maxLength={200}
                  value={formulario.legal_name}
                  onChange={(e) => atualizarCampo("legal_name", e.target.value)}
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="fornecedor-fantasia">Nome fantasia</Label>
                <Input
                  id="fornecedor-fantasia"
                  maxLength={160}
                  value={formulario.trade_name}
                  onChange={(e) => atualizarCampo("trade_name", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fornecedor-responsavel">Pessoa de contato</Label>
                <Input
                  id="fornecedor-responsavel"
                  maxLength={160}
                  value={formulario.contact_name}
                  onChange={(e) => atualizarCampo("contact_name", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fornecedor-telefone">Telefone</Label>
                <Input
                  id="fornecedor-telefone"
                  inputMode="tel"
                  maxLength={40}
                  value={formulario.contact_phone}
                  onChange={(e) => atualizarCampo("contact_phone", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fornecedor-email">E-mail</Label>
                <Input
                  id="fornecedor-email"
                  type="email"
                  maxLength={254}
                  value={formulario.contact_email}
                  onChange={(e) => atualizarCampo("contact_email", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fornecedor-site">Site</Label>
                <Input
                  id="fornecedor-site"
                  type="url"
                  value={formulario.website}
                  onChange={(e) => atualizarCampo("website", e.target.value)}
                  placeholder="https://"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fornecedor-cep">CEP</Label>
                <Input
                  id="fornecedor-cep"
                  inputMode="numeric"
                  maxLength={12}
                  value={formulario.postal_code}
                  onChange={(e) => atualizarCampo("postal_code", e.target.value)}
                />
              </div>

              {cepStatus && (
                <p className="text-xs text-muted-foreground" role="status">
                  {cepStatus}
                </p>
              )}
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="fornecedor-logradouro">Logradouro</Label>
                <Input
                  id="fornecedor-logradouro"
                  maxLength={200}
                  value={formulario.street}
                  onChange={(e) => atualizarCampo("street", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fornecedor-numero">Número</Label>
                <Input
                  id="fornecedor-numero"
                  maxLength={30}
                  value={formulario.street_number}
                  onChange={(e) => atualizarCampo("street_number", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fornecedor-complemento">Complemento</Label>
                <Input
                  id="fornecedor-complemento"
                  maxLength={100}
                  value={formulario.complement}
                  onChange={(e) => atualizarCampo("complement", e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="fornecedor-bairro">Bairro</Label>
                <Input
                  id="fornecedor-bairro"
                  maxLength={120}
                  value={formulario.neighborhood}
                  onChange={(e) => atualizarCampo("neighborhood", e.target.value)}
                />
              </div>
              <SupplierStateCity
                state={formulario.state}
                city={formulario.city}
                onState={(value) => {
                  atualizarCampo("state", value);
                  atualizarCampo("city", "");
                }}
                onCity={(value) => atualizarCampo("city", value)}
              />

              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="fornecedor-ie">Inscrição Estadual (SINTEGRA)</Label>
                <Input
                  id="fornecedor-ie"
                  maxLength={32}
                  placeholder="Informe a IE ou ISENTO para validação pela UF"
                  value={formulario.inscricao_estadual}
                  onChange={(e) => atualizarCampo("inscricao_estadual", e.target.value)}
                />
                {formulario.inscricao_estadual.trim() !== "" &&
                  (() => {
                    const ieCheck = validarInscricaoEstadual(
                      formulario.inscricao_estadual,
                      formulario.state,
                    );
                    if (ieCheck.valido) {
                      const ufLabel = formulario.state.trim().toUpperCase();
                      return (
                        <p className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          {formulario.inscricao_estadual.trim().toUpperCase() === "ISENTO"
                            ? "Contribuinte marcado como ISENTO"
                            : `IE válida para ${ufLabel}`}
                        </p>
                      );
                    }
                    return (
                      <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        {ieCheck.mensagem ?? "Inscrição Estadual inválida para a UF selecionada."}
                      </p>
                    );
                  })()}
              </div>

              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="fornecedor-observacoes">Observações internas</Label>
                <textarea
                  id="fornecedor-observacoes"
                  maxLength={2000}
                  rows={3}
                  value={formulario.notes}
                  onChange={(e) => atualizarCampo("notes", e.target.value)}
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>
            <DialogFooter className="primus-form-footer gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setAberto(false)}
                disabled={salvando}
              >
                <X className="h-4 w-4" aria-hidden /> Cancelar
              </Button>
              <Button
                type="submit"
                disabled={
                  salvando || (editando ? !capacidades.can_update : !capacidades.can_create)
                }
              >
                {salvando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {salvando ? "Salvando..." : editando ? "Salvar alterações" : "Cadastrar fornecedor"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <FichaFornecedor
        fornecedor={
          selecionado?.id === tenantCarregadoId && capacidades.can_view ? fornecedorFicha : null
        }
        tenantId={selecionado?.id ?? ""}
        enabledModules={selecionado?.enabled_modules ?? {}}
        onClose={() => setFichaId(null)}
        onManageSanctions={(fornecedor) => void abrirHistoricoSancoes(fornecedor)}
      />

      <Dialog
        open={
          sancoesAberto &&
          !!selecionado?.id &&
          fornecedorSancoes?.tenant_id === selecionado.id &&
          capacidades.can_view
        }
        onOpenChange={(valor) => {
          if (!salvandoSancao) {
            setSancoesAberto(valor);
            if (!valor) {
              requisicaoSancoesRef.current++;
              setEscopoSancoesCarregado(null);
              setCarregandoSancoes(false);
              setDosimetriaAberta(false);
            }
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Sanções e impedimentos</DialogTitle>
            <DialogDescription>
              {fornecedorSancoes?.legal_name}. O histórico pertence a esta Secretaria e não altera
              automaticamente o cadastro nem decide a habilitação em processos.
            </DialogDescription>
          </DialogHeader>

          {capacidades.can_update && (
            <form onSubmit={registrarSancao} className="space-y-4 rounded-lg border p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">Registrar medida</h3>
                <Button
                  type="button"
                  size="sm"
                  variant={dosimetriaAberta ? "secondary" : "outline"}
                  onClick={() => setDosimetriaAberta((atual) => !atual)}
                  className="gap-1.5 text-xs"
                >
                  <Scale className="h-3.5 w-3.5" aria-hidden />
                  Calcular Dosimetria (Art. 156 - Lei 14.133/2021)
                </Button>
              </div>
              {dosimetriaAberta && (
                <SupplierSanctionDosimetryForm
                  startDate={formSancao.start_date}
                  onApplyDosimetry={(resultado) => {
                    setFormSancao((atual) => ({
                      ...atual,
                      measure: resultado.measure,
                      legal_basis: resultado.legal_basis,
                      reason: resultado.reason,
                      end_date: resultado.endDate ?? atual.end_date,
                    }));
                    setDosimetriaAberta(false);
                    toast.success("Dosimetria aplicada ao formulário de registro.");
                  }}
                />
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="sancao-medida">Medida aplicada *</Label>
                  <Input
                    id="sancao-medida"
                    required
                    minLength={2}
                    maxLength={160}
                    value={formSancao.measure}
                    onChange={(evento) =>
                      setFormSancao((atual) => ({ ...atual, measure: evento.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sancao-referencia">Número do ato/processo</Label>
                  <Input
                    id="sancao-referencia"
                    maxLength={120}
                    value={formSancao.reference_number}
                    onChange={(evento) =>
                      setFormSancao((atual) => ({
                        ...atual,
                        reference_number: evento.target.value,
                      }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sancao-fundamento">Fundamento legal</Label>
                  <Input
                    id="sancao-fundamento"
                    maxLength={500}
                    value={formSancao.legal_basis}
                    onChange={(evento) =>
                      setFormSancao((atual) => ({ ...atual, legal_basis: evento.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sancao-inicio">Início da vigência *</Label>
                  <Input
                    id="sancao-inicio"
                    type="date"
                    required
                    value={formSancao.start_date}
                    onChange={(evento) =>
                      setFormSancao((atual) => ({ ...atual, start_date: evento.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="sancao-fim">Fim da vigência</Label>
                  <Input
                    id="sancao-fim"
                    type="date"
                    min={formSancao.start_date}
                    value={formSancao.end_date}
                    onChange={(evento) =>
                      setFormSancao((atual) => ({ ...atual, end_date: evento.target.value }))
                    }
                  />
                </div>
                <div className="space-y-2 sm:col-span-2">
                  <Label htmlFor="sancao-motivo">Motivo detalhado *</Label>
                  <textarea
                    id="sancao-motivo"
                    required
                    minLength={10}
                    maxLength={4000}
                    rows={3}
                    value={formSancao.reason}
                    onChange={(evento) =>
                      setFormSancao((atual) => ({ ...atual, reason: evento.target.value }))
                    }
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <Button type="submit" disabled={salvandoSancao || !formSancao.start_date}>
                {salvandoSancao && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {salvandoSancao ? "Registrando..." : "Registrar no histórico"}
              </Button>
            </form>
          )}

          <section aria-labelledby="historico-sancoes-titulo" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="historico-sancoes-titulo" className="font-medium">
                Histórico registrado
              </h3>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!podeExportarSancoes}
                onClick={exportarHistoricoSancoes}
              >
                <Download className="h-4 w-4" aria-hidden />
                Exportar histórico (CSV)
              </Button>
            </div>
            {carregandoSancoes ? (
              <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Carregando histórico...
              </div>
            ) : sancoes.length === 0 ? (
              <p className="rounded-md border p-4 text-sm text-muted-foreground">
                Nenhuma medida registrada para este fornecedor nesta Secretaria.
              </p>
            ) : (
              <div className="space-y-3">
                {sancoes.map((sancao) => {
                  const statusExibido = getSanctionDisplayStatus(sancao, hojeIso);
                  return (
                    <article key={sancao.id} className="space-y-2 rounded-lg border p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h4 className="font-medium">{sancao.measure}</h4>
                          {sancao.reference_number && (
                            <p className="text-sm text-muted-foreground">
                              Ato/processo: {sancao.reference_number}
                            </p>
                          )}
                        </div>
                        <Badge variant={statusExibido === "vigente" ? "destructive" : "outline"}>
                          {statusExibido.charAt(0).toLocaleUpperCase("pt-BR") +
                            statusExibido.slice(1)}
                        </Badge>
                      </div>
                      <p className="whitespace-pre-wrap text-sm">{sancao.reason}</p>
                      {sancao.legal_basis && (
                        <p className="text-sm text-muted-foreground">
                          Fundamento: {sancao.legal_basis}
                        </p>
                      )}
                      <p className="text-xs text-muted-foreground">
                        Vigência: {sancao.start_date}
                        {sancao.end_date ? ` a ${sancao.end_date}` : " em aberto"}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={baixandoSancaoId === sancao.id || !fornecedorSancoes}
                          onClick={async () => {
                            if (!fornecedorSancoes) return;
                            setBaixandoSancaoId(sancao.id);
                            try {
                              const { baixarPdfDespachoSancao } =
                                await import("@/lib/administrative-sanction-pdf-helper");
                              await baixarPdfDespachoSancao(
                                {
                                  fornecedorNome: fornecedorSancoes.legal_name,
                                  fornecedorCnpj: fornecedorSancoes.cnpj,
                                  atoNumero: sancao.reference_number ?? undefined,
                                  tipoSancao: sancao.measure,
                                  fundamentoLegal:
                                    sancao.legal_basis || "Art. 156 da Lei Federal nº 14.133/2021",
                                  motivoDescricao: sancao.reason,
                                  dataInicio: sancao.start_date,
                                  dataFim: sancao.end_date,
                                  status: statusExibido,
                                },
                                {
                                  tenantId: selecionado?.id,
                                  tenantName: selecionado?.nome,
                                },
                              );
                              toast.success("Despacho de Sanção baixado em PDF timbrado!");
                            } catch (err) {
                              console.error("Erro ao gerar PDF de sanção:", err);
                              toast.error("Não foi possível gerar o PDF do Despacho de Sanção.");
                            } finally {
                              setBaixandoSancaoId(null);
                            }
                          }}
                        >
                          {baixandoSancaoId === sancao.id ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
                          ) : (
                            <FileDown className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                          )}
                          Baixar Despacho PDF
                        </Button>
                        {capacidades.can_update &&
                          sancao.status === "active" &&
                          statusExibido !== "encerrada" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => setSancaoRevogando(sancao)}
                            >
                              Revogar medida
                            </Button>
                          )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={sancaoRevogando !== null}
        onOpenChange={(open) => {
          if (!open) setSancaoRevogando(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Revogar medida sancionatória?</AlertDialogTitle>
            <AlertDialogDescription>
              A sanção{" "}
              <span className="font-medium text-foreground">{sancaoRevogando?.measure ?? ""}</span>{" "}
              será marcada como revogada no histórico do fornecedor{" "}
              <span className="font-medium text-foreground">
                {fornecedorSancoes?.legal_name ?? ""}
              </span>
              . Esta alteração exige novo registro caso precise ser reaplicada.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                const alvo = sancaoRevogando;
                setSancaoRevogando(null);
                if (alvo) void revogarSancao(alvo);
              }}
            >
              Confirmar revogação
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
