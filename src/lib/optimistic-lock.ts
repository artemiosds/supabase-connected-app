/**
 * Trava otimista de edição (A4 — concorrência).
 *
 * O formulário guarda o `updated_at` lido na abertura e a escrita confere
 * essa versão (`eq("updated_at", versaoLida)`). Se outra pessoa salvou no
 * meio, nenhuma linha casa, nada é sobrescrito e a tela mostra o conflito
 * mantendo o que foi digitado. O banco mantém `updated_at` por trigger
 * (fn_set_updated_at); em suppliers o trigger entra na migration
 * 20261231160000 — antes dela, a conferência de fornecedor degrada para
 * o comportamento anterior sem fingir trava.
 */
export function mensagemConflitoEdicao(entidade: string): string {
  return `Este ${entidade} foi alterado por outra pessoa enquanto você editava. Nada do que você digitou foi apagado: recarregue o registro, confira o que mudou e reaplique a sua alteração.`;
}

/** true quando a escrita com trava não casou nenhuma linha (conflito). */
export function ehConflitoDeEdicao(resultado: { data: unknown; error: unknown }): boolean {
  return !resultado.error && !resultado.data;
}
