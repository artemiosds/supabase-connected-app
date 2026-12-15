type ProcessoOrigem = {
  title: string;
  description?: string | null;
  modality?: string | null;
};

type SugestaoContrato = {
  object?: string;
  modality?: string;
};

/** Somente sugere dados descritivos; não converte estimativa em valor contratado. */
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
  return Object.keys(suggestion).length ? suggestion : null;
}
