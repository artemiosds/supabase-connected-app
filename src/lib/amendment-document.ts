export type AmendmentOriginSnapshot = {
  captured_at: string;
  amendment: {
    id: string;
    number: string;
    kind: string;
    signed_at: string;
    new_end_date: string | null;
    value_change: number;
    notes: string | null;
  };
  contract: {
    id: string;
    number: string;
    object: string;
    total_value: number;
    end_date: string;
    manager_name: string | null;
    inspector_name: string | null;
    ordinance: string | null;
  };
  supplier: { id: string | null; legal_name: string | null; cnpj: string | null };
  template: { id: string | null; version: number | null };
};

export function buildAmendmentOriginSnapshot(
  input: Omit<AmendmentOriginSnapshot, "captured_at">,
  capturedAt = new Date().toISOString(),
): AmendmentOriginSnapshot {
  return { captured_at: capturedAt, ...input };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Compara o snapshot da minuta com a origem atual; nunca altera a minuta. */
export function amendmentSnapshotDifferences(
  snapshot: unknown,
  current: Omit<AmendmentOriginSnapshot, "captured_at">,
): string[] {
  const root = asRecord(snapshot);
  if (!root) return [];
  const differences: string[] = [];
  const compare = (section: string, label: string, fields: Record<string, string>) => {
    const saved = asRecord(root[section]);
    if (!saved) return;
    const now = current[section as keyof typeof current] as Record<string, unknown>;
    for (const [field, fieldLabel] of Object.entries(fields)) {
      if (String(saved[field] ?? "") !== String(now[field] ?? ""))
        differences.push(`${label}: ${fieldLabel}`);
    }
  };
  compare("amendment", "Aditivo", {
    number: "número",
    kind: "tipo",
    signed_at: "assinatura",
    new_end_date: "nova vigência",
    value_change: "valor",
    notes: "justificativa/observações",
  });
  compare("contract", "Contrato", {
    number: "número",
    object: "objeto",
    total_value: "valor atualizado",
    end_date: "vigência",
    manager_name: "gestor",
    inspector_name: "fiscal",
    ordinance: "portaria",
  });
  compare("supplier", "Fornecedor", { legal_name: "razão social", cnpj: "CNPJ" });
  compare("template", "Modelo", { version: "versão" });
  return differences;
}

export function amendmentTemplateType(kind: string): string | null {
  return kind === "prorrogacao" ? "term_addendum_renewal" : null;
}
