import { diasAte, EXPIRY_ALERT_HORIZON_DAYS } from "@/lib/contratacao";
import { calcularPercentualDisponivel, classificarNivelSaldo } from "@/lib/contract-item-balance";
import type { Tables } from "@/integrations/supabase/types";
import { nomeInstrumento, rotuloInstrumento } from "@/lib/direct-document";

export type ProcessoMinhaTarefa = Pick<
  Tables<"procurement_processes">,
  | "id"
  | "number"
  | "title"
  | "stage"
  | "status"
  | "responsible_user_id"
  | "responsible_name"
  | "due_date"
>;
export type EtapaMinhaTarefa = Pick<
  Tables<"process_items">,
  "process_id" | "stage" | "title" | "is_done" | "responsible_user_id" | "responsible_name"
>;
export type ContratoMinhaTarefa = Pick<
  Tables<"contracts">,
  "id" | "number" | "supplier_id" | "end_date" | "status" | "manager_user_id" | "inspector_user_id"
> & { instrument_type?: string | null };
export type DocumentoMinhaTarefa = Pick<
  Tables<"supplier_documents">,
  "id" | "supplier_id" | "title" | "document_type" | "expires_at" | "status"
>;
export type TarefaRenovacaoMinhaTarefa = Pick<
  Tables<"contract_renewal_checklist_items">,
  "id" | "contract_id" | "title" | "due_date" | "status" | "item_key"
>;

export type ItemSaldoContratoMinhaTarefa = {
  contract_id: string;
  contract_number: string;
  item_id: string;
  description: string;
  quantity_total: number;
  movements: Array<{ movement_type: string; quantity: number }>;
};

export type FluxoMinhaTarefa = Pick<
  Tables<"workflow_instances">,
  "id" | "title" | "template_name" | "status" | "assigned_to" | "due_date"
>;
export type OficioMinhaTarefa = Pick<
  Tables<"official_letters">,
  | "id"
  | "number"
  | "year"
  | "recipient"
  | "subject"
  | "status"
  | "response_due_date"
  | "sector_name"
>;
export type FiscalizacaoMinhaTarefa = Pick<
  Tables<"contract_inspection_records">,
  "id" | "contract_id" | "title" | "record_number" | "status" | "defense_deadline"
>;

export type MinhaTarefa = {
  id: string;
  tipo:
    | "processo"
    | "contrato"
    | "certidao"
    | "renovacao"
    | "saldo_critico"
    | "saldo_atencao"
    | "fluxo"
    | "fiscalizacao"
    | "oficio";
  titulo: string;
  descricao: string;
  dias: number | null;
  destino: "/processos" | "/contratos" | "/documentos" | "/fluxos" | "/oficios" | "/fornecedores";
  entityId: string;
  /** Fornecedor da certidão: a correção abre na ficha dele. */
  supplierId?: string;
};

const TIPOS_CERTIDAO = new Set([
  "certidao_federal",
  "certidao_estadual",
  "certidao_municipal",
  "fgts",
  "trabalhista",
]);

const mesmaPessoa = (
  responsavelId: string | null,
  responsavelNome: string | null,
  userId: string,
  nomeConfirmado: string | null,
) =>
  responsavelId === userId ||
  (!responsavelId &&
    !!nomeConfirmado &&
    responsavelNome?.trim().toLocaleLowerCase("pt-BR") ===
      nomeConfirmado.trim().toLocaleLowerCase("pt-BR"));

