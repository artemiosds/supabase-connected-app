import { createFileRoute, Link } from "@tanstack/react-router";
import { CounterValue } from "@/components/counter-value";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  BarChart3,
  Calendar,
  Coins,
  FileSpreadsheet,
  Filter,
  Layers,
  Loader2,
  PieChart as PieChartIcon,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Truck,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";
import { StrategicBIPanel } from "@/components/reports/strategic-bi-panel";
import {
  calculateStrategicBI,
  strategicSummary,
  type BIItem,
  type BIProcess,
  type BIDocument,
  type BIInspection,
} from "@/lib/strategic-bi";
import { ReportExportActions } from "@/components/reports/report-export-actions";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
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
import { useTenant } from "@/hooks/use-tenant";
import { useContractCapabilities } from "@/hooks/use-contract-capabilities";
import { isCommercialModuleEnabled } from "@/lib/commercial-access";
import { dataHojeLocalISO, formatarData, formatarMoeda } from "@/lib/contratacao";
import { LIMITES_LEI_14133 } from "@/lib/tenant-settings-helpers";
import type { CsvColumn } from "@/lib/csv-export";
import { bancoNaoConfigurado, carregarTodasAsPaginas, db } from "@/lib/db";
import {
  calcularDistribuicaoInstrumentos,
  calcularEvolucaoMensalConsumo,
  calcularMetricasBI,
  type ContratoResumo,
  type DistribuicaoInstrumento,
  type EvolucaoMensalConsumo,
  type MetricasBI,
  type MovimentoOFResumo,
} from "@/lib/reports-metrics-helper";
import type { ExecutiveReportPayload } from "@/lib/executive-report-pdf-helper";

export const Route = createFileRoute("/_authenticated/relatorios")({
  head: () => ({ meta: [{ title: "Relatórios & BI — Primus Gestão" }] }),
  component: RelatoriosPage,
});

interface ContratoCompleto {
  id: string;
  number: string;
  object: string | null;
  instrument_type: string | null;
  total_value: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
  supplier_id: string | null;
  process_id: string | null;
  supplier_name: string;
}

interface ItemContrato extends BIItem {
  unit_value: number;
}

interface MovimentoBruto {
  id: string;
  contract_item_id: string;
  movement_type: string;
  quantity: number;
  unit_value_snapshot: number;
  created_at: string;
}

interface ContratoExportRow {
  numero: string;
  tipo: string;
  fornecedor: string;
  objeto: string;
  total: string;
  consumido: string;
  saldo: string;
  percentual: string;
  vigencia: string;
  status: string;
}

const CORES_GRAFICO = ["#0f766e", "#0284c7", "#6366f1", "#8b5cf6", "#ec4899"];

const CORES_DONUT = ["#0f766e", "#0284c7", "#f59e0b", "#8b5cf6", "#64748b"];

const STATUS_CONTRATO_ROTULOS: Record<string, string> = {
  active: "Vigente",
  vigente: "Vigente",
  encerrado: "Encerrado",
  rescindido: "Rescindido",
  suspenso: "Suspenso",
  arquivado: "Arquivado",
};

const INSTRUMENTO_ROTULOS: Record<string, string> = {
  contrato: "Contrato",
  ata_registro_precos: "Ata de Registro de Preços",
  termo_credenciamento: "Termo de Credenciamento",
  ordem_fornecimento: "Ordem de Fornecimento",
  outro: "Outro",
};

function RelatoriosPage() {
  const { selecionado } = useTenant();
  return <RelatoriosConteudo key={selecionado?.id ?? ""} />;
}

