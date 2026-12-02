export const WORKFLOW_ENTITY_TYPES = [
  { id: "processo", label: "Processo de contratação" },
  { id: "contrato", label: "Contrato / Ata" },
  { id: "fornecedor", label: "Fornecedor" },
  { id: "documento", label: "Documento" },
  { id: "outro", label: "Outro tipo" },
] as const;

export type WorkflowEntityType = (typeof WORKFLOW_ENTITY_TYPES)[number]["id"];

const ENTITY_TYPE_IDS = new Set<string>(WORKFLOW_ENTITY_TYPES.map((item) => item.id));

export interface WorkflowStepInput {
  name: string;
  description?: string | null;
}

export interface WorkflowStepNormalizada {
  name: string;
  description: string | null;
  sort_order: number;
}

export function normalizarTipoEntidade(value: string | null | undefined): WorkflowEntityType {
  if (value && ENTITY_TYPE_IDS.has(value)) return value as WorkflowEntityType;
  return "outro";
}

export function rotuloTipoEntidade(value: string | null | undefined): string {
  const tipo = normalizarTipoEntidade(value);
  return WORKFLOW_ENTITY_TYPES.find((item) => item.id === tipo)?.label ?? "Outro tipo";
}

export function normalizarEtapasFluxo(
  etapas: readonly WorkflowStepInput[],
): WorkflowStepNormalizada[] {
  return etapas
    .map((etapa) => ({
      name: (etapa.name ?? "").trim().slice(0, 160),
      description: (etapa.description ?? "").trim().slice(0, 2000),
    }))
    .filter((etapa) => etapa.name.length > 0)
    .map((etapa, index) => ({
      name: etapa.name,
      description: etapa.description.length > 0 ? etapa.description : null,
      sort_order: index,
    }));
}

export function validarModeloFluxo(input: {
  name: string;
  etapas: readonly WorkflowStepInput[];
}): string | null {
  const nome = input.name.trim();
  if (nome.length < 3) return "Informe um nome com pelo menos 3 caracteres.";
  if (nome.length > 120) return "O nome do fluxo deve ter no máximo 120 caracteres.";

  const etapas = normalizarEtapasFluxo(input.etapas);
  if (etapas.length === 0) return "Adicione pelo menos uma etapa ao fluxo.";
  if (etapas.length > 40) return "O fluxo pode ter no máximo 40 etapas.";

  const nomes = etapas.map((etapa) =>
    etapa.name
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/\s+/g, " ")
      .trim(),
  );
  if (new Set(nomes).size !== nomes.length) {
    return "As etapas não podem ter nomes repetidos.";
  }

  return null;
}

export type FiltroStatusInstancia =
  "todos" | "em_andamento" | "atrasados" | "criticos" | "concluido" | "cancelado";

export type NivelSlaFluxo = "atrasado" | "critico" | "atencao" | "regular" | "sem_prazo";

export interface StatusSlaFluxo {
  nivel: NivelSlaFluxo;
  rotulo: string;
  diasRestantes: number | null;
  diasNaEtapa: number;
  alertaGargalo: boolean;
}

