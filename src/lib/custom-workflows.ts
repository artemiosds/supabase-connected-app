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
