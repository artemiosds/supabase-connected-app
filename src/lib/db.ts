import { supabase } from "@/integrations/supabase/client";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

// The generator cannot infer nullable PostgreSQL function arguments. Keep the
// generated schema intact and refine only the SQL-supported null values.
type WorkflowTemplateRpc = Database["public"]["Functions"]["save_workflow_template_atomic"];
type IssueOfficialLetterRpc = Database["public"]["Functions"]["issue_official_letter"];
type UpdateOfficialLetterStatusRpc =
  Database["public"]["Functions"]["update_official_letter_status"];
type AppDatabase = Omit<Database, "public"> & {
  public: Omit<Database["public"], "Functions"> & {
    Functions: Omit<
      Database["public"]["Functions"],
      "save_workflow_template_atomic" | "issue_official_letter" | "update_official_letter_status"
    > & {
      save_workflow_template_atomic: Omit<WorkflowTemplateRpc, "Args"> & {
        Args: Omit<WorkflowTemplateRpc["Args"], "p_template_id" | "p_description"> & {
          p_template_id: string | null;
          p_description: string | null;
        };
      };
      issue_official_letter: Omit<IssueOfficialLetterRpc, "Args"> & {
        Args: Omit<
          IssueOfficialLetterRpc["Args"],
          "p_related_reference" | "p_response_due_date"
        > & {
          p_related_reference?: string | null;
          p_response_due_date?: string | null;
        };
      };
      update_official_letter_status: Omit<UpdateOfficialLetterStatusRpc, "Args"> & {
        Args: Omit<
          UpdateOfficialLetterStatusRpc["Args"],
          "p_delivery_method" | "p_cancellation_reason"
        > & {
          p_delivery_method?: string | null;
          p_cancellation_reason?: string | null;
        };
      };
    };
  };
};

export const db = supabase as SupabaseClient<AppDatabase>;

/**
 * RPC da Fase 1 (leitura/ação do alerta ao responsável). Ainda não está nos
 * tipos gerados porque a migration não foi aplicada/regenerada; o cast fica
 * isolado aqui e a chamada degrada com erro de schema ausente até lá.
 */
export async function registerContractExpiryAlertAck(args: {
  p_tenant_id: string;
  p_contract_id: string;
  p_kind: "read" | "action";
  p_alert_level: string;
  p_due_on: string;
}): Promise<{ error: { code?: string; message: string } | null }> {
  const { error } = await db.rpc("register_contract_expiry_alert_ack" as never, args as never);
  return { error };
}

export type ContractCapabilitiesRow = {
  can_view_contracts: boolean;
  can_create_contracts: boolean;
  can_update_contracts: boolean;
  can_delete_contracts: boolean;
  can_create_amendments: boolean;
  can_update_amendments: boolean;
  can_create_commitments: boolean;
  can_generate_documents: boolean;
  can_update_documents: boolean;
  can_export_reports: boolean;
};

/**
 * RPC da Fase 2 (permissões próprias de contratos). Ainda não está nos tipos
 * gerados porque a migration não foi aplicada/regenerada; o cast fica isolado
 * aqui e, sem a migration, o chamador degrada para get_document_capabilities
 * pela tabela de equivalência em src/lib/contract-permissions.ts.
 */
export async function getContractCapabilities(tenantId: string): Promise<{
  data: ContractCapabilitiesRow[] | null;
  error: { code?: string; message: string } | null;
}> {
  const { data, error } = await db.rpc(
    "get_contract_capabilities" as never,
    { p_tenant_id: tenantId } as never,
  );
  return { data: data as ContractCapabilitiesRow[] | null, error };
}

export type ProcessCapabilitiesRow = {
  can_create: boolean;
  can_transition: boolean;
  can_opinion: boolean;
  can_authorize: boolean;
};

/**
 * RPC da Fase 5 (permissões próprias de processo). Cast isolado aqui; sem a
 * migration, o chamador degrada para get_document_capabilities pela
 * equivalência em src/lib/process-permissions.ts e avisa na tela.
 */
export async function getProcessCapabilities(tenantId: string): Promise<{
  data: ProcessCapabilitiesRow[] | null;
  error: { code?: string; message: string } | null;
}> {
  const { data, error } = await db.rpc(
    "get_process_capabilities" as never,
    { p_tenant_id: tenantId } as never,
  );
  return { data: data as ProcessCapabilitiesRow[] | null, error };
}