export function calcularSlaInstancia(
  instancia: {
    status: string;
    due_date?: string | null;
    started_at?: string | null;
    updated_at?: string | null;
  },
  hojeISO: string,
  limiteDiasGargalo = 5,
  entradaEtapaISO?: string | null,
): StatusSlaFluxo {
  const emAndamento = instancia.status === "em_andamento";
  const refHoje = Date.parse(`${hojeISO}T00:00:00Z`);

  let diasNaEtapa = 0;
  const dataReferenciaEtapa = entradaEtapaISO ?? instancia.updated_at ?? instancia.started_at;
  if (dataReferenciaEtapa) {
    const dataIsoEtapa = dataReferenciaEtapa.slice(0, 10);
    const msEtapa = Date.parse(`${dataIsoEtapa}T00:00:00Z`);
    if (Number.isFinite(msEtapa) && Number.isFinite(refHoje)) {
      diasNaEtapa = Math.max(0, Math.floor((refHoje - msEtapa) / 86_400_000));
    }
  }

  const alertaGargalo = emAndamento && diasNaEtapa >= limiteDiasGargalo;

  if (!emAndamento) {
    return {
      nivel: "regular",
      rotulo: instancia.status === "concluido" ? "Concluído" : "Cancelado",
      diasRestantes: null,
      diasNaEtapa,
      alertaGargalo: false,
    };
  }

  if (!instancia.due_date) {
    return {
      nivel: "sem_prazo",
      rotulo: "Sem prazo definido",
      diasRestantes: null,
      diasNaEtapa,
      alertaGargalo,
    };
  }

  const msPrazo = Date.parse(`${instancia.due_date}T00:00:00Z`);
  if (!Number.isFinite(msPrazo) || !Number.isFinite(refHoje)) {
    return {
      nivel: "sem_prazo",
      rotulo: "Prazo inválido",
      diasRestantes: null,
      diasNaEtapa,
      alertaGargalo,
    };
  }

  const diasRestantes = Math.round((msPrazo - refHoje) / 86_400_000);

  if (diasRestantes < 0) {
    const abs = Math.abs(diasRestantes);
    return {
      nivel: "atrasado",
      rotulo: `Atrasado há ${abs} dia${abs === 1 ? "" : "s"}`,
      diasRestantes,
      diasNaEtapa,
      alertaGargalo,
    };
  }

  if (diasRestantes === 0) {
    return {
      nivel: "critico",
      rotulo: "Vence hoje",
      diasRestantes: 0,
      diasNaEtapa,
      alertaGargalo,
    };
  }

  if (diasRestantes <= 2) {
    return {
      nivel: "critico",
      rotulo: `Vence em ${diasRestantes} dia${diasRestantes === 1 ? "" : "s"}`,
      diasRestantes,
      diasNaEtapa,
      alertaGargalo,
    };
  }

  if (diasRestantes <= 7) {
    return {
      nivel: "atencao",
      rotulo: `Vence em ${diasRestantes} dias`,
      diasRestantes,
      diasNaEtapa,
      alertaGargalo,
    };
  }

  return {
    nivel: "regular",
    rotulo: `${diasRestantes} dias restantes`,
    diasRestantes,
    diasNaEtapa,
    alertaGargalo,
  };
}

export interface FiltrosInstanciasFluxo {
  busca?: string;
  status?: FiltroStatusInstancia;
  responsavel?: string;
  tipoEntidade?: "todos" | WorkflowEntityType;
}

export function filtrarInstanciasFluxo<
  T extends {
    title: string;
    template_name?: string | null;
    entity_label?: string | null;
    entity_type?: string | null;
    status: string;
    due_date?: string | null;
    assigned_to?: string | null;
  },
>(instancias: readonly T[], filtros: FiltrosInstanciasFluxo, hoje: string): T[] {
  const termo = (filtros.busca ?? "").trim().toLowerCase();
  const statusFiltro = filtros.status ?? "todos";
  const responsavel = filtros.responsavel ?? "todos";
  const tipo = filtros.tipoEntidade ?? "todos";

  return instancias.filter((instancia) => {
    if (termo) {
      const titulo = (instancia.title ?? "").toLowerCase();
      const modelo = (instancia.template_name ?? "").toLowerCase();
      const vinculo = (instancia.entity_label ?? "").toLowerCase();
      if (!titulo.includes(termo) && !modelo.includes(termo) && !vinculo.includes(termo)) {
        return false;
      }
    }

    if (statusFiltro === "em_andamento" && instancia.status !== "em_andamento") return false;
    if (statusFiltro === "concluido" && instancia.status !== "concluido") return false;
    if (statusFiltro === "cancelado" && instancia.status !== "cancelado") return false;
    if (statusFiltro === "atrasados") {
      const atrasado =
        instancia.status === "em_andamento" &&
        Boolean(instancia.due_date) &&
        (instancia.due_date ?? "") < hoje;
      if (!atrasado) return false;
    }

    if (statusFiltro === "criticos") {
      const sla = calcularSlaInstancia(instancia, hoje);
      if (sla.nivel !== "critico") return false;
    }

    if (responsavel !== "todos") {
      if (responsavel === "nao_atribuido") {
        if (instancia.assigned_to) return false;
      } else if (instancia.assigned_to !== responsavel) {
        return false;
      }
    }

    if (tipo !== "todos") {
      const tipoInstancia = normalizarTipoEntidade(instancia.entity_type);
      if (tipoInstancia !== tipo) return false;
    }

    return true;
  });
}

