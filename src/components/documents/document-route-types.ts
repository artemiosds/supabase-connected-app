import { type TemplateGovernanceFields } from "@/lib/template-governance";
import { Json, Tables } from "@/integrations/supabase/types";

export const DOCUMENT_SEARCH_KEYS = [
  "documento",
  "fornecedor",
  "novo",
  "processo",
  "contrato",
  "aditivo",
  "tipo",
  "modelo",
  "modeloId",
  "voltar",
] as const;

export type DocumentSearch = Partial<
  Record<(typeof DOCUMENT_SEARCH_KEYS)[number], string | undefined>
>;

export type Fornecedor = Pick<
  Tables<"suppliers">,
  "id" | "legal_name" | "trade_name" | "cnpj" | "city"
>;
export type DocumentoFornecedor = Tables<"supplier_documents">;
// Governança (Fase 6) ainda não está nos tipos gerados; sem a migration os
// campos vêm ausentes e a tela mantém o comportamento anterior.
export type Modelo = Tables<"document_templates"> & TemplateGovernanceFields;
export type ModeloCatalogo = Tables<"document_template_catalog">;
export type VersaoModelo = Tables<"document_template_versions"> & {
  owner_user_id?: string | null;
  approved_at?: string | null;
  approved_by?: string | null;
};

export function isPrivateStoredProvider(provider: string | null | undefined): boolean {
  return provider === "supabase_storage" || provider === "r2";
}
export type ProcessoContratacao = Pick<
  Tables<"procurement_processes">,
  | "id"
  | "number"
  | "title"
  | "description"
  | "modality"
  | "stage"
  | "status"
  | "priority"
  | "requesting_unit"
  | "responsible_name"
  | "estimated_value"
  | "due_date"
>;
export type ContratoGeracao = Pick<
  Tables<"contracts">,
  | "id"
  | "number"
  | "object"
  | "process_id"
  | "supplier_id"
  | "status"
  | "instrument_type"
  | "modality"
  | "total_value"
  | "start_date"
  | "end_date"
  | "manager_name"
  | "inspector_name"
  | "ordinance"
  | "created_at"
  | "pncp_control_number"
  | "pncp_published_at"
  | "pncp_url"
>;
export type CampoComplementar = {
  key: string;
  label: string;
  required?: boolean;
  source?: string;
};
// O índice alimenta filtros e contagens. Textos e assinaturas são lidos apenas na página ativa.
export type DocumentoGerado = Omit<
  Tables<"generated_documents">,
  "process_snapshot" | "variables_snapshot"
> & {
  template_title_snapshot?: string | null;
  template_legal_basis?: string | null;
  template_approved_at?: string | null;
  template_approved_by?: string | null;
  template_owner_user_id?: string | null;
};
export type ResumoGerado = Pick<
  DocumentoGerado,
  | "id"
  | "template_id"
  | "updated_at"
  | "amendment_id"
  | "status"
  | "title"
  | "supplier_id"
  | "contract_id"
  | "process_id"
>;
export type AditivoGeracao = Pick<
  Tables<"contract_amendments">,
  "id" | "contract_id" | "number" | "kind" | "new_end_date" | "value_change" | "notes"
> & {
  // Fase 7: minuta pode nascer do rascunho ou do formalizado.
  signed_at: string | null;
  status: string;
  effects: unknown;
};
export type FluxoDocumento = {
  document_id: string;
  status: string;
  submitted_by: string | null;
  submitted_at: string | null;
  decided_by: string | null;
  decided_at: string | null;
  decision_comment: string | null;
  events: Json;
};

export const LIMITE_ARQUIVO_PRIVADO = 20 * 1024 * 1024;
export const TIPOS_ARQUIVO_PRIVADO: Record<string, string> = {
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
};

export async function validarArquivoPrivado(
  file: File,
): Promise<{ mimeType: string; extension: string }> {
  if (file.size < 1 || file.size > LIMITE_ARQUIVO_PRIVADO) {
    throw new Error("O arquivo precisa ter entre 1 byte e 20 MB.");
  }

  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  const mimeType = TIPOS_ARQUIVO_PRIVADO[extension];
  if (!mimeType) {
    throw new Error("Formato não permitido. Use PDF, DOC, DOCX, XLS, XLSX, JPG ou PNG.");
  }

  if (file.type && file.type !== "application/octet-stream" && file.type !== mimeType) {
    throw new Error("O tipo informado pelo navegador não corresponde à extensão do arquivo.");
  }

  const signature = new Uint8Array(await file.slice(0, 8).arrayBuffer());
  const startsWith = (expected: number[]) =>
    expected.every((byte, index) => signature[index] === byte);

  const validSignature =
    (extension === "pdf" && new TextDecoder().decode(signature.slice(0, 5)) === "%PDF-") ||
    ((extension === "jpg" || extension === "jpeg") && startsWith([0xff, 0xd8, 0xff])) ||
    (extension === "png" && startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
    ((extension === "doc" || extension === "xls") &&
      startsWith([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) ||
    ((extension === "docx" || extension === "xlsx") &&
      signature[0] === 0x50 &&
      signature[1] === 0x4b &&
      (signature[2] === 0x03 || signature[2] === 0x05 || signature[2] === 0x07));

  if (!validSignature) {
    throw new Error("O conteúdo do arquivo não corresponde ao formato selecionado.");
  }

  return { mimeType, extension };
}

export function nomeSeguroArquivo(name: string): string {
  return name
    .normalize("NFC")
    .replace(/[\\/]/g, "_")
    .replace(/\p{Cc}/gu, "_")
    .trim()
    .slice(0, 255);
}
export type Capacidades = {
  can_view: boolean;
  can_create: boolean;
  can_update: boolean;
  can_sign: boolean;
  can_manage_templates: boolean;
};

export const TIPOS = [
  ["contrato", "Contrato"],
  ["certidao_federal", "Certidão federal"],
  ["certidao_estadual", "Certidão estadual"],
  ["certidao_municipal", "Certidão municipal"],
  ["fgts", "Regularidade do FGTS"],
  ["trabalhista", "Certidão trabalhista"],
  ["sanitaria", "Licença sanitária"],
  ["alvara", "Alvará"],
  ["proposta", "Proposta"],
  ["outros", "Outros"],
] as const;

export function dataLocal(data: string | null): string {
  if (!data) return "Sem vencimento";
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "UTC" }).format(
    new Date(`${data}T12:00:00Z`),
  );
}

export function situacaoVencimento(data: string | null): {
  label: string;
  variant: "destructive" | "secondary" | "outline";
} {
  if (!data) return { label: "Sem vencimento", variant: "outline" };
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const vencimento = new Date(`${data}T00:00:00`);
  const dias = Math.ceil((vencimento.getTime() - hoje.getTime()) / 86400000);
  if (dias < 0) return { label: "Vencido", variant: "destructive" };
  if (dias <= 30)
    return {
      label: dias === 0 ? "Vence hoje" : `Vence em ${dias} dia(s)`,
      variant: "secondary",
    };
  return { label: "Em dia", variant: "outline" };
}