export type ContractExpiryAlertDeliveryRow = {
  id: string;
  alert_level: string;
  due_on: string;
  sent_at: string;
  recipient_user_id: string | null;
  recipient_role: string | null;
  read_at: string | null;
  action_at: string | null;
};

/**
 * RPC da Fase 3 (alertas de vencimento enviados do contrato, para a linha do
 * tempo). A outbox expiry_notification_deliveries continua privada
 * (service_role); esta leitura escopada exige contracts:view no banco. Sem a
 * migration, o chamador degrada a fonte de alertas sem quebrar a tela. Papel
 * do destinatário e leitura/ação (Fase 1) vêm nulos se aquela migration
 * ainda não foi aplicada.
 */
export async function listContractExpiryAlertDeliveries(args: {
  p_tenant_id: string;
  p_contract_id: string;
}): Promise<{
  data: ContractExpiryAlertDeliveryRow[] | null;
  error: { code?: string; message: string } | null;
}> {
  const { data, error } = await db.rpc(
    "list_contract_expiry_alert_deliveries" as never,
    args as never,
  );
  return { data: data as ContractExpiryAlertDeliveryRow[] | null, error };
}

export type ContractImportBatchRow = {
  id: string;
  tenant_id: string;
  created_by: string;
  created_at: string;
  finished_at: string | null;
  source_name: string;
  source_kind: string;
  mode: string;
  column_mapping: unknown;
  total_rows: number;
  imported_contracts: number;
  imported_commitments: number;
  updated_contracts: number;
  skipped_rows: number;
  failed_rows: number;
  report: unknown;
};

export type ContractImportMappingRow = {
  id: string;
  tenant_id: string;
  name: string;
  mode: string;
  fields: unknown;
  created_by: string;
  updated_at: string;
};

type DbError = { code?: string; message: string } | null;

/**
 * Lote/mapeamento da importação assistida (Fase 4). As tabelas ainda não
 * estão nos tipos gerados porque a migration não foi aplicada/regenerada; os
 * casts ficam isolados aqui. Sem a migration, o chamador degrada: importa
 * sem registrar lote (relatório baixável na tela) e guarda o mapeamento no
 * navegador. A autorização é das policies RLS (contracts:create ou
 * commitments:create para gravar; contracts:view para consultar o lote).
 */
export async function createContractImportBatch(row: {
  tenant_id: string;
  created_by: string;
  source_name: string;
  source_kind: string;
  mode: string;
  column_mapping: unknown;
  total_rows: number;
}): Promise<{ data: { id: string } | null; error: DbError }> {
  const { data, error } = await db
    .from("contract_import_batches" as never)
    .insert(row as never)
    .select("id")
    .single();
  return { data: data as { id: string } | null, error };
}

export async function finishContractImportBatch(
  batchId: string,
  tenantId: string,
  patch: {
    imported_contracts: number;
    imported_commitments: number;
    updated_contracts: number;
    skipped_rows: number;
    failed_rows: number;
    report: unknown;
  },
): Promise<{ error: DbError }> {
  const { error } = await db
    .from("contract_import_batches" as never)
    .update({ ...patch, finished_at: new Date().toISOString() } as never)
    .eq("tenant_id", tenantId)
    .eq("id", batchId);
  return { error };
}

export async function listContractImportBatches(
  tenantId: string,
  limit = 20,
): Promise<{ data: ContractImportBatchRow[] | null; error: DbError }> {
  const { data, error } = await db
    .from("contract_import_batches" as never)
    .select(
      "id,tenant_id,created_by,created_at,finished_at,source_name,source_kind,mode,column_mapping,total_rows,imported_contracts,imported_commitments,updated_contracts,skipped_rows,failed_rows,report",
    )
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);
  return { data: data as ContractImportBatchRow[] | null, error };
}

export async function listContractImportMappings(
  tenantId: string,
): Promise<{ data: ContractImportMappingRow[] | null; error: DbError }> {
  const { data, error } = await db
    .from("contract_import_mappings" as never)
    .select("id,tenant_id,name,mode,fields,created_by,updated_at")
    .eq("tenant_id", tenantId)
    .order("name");
  return { data: data as ContractImportMappingRow[] | null, error };
}

export async function saveContractImportMapping(row: {
  tenant_id: string;
  name: string;
  mode: string;
  fields: unknown;
  created_by: string;
  updated_by: string;
}): Promise<{ error: DbError }> {
  const { error } = await db
    .from("contract_import_mappings" as never)
    .upsert(row as never, { onConflict: "tenant_id,name_key" });
  return { error };
}