export function paginarInstanciasFluxo<T>(itens: readonly T[], pagina: number, itensPorPagina = 9) {
  const totalItens = itens.length;
  const totalPaginas = Math.max(1, Math.ceil(totalItens / itensPorPagina));
  const paginaValida = Math.max(1, Math.min(pagina, totalPaginas));
  const indiceInicio = (paginaValida - 1) * itensPorPagina;
  const indiceFim = Math.min(indiceInicio + itensPorPagina, totalItens);
  const itensPaginados = itens.slice(indiceInicio, indiceFim);

  return {
    itensPaginados,
    totalPaginas,
    totalItens,
    indiceInicio: totalItens > 0 ? indiceInicio + 1 : 0,
    indiceFim,
  };
}

export interface AnotacaoChecklistItem {
  itemId: string;
  texto: string;
  atualizadoEm: string;
}

export type MapaAnotacoesChecklist = Record<string, AnotacaoChecklistItem>;

export function obterChaveStorageChecklistNotes(tenantId: string, instanceId: string): string {
  return `primus_wf_notes__${tenantId}__${instanceId}`;
}

export function sanitizarAnotacaoChecklist(texto: string): string {
  return texto.trim().replace(/\s+/g, " ").slice(0, 300);
}

export function lerAnotacoesChecklist(
  tenantId: string,
  instanceId: string,
): MapaAnotacoesChecklist {
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(obterChaveStorageChecklistNotes(tenantId, instanceId));
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const mapa: MapaAnotacoesChecklist = {};
    for (const [chave, valor] of Object.entries(parsed as Record<string, unknown>)) {
      if (!valor || typeof valor !== "object") continue;
      const item = valor as Partial<AnotacaoChecklistItem>;
      if (typeof item.itemId !== "string") continue;
      const texto = sanitizarAnotacaoChecklist(typeof item.texto === "string" ? item.texto : "");
      if (!texto) continue;
      mapa[chave] = {
        itemId: item.itemId,
        texto,
        atualizadoEm:
          typeof item.atualizadoEm === "string" ? item.atualizadoEm : new Date(0).toISOString(),
      };
    }
    return mapa;
  } catch {
    return {};
  }
}

export function gravarAnotacaoChecklist(
  tenantId: string,
  instanceId: string,
  itemId: string,
  texto: string,
): MapaAnotacoesChecklist {
  const atuais = lerAnotacoesChecklist(tenantId, instanceId);
  const limpo = sanitizarAnotacaoChecklist(texto);
  const proximas: MapaAnotacoesChecklist = { ...atuais };

  if (!limpo) {
    delete proximas[itemId];
  } else {
    proximas[itemId] = {
      itemId,
      texto: limpo,
      atualizadoEm: new Date().toISOString(),
    };
  }

  if (typeof window !== "undefined" && window.localStorage) {
    try {
      window.localStorage.setItem(
        obterChaveStorageChecklistNotes(tenantId, instanceId),
        JSON.stringify(proximas),
      );
    } catch {
      // Sem espaço no armazenamento local: mantém o estado em memória.
    }
  }

  return proximas;
}

export function consolidarAnotacoesEtapa(
  itens: readonly { id: string; name: string }[],
  anotacoes: MapaAnotacoesChecklist,
): string {
  const linhas: string[] = [];
  for (const item of itens) {
    const nota = anotacoes[item.id]?.texto;
    if (nota) {
      linhas.push(`• ${item.name}: ${nota}`);
    }
  }
  return linhas.join("\n");
}
