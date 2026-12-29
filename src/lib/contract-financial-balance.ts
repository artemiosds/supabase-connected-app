export type FinancialCommitment = { amount: number; status: string };
export type FinancialAmendment = {
  value_change: number;
  /** Fase 7: rascunho/cancelado fora do saldo; ausente = legado formalizado. */
  status?: string | null;
  effects?: unknown;
};
export type FinancialItem = { total_value: number | null };

const cents = (value: number) => Math.round((Number(value) || 0) * 100);
const money = (value: number) => value / 100;

export type ContractFinancialBalance = {
  /** Valor vigente já atualizado pelo trigger dos aditivos; não somar aditivos outra vez. */
  contractedValue: number;
  originalValue: number;
  amendmentsNet: number;
  committedValue: number;
  availableValue: number | null;
  hasCommitmentBase: boolean;
  itemizedValue: number;
  itemBalanceDifference: number;
};

/**
 * Fórmula única: saldo = valor vigente do contrato - empenhos ativos.
 * Sem nenhum empenho registrado, availableValue é null (base incompleta),
 * nunca o valor cheio apresentado como verdade operacional.
 */
export function calculateContractFinancialBalance(input: {
  currentContractValue: number;
  amendments?: FinancialAmendment[];
  commitments?: FinancialCommitment[];
  items?: FinancialItem[];
}): ContractFinancialBalance {
  const contracted = cents(input.currentContractValue);
  const amendmentsNet = (input.amendments ?? [])
    .filter((item) => !item.status || item.status === "formalizado")
    .reduce((sum, item) => {
      // Composto formalizado: a soma dos efeitos é a variação aplicada.
      if (Array.isArray(item.effects) && item.effects.length > 0) {
        return (
          sum +
          item.effects.reduce((efeitos, efeito) => {
            const valor =
              efeito && typeof efeito === "object"
                ? Number((efeito as Record<string, unknown>)["value_change"])
                : Number.NaN;
            return efeitos + (Number.isFinite(valor) ? cents(valor) : 0);
          }, 0)
        );
      }
      return sum + cents(item.value_change);
    }, 0);
  const commitments = input.commitments ?? [];
  const committed = commitments
    .filter((item) => item.status === "active")
    .reduce((sum, item) => sum + cents(item.amount), 0);
  const itemized = (input.items ?? []).reduce((sum, item) => sum + cents(item.total_value ?? 0), 0);
  return {
    contractedValue: money(contracted),
    originalValue: money(contracted - amendmentsNet),
    amendmentsNet: money(amendmentsNet),
    committedValue: money(committed),
    availableValue: commitments.length ? money(contracted - committed) : null,
    hasCommitmentBase: commitments.length > 0,
    itemizedValue: money(itemized),
    itemBalanceDifference: money(contracted - itemized),
  };
}

export function calculateSupplierFinancialBalance(
  contracts: Array<{
    status: string;
    currentContractValue: number;
    amendments?: FinancialAmendment[];
    commitments?: FinancialCommitment[];
    items?: FinancialItem[];
  }>,
) {
  const active = contracts.filter((contract) => contract.status === "vigente");
  const balances = active.map(calculateContractFinancialBalance);
  const complete = balances.length > 0 && balances.every((item) => item.hasCommitmentBase);
  return {
    activeContracts: active.length,
    contractedValue: money(balances.reduce((sum, item) => sum + cents(item.contractedValue), 0)),
    committedValue: money(balances.reduce((sum, item) => sum + cents(item.committedValue), 0)),
    availableValue: complete
      ? money(balances.reduce((sum, item) => sum + cents(item.availableValue ?? 0), 0))
      : null,
    incompleteContracts: balances.filter((item) => !item.hasCommitmentBase).length,
  };
}
