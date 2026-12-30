import { rotuloInstrumento } from "@/lib/direct-document";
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
  ListChecks,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { carregarTodasAsPaginas, db, loadContractAmendments } from "@/lib/db";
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
  type OficioMinhaTarefa,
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
import { pendenciaResponsavel, selecionarPendenciasAdmin } from "@/lib/contract-responsibility";
import {
  calcularQualidadeDados,
  filtrarQualidadeParaUsuario,
  ROTULOS_QUALIDADE_DADOS,
  type ItemQualidadeDados,
} from "@/lib/data-quality";
import { useContractCapabilities } from "@/hooks/use-contract-capabilities";
import { formatarData } from "@/lib/contratacao";

type ContratoAdminVisao = ContratoMinhaTarefa & {
  manager_name: string | null;
  inspector_name: string | null;
  start_date: string;
  total_value: number;
  modality: string;
  instrument_type: string;
  pncp_control_number: string | null;
  pncp_published_at: string | null;
};
type PendenciasAdmin = {
  semResponsavel: ContratoAdminVisao[];
  escalonados: ContratoAdminVisao[];
};

type ContractItemRow = Pick<
  Tables<"contract_items">,
  "id" | "contract_id" | "description" | "quantity_total" | "unit_value" | "total_value"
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
  adminPendencias: PendenciasAdmin | null;
  qualidade: { itens: ItemQualidadeDados[]; fontesIndisponiveis: string[] } | null;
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
  adminPendencias: null,
  qualidade: null,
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
  variant = "detalhe",
}: {
  tenantId: string;
  userId: string;
  /** Dados de teste segregados por padrão; a alternância do Painel liga. */
  showTestData?: boolean;
  /**
   * "resumo" (entrada do modo básico): só o cartão clicável com os
   * números; lista, filtros, administração e qualidade ficam na rota
   * própria /pendencias. "detalhe" preserva a mesa completa.
   */
  variant?: "detalhe" | "resumo";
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
        membershipResult,
        oficiosResult,
        followupsResult,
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
        carregarTodasAsPaginas<ContratoAdminVisao & { object: string | null }>((start, end) =>
          db
            .from("contracts")
            .select(
              "id,number,object,supplier_id,start_date,end_date,total_value,modality,instrument_type,pncp_control_number,pncp_published_at,status,manager_user_id,inspector_user_id,manager_name,inspector_name",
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
        // Visão do admin (órfãos/escalonados): papel próprio + última ação.
        // Falha aqui só oculta a seção; não quebra a mesa pessoal.
        db
          .from("tenant_memberships")
          .select("id,membership_roles(tenant_roles(slug))")
          .eq("tenant_id", tenantId)
          .eq("user_id", userId)
          .eq("status", "active")
          .maybeSingle(),
        carregarTodasAsPaginas<OficioMinhaTarefa>((start, end) =>
          db
            .from("official_letters")
            .select("id,number,year,recipient,subject,status,response_due_date,sector_name")
            .eq("tenant_id", tenantId)
            .eq("status", "awaiting_response")
            .order("response_due_date", { ascending: true, nullsFirst: false })
            .order("id")
            .range(start, end),
        ),
        carregarTodasAsPaginas<{ contract_id: string; started_at: string }>((start, end) =>
          db
            .from("contract_renewal_followups")
            .select("contract_id,started_at")
            .eq("tenant_id", tenantId)
            .order("contract_id")
            .range(start, end),
        ),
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
      let itensBrutosMeus: ContractItemRow[] = [];
      let movimentacoesBrutasMeus: ContractMovementRow[] = [];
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
                  .select("id,contract_id,description,quantity_total,unit_value,total_value")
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
          itensBrutosMeus = contractItems;
          movimentacoesBrutasMeus = [...movementsByItem.entries()].flatMap(
            ([contractItemId, lista]) =>
              lista.map((movimentacao) => ({
                contract_item_id: contractItemId,
                movement_type: movimentacao.movement_type,
                quantity: movimentacao.quantity,
              })),
          );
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
      const slugs =
        membershipResult.status === "fulfilled" && !membershipResult.value.error
          ? (membershipResult.value.data?.membership_roles ?? []).flatMap((link) => {
              const role = link.tenant_roles as unknown as
                { slug?: string } | { slug?: string }[] | null;
              const slug = Array.isArray(role) ? role[0]?.slug : role?.slug;
              return slug ? [slug] : [];
            })
          : [];
      const ehAdmin = slugs.includes("admin") || slugs.includes("manager");
      const ultimaAcao = new Map<string, string>(
        (followupsResult.status === "fulfilled" ? followupsResult.value : []).map((row) => [
          row.contract_id,
          row.started_at,
        ]),
      );
      const adminPendencias = ehAdmin ? selecionarPendenciasAdmin(contracts, ultimaAcao) : null;

      // Qualidade de dados (Fase 5) no painel do responsável: calcula só o
      // escopo de quem vê — contratos sob sua gestão/fiscalização e, para a
      // Administração, também os sem gestor vinculado (origem dos itens da
      // Administração). Sem notificar todos; a fila completa fica em
      // Contratos > Qualidade de dados.
      const contratosEscopoQualidade = ehAdmin
        ? contracts.filter(
            (contrato) =>
              contrato.manager_user_id === userId ||
              contrato.inspector_user_id === userId ||
              !contrato.manager_user_id,
          )
        : meusContratos;
      const idsEscopoQualidade = contratosEscopoQualidade.map((contrato) => contrato.id);
      const comFallback = async <T,>(buscar: () => Promise<T>): Promise<T | null> => {
        try {
          return await buscar();
        } catch {
          return null;
        }
      };
      const emLotes = (ids: string[], tamanho = 100): string[][] =>
        Array.from({ length: Math.ceil(ids.length / tamanho) }, (_, indice) =>
          ids.slice(indice * tamanho, (indice + 1) * tamanho),
        );
      const [aditivosQualidade, empenhosQualidade, itensExtraQualidade, docsExtraQualidade] =
        await Promise.all([
          comFallback(async () => {
            const linhas = [];
            for (const lote of emLotes(idsEscopoQualidade)) {
              const resultado = await loadContractAmendments({
                tenantId,
                contractIds: lote,
              });
              linhas.push(...resultado.data);
            }
            return linhas;
          }),
          comFallback(async () => {
            const linhas: Array<{ contract_id: string; amount: number; status: string }> = [];
            for (const lote of emLotes(idsEscopoQualidade)) {
              linhas.push(
                ...(await carregarTodasAsPaginas((start, end) =>
                  db
                    .from("contract_commitments")
                    .select("contract_id,amount,status")
                    .eq("tenant_id", tenantId)
                    .in("contract_id", lote)
                    .order("id")
                    .range(start, end),
                )),
              );
            }
            return linhas;
          }),
          comFallback(async () => {
            const idsMeus = new Set(meusContratos.map((contrato) => contrato.id));
            const idsExtra = idsEscopoQualidade.filter((id) => !idsMeus.has(id));
            if (idsExtra.length === 0) return { itens: [], movimentacoes: [] };
            const itens: ContractItemRow[] = [];
            for (const lote of emLotes(idsExtra)) {
              itens.push(
                ...(await carregarTodasAsPaginas<ContractItemRow>((start, end) =>
                  db
                    .from("contract_items")
                    .select("id,contract_id,description,quantity_total,unit_value,total_value")
                    .eq("tenant_id", tenantId)
                    .in("contract_id", lote)
                    .order("id")
                    .range(start, end),
                )),
              );
            }
            const movimentacoes: ContractMovementRow[] = [];
            for (const lote of emLotes(itens.map((item) => item.id))) {
              movimentacoes.push(
                ...(await carregarTodasAsPaginas<ContractMovementRow>((start, end) =>
                  db
                    .from("contract_item_movements")
                    .select("contract_item_id,movement_type,quantity")
                    .eq("tenant_id", tenantId)
                    .in("contract_item_id", lote)
                    .order("id")
                    .range(start, end),
                )),
              );
            }
            return { itens, movimentacoes };
          }),
          comFallback(async () => {
            const fornecedoresMeus = new Set(suppliers);
            const fornecedoresExtra = Array.from(
              new Set(
                contratosEscopoQualidade
                  .map((contrato) => contrato.supplier_id)
                  .filter((id): id is string => !!id && !fornecedoresMeus.has(id)),
              ),
            );
            if (fornecedoresExtra.length === 0) return [] as DocumentoMinhaTarefa[];
            const linhas: DocumentoMinhaTarefa[] = [];
            for (const lote of emLotes(fornecedoresExtra)) {
              linhas.push(
                ...(await carregarTodasAsPaginas<DocumentoMinhaTarefa>((start, end) =>
                  db
                    .from("supplier_documents")
                    .select("id,supplier_id,title,document_type,expires_at,status")
                    .eq("tenant_id", tenantId)
                    .eq("status", "active")
                    .in("supplier_id", lote)
                    .not("expires_at", "is", null)
                    .order("id")
                    .range(start, end),
                )),
              );
            }
            return linhas.filter(
              (documento) =>
                showTestData || !isTestSupplierDocument(documento, idsFornecedoresTeste),
            );
          }),
        ]);
      const minutasQualidade =
        aditivosQualidade === null
          ? null
          : await comFallback(async () => {
              const linhas: Array<{ id: string; amendment_id: string | null; status: string }> = [];
              for (const lote of emLotes(aditivosQualidade.map((aditivo) => aditivo.id))) {
                linhas.push(
                  ...(await carregarTodasAsPaginas((start, end) =>
                    db
                      .from("generated_documents")
                      .select("id,amendment_id,status")
                      .eq("tenant_id", tenantId)
                      .in("amendment_id", lote)
                      .order("id")
                      .range(start, end),
                  )),
                );
              }
              return linhas.filter(
                (linha): linha is { id: string; amendment_id: string; status: string } =>
                  linha.amendment_id !== null,
              );
            });
      const fornecedoresEscopo = new Set(
        contratosEscopoQualidade
          .map((contrato) => contrato.supplier_id)
          .filter((id): id is string => !!id),
      );
      const resultadoQualidade = calcularQualidadeDados({
        contratos: contratosEscopoQualidade,
        fornecedores: (suppliersResult.status === "fulfilled" ? suppliersResult.value : []).filter(
          (fornecedor) => fornecedoresEscopo.has(fornecedor.id),
        ),
        aditivos: aditivosQualidade,
        minutasAditivos: minutasQualidade,
        empenhos: empenhosQualidade,
        documentosFornecedor:
          documentsFailed || docsExtraQualidade === null
            ? null
            : [...documents, ...docsExtraQualidade],
        itensContrato:
          saldoFailed || itensExtraQualidade === null
            ? null
            : [...itensBrutosMeus, ...itensExtraQualidade.itens].filter(
                (item) => showTestData || !hasTestMarkerPrefix(item.description),
              ),
        movimentacoesItens:
          saldoFailed || itensExtraQualidade === null
            ? null
            : [...movimentacoesBrutasMeus, ...itensExtraQualidade.movimentacoes],
        providenciasRenovacao:
          followupsResult.status === "fulfilled" ? followupsResult.value : null,
      });
      const qualidade = {
        itens: filtrarQualidadeParaUsuario(resultadoQualidade.itens, userId, ehAdmin),
        fontesIndisponiveis: resultadoQualidade.fontesIndisponiveis,
      };
      if (!active) return;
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
          oficiosResult.status === "rejected" ||
          saldoFailed ||
          qualidade.fontesIndisponiveis.length > 0,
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
          (oficiosResult.status === "fulfilled" ? oficiosResult.value : []).filter(
            (oficio) => showTestData || !hasExplicitTestMarker(oficio.subject),
          ),
        ),
        adminPendencias,
        qualidade,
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
  const { capabilities: capacidadesContratos } = useContractCapabilities(tenantId);
  // Sem contracts:view (Fase 2), a fila de qualidade não é exibida no painel.
  const podeVerQualidade = capacidadesContratos === null || capacidadesContratos.contractsView;
  const qualidadePorTipo = new Map<string, number>();
  for (const item of current.qualidade?.itens ?? []) {
    qualidadePorTipo.set(item.tipo, (qualidadePorTipo.get(item.tipo) ?? 0) + 1);
  }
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
  const oficiosAguardando = current.items.filter((task) => task.tipo === "oficio").length;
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
    { value: "oficio", label: "Ofícios aguardando", count: oficiosAguardando },
  ] as const;
  const tarefasVisiveis = useMemo(
    () => filtrarTarefas(current.items, filtro, busca, prazo),
    [current.items, filtro, busca, prazo],
  );

  if (variant === "resumo") {
    return (
      <section
        aria-labelledby="minhas-pendencias-resumo-titulo"
        className="rounded-2xl border bg-card px-5 py-4 shadow-sm"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="minhas-pendencias-resumo-titulo"
              className="text-xl font-semibold tracking-tight"
            >
              Minhas pendências
            </h2>
            <p className="mt-0.5 text-sm text-muted-foreground">
              {current.pending
                ? "Consultando suas pendências…"
                : current.items.length === 0
                  ? "Nenhuma pendência sob sua responsabilidade."
                  : `${urgentes} urgente(s) · ${contratos} contrato(s) vencendo`}
              {!current.pending && current.partial
                ? " Algumas fontes não puderam ser consultadas."
                : ""}
            </p>
          </div>
          <span className="flex shrink-0 items-center gap-2">
            {current.pending ? (
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
            ) : (
              <span className="text-3xl font-bold tabular-nums">{current.items.length}</span>
            )}
          </span>
        </div>
        {!current.pending && current.items.length > 0 && (
          <>
            <ul className="mt-3 space-y-2">
              {current.items.slice(0, 5).map((task) => (
                <li
                  key={task.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{task.titulo}</span>
                    <span className="block text-xs text-muted-foreground">
                      {verPrazo(task.dias)}
                    </span>
                  </span>
                  <Button variant="outline" size="sm" asChild className="shrink-0">
                    <a href={destinoMinhaTarefa(task)} aria-label={`Resolver: ${task.titulo}`}>
                      Resolver
                      <ArrowUpRight className="size-4" aria-hidden="true" />
                    </a>
                  </Button>
                </li>
              ))}
            </ul>
            <a
              href="/pendencias"
              className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-primary hover:underline"
            >
              Ver todas as pendências
              <ArrowUpRight className="size-4" aria-hidden="true" />
            </a>
          </>
        )}
      </section>
    );
  }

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
                                        : task.tipo === "oficio"
                                          ? "Ofício aguardando resposta"
                                          : "Regularidade documental"}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        asChild
                        className="w-full shrink-0 rounded-lg sm:w-auto"
                      >
                        <a href={detalhe} aria-label={`Resolver: ${task.titulo}`}>
                          Resolver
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
                  Planejamento · 61 a 180 dias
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

      {current.adminPendencias &&
        (current.adminPendencias.semResponsavel.length > 0 ||
          current.adminPendencias.escalonados.length > 0) && (
          <div className="rounded-2xl border border-border/75 bg-card p-5 shadow-sm">
            <h3 className="text-base font-semibold tracking-tight">
              Administração: contratos sem responsável e escalonados
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              Sem gestor ou fiscal vinculado, e vencimentos próximos sem ação registrada
              (escalonamento ao admin). Ordenados por vencimento.
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {(
                [
                  ["Sem responsável", current.adminPendencias.semResponsavel],
                  ["Escalonados pendentes", current.adminPendencias.escalonados],
                ] as const
              ).map(([titulo, lista]) => (
                <div key={titulo}>
                  <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    {titulo} ({lista.length})
                  </p>
                  {lista.length === 0 ? (
                    <p className="mt-2 text-sm text-muted-foreground">Nenhum contrato.</p>
                  ) : (
                    <ul className="mt-2 space-y-1.5">
                      {lista.slice(0, 8).map((contrato) => (
                        <li key={contrato.id} className="text-sm">
                          <a
                            className="font-medium text-primary hover:underline"
                            href={`/contratos?contrato=${encodeURIComponent(contrato.id)}&corrigir=${pendenciaResponsavel(contrato).semGestorVinculado ? "gestor" : "fiscal"}&voltar=pendencias`}
                          >
                            {rotuloInstrumento(contrato.instrument_type, contrato.number, true)}
                          </a>{" "}
                          <span className="text-muted-foreground">
                            · vence {formatarData(contrato.end_date)}
                            {pendenciaResponsavel(contrato).rotulos.length > 0
                              ? ` · ${pendenciaResponsavel(contrato).rotulos.join(", ")}`
                              : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {lista.length > 8 && (
                    <a
                      className="mt-2 inline-block text-xs font-medium text-primary hover:underline"
                      href="/contratos"
                    >
                      Ver todos em Contratos (filtro “Sem responsável”)
                    </a>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

      {!current.pending && current.qualidade && podeVerQualidade && (
        <div className="rounded-2xl border border-border/75 bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                <ListChecks className="size-5 text-primary" aria-hidden="true" />
                Qualidade de dados sob sua responsabilidade ({current.qualidade.itens.length})
              </h3>
              <p className="mt-1 max-w-3xl text-sm leading-relaxed text-muted-foreground">
                Pendências calculadas dos registros atuais dos contratos sob sua gestão ou
                fiscalização
                {current.adminPendencias ? " e dos itens da Administração" : ""}. Corrigir o dado de
                origem retira o item da fila ao recalcular.
              </p>
            </div>
            <Button variant="outline" size="sm" asChild>
              <a href="/contratos?aba=qualidade">
                Ver fila completa
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </a>
            </Button>
          </div>
          {current.qualidade.fontesIndisponiveis.length > 0 && (
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground" role="status">
              Cálculo parcial: {current.qualidade.fontesIndisponiveis.join("; ")}.
            </p>
          )}
          {current.qualidade.itens.length === 0 ? (
            <p className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
              {current.qualidade.fontesIndisponiveis.length > 0
                ? "Nenhuma pendência confirmada nas fontes avaliadas."
                : "Nenhuma pendência de qualidade de dados sob sua responsabilidade."}
            </p>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {[...qualidadePorTipo.entries()].map(([tipo, total]) => (
                  <Badge key={tipo} variant="outline" className="text-xs">
                    {ROTULOS_QUALIDADE_DADOS[tipo as keyof typeof ROTULOS_QUALIDADE_DADOS].titulo} (
                    {total})
                  </Badge>
                ))}
              </div>
              <ul className="mt-4 space-y-3">
                {current.qualidade.itens.slice(0, 8).map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-col gap-2 border-b border-border/60 pb-3 last:border-b-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold">{item.titulo}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                        {item.detalhe}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Responsável sugerido: {item.responsavel.nome} · {item.prazoRotulo}
                      </p>
                    </div>
                    <Button variant="outline" size="sm" asChild className="shrink-0">
                      <a href={`${item.acao.href ?? item.link.href}&voltar=pendencias`}>
                        {item.acao.href ? item.acao.label : item.link.label}
                        <ArrowUpRight className="size-4" aria-hidden="true" />
                      </a>
                    </Button>
                  </li>
                ))}
              </ul>
              {current.qualidade.itens.length > 8 && (
                <a
                  className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
                  href="/contratos?aba=qualidade"
                >
                  Ver as {current.qualidade.itens.length} pendências na fila completa
                </a>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