export function montarMinhasTarefas(
  userId: string,
  nomeConfirmado: string | null,
  processos: ProcessoMinhaTarefa[],
  etapas: EtapaMinhaTarefa[],
  contratos: ContratoMinhaTarefa[],
  documentos: DocumentoMinhaTarefa[],
  hoje = new Date(),
  tarefasRenovacao: TarefaRenovacaoMinhaTarefa[] = [],
  itensSaldo: ItemSaldoContratoMinhaTarefa[] = [],
  fluxos: FluxoMinhaTarefa[] = [],
  fiscalizacoes: FiscalizacaoMinhaTarefa[] = [],
  oficios: OficioMinhaTarefa[] = [],
): MinhaTarefa[] {
  if (!userId) return [];
  const tarefas: MinhaTarefa[] = [];

  const porEtapa = new Map<string, EtapaMinhaTarefa[]>();
  for (const etapa of etapas) {
    if (etapa.is_done) continue;
    const { responsible_user_id, responsible_name } = etapa;
    if (!mesmaPessoa(responsible_user_id, responsible_name, userId, nomeConfirmado)) continue;
    const chave = JSON.stringify([etapa.process_id, etapa.stage]);
    const grupo = porEtapa.get(chave);
    if (grupo) grupo.push(etapa);
    else porEtapa.set(chave, [etapa]);
  }

  for (const processo of processos) {
    if (processo.status === "concluido" || processo.status === "arquivado") continue;
    const minhasEtapas = porEtapa.get(JSON.stringify([processo.id, processo.stage])) ?? [];
    if (
      !mesmaPessoa(
        processo.responsible_user_id,
        processo.responsible_name,
        userId,
        nomeConfirmado,
      ) &&
      minhasEtapas.length === 0
    )
      continue;
    tarefas.push({
      id: `processo-${processo.id}`,
      tipo: "processo",
      titulo: `Processo nº ${processo.number}`,
      descricao: minhasEtapas.length
        ? `Etapa atual: ${minhasEtapas
            .map((item) => item.title)
            .slice(0, 2)
            .join("; ")}`
        : processo.title,
      dias: processo.due_date ? diasAte(processo.due_date, hoje) : null,
      destino: "/processos",
      entityId: processo.id,
    });
  }

  const meusContratos = contratos.filter(
    (contrato) =>
      contrato.status === "vigente" &&
      (contrato.manager_user_id === userId || contrato.inspector_user_id === userId),
  );
  for (const contrato of meusContratos) {
    const dias = diasAte(contrato.end_date, hoje);
    if (dias > EXPIRY_ALERT_HORIZON_DAYS) continue;
    tarefas.push({
      id: `contrato-${contrato.id}`,
      tipo: "contrato",
      titulo: rotuloInstrumento(contrato.instrument_type, contrato.number, true),
      descricao:
        contrato.manager_user_id === userId && contrato.inspector_user_id === userId
          ? `${nomeInstrumento(contrato.instrument_type) === "ata" ? "Ata" : "Contrato"} sob sua gestão e fiscalização (mesmo usuário): planejar providências e revisar a vigência`
          : contrato.inspector_user_id === userId
            ? `Revisar vigência da ${nomeInstrumento(contrato.instrument_type)} sob sua fiscalização`
            : `Planejar providências para a ${nomeInstrumento(contrato.instrument_type)} sob sua gestão`,
      dias,
      destino: "/contratos",
      entityId: contrato.id,
    });
  }

  const itensPorContrato = new Map<string, ItemSaldoContratoMinhaTarefa[]>();
  for (const item of itensSaldo) {
    const lista = itensPorContrato.get(item.contract_id) ?? [];
    lista.push(item);
    itensPorContrato.set(item.contract_id, lista);
  }
  for (const contrato of meusContratos) {
    const niveis = (itensPorContrato.get(contrato.id) ?? []).map((item) => ({
      item,
      nivel: classificarNivelSaldo(
        calcularPercentualDisponivel(item.quantity_total, item.movements),
      ),
    }));
    const emRisco = niveis.filter(({ nivel }) => nivel === "esgotado" || nivel === "critico");
    const emAtencao = niveis.filter(({ nivel }) => nivel === "atencao");
    if (emRisco.length === 0 && emAtencao.length > 0) {
      tarefas.push({
        id: `saldo-atencao-${contrato.id}`,
        tipo: "saldo_atencao",
        titulo: `Monitorar saldo: ${rotuloInstrumento(contrato.instrument_type, contrato.number, true)}`,
        descricao: `${emAtencao.length} item(ns) entre 20% e 50% de saldo; confira o consumo e planeje a reposição.`,
        dias: null,
        destino: "/contratos",
        entityId: contrato.id,
      });
    }
    if (emRisco.length === 0) continue;
    const esgotados = emRisco.filter(({ nivel }) => nivel === "esgotado").length;
    const criticos = emRisco.length - esgotados;
    const resumo = [
      esgotados ? `${esgotados} item(ns) esgotado(s) (0%)` : "",
      criticos ? `${criticos} item(ns) em nível crítico (≤20%)` : "",
    ]
      .filter(Boolean)
      .join(" e ");
    tarefas.push({
      id: `saldo-critico-${contrato.id}`,
      tipo: "saldo_critico",
      titulo: `Risco de Desabastecimento: ${rotuloInstrumento(contrato.instrument_type, contrato.number, true)}`,
      descricao: `${resumo}: ${emRisco
        .slice(0, 2)
        .map(({ item }) => item.description)
        .join(", ")}`,
      dias: 0,
      destino: "/contratos",
      entityId: contrato.id,
    });
  }

  const meusFornecedores = new Set(
    meusContratos.map((contrato) => contrato.supplier_id).filter((id): id is string => !!id),
  );
  for (const documento of documentos) {
    if (
      documento.status !== "active" ||
      !documento.expires_at ||
      !meusFornecedores.has(documento.supplier_id) ||
      !TIPOS_CERTIDAO.has(documento.document_type)
    )
      continue;
    const dias = diasAte(documento.expires_at, hoje);
    if (dias > EXPIRY_ALERT_HORIZON_DAYS) continue;
    tarefas.push({
      id: `certidao-${documento.id}`,
      tipo: "certidao",
      titulo: documento.title,
      descricao: "Certidão de fornecedor sob sua fiscalização ou gestão",
      dias,
      destino: "/fornecedores",
      entityId: documento.id,
      supplierId: documento.supplier_id,
    });
  }

  for (const tarefa of tarefasRenovacao) {
    if (tarefa.status !== "pending" && tarefa.status !== "in_progress") continue;
    tarefas.push({
      id: `renovacao-${tarefa.id}`,
      tipo: "renovacao",
      titulo: tarefa.title,
      descricao: `Providência da renovação contratual · ${tarefa.item_key.replaceAll("_", " ")}`,
      dias: tarefa.due_date ? diasAte(tarefa.due_date, hoje) : null,
      destino: "/contratos",
      entityId: tarefa.contract_id,
    });
  }

  for (const fluxo of fluxos) {
    if (fluxo.status !== "em_andamento" || fluxo.assigned_to !== userId) continue;
    tarefas.push({
      id: `fluxo-${fluxo.id}`,
      tipo: "fluxo",
      titulo: fluxo.title,
      descricao: `Etapa atribuída · ${fluxo.template_name}`,
      dias: fluxo.due_date ? diasAte(fluxo.due_date, hoje) : null,
      destino: "/fluxos",
      entityId: fluxo.id,
    });
  }

  const contratosPorId = new Map(meusContratos.map((contrato) => [contrato.id, contrato]));
  for (const registro of fiscalizacoes) {
    const contrato = contratosPorId.get(registro.contract_id);
    if (!contrato || registro.status !== "aguardando_defesa" || !registro.defense_deadline)
      continue;
    tarefas.push({
      id: `fiscalizacao-${registro.id}`,
      tipo: "fiscalizacao",
      titulo: registro.title,
      descricao: `Prazo de defesa · ${rotuloInstrumento(contrato.instrument_type, contrato.number, true)} · ${registro.record_number}`,
      dias: diasAte(registro.defense_deadline, hoje),
      destino: "/contratos",
      entityId: contrato.id,
    });
  }

  for (const oficio of oficios) {
    if (oficio.status !== "awaiting_response") continue;
    tarefas.push({
      id: `oficio-${oficio.id}`,
      tipo: "oficio",
      titulo: `Ofício nº ${String(oficio.number).padStart(3, "0")}/${oficio.year} aguardando resposta`,
      descricao: `${oficio.recipient} · ${oficio.subject} · ${oficio.sector_name}`,
      dias: oficio.response_due_date ? diasAte(oficio.response_due_date, hoje) : null,
      destino: "/oficios",
      entityId: oficio.id,
    });
  }

  return tarefas.sort((a, b) => {
    if (a.dias === null && b.dias !== null) return 1;
    if (b.dias === null && a.dias !== null) return -1;
    return (a.dias ?? 0) - (b.dias ?? 0) || a.titulo.localeCompare(b.titulo, "pt-BR");
  });
}

