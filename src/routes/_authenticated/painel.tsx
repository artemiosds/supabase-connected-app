import { createFileRoute, Link, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  FilePlus2,
  FileText,
  Loader2,
  MailPlus,
  ReceiptText,
  ScrollText,
  Search,
  ShieldCheck,
  Truck,
  Users,
  Workflow,
} from "lucide-react";
import { MyTasks } from "@/components/dashboard/my-tasks";
import { CounterValue } from "@/components/counter-value";
import { TestDataVisibilityToggle } from "@/components/test-data-visibility";
import { useTestDataVisibility } from "@/hooks/use-test-data-visibility";
import {
  hasExplicitTestMarker,
  isTestContract,
  isTestGeneratedDocument,
  isTestProcess,
  isTestSupplierDocument,
  partitionTestData,
  testSupplierIdSet,
} from "@/lib/test-data-visibility";
import { ExecutivePipelineCard } from "@/components/dashboard/executive-pipeline-card";
import { ManagerRadarCard } from "@/components/dashboard/manager-radar-card";
import { consolidarRadarGestor, type ResumoRadarGestor } from "@/lib/manager-radar-helper";
import {
  avaliarProntidaoSecretaria,
  resumirEsteiraProcessos,
  type ProcessoResumoPainel,
  type ResultadoProntidaoSecretaria,
  type ResumoEsteiraPainel,
} from "@/lib/executive-dashboard-helper";
import { useAuth } from "@/hooks/use-auth";
import { useTenant } from "@/hooks/use-tenant";
import { useBasicMode } from "@/hooks/use-basic-mode";
import { basicHomeActions, type BasicActionId } from "@/lib/basic-mode";
import { rotuloInstrumento } from "@/lib/direct-document";
import { isCommercialModuleEnabled } from "@/lib/commercial-access";
import { dataHojeLocalISO, formatarMoeda } from "@/lib/contratacao";
import { carregarTodasAsPaginas, db } from "@/lib/db";
import {
  DIAS_PROCESSO_PARADO,
  listarProcessosParados,
  type ProcessoParado,
} from "@/lib/process-stagnation";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";

export const Route = createFileRoute("/_authenticated/painel")({
  head: () => ({ meta: [{ title: "Painel — Primus Gestão" }] }),
  component: Painel,
});

type Indicadores = {
  suppliers: number | null;
  documents: number | null;
  expired: number | null;
  expiring: number | null;
  contractsExpired: number | null;
  contractsExpiring: number | null;
  members: number | null;
  generated: number | null;
  stalledProcesses: ProcessoParado[] | null;
  pipeline: ResumoEsteiraPainel | null;
  prontidao: ResultadoProntidaoSecretaria | null;
};

type FornecedorPainel = { id: string; legal_name: string; trade_name: string | null };
type DocumentoPainel = {
  id: string;
  title: string;
  supplier_id: string;
  expires_at: string | null;
};
type ContratoPainel = {
  id: string;
  number: string;
  object: string | null;
  supplier_id: string | null;
  end_date: string;
  status: string;
  total_value: number;
  instrument_type: string;
  manager_name: string | null;
  inspector_name: string | null;
};
type GeradoPainel = {
  id: string;
  title: string;
  supplier_id: string | null;
  contract_id: string | null;
  process_id: string | null;
};
type EmpenhoPainel = {
  id: string;
  contract_id: string;
  number: string;
  amount: number;
  status: string;
};

/**
 * Coleções carregadas uma vez; contadores, radar, esteira, processos parados
 * e saldo/empenhos derivam delas já segregando os dados de teste. Assim a
 * alternância "Mostrar dados de teste" recalcula a tela sem nova consulta e
 * nenhum número mistura registro de teste com registro real.
 * `null` = fonte indisponível (módulo desligado ou erro), distinto de zero.
 */
type DadosPainel = {
  suppliers: FornecedorPainel[] | null;
  documents: DocumentoPainel[] | null;
  contracts: ContratoPainel[] | null;
  generated: GeradoPainel[] | null;
  members: number | null;
  processes: ProcessoResumoPainel[] | null;
  atividadesProcessos: { process_id: string; updated_at: string }[];
  empenhos: EmpenhoPainel[] | null;
  prontidao: ResultadoProntidaoSecretaria | null;
  tenantRadar: {
    trade_name?: string | null | undefined;
    manager_name?: string | null | undefined;
    ibge_code?: string | null | undefined;
  } | null;
  hoje: string;
  limite: string;
};