function RelatoriosConteudo() {
  const { selecionado, loading: carregandoTenant, bancoPendente, erro: erroTenant } = useTenant();
  const { capabilities: capacidadesContratos } = useContractCapabilities(selecionado?.id);
  const podeExportarRelatorio = capacidadesContratos === null || capacidadesContratos.reportsExport;
  const tenantId = selecionado?.id;

  const moduloRelatorios = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "relatorios")
    : false;
  const moduloContratos = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "contratos")
    : false;

  const [loading, setLoading] = useState(true);
  const [gerandoPdfOficial, setGerandoPdfOficial] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [periodo, setPeriodo] = useState<"todos" | "ano_atual" | "12m">("todos");
  const [busca, setBusca] = useState("");
  const [filtroStatus, setFiltroStatus] = useState("todos");
  const [filtroInstrumento, setFiltroInstrumento] = useState("todos");

  const [contratos, setContratos] = useState<ContratoCompleto[]>([]);
  const [movimentos, setMovimentos] = useState<MovimentoOFResumo[]>([]);
  const [sources, setSources] = useState<{
    items: ItemContrato[];
    movements: MovimentoBruto[];
    processes: BIProcess[] | null;
    documents: BIDocument[] | null;
    inspections: BIInspection[] | null;
  } | null>(null);
  const [governanca, setGovernanca] = useState<{
    processosAtivos: number;
    processosConcluidos: number;
    valorEmTramitacao: number;
    dispensasAcimaTeto: number;
    pcaAprovadas: number;
    pcaConvertidas: number;
    pcaPercentual: number;
  } | null>(null);
  const requisicaoRef = useRef(0);

  const carregarDados = useCallback(async () => {
    const req = ++requisicaoRef.current;

    if (!tenantId || !moduloRelatorios || !moduloContratos) {
      setContratos([]);
      setMovimentos([]);
      setErro(null);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setErro(null);

      const [
        contractsData,
        suppliersData,
        itemsData,
        movementsData,
        processosRes,
        pcaRes,
        documents,
        inspections,
      ] = await Promise.all([
        carregarTodasAsPaginas<{
          id: string;
          number: string;
          object: string | null;
          instrument_type: string | null;
          total_value: number;
          status: string;
          start_date: string | null;
          end_date: string | null;
          supplier_id: string | null;
          process_id: string | null;
        }>((inicio, fim) =>
          db
            .from("contracts")
            .select(
              "id,number,object,instrument_type,total_value,status,start_date,end_date,supplier_id,process_id",
            )
            .eq("tenant_id", tenantId)
            .order("total_value", { ascending: false })
            .order("id", { ascending: true })
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<{ id: string; legal_name: string; trade_name: string | null }>(
          (inicio, fim) =>
            db
              .from("suppliers")
              .select("id,legal_name,trade_name")
              .eq("tenant_id", tenantId)
              .order("id", { ascending: true })
              .range(inicio, fim),
        ),
        carregarTodasAsPaginas<ItemContrato>((inicio, fim) =>
          db
            .from("contract_items")
            .select("id,contract_id,unit_value,description,unit,quantity_total,created_at")
            .eq("tenant_id", tenantId)
            .order("id", { ascending: true })
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<MovimentoBruto>((inicio, fim) =>
          db
            .from("contract_item_movements")
            .select("id,contract_item_id,movement_type,quantity,unit_value_snapshot,created_at")
            .eq("tenant_id", tenantId)
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(inicio, fim),
        ),
        carregarTodasAsPaginas<{
          id: string;
          modality: string;
          status: string;
          estimated_value: number | null;
        }>((inicio, fim) =>
          db
            .from("procurement_processes")
            .select("id,modality,status,estimated_value")
            .eq("tenant_id", tenantId)
            .neq("status", "arquivado")
            .order("id")
            .range(inicio, fim),
        ).catch(() => null),
        carregarTodasAsPaginas<{
          id: string;
          review_status: string | null;
          process_id: string | null;
        }>((inicio, fim) =>
          db
            .from("annual_procurement_demands")
            .select("id,review_status,process_id")
            .eq("tenant_id", tenantId)
            .eq("plan_year", new Date().getFullYear())
            .order("id")
            .range(inicio, fim),
        ).catch(() => null),
        carregarTodasAsPaginas<BIDocument>((inicio, fim) =>
          db
            .from("supplier_documents")
            .select("supplier_id,expires_at,status")
            .eq("tenant_id", tenantId)
            .order("id")
            .range(inicio, fim),
        ).catch(() => null),
        carregarTodasAsPaginas<BIInspection>((inicio, fim) =>
          db
            .from("contract_inspection_records")
            .select("contract_id,status")
            .eq("tenant_id", tenantId)
            .order("id")
            .range(inicio, fim),
        ).catch(() => null),
      ]);

      if (req !== requisicaoRef.current) return;

      setSources({
        items: itemsData,
        movements: movementsData,
        processes: processosRes,
        documents,
        inspections,
      });
      const processosAtivosList = (processosRes ?? []).filter((p) => p.status !== "concluido");
      const processosConcluidos = (processosRes ?? []).filter(
        (p) => p.status === "concluido",
      ).length;
      const valorEmTramitacao = processosAtivosList.reduce(
        (acc, p) => acc + (typeof p.estimated_value === "number" ? p.estimated_value : 0),
        0,
      );
      const dispensasAcimaTeto = processosAtivosList.filter(
        (p) =>
          p.modality === "dispensa" &&
          typeof p.estimated_value === "number" &&
          p.estimated_value > LIMITES_LEI_14133.dispensaComprasServicos,
      ).length;
      const pcaAprovadasList = (pcaRes ?? []).filter(
        (d) =>
          d.review_status === "approved" ||
          d.review_status === "converted" ||
          Boolean(d.process_id),
      );
      const pcaConvertidas = pcaAprovadasList.filter(
        (d) => d.review_status === "converted" || Boolean(d.process_id),
      ).length;
      const pcaPercentual =
        pcaAprovadasList.length > 0
          ? Math.round((pcaConvertidas / pcaAprovadasList.length) * 100)
          : 0;
      setGovernanca(
        processosRes !== null && pcaRes !== null
          ? {
              processosAtivos: processosAtivosList.length,
              processosConcluidos,
              valorEmTramitacao,
              dispensasAcimaTeto,
              pcaAprovadas: pcaAprovadasList.length,
              pcaConvertidas,
              pcaPercentual,
            }
          : null,
      );

      const supplierMap = new Map<string, string>();
      for (const s of suppliersData) {
        supplierMap.set(s.id, s.legal_name || s.trade_name || "Fornecedor");
      }

      const itemToContractMap = new Map<string, string>();
      for (const item of itemsData) {
        itemToContractMap.set(item.id, item.contract_id);
      }

      const contratosMapeados: ContratoCompleto[] = contractsData.map((c) => ({
        id: c.id,
        number: c.number,
        object: c.object,
        instrument_type: c.instrument_type,
        total_value: Number(c.total_value) || 0,
        status: c.status,
        start_date: c.start_date,
        end_date: c.end_date,
        supplier_id: c.supplier_id,
        process_id: c.process_id,
        supplier_name:
          (c.supplier_id && supplierMap.get(c.supplier_id)) || "Fornecedor não informado",
      }));

      const movimentosMapeados: MovimentoOFResumo[] = movementsData.map((m) => ({
        contract_id: itemToContractMap.get(m.contract_item_id) || "",
        quantity: Number(m.quantity) || 0,
        unit_price: Number(m.unit_value_snapshot) || 0,
        created_at: m.created_at,
        movement_type:
          m.movement_type === "consumption"
            ? "consumption"
            : m.movement_type === "reversal"
              ? "reversal"
              : "adjustment",
      }));

      setContratos(contratosMapeados);
      setMovimentos(movimentosMapeados);
    } catch (err: unknown) {
      if (req !== requisicaoRef.current) return;
      const msg = err instanceof Error ? err.message : "Erro ao carregar dados de BI";
      const textoErro = bancoNaoConfigurado(msg)
        ? "A estrutura de contratos ainda está pendente nesta base."
        : msg;
      setContratos([]);
      setMovimentos([]);
      setSources(null);
      setGovernanca(null);
      setErro(textoErro);
      toast.error("Falha ao carregar relatórios", { description: textoErro });
    } finally {
      if (req === requisicaoRef.current) setLoading(false);
    }
  }, [tenantId, moduloRelatorios, moduloContratos]);

  useEffect(() => {
    void carregarDados();
    return () => {
      requisicaoRef.current += 1;
    };
  }, [carregarDados]);

  const contratosFiltrados = useMemo(() => {
    const anoAtual = new Date().getFullYear();
    const limiteAnoAtual = `${anoAtual}-01-01`;
    const limite12m = dataHojeLocalISO(new Date(Date.now() - 365 * 86_400_000));
    const termo = busca.trim().toLocaleLowerCase("pt-BR");

    return contratos.filter((c) => {
      if (periodo === "ano_atual" && (!c.start_date || c.start_date < limiteAnoAtual)) return false;
      if (periodo === "12m" && (!c.start_date || c.start_date < limite12m)) return false;

      if (filtroStatus === "vigentes") {
        if (c.status !== "active" && c.status !== "vigente") return false;
      } else if (filtroStatus !== "todos" && c.status !== filtroStatus) {
        return false;
      }

      if (filtroInstrumento !== "todos" && c.instrument_type !== filtroInstrumento) return false;

      if (!termo) return true;
      return [c.number, c.supplier_name, c.object]
        .filter(Boolean)
        .some((v) => String(v).toLocaleLowerCase("pt-BR").includes(termo));
    });
  }, [contratos, periodo, filtroStatus, filtroInstrumento, busca]);

  const strategicBI = useMemo(
    () =>
      sources
        ? calculateStrategicBI({
            allContracts: contratos,
            selected: contratosFiltrados,
            ...sources,
            today: dataHojeLocalISO(),
          })
        : null,
    [contratos, contratosFiltrados, sources],
  );

  const movimentosFiltrados = useMemo(() => {
    const idsValidos = new Set(contratosFiltrados.map((c) => c.id));
    return movimentos.filter((m) => idsValidos.has(m.contract_id));
  }, [contratosFiltrados, movimentos]);

  const metricasBI: MetricasBI = useMemo(() => {
    const contratosResumo: ContratoResumo[] = contratosFiltrados.map((c) => ({
      id: c.id,
      supplier_name: c.supplier_name,
      supplier_id: c.supplier_id,
      total_value: c.total_value,
      status: c.status,
    }));

    return calcularMetricasBI(contratosResumo, movimentosFiltrados);
  }, [contratosFiltrados, movimentosFiltrados]);

  const dadosDistribuicaoInstrumentos: DistribuicaoInstrumento[] = useMemo(() => {
    return calcularDistribuicaoInstrumentos(contratosFiltrados);
  }, [contratosFiltrados]);

  const dadosEvolucaoMensal: EvolucaoMensalConsumo[] = useMemo(() => {
    return calcularEvolucaoMensalConsumo(movimentosFiltrados, 6);
  }, [movimentosFiltrados]);

  const dadosGraficoDonut = useMemo(() => {
    return dadosDistribuicaoInstrumentos.map((item, index) => ({
      name: item.rotulo,
      value: item.valorTotal,
      quantidade: item.quantidade,
      percentual: item.percentualValor,
      fill: CORES_DONUT[index % CORES_DONUT.length],
    }));
  }, [dadosDistribuicaoInstrumentos]);

  const consumoPorContrato = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of movimentosFiltrados) {
      const subtotal =
        m.total_value != null
          ? Number(m.total_value)
          : (Number(m.quantity) || 0) * (Number(m.unit_price) || 0);
      if (!Number.isFinite(subtotal)) continue;
      const atual = map.get(m.contract_id) || 0;
      if (m.movement_type === "consumption") {
        map.set(m.contract_id, atual + subtotal);
      } else if (m.movement_type === "reversal") {
        map.set(m.contract_id, atual - subtotal);
      }
    }
    for (const [k, v] of map.entries()) {
      map.set(k, Math.max(0, Math.round((v + Number.EPSILON) * 100) / 100));
    }
    return map;
  }, [movimentosFiltrados]);

  const topContratosVigentes = useMemo(() => {
    return contratosFiltrados
      .filter((c) => c.status === "active" || c.status === "vigente")
      .sort((a, b) => b.total_value - a.total_value)
      .slice(0, 5)
      .map((c) => {
        const consumido = consumoPorContrato.get(c.id) || 0;
        const saldo = Math.max(0, c.total_value - consumido);
        const percentual = c.total_value > 0 ? Math.min(100, (consumido / c.total_value) * 100) : 0;
        return {
          ...c,
          consumido,
          saldo,
          percentual: Number(percentual.toFixed(1)),
        };
      });
  }, [contratosFiltrados, consumoPorContrato]);

  const dadosGrafico = useMemo(() => {
    return metricasBI.rankingFornecedores.map((item, index) => ({
      name: item.fornecedor.length > 20 ? `${item.fornecedor.slice(0, 18)}…` : item.fornecedor,
      nomeCompleto: item.fornecedor,
      valor: item.valorTotal,
      contratos: item.qtdContratos,
      fill: CORES_GRAFICO[index % CORES_GRAFICO.length],
    }));
  }, [metricasBI.rankingFornecedores]);

  const linhasExportacao: ContratoExportRow[] = useMemo(() => {
    return contratosFiltrados.map((c) => {
      const consumido = consumoPorContrato.get(c.id) || 0;
      const saldo = Math.max(0, c.total_value - consumido);
      const percentual = c.total_value > 0 ? (consumido / c.total_value) * 100 : 0;

      return {
        numero: c.number,
        tipo: c.instrument_type
          ? (INSTRUMENTO_ROTULOS[c.instrument_type] ?? c.instrument_type)
          : "Contrato",
        fornecedor: c.supplier_name,
        objeto: c.object || "Não especificado",
        total: c.total_value.toFixed(2),
        consumido: consumido.toFixed(2),
        saldo: saldo.toFixed(2),
        percentual: `${percentual.toFixed(1)}%`,
        vigencia: c.end_date ? formatarData(c.end_date) : "—",
        status: STATUS_CONTRATO_ROTULOS[c.status] ?? c.status,
      };
    });
  }, [contratosFiltrados, consumoPorContrato]);

  const colunasExportacao: CsvColumn<ContratoExportRow>[] = [
    { header: "Número", value: (r) => r.numero },
    { header: "Instrumento", value: (r) => r.tipo },
    { header: "Fornecedor", value: (r) => r.fornecedor },
    { header: "Objeto", value: (r) => r.objeto },
    { header: "Valor Total (R$)", value: (r) => r.total },
    { header: "Consumido em OF (R$)", value: (r) => r.consumido },
    { header: "Saldo Restante (R$)", value: (r) => r.saldo },
    { header: "% Executado", value: (r) => r.percentual },
    { header: "Vigência", value: (r) => r.vigencia },
    { header: "Status", value: (r) => r.status },
  ];

  async function exportarPdfOficial() {
    if (!tenantId || !selecionado || gerandoPdfOficial || loading || erro) return;
    const req = requisicaoRef.current;

    const periodoRotulo =
      periodo === "ano_atual"
        ? `Exercício Atual (${new Date().getFullYear()})`
        : periodo === "12m"
          ? "Últimos 12 Meses"
          : "Todo o Histórico";

    const payload: ExecutiveReportPayload = {
      tenantName: selecionado.nome,
      periodoRotulo,
      kpis: {
        totalContratado: metricasBI.totalContratado,
        totalConsumido: metricasBI.totalExecutadoOF,
        saldoRestante: metricasBI.saldoRestante,
        percentualConsumo: metricasBI.percentualExecucao,
        totalContratos: contratosFiltrados.length,
        contratosVigentes: metricasBI.totalContratosAtivos,
      },
      governanca: {
        aderenciaPcaPercent: governanca?.pcaPercentual ?? 0,
        totalDemandasPca: governanca?.pcaAprovadas ?? 0,
        demandasConvertidas: governanca?.pcaConvertidas ?? 0,
        limiteDispensaObras: LIMITES_LEI_14133.dispensaObrasEngenharia,
        consumoDispensaObras: 0,
        limiteDispensaCompras: LIMITES_LEI_14133.dispensaComprasServicos,
        consumoDispensaCompras: governanca?.valorEmTramitacao ?? 0,
      },
      strategicSummary: strategicBI ? strategicSummary(strategicBI) : [],
      governanceNotes: governanca
        ? [
            `PCA da Secretaria: ${governanca.pcaConvertidas} de ${governanca.pcaAprovadas} demandas aprovadas convertidas em processo.`,
            `Processos em tramitação: ${governanca.processosAtivos}.`,
            "A base não permite apurar conformidade legal ou limites consumidos de dispensa.",
          ]
        : ["Consulta de governança indisponível."],
      topFornecedores: metricasBI.rankingFornecedores.slice(0, 5).map((f) => ({
        name: f.fornecedor,
        total: f.valorTotal,
        percentual:
          metricasBI.totalContratado > 0 ? (f.valorTotal / metricasBI.totalContratado) * 100 : 0,
      })),
      contratos: contratosFiltrados.map((c) => {
        const consumido = consumoPorContrato.get(c.id) || 0;
        const saldo = Math.max(0, c.total_value - consumido);
        const percentual = c.total_value > 0 ? (consumido / c.total_value) * 100 : 0;
        return {
          numero: c.number,
          tipo: c.instrument_type
            ? (INSTRUMENTO_ROTULOS[c.instrument_type] ?? c.instrument_type)
            : "Contrato",
          fornecedor: c.supplier_name,
          objeto: c.object || "Não especificado",
          total: c.total_value,
          consumido,
          saldo,
          percentual,
          status: STATUS_CONTRATO_ROTULOS[c.status] ?? c.status,
          vigenciaFim: c.end_date ? formatarData(c.end_date) : null,
        };
      }),
      generatedBy: "Gestão Municipal",
      generatedAt: new Date(),
    };

    setGerandoPdfOficial(true);
    try {
      const { buildExecutiveReportDocumentText } =
        await import("@/lib/executive-report-pdf-helper");
      const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
        await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);

      const branding = await carregarTimbradoSecretaria(tenantId, selecionado.nome);
      const documentText = buildExecutiveReportDocumentText(payload);
      const title = `Relatório Executivo Oficial — ${selecionado.nome}`;

      // Gerar em formato paisagem (landscape) para ampla legibilidade da tabela
      const docxBytes = await buildDocxFromText(documentText, title, "landscape");
      const model = await docxToModel(docxBytes);
      const pdfBytes = await renderPdf(model, {
        branding,
        title,
        useTemplatePageSize: true,
      });

      if (req !== requisicaoRef.current) return;
      const blob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
        type: "application/pdf",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `relatorio-executivo-oficial-${dataHojeLocalISO()}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);

      toast.success("Relatório Executivo Oficial gerado em PDF com sucesso!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao gerar PDF oficial.");
    } finally {
      setGerandoPdfOficial(false);
    }
  }

  if (carregandoTenant) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );
  }

  if (bancoPendente) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Estrutura pendente</AlertTitle>
        <AlertDescription>O banco ainda não está disponível para esta conta.</AlertDescription>
      </Alert>
    );
  }

  if (erroTenant) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Falha ao carregar organizações</AlertTitle>
        <AlertDescription>{erroTenant}</AlertDescription>
      </Alert>
    );
  }

  if (!selecionado) {
    return (
      <Alert>
        <AlertTitle>Selecione uma Secretaria</AlertTitle>
        <AlertDescription>
          Os indicadores executivos e relatórios financeiros são isolados por Secretaria.
        </AlertDescription>
      </Alert>
    );
  }

  if (!moduloRelatorios || !moduloContratos) {
    return (
      <Alert>
        <AlertTitle>Módulo indisponível no plano atual</AlertTitle>
        <AlertDescription>
          Esta página requer os módulos de Relatórios Executivos e Contratos habilitados para{" "}
          {selecionado.nome}.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="space-y-6 pb-12">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="primus-module-title">Relatórios &amp; BI</h1>
            <Badge
              variant="outline"
              className="text-xs bg-primary/5 text-primary border-primary/20"
            >
              BI & Indicadores
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mt-1">
            Visão gerencial consolidada de contratações, ordens de fornecimento, consumo de saldo e
            concentração de mercado em {selecionado.nome}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => void carregarDados()}
            disabled={loading}
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
            Atualizar
          </Button>
          {podeExportarRelatorio && (
            <ReportExportActions
              title={`Relatório Executivo de Contratos — ${selecionado.nome}`}
              filename={`relatorio-executivo-contratos-${dataHojeLocalISO()}`}
              columns={colunasExportacao}
              rows={linhasExportacao}
              disabled={loading || !!erro}
              onExportPdfOfficial={exportarPdfOficial}
              gerandoPdfOfficial={gerandoPdfOficial}
              pdfOfficialLabel="Baixar PDF Oficial"
            />
          )}
        </div>
      </div>

      {/* Barra de Filtros */}
      <Card className="rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
        <CardContent className="p-4">
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <div className="relative">
              <Filter className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                placeholder="Buscar contrato, objeto ou fornecedor…"
                className="h-9 pl-8 text-xs"
              />
            </div>

            <Select
              value={periodo}
              onValueChange={(val) => setPeriodo(val as "todos" | "ano_atual" | "12m")}
            >
              <SelectTrigger className="h-9 text-xs">
                <Calendar className="w-3.5 h-3.5 mr-1.5 text-muted-foreground" />
                <SelectValue placeholder="Período" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todo o Histórico</SelectItem>
                <SelectItem value="ano_atual">
                  Exercício Atual ({new Date().getFullYear()})
                </SelectItem>
                <SelectItem value="12m">Últimos 12 meses</SelectItem>
              </SelectContent>
            </Select>

            <Select value={filtroStatus} onValueChange={setFiltroStatus}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Situação" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas as situações</SelectItem>
                <SelectItem value="vigentes">Somente vigentes</SelectItem>
                <SelectItem value="encerrado">Encerrado</SelectItem>
                <SelectItem value="rescindido">Rescindido</SelectItem>
                <SelectItem value="suspenso">Suspenso</SelectItem>
              </SelectContent>
            </Select>

            <Select value={filtroInstrumento} onValueChange={setFiltroInstrumento}>
              <SelectTrigger className="h-9 text-xs">
                <SelectValue placeholder="Instrumento" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos os instrumentos</SelectItem>
                {Object.entries(INSTRUMENTO_ROTULOS).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {erro && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" aria-hidden />
          <AlertTitle>Erro ao consultar indicadores</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {/* Cards de KPIs Executivos */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="group flex items-center justify-between rounded-2xl border border-border/70 bg-card/90 p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-xs">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Total Contratado (Vigentes)</p>
            {loading ? (
              <Skeleton className="mt-1.5 h-7 w-32 rounded-md" />
            ) : (
              <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-foreground">
                {formatarMoeda(metricasBI.totalContratado)}
              </p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground">
              <CounterValue
                value={metricasBI.totalContratosAtivos}
                loading={loading}
                error={!!erro}
              />{" "}
              contrato(s) ativo(s)
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-xl border border-primary/20 bg-primary/5 text-primary">
            <FileSpreadsheet className="size-5" aria-hidden="true" />
          </div>
        </div>

        <div className="group flex items-center justify-between rounded-2xl border border-border/70 bg-card/90 p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-emerald-500/40 hover:shadow-xs">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Executado em OFs (Líquido)</p>
            {loading ? (
              <Skeleton className="mt-1.5 h-7 w-32 rounded-md" />
            ) : (
              <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-emerald-600 dark:text-emerald-400">
                {formatarMoeda(metricasBI.totalExecutadoOF)}
              </p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground">
              <strong>
                <CounterValue
                  value={`${metricasBI.percentualExecucao}%`}
                  loading={loading}
                  error={!!erro}
                />
              </strong>{" "}
              do valor contratado vigente
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-xl border border-emerald-500/20 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <Truck className="size-5" aria-hidden="true" />
          </div>
        </div>

        <div className="group flex items-center justify-between rounded-2xl border border-border/70 bg-card/90 p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-amber-500/40 hover:shadow-xs">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Saldo Disponível</p>
            {loading ? (
              <Skeleton className="mt-1.5 h-7 w-32 rounded-md" />
            ) : (
              <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-amber-600 dark:text-amber-400">
                {formatarMoeda(metricasBI.saldoRestante)}
              </p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground">
              Disponível para novas emissões de OF
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-xl border border-amber-500/20 bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <Coins className="size-5" aria-hidden="true" />
          </div>
        </div>

        <div className="group flex items-center justify-between rounded-2xl border border-border/70 bg-card/90 p-4 shadow-2xs transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-500/40 hover:shadow-xs">
          <div>
            <p className="text-xs font-medium text-muted-foreground">Instrumentos Filtrados</p>
            {loading ? (
              <Skeleton className="mt-1.5 h-7 w-20 rounded-md" />
            ) : (
              <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-foreground">
                {contratosFiltrados.length}
              </p>
            )}
            <p className="mt-0.5 text-xs text-muted-foreground">
              <CounterValue
                value={metricasBI.totalContratosAtivos}
                loading={loading}
                error={!!erro}
              />{" "}
              vigente(s) no recorte
            </p>
          </div>
          <div className="flex size-10 items-center justify-center rounded-xl border border-blue-500/20 bg-blue-500/10 text-blue-600 dark:text-blue-400">
            <ShieldCheck className="size-5" aria-hidden="true" />
          </div>
        </div>
      </div>

      {/* Governança Cruzada: PCA, Processos & Conformidade Lei 14.133 */}
      {!loading && !erro && strategicBI && (
        <StrategicBIPanel bi={strategicBI} tenant={selecionado.nome} />
      )}
      {!loading && !erro && !governanca && (
        <Alert>
          <AlertTitle>Governança indisponível</AlertTitle>
          <AlertDescription>
            Não foi possível consultar todos os dados de processos e PCA.
          </AlertDescription>
        </Alert>
      )}
      {!loading && !erro && governanca && (
        <Card className="rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <Layers className="w-4 h-4 text-primary" />
              Governança do Ciclo de Contratações ({new Date().getFullYear()})
            </CardTitle>
            <CardDescription className="text-xs">
              Indicadores gerais de planejamento e processos da Secretaria, fora dos filtros
              contratuais.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/20 p-3.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Execução do PCA ({new Date().getFullYear()})</span>
                <span className="font-semibold text-foreground">{governanca.pcaPercentual}%</span>
              </div>
              <Progress value={governanca.pcaPercentual} className="h-2" />
              <p className="text-xs text-muted-foreground">
                {governanca.pcaConvertidas} de {governanca.pcaAprovadas} demanda(s) convertida(s) em
                processo
              </p>
            </div>
            <div className="space-y-1 rounded-xl border border-border/60 bg-muted/20 p-3.5">
              <p className="text-xs text-muted-foreground">Processos na esteira</p>
              <p className="text-lg font-bold tabular-nums">
                {governanca.processosAtivos} ativo(s) · {governanca.processosConcluidos}{" "}
                concluído(s)
              </p>
              <p className="text-xs text-muted-foreground">
                Volume em tramitação: {formatarMoeda(governanca.valorEmTramitacao)}
              </p>
            </div>
            <div className="space-y-1 rounded-xl border border-border/60 bg-muted/20 p-3.5">
              <p className="text-xs text-muted-foreground">Triagem de estimativas de dispensa</p>
              <div className="flex items-center gap-2">
                {governanca.dispensasAcimaTeto > 0 ? (
                  <Badge
                    variant="outline"
                    className="border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  >
                    {governanca.dispensasAcimaTeto} acima da referência configurada
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  >
                    Nenhuma estimativa acima da referência
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                Triagem indicativa, não atesta conformidade legal.
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Gráfico de Distribuição por Fornecedor & Painel Sintético */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-primary" />
                  Top 5 Maiores Fornecedores (Vigentes)
                </CardTitle>
                <CardDescription className="text-xs">
                  Concentração de contratações vigentes por fornecedor no recorte selecionado.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div
                className="flex h-72 w-full flex-col justify-end gap-3 pt-4"
                aria-busy="true"
                aria-label="Carregando gráfico de fornecedores"
              >
                <div className="flex h-52 items-end justify-between gap-4 px-6">
                  <Skeleton className="h-36 w-16 rounded-t-md" />
                  <Skeleton className="h-48 w-16 rounded-t-md" />
                  <Skeleton className="h-28 w-16 rounded-t-md" />
                  <Skeleton className="h-40 w-16 rounded-t-md" />
                  <Skeleton className="h-20 w-16 rounded-t-md" />
                </div>
                <Skeleton className="h-4 w-full rounded-sm" />
              </div>
            ) : dadosGrafico.length === 0 ? (
              <EmptyState
                icon={BarChart3}
                title="Nenhum contrato vigente no gráfico"
                description="Não há contratos vigentes cadastrados ou correspondentes aos filtros para compor a distribuição de mercado."
              />
            ) : (
              <div className="h-72 w-full pt-4">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dadosGrafico}
                    margin={{ top: 10, right: 10, left: 10, bottom: 25 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                    <XAxis
                      dataKey="name"
                      tick={{ fontSize: 11 }}
                      interval={0}
                      angle={-15}
                      textAnchor="end"
                    />
                    <YAxis
                      tickFormatter={(val: number) => `R$ ${(val / 1000).toFixed(0)}k`}
                      tick={{ fontSize: 11 }}
                    />
                    <Tooltip
                      formatter={(val: number) => [formatarMoeda(val), "Valor Contratado"]}
                      labelFormatter={(_, payload) =>
                        (payload?.[0]?.payload as { nomeCompleto?: string } | undefined)
                          ?.nomeCompleto || ""
                      }
                      contentStyle={{
                        backgroundColor: "var(--background)",
                        borderColor: "var(--border)",
                        fontSize: "12px",
                        borderRadius: "8px",
                      }}
                    />
                    <Bar dataKey="valor" radius={[4, 4, 0, 0]}>
                      {dadosGrafico.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.fill} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-primary" />
              Detalhamento dos Maiores Fornecedores
            </CardTitle>
            <CardDescription className="text-xs">
              Valores acumulados e representatividade no volume de compras vigentes da Secretaria.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1 space-y-4">
            {loading ? (
              <div
                className="space-y-3 pt-2"
                aria-busy="true"
                aria-label="Carregando detalhamento de fornecedores"
              >
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="space-y-1.5">
                    <div className="flex justify-between">
                      <Skeleton className="h-4 w-40 rounded-sm" />
                      <Skeleton className="h-4 w-24 rounded-sm" />
                    </div>
                    <Skeleton className="h-2 w-full rounded-full" />
                  </div>
                ))}
              </div>
            ) : metricasBI.rankingFornecedores.length === 0 ? (
              <EmptyState
                icon={TrendingUp}
                title="Sem fornecedores vigentes"
                description="Nenhum fornecedor com contrato ativo no recorte selecionado."
              />
            ) : (
              <div className="space-y-3">
                {metricasBI.rankingFornecedores.map((item, idx) => {
                  const percentualDoTotal =
                    metricasBI.totalContratado > 0
                      ? (item.valorTotal / metricasBI.totalContratado) * 100
                      : 0;

                  return (
                    <div key={item.fornecedor} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-foreground flex items-center gap-1.5 truncate max-w-[280px]">
                          <span
                            className="w-2.5 h-2.5 rounded-full inline-block shrink-0"
                            style={{ backgroundColor: CORES_GRAFICO[idx % CORES_GRAFICO.length] }}
                          />
                          {item.fornecedor}
                        </span>
                        <span className="tabular-nums font-medium text-muted-foreground">
                          {formatarMoeda(item.valorTotal)} ({percentualDoTotal.toFixed(1)}%)
                        </span>
                      </div>
                      <Progress value={percentualDoTotal} className="h-1.5" />
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Distribuição por Instrumento Jurídico (Donut + Painel Comparativo) */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <PieChartIcon className="h-4 w-4 text-primary" />
              Distribuição por Instrumento Jurídico
            </CardTitle>
            <CardDescription className="text-xs">
              Proporção de recursos alocados entre Contratos, Atas de Registro de Preços e outros
              instrumentos.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div
                className="flex h-[260px] flex-col items-center justify-center gap-4"
                aria-busy="true"
                aria-label="Carregando gráfico por instrumento jurídico"
              >
                <Skeleton className="h-44 w-44 rounded-full" />
                <div className="flex gap-3">
                  <Skeleton className="h-3 w-20 rounded-sm" />
                  <Skeleton className="h-3 w-20 rounded-sm" />
                  <Skeleton className="h-3 w-20 rounded-sm" />
                </div>
              </div>
            ) : dadosGraficoDonut.length === 0 ? (
              <EmptyState
                icon={PieChartIcon}
                title="Sem instrumentos para o gráfico"
                description="Não há contratos ou atas no recorte atual para exibir a proporção por instrumento jurídico."
              />
            ) : (
              <ResponsiveContainer width="100%" height={260}>
                <PieChart>
                  <Pie
                    data={dadosGraficoDonut}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={60}
                    outerRadius={90}
                    paddingAngle={3}
                  >
                    {dadosGraficoDonut.map((entry, index) => (
                      <Cell key={`donut-cell-${index}`} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip
                    formatter={(val: number) => [formatarMoeda(val), "Volume Alocado"]}
                    contentStyle={{
                      backgroundColor: "var(--background)",
                      borderColor: "var(--border)",
                      fontSize: "12px",
                      borderRadius: "8px",
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card className="flex flex-col justify-between rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-primary" />
              Detalhamento por Instrumento
            </CardTitle>
            <CardDescription className="text-xs">
              Quantidade emitida, volume financeiro acumulado e representatividade sobre o total.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex-1">
            {loading ? (
              <div
                className="space-y-4"
                aria-busy="true"
                aria-label="Carregando detalhamento por instrumento"
              >
                {[1, 2, 3].map((i) => (
                  <div key={i} className="space-y-2">
                    <div className="flex justify-between">
                      <Skeleton className="h-4 w-36 rounded-sm" />
                      <Skeleton className="h-4 w-28 rounded-sm" />
                    </div>
                    <Skeleton className="h-2 w-full rounded-full" />
                  </div>
                ))}
              </div>
            ) : dadosDistribuicaoInstrumentos.length === 0 ? (
              <EmptyState
                icon={Layers}
                title="Nenhum instrumento encontrado"
                description="Ajuste os filtros ou cadastre novos contratos e atas para visualizar o comparativo."
              />
            ) : (
              <div className="space-y-4">
                {dadosDistribuicaoInstrumentos.map((item, idx) => {
                  const cor = CORES_DONUT[idx % CORES_DONUT.length];
                  return (
                    <div key={item.tipo} className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2">
                          <Badge
                            variant="outline"
                            className="gap-1.5 border-border/70 bg-background font-medium"
                          >
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: cor }}
                              aria-hidden="true"
                            />
                            {item.rotulo}
                          </Badge>
                          <span className="text-muted-foreground tabular-nums">
                            {item.quantidade} instrumento(s)
                          </span>
                        </div>
                        <span className="font-medium tabular-nums text-foreground">
                          {formatarMoeda(item.valorTotal)} ({item.percentualValor.toFixed(1)}%)
                        </span>
                      </div>
                      <Progress value={item.percentualValor} className="h-2" />
                    </div>
                  );
                })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Evolução Mensal de Consumo de Ordens de Fornecimento */}
      <Card className="rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Activity className="h-4 w-4 text-primary" />
            Evolução Mensal de Execução de Ordens de Fornecimento
          </CardTitle>
          <CardDescription className="text-xs">
            Histórico cronológico de consumo líquido de materiais e serviços via OFs nos últimos
            meses.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div
              className="flex h-[260px] flex-col justify-end gap-3 pt-4"
              aria-busy="true"
              aria-label="Carregando evolução mensal de consumo"
            >
              <Skeleton className="h-48 w-full rounded-xl" />
              <Skeleton className="h-4 w-full rounded-sm" />
            </div>
          ) : dadosEvolucaoMensal.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="Sem movimentações registradas no período"
              description="Nenhuma ordem de fornecimento ou consumo com data válida foi localizado no recorte selecionado."
            />
          ) : (
            <ResponsiveContainer width="100%" height={260}>
              <AreaChart
                data={dadosEvolucaoMensal}
                margin={{ top: 10, right: 10, left: 10, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="corConsumo" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0f766e" stopOpacity={0.4} />
                    <stop offset="95%" stopColor="#0f766e" stopOpacity={0.0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} opacity={0.3} />
                <XAxis dataKey="rotulo" tick={{ fontSize: 11 }} />
                <YAxis
                  tickFormatter={(val: number) => `R$ ${(val / 1000).toFixed(0)}k`}
                  tick={{ fontSize: 11 }}
                />
                <Tooltip
                  formatter={(val: number) => [formatarMoeda(val), "Consumo no Mês"]}
                  contentStyle={{
                    backgroundColor: "var(--background)",
                    borderColor: "var(--border)",
                    fontSize: "12px",
                    borderRadius: "8px",
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="consumoLiquido"
                  stroke="#0f766e"
                  strokeWidth={2}
                  fillOpacity={1}
                  fill="url(#corConsumo)"
                />
              </AreaChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Tabela Sintética: 5 Maiores Contratos Vigentes */}
      <Card className="rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Layers className="w-4 h-4 text-primary" />
                Top 5 Maiores Contratos Vigentes e Execução de Saldo
              </CardTitle>
              <CardDescription className="text-xs">
                Acompanhamento do consumo líquido de saldo através das Ordens de Fornecimento.
              </CardDescription>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/contratos" className="text-xs text-primary flex items-center gap-1">
                Ver todos os contratos <ArrowUpRight className="w-3.5 h-3.5" />
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div
              className="space-y-3"
              aria-busy="true"
              aria-label="Carregando maiores contratos vigentes"
            >
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-4 rounded-xl border border-border/60 p-3"
                >
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-32 rounded-sm" />
                    <Skeleton className="h-3 w-64 rounded-sm" />
                  </div>
                  <Skeleton className="h-5 w-24 rounded-sm" />
                  <Skeleton className="h-3 w-28 rounded-full" />
                </div>
              ))}
            </div>
          ) : topContratosVigentes.length === 0 ? (
            <EmptyState
              icon={Layers}
              title="Nenhum contrato vigente no recorte"
              description="Não foram encontrados contratos com status vigente para os filtros aplicados."
              {...(busca ||
              filtroStatus !== "todos" ||
              filtroInstrumento !== "todos" ||
              periodo !== "todos"
                ? {
                    action: {
                      label: "Limpar filtros",
                      onClick: () => {
                        setBusca("");
                        setPeriodo("todos");
                        setFiltroStatus("todos");
                        setFiltroInstrumento("todos");
                      },
                    },
                  }
                : {})}
            />
          ) : (
            <div className="overflow-hidden rounded-xl border border-border/70">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/50">
                    <TableHead className="w-[140px]">Contrato</TableHead>
                    <TableHead>Fornecedor e Objeto</TableHead>
                    <TableHead className="w-[130px] text-right">Valor Total</TableHead>
                    <TableHead className="w-[130px] text-right">Executado (OF)</TableHead>
                    <TableHead className="w-[130px] text-right">Saldo Restante</TableHead>
                    <TableHead className="w-[160px]">Consumo do Saldo</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {topContratosVigentes.map((contrato) => (
                    <TableRow key={contrato.id} className="hover:bg-muted/40 transition-colors">
                      <TableCell className="font-semibold text-xs">
                        {contrato.number}
                        {contrato.end_date && (
                          <div className="text-xs text-muted-foreground font-normal">
                            Fim: {formatarData(contrato.end_date)}
                          </div>
                        )}
                      </TableCell>

                      <TableCell>
                        <div className="font-medium text-xs text-foreground">
                          {contrato.supplier_name}
                        </div>
                        {contrato.object && (
                          <div className="text-xs text-muted-foreground line-clamp-1">
                            {contrato.object}
                          </div>
                        )}
                      </TableCell>

                      <TableCell className="text-right text-xs font-semibold tabular-nums">
                        {formatarMoeda(contrato.total_value)}
                      </TableCell>

                      <TableCell className="text-right text-xs text-emerald-600 dark:text-emerald-400 font-medium tabular-nums">
                        {formatarMoeda(contrato.consumido)}
                      </TableCell>

                      <TableCell className="text-right text-xs text-amber-600 dark:text-amber-400 font-medium tabular-nums">
                        {formatarMoeda(contrato.saldo)}
                      </TableCell>

                      <TableCell>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-xs text-muted-foreground">
                            <span>{contrato.percentual}%</span>
                            <span>{(100 - contrato.percentual).toFixed(1)}% disp.</span>
                          </div>
                          <Progress value={contrato.percentual} className="h-2" />
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
