import {
  amendmentEffects,
  amendmentSummary,
  normalizeAmendmentStatus,
  type AmendmentEffect,
} from "@/lib/amendment-draft";

export type AmendmentOriginInput = {
  id: string;
  number: string;
  kind: string;
  signed_at: string | null;
  new_end_date: string | null;
  value_change: number;
  notes: string | null;
  /** Fase 7: minuta pode nascer do rascunho ou do formalizado. */
  status?: string | null;
  effects?: unknown;
};

export type AmendmentOriginSnapshot = {
  captured_at: string;
  amendment: {
    id: string;
    number: string;
    kind: string;
    signed_at: string | null;
    new_end_date: string | null;
    value_change: number;
    notes: string | null;
    status: string;
    effects: AmendmentEffect[];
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

type AmendmentOriginSource = {
  amendment: AmendmentOriginInput;
  contract: AmendmentOriginSnapshot["contract"];
  supplier: AmendmentOriginSnapshot["supplier"];
  template: AmendmentOriginSnapshot["template"];
};

/**
 * Fotografia da origem com os valores efetivos: no rascunho, os efeitos
 * pretendidos; no formalizado, os aplicados. Formalizar sem mudar os
 * efeitos não torna a minuta desatualizada.
 */
function normalizeAmendment(amendment: AmendmentOriginInput) {
  const summary = amendmentSummary(amendment);
  return {
    id: amendment.id,
    number: amendment.number,
    kind: summary.kind,
    signed_at: amendment.signed_at,
    new_end_date: summary.newEndDate,
    value_change: summary.valueChange,
    notes: amendment.notes,
    status: normalizeAmendmentStatus(amendment.status),
    effects: summary.effects,
  };
}

export function buildAmendmentOriginSnapshot(
  input: AmendmentOriginSource,
  capturedAt = new Date().toISOString(),
): AmendmentOriginSnapshot {
  return {
    captured_at: capturedAt,
    amendment: normalizeAmendment(input.amendment),
    contract: input.contract,
    supplier: input.supplier,
    template: input.template,
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function canonicalEffects(effects: AmendmentEffect[]): string {
  return JSON.stringify(
    [...effects]
      .sort((a, b) => a.kind.localeCompare(b.kind))
      .map((effect) => [effect.kind, effect.value_change, effect.new_end_date]),
  );
}

/** Compara o snapshot da minuta com a origem atual; nunca altera a minuta. */
export function amendmentSnapshotDifferences(
  snapshot: unknown,
  current: AmendmentOriginSource,
): string[] {
  const root = asRecord(snapshot);
  if (!root) return [];
  const differences: string[] = [];
  const currentAmendment = normalizeAmendment(current.amendment);
  const compare = (
    label: string,
    saved: Record<string, unknown> | null,
    now: Record<string, unknown>,
    fields: Record<string, string>,
  ) => {
    if (!saved) return;
    for (const [field, fieldLabel] of Object.entries(fields)) {
      if (String(saved[field] ?? "") !== String(now[field] ?? ""))
        differences.push(`${label}: ${fieldLabel}`);
    }
  };
  const savedAmendment = asRecord(root["amendment"]);
  compare("Aditivo", savedAmendment, currentAmendment, {
    number: "número",
    kind: "tipo",
    signed_at: "assinatura",
    new_end_date: "nova vigência",
    value_change: "valor",
    notes: "justificativa/observações",
  });
  if (savedAmendment) {
    // Snapshot legado não tem effects: deriva do efeito único gravado.
    const savedEffects = amendmentEffects({
      kind: String(savedAmendment["kind"] ?? ""),
      value_change: Number(savedAmendment["value_change"]) || 0,
      new_end_date:
        typeof savedAmendment["new_end_date"] === "string" ? savedAmendment["new_end_date"] : null,
      effects: savedAmendment["effects"],
    });
    if (canonicalEffects(savedEffects) !== canonicalEffects(currentAmendment.effects)) {
      differences.push("Aditivo: efeitos");
    }
    const savedStatus = normalizeAmendmentStatus(
      typeof savedAmendment["status"] === "string" ? savedAmendment["status"] : null,
    );
    // Rascunho formalizado com os mesmos efeitos não desatualiza a minuta;
    // descartar o rascunho, sim.
    if (
      currentAmendment.status === "cancelado" ||
      (savedStatus === "formalizado" && currentAmendment.status !== "formalizado")
    ) {
      differences.push("Aditivo: situação (cancelado)");
    }
  }
  compare("Contrato", asRecord(root["contract"]), current.contract, {
    number: "número",
    object: "objeto",
    total_value: "valor atualizado",
    end_date: "vigência",
    manager_name: "gestor",
    inspector_name: "fiscal",
    ordinance: "portaria",
  });
  compare("Fornecedor", asRecord(root["supplier"]), current.supplier, {
    legal_name: "razão social",
    cnpj: "CNPJ",
  });
  compare("Modelo", asRecord(root["template"]), current.template, { version: "versão" });
  return differences;
}

export function amendmentTemplateType(kind: string, effects?: unknown): string | null {
  if (kind === "prorrogacao") return "term_addendum_renewal";
  const parsed = amendmentEffects({ kind, value_change: 0, effects });
  return parsed.some((effect) => effect.kind === "prorrogacao") ? "term_addendum_renewal" : null;
}
