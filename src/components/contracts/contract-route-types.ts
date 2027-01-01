import { type ContractAmendmentRow } from "@/lib/db";
import { type NivelAlerta } from "@/lib/contratacao";

export type ContractTab = "contratos" | "aditivos" | "renovacoes" | "fiscalizacao" | "qualidade";

/** Pendência que resolve: abre direto no ponto de correção do contrato. */
export type CorrecaoContrato = "gestor" | "fiscal" | "empenho" | "saldo" | "pncp";

export function isCorrecaoContrato(value: unknown): value is CorrecaoContrato {
  return (
    value === "gestor" ||
    value === "fiscal" ||
    value === "empenho" ||
    value === "saldo" ||
    value === "pncp"
  );
}

export function isContractTab(value: unknown): value is ContractTab {
  return (
    value === "contratos" ||
    value === "aditivos" ||
    value === "renovacoes" ||
    value === "fiscalizacao" ||
    value === "qualidade"
  );
}

export type Contrato = {
  id: string;
  number: string;
  object: string;
  supplier_id: string | null;
  process_id: string | null;
  modality: string;
  instrument_type: string;
  total_value: number;
  start_date: string;
  end_date: string;
  manager_name: string | null;
  manager_user_id: string | null;
  inspector_name: string | null;
  inspector_user_id: string | null;
  ordinance: string | null;
  status: string;
  notes: string | null;
  pncp_control_number?: string | null;
  pncp_published_at?: string | null;
  pncp_url?: string | null;
  pncp_environment?: string | null;
  /** Versão lida na abertura; trava otimista da edição (A4). */
  updated_at?: string;
};

export type ResumoContrato = Omit<Contrato, "notes" | "pncp_url" | "pncp_environment"> & {
  updated_at: string;
};
export type DetalheContrato = Pick<Contrato, "id" | "notes" | "pncp_url" | "pncp_environment"> & {
  updated_at: string;
};

export type ContratoForm = {
  number: string;
  object: string;
  supplier_id: string;
  process_id: string;
  modality: string;
  instrument_type: string;
  total_value: string;
  start_date: string;
  end_date: string;
  manager_name: string;
  manager_user_id: string;
  inspector_name: string;
  inspector_user_id: string;
  ordinance: string;
  status: string;
  notes: string;
};

export const CONTRATO_FORM_VAZIO: ContratoForm = {
  number: "",
  object: "",
  supplier_id: "",
  process_id: "",
  modality: "pregao",
  instrument_type: "contrato",
  total_value: "",
  start_date: "",
  end_date: "",
  manager_name: "",
  manager_user_id: "",
  inspector_name: "",
  inspector_user_id: "",
  ordinance: "",
  status: "vigente",
  notes: "",
};

export type Aditivo = ContractAmendmentRow;

export type MinutaAditivo = {
  id: string;
  amendment_id: string;
  title: string;
  status: string;
  updated_at: string;
};

export type ProcessoOpcao = {
  id: string;
  number: string;
  title: string;
  description?: string | null;
  modality?: string | null;
  result_supplier_id?: string | null;
  result_value?: number | null;
};

export const corAlerta: Record<NivelAlerta, string> = {
  vencido: "bg-destructive text-destructive-foreground",
  "30": "bg-destructive/15 text-destructive border-destructive/30",
  "60": "bg-accent text-accent-foreground border-accent",
  "90": "bg-secondary text-secondary-foreground",
  "120": "bg-primary/10 text-primary border-primary/30",
  "180": "bg-muted text-muted-foreground border-border",
  ok: "bg-muted text-muted-foreground",
};