/**
 * Empenho da importação assistida (Fase 4): mesma RPC
 * register_contract_commitment (commitments:create no banco), com origem e
 * lote quando a migration da Fase 4 já foi aplicada. Sem ela, repete a
 * chamada na assinatura anterior — o empenho grava sem origem/lote e o
 * chamador já avisou da degradação.
 */
export async function registerImportedCommitment(args: {
  p_tenant_id: string;
  p_contract_id: string;
  p_number: string;
  p_amount: number;
  p_issued_on: string;
  p_notes: string | null;
  p_import_batch_id: string | null;
}): Promise<{ error: DbError }> {
  const { error } = await db.rpc(
    "register_contract_commitment" as never,
    { ...args, p_origin: "importacao" } as never,
  );
  if (!error) return { error: null };
  const text = `${error.code ?? ""} ${error.message}`.toLowerCase();
  const missingSignature =
    text.includes("p_origin") ||
    text.includes("p_import_batch_id") ||
    text.includes("schema cache") ||
    text.includes("could not find the function");
  if (!missingSignature) return { error };
  const { p_import_batch_id: _batch, p_notes, ...legacy } = args;
  const retry = await db.rpc("register_contract_commitment", {
    ...legacy,
    ...(p_notes ? { p_notes } : {}),
  });
  return { error: retry.error };
}

/**
 * Fetches every row in deterministic pages instead of silently truncating at
 * the PostgREST max_rows limit. Callers must provide a stable ordering.
 */
export async function carregarTodasAsPaginas<T>(
  consultar: (
    inicio: number,
    fim: number,
  ) => PromiseLike<{
    data: T[] | null;
    error: { message: string } | null;
  }>,
): Promise<T[]> {
  const registros: T[] = [];
  const tamanhoPagina = 500;

  for (let inicio = 0; ; inicio += tamanhoPagina) {
    const { data, error } = await consultar(inicio, inicio + tamanhoPagina - 1);
    if (error) throw error;
    const pagina = data ?? [];
    registros.push(...pagina);
    if (pagina.length < tamanhoPagina) return registros;
  }
}

export type DataQualityContractItemRow = {
  id: string;
  contract_id: string;
  description: string;
  quantity_total: number;
  unit_value: number;
  total_value: number | null;
};

export type DataQualityContractMovementRow = {
  contract_item_id: string;
  movement_type: string;
  quantity: number;
};

export type DataQualityRenewalFollowupRow = {
  contract_id: string;
  started_at: string;
};

export type DataQualityExtraSources = {
  itens: DataQualityContractItemRow[] | null;
  movimentacoes: DataQualityContractMovementRow[] | null;
  providencias: DataQualityRenewalFollowupRow[] | null;
};

function erroPermanenteFonteQualidade(error: unknown): boolean {
  const registro = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
  const texto =
    `${String(registro["code"] ?? "")} ${String(registro["message"] ?? error ?? "")}`.toLowerCase();
  return [
    "42703",
    "42p01",
    "42501",
    "pgrst204",
    "pgrst205",
    "schema cache",
    "does not exist",
    "permission denied",
  ].some((trecho) => texto.includes(trecho));
}

async function carregarFonteQualidade<T>(buscar: () => Promise<T[]>): Promise<T[] | null> {
  try {
    return await buscar();
  } catch (error) {
    if (erroPermanenteFonteQualidade(error)) return null;
    try {
      // Uma nova tentativa para falha transitória de rede/servidor: sem ela,
      // um soluço na abertura deixava a fila em cálculo parcial até recalcular.
      return await buscar();
    } catch {
      return null;
    }
  }
}

/**
 * Fontes extras da aba Qualidade de dados, em paralelo e paginadas por
 * inteiro. Fonte que continua falhando volta null para a tela sinalizar
 * cálculo parcial, sem descartar as demais categorias.
 *
 * `contract_renewal_followups` não tem coluna `id`: a chave é
 * (tenant_id, contract_id). Ordenar por `id` fazia essa consulta falhar em
 * toda abertura e mantinha a fila permanentemente parcial.
 */
