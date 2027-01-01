import { type EvidenciaProcesso } from "@/lib/process-evidence";
import { ETAPAS, type EtapaId } from "@/lib/contratacao";

export type ProcessView = "kanban" | "lista";

export function isProcessView(value: unknown): value is ProcessView {
  return value === "kanban" || value === "lista";
}

export type Processo = {
  id: string;
  number: string;
  title: string;
  description: string | null;
  modality: string;
  stage: EtapaId;
  status: string;
  priority: string;
  requesting_unit: string | null;
  responsible_name: string | null;
  responsible_user_id: string | null;
  estimated_value: number | null;
  due_date: string | null;
  updated_at?: string;
  evidencia?: EvidenciaProcesso;
};
export type Item = {
  id: string;
  process_id: string;
  stage: EtapaId;
  title: string;
  is_done: boolean;
  sort_order: number;
  responsible_name: string | null;
  responsible_user_id: string | null;
  due_date: string | null;
  updated_at?: string;
};

export function ehEtapa(valor: string): valor is EtapaId {
  return ETAPAS.some((e) => e.id === valor);
}

// O banco tipa `stage` como texto; mantém somente linhas com etapa conhecida.
export function comEtapaValida<T extends { stage: string }>(
  linhas: T[],
): (Omit<T, "stage"> & { stage: EtapaId })[] {
  return linhas.flatMap((l) => {
    const { stage } = l;
    return ehEtapa(stage) ? [{ ...l, stage }] : [];
  });
}

export const corPrioridade: Record<string, string> = {
  urgente: "bg-destructive/15 text-destructive",
  alta: "bg-accent text-accent-foreground",
  normal: "bg-muted text-muted-foreground",
  baixa: "bg-muted text-muted-foreground",
};
