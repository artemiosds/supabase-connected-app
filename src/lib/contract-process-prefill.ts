type ProcessoOrigem = {
  title: string;
  description?: string | null;
  modality?: string | null;
  result_supplier_id?: string | null;
  result_value?: number | null;
};

type SugestaoContrato = {
  object?: string;
  modality?: string;
  supplier_id?: string;
  total_value?: string;
};

/**
 * Sugere dados do processo para conferência humana. Valor só vem do
 * resultado registrado (homologado/final), nunca da estimativa.
 */
export function sugerirDadosContrato(
  processo: ProcessoOrigem | undefined,
  modalidades: Readonly<Record<string, string>>,
): SugestaoContrato | null {
  if (!processo) return null;
  const object = (processo.description?.trim() || processo.title.trim()).toLocaleUpperCase("pt-BR");
  const suggestion: SugestaoContrato = {};
  if (object.length >= 3 && object.length <= 500) suggestion.object = object;
  if (processo.modality && Object.hasOwn(modalidades, processo.modality)) {
    suggestion.modality = processo.modality;
  }
  if (processo.result_supplier_id) suggestion.supplier_id = processo.result_supplier_id;
  if (
    processo.result_value !== null &&
    processo.result_value !== undefined &&
    processo.result_value >= 0
  )
    suggestion.total_value = String(processo.result_value);
  return Object.keys(suggestion).length ? suggestion : null;
}

/** Return the fields whose existing nonempty values would be replaced. */
export function camposContratoSubstituidos(
  current: { object: string; modality: string },
  suggestion: SugestaoContrato,
): string[] {
  const fields: string[] = [];
  if (current.object.trim() && suggestion.object && current.object !== suggestion.object)
    fields.push("objeto");
  if (current.modality && suggestion.modality && current.modality !== suggestion.modality)
    fields.push("modalidade");
  return fields;
}