export async function loadDataQualityExtraSources(
  tenantId: string,
): Promise<DataQualityExtraSources> {
  const [itens, movimentacoes, providencias] = await Promise.all([
    carregarFonteQualidade(() =>
      carregarTodasAsPaginas<DataQualityContractItemRow>((inicio, fim) =>
        db
          .from("contract_items")
          .select("id,contract_id,description,quantity_total,unit_value,total_value")
          .eq("tenant_id", tenantId)
          .order("id")
          .range(inicio, fim),
      ),
    ),
    carregarFonteQualidade(() =>
      carregarTodasAsPaginas<DataQualityContractMovementRow>((inicio, fim) =>
        db
          .from("contract_item_movements")
          .select("contract_item_id,movement_type,quantity")
          .eq("tenant_id", tenantId)
          .order("id")
          .range(inicio, fim),
      ),
    ),
    carregarFonteQualidade(() =>
      carregarTodasAsPaginas<DataQualityRenewalFollowupRow>((inicio, fim) =>
        db
          .from("contract_renewal_followups")
          .select("contract_id,started_at")
          .eq("tenant_id", tenantId)
          .order("contract_id")
          .range(inicio, fim),
      ),
    ),
  ]);
  return { itens, movimentacoes, providencias };
}

// Detecta o erro típico de estrutura ausente durante implantação controlada.
export function bancoNaoConfigurado(mensagem: string | null | undefined): boolean {
  if (!mensagem) return false;
  const m = mensagem.toLowerCase();
  return (
    m.includes("does not exist") ||
    m.includes("schema cache") ||
    m.includes("pgrst20") ||
    m.includes("pgrst205") ||
    m.includes("relation")
  );
}

export type TemplateGovernanceAction = "approve" | "archive" | "unarchive" | "set_owner";

/**
 * RPC da Fase 6 (governança de modelos: aprovar/arquivar/desarquivar/dono).
 * Ainda não está nos tipos gerados porque a migration não foi
 * aplicada/regenerada; o cast fica isolado aqui. Sem a migration, o
 * chamador avisa a pendência e o restante da tela segue como antes
 * (modelo ativo gera). A autorização final é da RPC
 * (documents:manage_templates + módulo modelos no banco).
 */
export async function setDocumentTemplateGovernance(args: {
  p_tenant_id: string;
  p_template_id: string;
  p_action: TemplateGovernanceAction;
  p_owner_user_id?: string | null;
}): Promise<{ data: string | null; error: DbError }> {
  const { data, error } = await db.rpc("set_document_template_governance" as never, args as never);
  return { data: data as string | null, error };
}

export type TemplateGovernanceOptionRow = {
  id: string;
  title: string;
  template_type: string;
  is_active: boolean;
  availability_scopes: string[];
  process_stages: string[];
  version: number;
  governance_status?: string | null;
  approved_version?: number | null;
};

/**
 * Opções de modelo para gerar documento do processo (Fase 6): inclui
 * estado/versão aprovada para só oferecer modelo elegível. Sem a
 * migration, a consulta falha por coluna ausente e o chamador repete a
 * leitura anterior.
 */
export async function listTemplateGovernanceOptions(args: {
  tenantId: string;
  from: number;
  to: number;
  signal?: AbortSignal;
}): Promise<{ data: TemplateGovernanceOptionRow[] | null; error: DbError }> {
  const query = db
    .from("document_templates" as never)
    .select(
      "id,title,template_type,is_active,availability_scopes,process_stages,version,governance_status,approved_version",
    )
    .eq("tenant_id", args.tenantId)
    .eq("is_active", true)
    .order("title")
    .order("id")
    .range(args.from, args.to);
  const { data, error } = await (args.signal ? query.abortSignal(args.signal) : query);
  return { data: data as TemplateGovernanceOptionRow[] | null, error };
}

export type ContractAmendmentRow = {
  id: string;
  contract_id: string;
  number: string;
  kind: string;
  new_end_date: string | null;
  value_change: number;
  notes: string | null;
  signed_at: string | null;
  created_at: string;
  created_by: string | null;
  status: string;
  effects: unknown;
  formalized_at: string | null;
  formalized_by: string | null;
  cancelled_at: string | null;
  cancelled_by: string | null;
  cancellation_reason: string | null;
};

const AMENDMENT_DRAFT_COLUMNS =
  "id,contract_id,number,kind,new_end_date,value_change,notes,signed_at,created_at,created_by,status,effects,formalized_at,formalized_by,cancelled_at,cancelled_by,cancellation_reason";
const AMENDMENT_LEGACY_COLUMNS =
  "id,contract_id,number,kind,new_end_date,value_change,notes,signed_at,created_at,created_by";

/**
 * Aditivos com estado/efeitos (Fase 7). Sem a migration, repete a leitura
 * anterior e marca todo o legado como formalizado — telas base e a
 * formalização atual seguem iguais, só o rascunho fica indisponível
 * (supportsDrafts=false). Erro que não é de schema ausente continua erro.
 */