function Painel() {
  const { session } = useAuth();
  const { selecionado, loading: carregandoTenant, bancoPendente, erro: erroTenant } = useTenant();
  const { showTestData, setShowTestData } = useTestDataVisibility();
  const basicMode = useBasicMode();
  const [dados, setDados] = useState<DadosPainel | null>(null);
  const [loading, setLoading] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const requisicaoRef = useRef(0);
  const detalhesComplementaresRef = useRef<HTMLDetailsElement>(null);
  const dashboardHash = useRouterState({ select: (state) => state.location.hash });
  const ultimoDestino = useRef("");
  useEffect(() => {
    if (!dashboardHash) ultimoDestino.current = "";
    if (
      carregandoTenant ||
      loading ||
      !selecionado ||
      !["minhas-tarefas-titulo", "indicadores-titulo", "processos-parados-titulo"].includes(
        dashboardHash,
      )
    )
      return;
    // Indicadores e processos parados vivem na seção complementar recolhida:
    // abrir antes de focar para o atalho continuar funcionando.
    if (dashboardHash !== "minhas-tarefas-titulo" && detalhesComplementaresRef.current) {
      detalhesComplementaresRef.current.open = true;
    }
    const destino = document.getElementById(dashboardHash);
    if (!destino) return;
    const chave = `${selecionado.id}:${dashboardHash}`;
    if (ultimoDestino.current === chave) return;
    ultimoDestino.current = chave;
    // Do not steal focus if the user has already started working during loading.
    if (document.activeElement?.matches("main input, main textarea, main select")) return;
    destino.focus({ preventScroll: true });
    destino.scrollIntoView({ block: "start" });
  }, [dashboardHash, carregandoTenant, loading, selecionado]);

  const moduloFornecedores = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "fornecedores")
    : false;
  const moduloDocumentos = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "documentos")
    : false;
  const moduloContratos = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "contratos")
    : false;
  const moduloProcessos = selecionado
    ? isCommercialModuleEnabled(selecionado.enabled_modules, "processos")
    : false;

  const carregar = useCallback(async () => {
    const req = ++requisicaoRef.current;
    if (!selecionado?.id) {
      setDados(null);
      setErro(null);
      setLoading(false);
      return;
    }

    setLoading(true);
    setErro(null);
    const agora = new Date();
    const dataLimite = new Date(agora);
    dataLimite.setDate(dataLimite.getDate() + 30);
    const hoje = dataHojeLocalISO(agora);
    const limite = dataHojeLocalISO(dataLimite);
    const cutoffParalisacao = new Date(
      agora.getTime() - DIAS_PROCESSO_PARADO * 86_400_000,
    ).toISOString();
    const tenantId = selecionado.id;
    const failures: string[] = [];

    async function tentar<T>(rotulo: string, promessa: Promise<T>): Promise<T | null> {
      try {
        return await promessa;
      } catch {
        failures.push(rotulo);
        return null;
      }
    }

    const [suppliers, documents, contracts, generated, membersRes, tenantRes, complianceRes] =
      await Promise.all([
        // Fornecedores são lidos mesmo com o módulo desligado: é o vínculo que
        // identifica contrato/documento de teste sem marcador no próprio número.
        tentar(
          "fornecedores",
          carregarTodasAsPaginas<FornecedorPainel>((from, to) =>
            db
              .from("suppliers")
              .select("id, legal_name, trade_name")
              .eq("tenant_id", tenantId)
              .order("id")
              .range(from, to),
          ),
        ),
        moduloDocumentos
          ? tentar(
              "documentos",
              carregarTodasAsPaginas<DocumentoPainel>((from, to) =>
                db
                  .from("supplier_documents")
                  .select("id, title, supplier_id, expires_at")
                  .eq("tenant_id", tenantId)
                  .eq("status", "active")
                  .order("id")
                  .range(from, to),
              ),
            )
          : Promise.resolve(null),
        tentar(
          "contratos",
          carregarTodasAsPaginas<ContratoPainel>((from, to) =>
            db
              .from("contracts")
              .select(
                "id, number, object, supplier_id, end_date, status, total_value, instrument_type, manager_name, inspector_name",
              )
              .eq("tenant_id", tenantId)
              .order("id")
              .range(from, to),
          ),
        ),
        moduloDocumentos
          ? tentar(
              "documentos gerados",
              carregarTodasAsPaginas<GeradoPainel>((from, to) =>
                db
                  .from("generated_documents")
                  .select("id, title, supplier_id, contract_id, process_id")
                  .eq("tenant_id", tenantId)
                  .order("id")
                  .range(from, to),
              ),
            )
          : Promise.resolve(null),
        db
          .from("tenant_memberships")
          .select("id", { count: "exact", head: true })
          .eq("tenant_id", tenantId)
          .eq("status", "active"),
        db
          .from("tenants")
          .select("trade_name, manager_name, ibge_code")
          .eq("id", tenantId)
          .maybeSingle(),
        db
          .from("tenant_procurement_compliance")
          .select("tenant_id")
          .eq("tenant_id", tenantId)
          .maybeSingle(),
      ]);

    if (req !== requisicaoRef.current) return;

    // Empenhos alimentam o bloco de saldo da primeira tela. Fonte ausente
    // (migration pendente) apenas omite o bloco, sem derrubar o Painel.
    const empenhos = await carregarTodasAsPaginas<EmpenhoPainel>((from, to) =>
      db
        .from("contract_commitments")
        .select("id, contract_id, number, amount, status")
        .eq("tenant_id", tenantId)
        .order("id")
        .range(from, to),
    ).catch(() => null);
    if (req !== requisicaoRef.current) return;

    let processes: ProcessoResumoPainel[] | null = null;
    let atividadesProcessos: { process_id: string; updated_at: string }[] = [];
    if (moduloProcessos) {
      processes = await tentar(
        "processos",
        carregarTodasAsPaginas<ProcessoResumoPainel>((from, to) =>
          db
            .from("procurement_processes")
            .select(
              "id, number, title, stage, status, responsible_user_id, responsible_name, estimated_value, due_date, updated_at",
            )
            .eq("tenant_id", tenantId)
            // Concluídos entram na coleção para classificar documentos
            // gerados de teste vinculados a eles, igual à tela Documentos;
            // esteira e parados filtram os operacionais na derivação.
            .neq("status", "arquivado")
            .order("updated_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        ),
      );
      if (req !== requisicaoRef.current) return;
      const candidatos = (processes ?? []).filter(
        (p) => p.status !== "concluido" && p.updated_at < cutoffParalisacao,
      );
      if (candidatos.length > 0) {
        const ultimas = new Map<string, string>();
        for (let i = 0; i < candidatos.length; i += 100) {
          const grupo = candidatos.slice(i, i + 100);
          const primeiro = grupo[0];
          if (!primeiro) continue;
          const idsChunk = grupo.map((p) => p.id);
          // Os processos estão em ordem cronológica. Datas anteriores não mudam o resultado.
          const chunkRows = await tentar(
            "atividade dos processos",
            carregarTodasAsPaginas<{ process_id: string; updated_at: string }>((from, to) =>
              db
                .from("process_items")
                .select("process_id, updated_at")
                .eq("tenant_id", tenantId)
                .in("process_id", idsChunk)
                .gt("updated_at", primeiro.updated_at)
                .order("id")
                .range(from, to),
            ),
          );
          if (req !== requisicaoRef.current) return;
          for (const row of chunkRows ?? []) {
            const anterior = ultimas.get(row.process_id);
            if (!anterior || Date.parse(row.updated_at) > Date.parse(anterior)) {
              ultimas.set(row.process_id, row.updated_at);
            }
          }
        }
        atividadesProcessos = Array.from(ultimas, ([process_id, updated_at]) => ({
          process_id,
          updated_at,
        }));
      }
    }

    if (req !== requisicaoRef.current) return;
    if (membersRes.error) failures.push("servidores vinculados");
    const prontidao =
      !tenantRes.error && !complianceRes.error
        ? avaliarProntidaoSecretaria(tenantRes.data, Boolean(complianceRes.data))
        : null;

    setDados({
      suppliers,
      documents,
      contracts,
      generated,
      members: membersRes.error ? null : (membersRes.count ?? 0),
      processes,
      atividadesProcessos,
      empenhos,
      prontidao,
      tenantRadar: tenantRes.error ? null : tenantRes.data,
      hoje,
      limite,
    });
    if (failures.length) {
      setErro("Alguns indicadores não puderam ser consultados com as permissões deste perfil.");
    }
    setLoading(false);
  }, [selecionado?.id, moduloDocumentos, moduloProcessos]);

  useEffect(() => {
    void carregar();
  }, [carregar]);

  const derivado = useMemo(() => {
    const vazio: Indicadores = {
      suppliers: null,
      documents: null,
      expired: null,
      expiring: null,
      contractsExpired: null,
      contractsExpiring: null,
      members: null,
      generated: null,
      stalledProcesses: null,
      pipeline: null,
      prontidao: null,
    };
    if (!dados || !selecionado) {
      return {
        indicadores: vazio,
        radarGestor: null as ResumoRadarGestor | null,
        registrosTesteOcultos: 0,
        saldo: null as {
          contratosSemEmpenho: number;
          empenhosAtivos: number;
          valorEmpenhado: number;
        } | null,
        vencendo: [] as {
          id: string;
          number: string;
          instrumentType: string;
          fornecedor: string;
          dias: number;
          responsavel: string | null;
        }[],
      };
    }

    const idsFornecedoresTeste = testSupplierIdSet(dados.suppliers ?? []);
    const particaoFornecedores = partitionTestData(dados.suppliers ?? [], (fornecedor) =>
      idsFornecedoresTeste.has(fornecedor.id),
    );
    const particaoDocumentos = partitionTestData(dados.documents ?? [], (documento) =>
      isTestSupplierDocument(documento, idsFornecedoresTeste),
    );
    const particaoContratos = partitionTestData(dados.contracts ?? [], (contrato) =>
      isTestContract(contrato, idsFornecedoresTeste),
    );
    const particaoProcessos = partitionTestData(dados.processes ?? [], isTestProcess);
    const idsContratosTeste = new Set(particaoContratos.testRecords.map((c) => c.id));
    const idsProcessosTeste = new Set(particaoProcessos.testRecords.map((p) => p.id));
    const particaoGerados = partitionTestData(dados.generated ?? [], (documento) =>
      isTestGeneratedDocument(documento, {
        testSupplierIds: idsFornecedoresTeste,
        testContractIds: idsContratosTeste,
        testProcessIds: idsProcessosTeste,
      }),
    );

    const fornecedoresVisiveis = showTestData
      ? (dados.suppliers ?? [])
      : particaoFornecedores.visible;
    const documentosVisiveis = showTestData ? (dados.documents ?? []) : particaoDocumentos.visible;
    const contratosVisiveis = showTestData ? (dados.contracts ?? []) : particaoContratos.visible;
    const processosVisiveis = showTestData ? (dados.processes ?? []) : particaoProcessos.visible;
    const geradosVisiveis = showTestData ? (dados.generated ?? []) : particaoGerados.visible;
    const contratosVigentes = contratosVisiveis.filter((c) => c.status === "vigente");
    const processosOperacionaisVisiveis = processosVisiveis.filter(
      (p) => p.status !== "concluido" && p.status !== "arquivado",
    );

    const pipeline =
      dados.processes === null
        ? null
        : resumirEsteiraProcessos(processosOperacionaisVisiveis, session?.user.id);
    const stalledProcesses =
      dados.processes === null
        ? null
        : listarProcessosParados(
            processosOperacionaisVisiveis,
            dados.atividadesProcessos,
            new Date(),
          );

    const radarGestor =
      dados.contracts === null
        ? null
        : consolidarRadarGestor({
            tenant: { id: selecionado.id, ...dados.tenantRadar },
            contratos: contratosVigentes,
            processosParadosTotal: stalledProcesses?.length ?? null,
            dataBaseISO: dados.hoje,
          });

    let saldo: {
      contratosSemEmpenho: number;
      empenhosAtivos: number;
      valorEmpenhado: number;
    } | null = null;
    if (dados.empenhos !== null && dados.contracts !== null) {
      const idsContratosVisiveis = new Set(contratosVisiveis.map((c) => c.id));
      const empenhosVisiveis = dados.empenhos.filter(
        (empenho) =>
          showTestData ||
          (idsContratosVisiveis.has(empenho.contract_id) && !hasExplicitTestMarker(empenho.number)),
      );
      const empenhosAtivos = empenhosVisiveis.filter((empenho) => empenho.status === "active");
      const contratosComEmpenho = new Set(empenhosAtivos.map((empenho) => empenho.contract_id));
      saldo = {
        contratosSemEmpenho: contratosVigentes.filter((c) => !contratosComEmpenho.has(c.id)).length,
        empenhosAtivos: empenhosAtivos.length,
        valorEmpenhado: empenhosAtivos.reduce(
          (total, empenho) => total + Number(empenho.amount || 0),
          0,
        ),
      };
    }

    return {
      indicadores: {
        suppliers:
          !moduloFornecedores || dados.suppliers === null ? null : fornecedoresVisiveis.length,
        documents: dados.documents === null ? null : documentosVisiveis.length,
        expired:
          dados.documents === null
            ? null
            : documentosVisiveis.filter((d) => d.expires_at && d.expires_at < dados.hoje).length,
        expiring:
          dados.documents === null
            ? null
            : documentosVisiveis.filter(
                (d) => d.expires_at && d.expires_at >= dados.hoje && d.expires_at <= dados.limite,
              ).length,
        contractsExpired:
          dados.contracts === null
            ? null
            : contratosVigentes.filter((c) => c.end_date < dados.hoje).length,
        contractsExpiring:
          dados.contracts === null
            ? null
            : contratosVigentes.filter(
                (c) => c.end_date >= dados.hoje && c.end_date <= dados.limite,
              ).length,
        members: dados.members,
        generated: dados.generated === null ? null : geradosVisiveis.length,
        stalledProcesses,
        pipeline,
        prontidao: dados.prontidao,
      } satisfies Indicadores,
      radarGestor,
      vencendo: contratosVigentes
        .map((contrato) => ({
          id: contrato.id,
          number: contrato.number,
          instrumentType: contrato.instrument_type,
          fornecedor:
            fornecedoresVisiveis.find((f) => f.id === contrato.supplier_id)?.trade_name ||
            fornecedoresVisiveis.find((f) => f.id === contrato.supplier_id)?.legal_name ||
            "Fornecedor não informado",
          dias: Math.round(
            (Date.parse(`${contrato.end_date}T12:00:00`) - Date.parse(`${dados.hoje}T12:00:00`)) /
              86_400_000,
          ),
          responsavel: contrato.manager_name || contrato.inspector_name,
        }))
        .filter((contrato) => contrato.dias <= 90)
        .sort((a, b) => a.dias - b.dias)
        .slice(0, 5),
      registrosTesteOcultos:
        (moduloFornecedores ? particaoFornecedores.hiddenCount : 0) +
        particaoDocumentos.hiddenCount +
        particaoContratos.hiddenCount +
        particaoGerados.hiddenCount +
        particaoProcessos.hiddenCount,
      saldo,
    };
  }, [dados, selecionado, session?.user.id, showTestData, moduloFornecedores]);
  const indicadores = derivado.indicadores;
  const radarGestor = derivado.radarGestor;

  // Perfil ainda carregando: não piscar o painel gerencial completo para
  // quem vai cair na entrada básica.
  if (carregandoTenant || (selecionado && basicMode.profile === null))
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" />
      </div>
    );

  // Modo Básico (Fase 1): entrada por tarefa, sem painel gerencial.
  // Gestor/admin alternam para o sistema completo no menu lateral.
  if (basicMode.profile && basicMode.profile !== "completo" && selecionado) {
    const icones: Record<BasicActionId, typeof MailPlus> = {
      "emitir-oficio": MailPlus,
      "fazer-aditivo": ScrollText,
      "gerar-documento": FileText,
      "consultar-contrato": Search,
      "ver-vencimentos": CalendarClock,
      "resolver-pendencias": ClipboardList,
      "cadastrar-fornecedor": Truck,
      "registrar-empenho": ReceiptText,
      "minhas-demandas": Workflow,
      "nova-demanda": FilePlus2,
    };
    const acoes = basicHomeActions({
      canCreateDocuments: basicMode.canCreateDocuments,
      canCreateSuppliers: basicMode.canCreateSuppliers,
      contracts: basicMode.contractCapabilities,
      processes: basicMode.processCapabilities,
      modules: {
        documentos: moduloDocumentos,
        contratos: moduloContratos,
        fornecedores: moduloFornecedores,
        processos: moduloProcessos,
      },
    });
    return (
      <div className="mx-auto w-full max-w-5xl space-y-8 pb-10">
        <header className="space-y-2">
          <h1 className="text-3xl font-bold tracking-tight">O que você precisa fazer?</h1>
          <p className="text-base text-muted-foreground">
            {selecionado.nome} — escolha uma tarefa para começar.
          </p>
        </header>
        {erro && (
          <Alert>
            <AlertTitle>Algumas informações não carregaram</AlertTitle>
            <AlertDescription>{erro}</AlertDescription>
          </Alert>
        )}
        <section aria-label="Tarefas" className="grid gap-3 sm:grid-cols-2">
          {acoes.map((acao) => {
            const Icone = icones[acao.id];
            return (
              <Link
                key={acao.id}
                to={acao.para as never}
                {...(acao.search ? { search: acao.search as never } : {})}
                {...(acao.hash ? { hash: acao.hash } : {})}
                className="group flex min-h-20 items-center gap-4 rounded-2xl border bg-card px-5 py-4 shadow-sm transition-colors hover:border-primary/40 hover:bg-primary/[0.03] focus-visible:outline-2 focus-visible:outline-ring"
              >
                <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Icone className="size-5" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold">{acao.rotulo}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">
                    {acao.descricao}
                  </span>
                </span>
                <ArrowRight
                  className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden
                />
              </Link>
            );
          })}
        </section>
        {session?.user.id && (
          <MyTasks
            key={`${selecionado.id}:${session.user.id}`}
            tenantId={selecionado.id}
            userId={session.user.id}
            showTestData={showTestData}
            variant="resumo"
          />
        )}
        <section aria-labelledby="vencendo-titulo" className="space-y-3">
          <h2 id="vencendo-titulo" className="text-xl font-semibold tracking-tight">
            Vencendo em breve
          </h2>
          {loading ? (
            <Skeleton className="h-16 w-full rounded-2xl" />
          ) : derivado.vencendo.length === 0 ? (
            <p className="rounded-2xl border bg-card px-5 py-4 text-sm text-muted-foreground">
              Nenhum contrato ou ata vencendo nos próximos 90 dias.
            </p>
          ) : (
            <ul className="divide-y rounded-2xl border bg-card">
              {derivado.vencendo.map((contrato) => (
                <li key={contrato.id}>
                  <Link
                    to="/contratos"
                    search={{ contrato: contrato.id } as never}
                    className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 hover:bg-primary/[0.03] focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {rotuloInstrumento(contrato.instrumentType, contrato.number)}
                      </span>
                      <span className="block truncate text-sm text-muted-foreground">
                        {contrato.fornecedor}
                        {contrato.responsavel ? ` · Responsável: ${contrato.responsavel}` : ""}
                      </span>
                    </span>
                    <span
                      className={
                        contrato.dias < 0
                          ? "font-semibold text-destructive"
                          : contrato.dias <= 30
                            ? "font-semibold text-amber-700 dark:text-amber-400"
                            : "text-sm text-muted-foreground"
                      }
                    >
                      {contrato.dias < 0
                        ? `Vencido há ${Math.abs(contrato.dias)} dia(s)`
                        : contrato.dias === 0
                          ? "Vence hoje"
                          : `Vence em ${contrato.dias} dia(s)`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    );
  }

  const metricas = [
    {
      label: "Fornecedores cadastrados",
      value: indicadores.suppliers,
      icon: Truck,
      href: "/fornecedores",
      action: "Ver fornecedores",
      helper: "Base cadastral da Secretaria",
    },
    {
      label: "Documentos ativos",
      value: indicadores.documents,
      icon: FileText,
      href: "/documentos",
      action: "Ver documentos",
      helper: "Registros disponíveis",
    },
    {
      label: "Servidores vinculados",
      value: indicadores.members,
      icon: Users,
      href: "/usuarios",
      action: "Ver equipe",
      helper: "Acessos ativos",
    },
    {
      label: "Documentos gerados",
      value: indicadores.generated,
      icon: ClipboardList,
      href: "/documentos",
      action: "Abrir histórico",
      helper: "Produção documental",
    },
  ] as const;

  return (
    <div className="mx-auto w-full max-w-[1480px] space-y-6 pb-10">
      <section className="relative isolate overflow-hidden rounded-[28px] border border-primary/30 bg-primary px-5 py-6 text-primary-foreground shadow-[0_22px_60px_-38px_rgba(0,0,0,0.5)] sm:px-8 sm:py-7 lg:px-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-32 size-[340px] rounded-full border border-primary-foreground/15"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-8 -top-20 size-[260px] rounded-full border border-primary-foreground/10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[-150px] right-1/4 size-[310px] rounded-full bg-primary-foreground/5 blur-3xl"
        />
        <div className="relative grid gap-7 lg:grid-cols-[minmax(0,1.4fr)_minmax(250px,0.6fr)] lg:items-end">
          <div className="max-w-2xl space-y-5">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary-foreground/20 bg-primary-foreground/10 px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.16em]">
              <Activity className="size-3.5" aria-hidden="true" />
              Central de operações
            </div>
            <div>
              <p className="mb-2 text-sm font-medium text-primary-foreground/75">
                Primus Gestão · Saúde Pública
              </p>
              <h1 className="max-w-xl text-3xl font-bold leading-tight tracking-tight sm:text-4xl lg:text-[2.65rem]">
                Painel
              </h1>
              <p className="mt-2 text-lg font-medium text-primary-foreground/90">
                Seu trabalho, com mais clareza.
              </p>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-primary-foreground/85 sm:text-base">
                Acompanhe as prioridades do dia, os prazos e o andamento da gestão em um só lugar.
              </p>
            </div>
            <div className="inline-flex max-w-full items-center gap-2 rounded-lg border border-primary-foreground/15 bg-primary-foreground/10 px-3 py-2 text-sm">
              <Building2 className="size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 truncate font-medium">
                {selecionado?.nome ?? "Selecione uma Secretaria"}
              </span>
            </div>
          </div>
          {selecionado && (
            <div
              className="rounded-2xl border border-primary-foreground/25 bg-primary-foreground/10 p-5 shadow-inner backdrop-blur-md sm:p-6"
              aria-label="Radar de prazos da Secretaria"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary-foreground/80">
                  Radar de prazos
                </p>
                <CalendarClock className="size-4 text-primary-foreground/75" aria-hidden="true" />
              </div>
              <div className="mt-4 grid grid-cols-2 divide-x divide-primary-foreground/20">
                <div className="pr-4">
                  {loading ? (
                    <Skeleton className="h-9 w-14 bg-primary-foreground/20" />
                  ) : (
                    <p className="text-3xl font-bold tabular-nums sm:text-4xl">
                      {indicadores.expired === null && indicadores.contractsExpired === null
                        ? "—"
                        : (indicadores.expired ?? 0) + (indicadores.contractsExpired ?? 0)}
                    </p>
                  )}
                  <p className="mt-1 text-xs leading-relaxed text-primary-foreground/80">
                    Itens vencidos
                  </p>
                  <p className="text-xs text-primary-foreground/90">
                    {indicadores.expired ?? "—"} cert. · {indicadores.contractsExpired ?? "—"}{" "}
                    contr.
                  </p>
                </div>
                <div className="pl-4">
                  {loading ? (
                    <Skeleton className="h-9 w-14 bg-primary-foreground/20" />
                  ) : (
                    <p className="text-3xl font-bold tabular-nums sm:text-4xl">
                      {indicadores.expiring === null && indicadores.contractsExpiring === null
                        ? "—"
                        : (indicadores.expiring ?? 0) + (indicadores.contractsExpiring ?? 0)}
                    </p>
                  )}
                  <p className="mt-1 text-xs leading-relaxed text-primary-foreground/80">
                    Vencem em 30 dias
                  </p>
                  <p className="text-xs text-primary-foreground/90">
                    {indicadores.expiring ?? "—"} cert. · {indicadores.contractsExpiring ?? "—"}{" "}
                    contr.
                  </p>
                </div>
              </div>
              <Button
                asChild
                variant="secondary"
                size="lg"
                className="mt-5 w-full justify-between rounded-xl bg-primary-foreground px-4 text-primary shadow-sm transition-all duration-200 hover:bg-primary-foreground/95 hover:shadow-md active:scale-[0.98]"
              >
                <Link to="/documentos">
                  Consultar vencimentos
                  <ArrowUpRight className="size-4" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          )}
        </div>
      </section>

      {selecionado && (
        <TestDataVisibilityToggle
          showTestData={showTestData}
          onShowTestDataChange={setShowTestData}
          hiddenCount={derivado.registrosTesteOcultos}
        />
      )}
      {bancoPendente && (
        <Alert variant="destructive">
          <AlertTitle>Estrutura pendente</AlertTitle>
          <AlertDescription>O banco ainda não está disponível para esta conta.</AlertDescription>
        </Alert>
      )}
      {erroTenant && (
        <Alert variant="destructive">
          <AlertTitle>Falha ao carregar organizações</AlertTitle>
          <AlertDescription>{erroTenant}</AlertDescription>
        </Alert>
      )}
      {!selecionado ? (
        <Alert>
          <AlertTitle>Nenhuma Secretaria selecionada</AlertTitle>
          <AlertDescription>
            O administrador global pode criar uma Secretaria em Organizações. O usuário municipal
            precisa ser vinculado para acessar os módulos.
            {!erroTenant && !bancoPendente && (
              <Button asChild variant="outline" size="sm" className="mt-3">
                <Link to="/cadastro">Solicitar ou acompanhar demonstração</Link>
              </Button>
            )}
          </AlertDescription>
        </Alert>
      ) : (
        <>
          {erro && (
            <Alert>
              <AlertTitle>Indicadores parciais</AlertTitle>
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          )}

          {indicadores.prontidao && !indicadores.prontidao.pronta && (
            <Card>
              <CardContent className="space-y-3 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-semibold">Configuração inicial da Secretaria</h2>
                    <p className="text-sm text-muted-foreground">
                      {indicadores.prontidao.requisitos.length -
                        indicadores.prontidao.pendencias.length}{" "}
                      de {indicadores.prontidao.requisitos.length} requisitos cadastrados.
                    </p>
                  </div>
                  <Button asChild size="sm" variant="outline">
                    <Link to="/configuracoes">
                      Completar configuração <ArrowUpRight className="size-3.5" aria-hidden />
                    </Link>
                  </Button>
                </div>
                <progress
                  className="h-2 w-full accent-primary"
                  aria-label="Progresso da configuração cadastral"
                  value={
                    indicadores.prontidao.requisitos.length -
                    indicadores.prontidao.pendencias.length
                  }
                  max={indicadores.prontidao.requisitos.length}
                />
                <ul className="grid gap-2 text-sm sm:grid-cols-2">
                  {indicadores.prontidao.requisitos.map((item) => (
                    <li key={item.label} className="flex items-start gap-2">
                      {item.preenchido ? (
                        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                      ) : (
                        <AlertTriangle
                          className="mt-0.5 size-4 shrink-0 text-amber-600"
                          aria-hidden
                        />
                      )}
                      <span>
                        {item.label}
                        <span className="block text-xs text-muted-foreground">
                          {item.preenchido ? "Cadastrado" : "Pendente"}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  A conferência cadastral não substitui a validação jurídica nem os testes das
                  integrações.
                </p>
              </CardContent>
            </Card>
          )}

          {session?.user.id && (
            <MyTasks
              key={`${selecionado.id}:${session.user.id}`}
              tenantId={selecionado.id}
              userId={session.user.id}
              showTestData={showTestData}
            />
          )}

          {derivado.saldo &&
            (derivado.saldo.contratosSemEmpenho > 0 || derivado.saldo.empenhosAtivos > 0) && (
              <section
                aria-labelledby="saldo-empenhos-titulo"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/75 bg-card px-5 py-4 shadow-sm"
              >
                <div>
                  <h2 id="saldo-empenhos-titulo" className="text-base font-semibold">
                    Saldo e empenhos
                  </h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {derivado.saldo.contratosSemEmpenho > 0
                      ? `${derivado.saldo.contratosSemEmpenho} contrato(s) vigente(s) sem empenho ativo. `
                      : "Todos os contratos vigentes têm empenho ativo. "}
                    {derivado.saldo.empenhosAtivos} empenho(s) ativo(s),{" "}
                    {formatarMoeda(derivado.saldo.valorEmpenhado)} empenhados.
                  </p>
                </div>
                <Button asChild variant="outline">
                  <Link to="/contratos">
                    Ver contratos e saldo <ArrowRight className="size-4" aria-hidden />
                  </Link>
                </Button>
              </section>
            )}

          <details
            ref={detalhesComplementaresRef}
            className="rounded-2xl border border-border/75 bg-card/60 px-5 py-4"
          >
            <summary className="cursor-pointer rounded-md text-sm font-semibold focus-visible:outline-2 focus-visible:outline-ring">
              Visão complementar — Radar do Gestor, esteira de processos, indicadores e processos
              parados
            </summary>
            <div className="space-y-6 pt-5">
              {radarGestor && <ManagerRadarCard radar={radarGestor} loading={loading} />}

              {moduloProcessos && indicadores.pipeline && indicadores.pipeline.totalAtivos > 0 && (
                <ExecutivePipelineCard resumo={indicadores.pipeline} />
              )}

              <section aria-labelledby="indicadores-titulo" className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.17em] text-primary">
                      Visão da Secretaria
                    </p>
                    <h2
                      id="indicadores-titulo"
                      className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl"
                    >
                      Indicadores de gestão
                    </h2>
                    <p className="mt-1 text-sm text-muted-foreground">
                      Os principais números da operação, organizados para consulta rápida.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-full border bg-card px-3 py-1.5 text-xs text-muted-foreground">
                    <Activity className="size-3.5" aria-hidden="true" />
                    Dados da Secretaria ativa
                  </span>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {metricas.map((metrica) => {
                    const Icon = metrica.icon;
                    return (
                      <Card
                        key={metrica.label}
                        className="group relative overflow-hidden rounded-2xl border-border/70 bg-card/90 shadow-2xs transition-all duration-200 hover:-translate-y-1 hover:border-primary/40 hover:bg-card hover:shadow-md"
                      >
                        <CardContent className="p-5 sm:p-6">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex size-11 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary transition-transform duration-200 group-hover:scale-105 group-hover:bg-primary/15">
                              <Icon className="size-5" aria-hidden="true" />
                            </div>
                            <ArrowUpRight
                              className="size-4 text-muted-foreground/40 transition-all duration-200 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-primary"
                              aria-hidden="true"
                            />
                          </div>
                          <p className="mt-5 text-xs font-medium text-muted-foreground">
                            {metrica.label}
                          </p>
                          <p className="mt-1 text-3xl font-bold tracking-tight tabular-nums">
                            <CounterValue
                              value={metrica.value ?? 0}
                              loading={loading}
                              error={!loading && metrica.value === null}
                            />
                          </p>
                          <div className="mt-4 border-t border-border/60 pt-3">
                            <Link
                              to={metrica.href}
                              className="inline-flex min-h-8 items-center gap-1.5 rounded-md px-1.5 py-1 text-xs font-semibold text-primary transition-colors hover:bg-primary/5 hover:underline"
                            >
                              {metrica.action}
                              <ArrowRight
                                className="size-3.5 transition-transform duration-200 group-hover:translate-x-0.5"
                                aria-hidden="true"
                              />
                            </Link>
                            <p className="px-1.5 text-xs text-muted-foreground">{metrica.helper}</p>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </section>

              <section
                aria-labelledby="processos-parados-titulo"
                className="overflow-hidden rounded-2xl border border-border/75 bg-card shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 bg-muted/20 px-5 py-5 sm:px-7">
                  <div className="flex items-center gap-3">
                    <div className="flex size-11 items-center justify-center rounded-xl border border-warning/20 bg-warning/10 text-warning">
                      <AlertTriangle className="size-5" aria-hidden="true" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                        Monitoramento de fluxo
                      </p>
                      <h2
                        id="processos-parados-titulo"
                        className="mt-0.5 text-lg font-semibold tracking-tight"
                      >
                        Processos sem movimentação
                      </h2>
                    </div>
                  </div>
                  <Badge variant="outline" className="bg-card">
                    Mais de {DIAS_PROCESSO_PARADO} dias
                  </Badge>
                </div>
                <div className="px-5 py-5 sm:px-7">
                  {loading ? (
                    <div
                      className="space-y-3"
                      role="status"
                      aria-label="Verificando a atividade dos processos"
                    >
                      <Skeleton className="h-14 w-full rounded-xl" />
                      <Skeleton className="h-14 w-full rounded-xl" />
                      <Skeleton className="h-14 w-full rounded-xl" />
                    </div>
                  ) : !moduloProcessos ? (
                    <Alert>
                      <AlertTitle>Módulo de processos desativado</AlertTitle>
                      <AlertDescription>
                        Habilite o módulo de Processos no plano desta Secretaria para acompanhar a
                        esteira de contratações e alertas de estagnação.
                      </AlertDescription>
                    </Alert>
                  ) : indicadores.stalledProcesses === null ? (
                    <Alert>
                      <AlertTitle>Alerta indisponível</AlertTitle>
                      <AlertDescription>
                        Não foi possível consultar a atividade dos processos com as permissões
                        atuais.
                      </AlertDescription>
                    </Alert>
                  ) : indicadores.stalledProcesses.length === 0 ? (
                    <EmptyState
                      icon={CheckCircle2}
                      title="Nenhum processo parado"
                      description="Todos os processos administrativos em andamento estão com movimentação recente dentro do prazo legal."
                      className="border-none bg-transparent py-8"
                    />
                  ) : (
                    <div className="space-y-3">
                      {indicadores.stalledProcesses.slice(0, 5).map((processo) => (
                        <div
                          key={processo.id}
                          className="group flex flex-col gap-3 rounded-xl border border-destructive/20 bg-destructive/[0.03] p-4 transition-all duration-200 hover:border-destructive/35 hover:bg-destructive/[0.06] sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-foreground">
                                Processo nº {processo.number}
                              </span>
                              <Badge
                                variant="outline"
                                className="border-destructive/30 bg-destructive/10 font-medium text-destructive shadow-2xs"
                              >
                                {processo.diasSemAtividade} dias sem movimentação
                              </Badge>
                            </div>
                            <p className="mt-1 line-clamp-1 text-sm text-muted-foreground">
                              {processo.title}
                            </p>
                            <p className="mt-1 text-xs text-muted-foreground/90">
                              Etapa:{" "}
                              <span className="font-medium text-foreground">{processo.stage}</span>
                              {processo.responsible_name ? (
                                <>
                                  {" · Responsável: "}
                                  <span className="font-medium text-foreground">
                                    {processo.responsible_name}
                                  </span>
                                </>
                              ) : (
                                ""
                              )}
                            </p>
                          </div>
                          <Link
                            to="/processos"
                            search={{ processo: processo.id } as never}
                            className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-destructive/20 bg-background/80 px-3 py-1.5 text-xs font-semibold text-destructive shadow-2xs transition-all duration-200 hover:bg-destructive hover:text-destructive-foreground sm:self-center"
                          >
                            Ver processo
                            <ArrowUpRight className="size-3.5" aria-hidden="true" />
                          </Link>
                        </div>
                      ))}
                      <Link
                        to="/processos"
                        className="inline-flex min-h-10 items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
                      >
                        Todos os processos <ArrowRight className="size-4" aria-hidden="true" />
                      </Link>
                    </div>
                  )}
                </div>
              </section>
              <p className="flex items-start gap-2 px-1 text-xs leading-relaxed text-muted-foreground">
                <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                Informações restritas à Secretaria ativa e às permissões da sua conta. Os
                indicadores refletem os registros acessíveis no momento da consulta.
              </p>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
