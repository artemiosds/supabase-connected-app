import { supabase } from "@/integrations/supabase/client";

export interface AcordaoTcu {
  key: string;
  numeroAcordao: string;
  anoAcordao: string;
  colegiado: string;
  dataSessao: string;
  relator: string;
  titulo: string;
  sumario: string;
  urlAcordao: string;
}

export interface DiarioMunicipalItem {
  municipio: string;
  uf: string;
  data: string;
  edicao: string;
  extra: boolean;
  trecho: string;
  url: string | null;
}

export interface DiarioDouItem {
  titulo: string;
  resumo: string;
  orgao: string;
  tipo: string;
  data: string;
  url: string | null;
}

export interface CalculoDebitoTcuResult {
  dataFato: string;
  dataAtualizacao: string;
  aplicaJuros: boolean;
  saldoDebito: number;
  saldoVariacaoSelic: number;
  saldoJuros: number;
  saldoTotal: number;
}

export interface ConsultaCadirregResult {
  cpfMascarado: string;
  cadirregCount: number;
  inabilitadosCount: number;
  cadirregAvailable?: boolean;
  inabilitadosAvailable?: boolean;
  regular: boolean | null;
  cadirreg: Array<Record<string, unknown>>;
  inabilitados: Array<Record<string, unknown>>;
  cadirregPortalUrl?: string;
  inabilitadosPortalUrl?: string;
}

async function invokeIntelligence<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T & { error?: string }>(
    "fetch-public-intelligence",
    { body },
  );
  if (error) {
    let msg = error.message || "Falha ao consultar fonte oficial.";
    const ctx = (error as { context?: Response }).context;
    if (ctx && typeof ctx.json === "function") {
      const payload = (await ctx.json().catch(() => null)) as Record<string, unknown> | null;
      if (payload && typeof payload["error"] === "string") {
        msg = payload["error"];
      }
    }
    throw new Error(msg);
  }
  if (!data || typeof data !== "object") {
    throw new Error("Resposta inválida do serviço de consulta pública.");
  }
  if ("error" in data && typeof data.error === "string") {
    throw new Error(data.error);
  }
  return data;
}

export async function consultarAcordaosTcu(params: {
  tenantId: string;
  query?: string | undefined;
  colegiado?: string | undefined;
  ano?: string | undefined;
}): Promise<{ totalMatched: number; items: AcordaoTcu[] }> {
  return invokeIntelligence<{ totalMatched: number; items: AcordaoTcu[] }>({
    tenant_id: params.tenantId,
    mode: "tcu_acordaos",
    ...(params.query ? { query: params.query } : {}),
    ...(params.colegiado ? { colegiado: params.colegiado } : {}),
    ...(params.ano ? { ano: params.ano } : {}),
  });
}

export async function consultarDiariosOficiais(params: {
  tenantId: string;
  query: string;
  escopo?: "ambos" | "municipal" | "federal";
  dataInicio?: string | undefined;
  dataFim?: string | undefined;
}): Promise<{
  query: string;
  municipais: {
    total: number;
    items: DiarioMunicipalItem[];
    unavailable?: boolean;
    portalUrl?: string | null;
    note?: string | null;
  };
  dou: {
    total: number;
    items: DiarioDouItem[];
    blocked?: boolean;
    portalUrl?: string | null;
    note?: string | null;
  };
}> {
  return invokeIntelligence({
    tenant_id: params.tenantId,
    mode: "diarios_oficiais",
    query: params.query,
    escopo: params.escopo ?? "ambos",
    ...(params.dataInicio ? { data_inicio: params.dataInicio } : {}),
    ...(params.dataFim ? { data_fim: params.dataFim } : {}),
  });
}

export async function calcularDebitoSelicTcu(params: {
  tenantId: string;
  dataFato: string;
  dataAtualizacao: string;
  valorOriginal: number;
  aplicaJuros?: boolean;
}): Promise<CalculoDebitoTcuResult> {
  return invokeIntelligence<CalculoDebitoTcuResult>({
    tenant_id: params.tenantId,
    mode: "tcu_debito",
    data_fato: params.dataFato,
    data_atualizacao: params.dataAtualizacao,
    valor_original: params.valorOriginal,
    aplica_juros: params.aplicaJuros !== false,
  });
}

export async function consultarCadirregTcu(params: {
  tenantId: string;
  cpf: string;
}): Promise<ConsultaCadirregResult> {
  return invokeIntelligence<ConsultaCadirregResult>({
    tenant_id: params.tenantId,
    mode: "tcu_cadirreg",
    cpf: params.cpf.replace(/\D/g, ""),
  });
}