export async function loadContractAmendments(args: {
  tenantId: string;
  contractId?: string;
  contractIds?: readonly string[];
}): Promise<{ data: ContractAmendmentRow[]; supportsDrafts: boolean }> {
  const consultar = (columns: string) =>
    carregarTodasAsPaginas<Record<string, unknown>>((inicio, fim) => {
      let query = db
        .from("contract_amendments" as never)
        .select(columns)
        .eq("tenant_id", args.tenantId);
      if (args.contractId) query = query.eq("contract_id", args.contractId);
      if (args.contractIds) query = query.in("contract_id", [...args.contractIds]);
      return query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .range(inicio, fim) as PromiseLike<{
        data: Record<string, unknown>[] | null;
        error: { message: string } | null;
      }>;
    });
  try {
    const rows = await consultar(AMENDMENT_DRAFT_COLUMNS);
    return { data: rows as unknown as ContractAmendmentRow[], supportsDrafts: true };
  } catch (error) {
    const text =
      error && typeof error === "object"
        ? `${String((error as { code?: unknown }).code ?? "")} ${String(
            (error as { message?: unknown }).message ?? "",
          )}`.toLowerCase()
        : "";
    const missing =
      text.includes("pgrst204") ||
      text.includes("pgrst205") ||
      text.includes("42703") ||
      text.includes("effects") ||
      text.includes("formalized_at") ||
      text.includes("schema cache") ||
      text.includes("does not exist");
    if (!missing) throw error;
    const rows = await consultar(AMENDMENT_LEGACY_COLUMNS);
    return {
      data: rows.map((row) => ({
        ...row,
        status: "formalizado",
        effects: [],
        formalized_at: null,
        formalized_by: null,
        cancelled_at: null,
        cancelled_by: null,
        cancellation_reason: null,
      })) as unknown as ContractAmendmentRow[],
      supportsDrafts: false,
    };
  }
}

export type AmendmentDraftPayload = {
  tenant_id: string;
  contract_id: string;
  number: string;
  kind: string;
  effects: unknown;
  signed_at: string | null;
  notes: string | null;
};

/**
 * Salva/edita rascunho (amendments:create ao criar, amendments:update ao
 * editar, pela RLS). Campos oficiais vão zerados: efeito só aplica na
 * formalização. Sem a migration, o erro de schema ausente degrada na tela.
 */
export async function saveAmendmentDraft(args: {
  payload: AmendmentDraftPayload;
  userId: string;
  amendmentId?: string;
}): Promise<{ data: { id: string } | null; error: DbError }> {
  const row = {
    ...args.payload,
    status: "rascunho",
    value_change: 0,
    new_end_date: null,
    updated_by: args.userId,
  };
  if (args.amendmentId) {
    const { data, error } = await db
      .from("contract_amendments" as never)
      .update(row as never)
      .eq("tenant_id", args.payload.tenant_id)
      .eq("id", args.amendmentId)
      .eq("status", "rascunho")
      .select("id")
      .maybeSingle();
    if (!error && !data) {
      return {
        data: null,
        error: {
          message:
            "O aditivo em elaboração não foi atualizado (permissão negada ou já formalizado/cancelado). Atualize a lista.",
        },
      };
    }
    return { data: data as { id: string } | null, error };
  }
  const { data, error } = await db
    .from("contract_amendments" as never)
    .insert({ ...row, created_by: args.userId } as never)
    .select("id")
    .single();
  return { data: data as { id: string } | null, error };
}

/**
 * Formaliza o rascunho (RPC exige amendments:update): valida os efeitos
 * compostos, aplica valor/vigência ao contrato e torna o termo imutável,
 * tudo na mesma transação. Cancelar é soft delete com motivo registrado.
 */
export async function formalizeContractAmendment(args: {
  p_tenant_id: string;
  p_amendment_id: string;
  p_signed_at: string;
  p_is_reforma?: boolean;
  p_supressao_consensual?: boolean;
}): Promise<{ error: DbError }> {
  const { error } = await db.rpc("formalize_contract_amendment" as never, args as never);
  return { error };
}

export async function cancelContractAmendmentDraft(args: {
  p_tenant_id: string;
  p_amendment_id: string;
  p_reason: string;
}): Promise<{ error: DbError }> {
  const { error } = await db.rpc("cancel_contract_amendment_draft" as never, args as never);
  return { error };
}