export function criticidadeTarefa(
  dias: number | null,
): "critical" | "attention" | "info" | "normal" {
  if (dias === null || dias > EXPIRY_ALERT_HORIZON_DAYS) return "normal";
  if (dias < 30) return "critical";
  if (dias <= 60) return "attention";
  return "info";
}

export type PrazoTarefa = "todos" | "vencidas" | "hoje" | "semana" | "sem_prazo";

function normalizarBusca(texto: string) {
  const decomposicao = texto.normalize("NFD");
  const semAcentos = decomposicao.replace(/\p{M}/gu, "");
  return semAcentos.toLowerCase();
}

export function filtrarTarefas(
  tarefas: readonly MinhaTarefa[],
  filtro: "todas" | "urgentes" | MinhaTarefa["tipo"],
  busca: string,
  prazo: PrazoTarefa,
) {
  const palavras = normalizarBusca(busca).split(/\s+/);
  const termos = palavras.filter(Boolean);
  return tarefas.filter(({ tipo, dias, titulo, descricao }) => {
    if (filtro === "urgentes") {
      if (criticidadeTarefa(dias) !== "critical") return false;
    } else if (filtro !== "todas" && tipo !== filtro) return false;

    // Saldo crítico usa zero para ordenação, sem vencimento de calendário.
    const restante = tipo === "saldo_critico" ? null : dias;
    if (prazo === "sem_prazo" && restante !== null) return false;
    if (prazo === "hoje" && restante !== 0) return false;
    if (prazo === "vencidas" && (restante === null || restante >= 0)) return false;
    if (prazo === "semana" && (restante === null || restante < 1 || restante > 7)) return false;
    if (!termos.length) return true;
    const texto = normalizarBusca(`${titulo} ${descricao}`);
    return termos.every((termo) => texto.includes(termo));
  });
}

export function destinoMinhaTarefa(task: MinhaTarefa): string {
  const id = encodeURIComponent(task.entityId);
  const destino = destinoSemVoltar(task, id);
  return `${destino}${destino.includes("?") ? "&" : "?"}voltar=pendencias`;
}

function destinoSemVoltar(task: MinhaTarefa, id: string): string {
  switch (task.tipo) {
    case "saldo_critico":
    case "saldo_atencao":
      return `/contratos?contrato=${id}&saldo=1`;
    case "contrato":
    case "renovacao":
      return `/contratos?contrato=${id}&renovacao=1`;
    case "fiscalizacao":
      return `/contratos?contrato=${id}&aba=fiscalizacao`;
    case "fluxo":
      return `/fluxos?fluxo=${id}`;
    case "processo":
      return `/processos?processo=${id}&etapa=atual`;
    case "certidao":
      return task.supplierId
        ? `/fornecedores?fornecedor=${encodeURIComponent(task.supplierId)}&ficha=1`
        : "/fornecedores";
    case "oficio":
      return `/oficios?oficio=${id}`;
  }
}
