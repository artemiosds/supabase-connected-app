import { supabase } from "@/integrations/supabase/client";
import type { SimplesNacionalInfo } from "./supplier-regularity-lookup";

// =============================================================================
// fiscalapi-client.ts — Cliente, Proxy Seguro e Normalizador FiscalAPI
// Consulta de CNDT, CRF/FGTS, CND Federal, CND Estadual e Simples Nacional
// =============================================================================

export type TipoCertidaoFiscal = "cndt" | "fgts" | "federal" | "estadual" | "simples";

export type FonteCertidaoFiscal = "tst_cndt" | "caixa_fgts" | "rfb_cnpj" | "sefaz_estadual";

export interface ResultadoCertidaoFiscal {
  sucesso: boolean;
  tipo: TipoCertidaoFiscal;
  fonte: FonteCertidaoFiscal;
  fonteRotulo: string;
  status: "regular" | "irregular" | "pending_review";
  situacaoTexto: string;
  numeroCertidao: string | null;
  emissaoData: string | null;
  validadeData: string | null;
  pdfDownloadUrl: string | null;
  pdfBase64?: string | null;
  simplesNacional?: SimplesNacionalInfo | null;
  mensagem: string;
}

export interface ConsultaFiscalServidorResponse {
  checkedAt: string;
  mode: "fiscalapi";
  hasKey: boolean;
  cnpj: string;
  results: ResultadoCertidaoFiscal[];
  simplesNacional?: SimplesNacionalInfo | null;
}

const STORAGE_PREFIX = "primus_fiscalapi_key__";
const FISCALAPI_BASE_URL = "https://api.fiscalapi.com.br";

const META_CERTIDAO: Record<
  TipoCertidaoFiscal,
  {
    fonte: FonteCertidaoFiscal;
    fonteRotulo: string;
    endpointPath: string;
    portalGratuito: string;
  }
> = {
  cndt: {
    fonte: "tst_cndt",
    fonteRotulo: "CNDT (Tribunal Superior do Trabalho)",
    endpointPath: "api/consultar-cndt",
    portalGratuito: "https://cndt-certidao.tst.jus.br/inicio.faces",
  },
  fgts: {
    fonte: "caixa_fgts",
    fonteRotulo: "FGTS / CRF (Caixa Econômica)",
    endpointPath: "api/consultar-crf-fgts",
    portalGratuito: "https://consulta-crf.caixa.gov.br/consultacrf/pages/consultaEmpregador.jsf",
  },
  federal: {
    fonte: "rfb_cnpj",
    fonteRotulo: "CND Federal (Receita Federal / PGFN)",
    endpointPath: "api/consultar-cnd-federal",
    portalGratuito: "https://solucoes.receita.fazenda.gov.br/Servicos/certidaointernet/PJ/Emitir",
  },
  estadual: {
    fonte: "sefaz_estadual",
    fonteRotulo: "CND Estadual (SEFAZ)",
    endpointPath: "api/consultar-cnd",
    portalGratuito: "https://www.gov.br/pt-br/servicos/emitir-certidao-negativa-de-debitos",
  },
  simples: {
    fonte: "rfb_cnpj",
    fonteRotulo: "Simples Nacional / SIMEI (Receita Federal)",
    endpointPath: "api/consultar-simples-nacional",
    portalGratuito: "https://consopt.www8.receita.fazenda.gov.br/consultaoptantes",
  },
};

export function limparCnpjFiscalApi(cnpj: string): string {
  return cnpj.replace(/\D/g, "").slice(0, 14);
}

export function formatarCnpjFiscalApi(cnpj: string): string {
  const d = limparCnpjFiscalApi(cnpj);
  if (d.length !== 14) return d;
  return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12, 14)}`;
}

export function obterChaveFiscalApi(tenantId: string): string | null {
  const id = tenantId.trim();
  if (!id) return null;
  try {
    if (typeof globalThis.localStorage === "undefined") return null;
    const raw = globalThis.localStorage.getItem(`${STORAGE_PREFIX}${id}`);
    const cleaned = raw?.trim() ?? "";
    return cleaned.length > 0 ? cleaned : null;
  } catch {
    return null;
  }
}

export function salvarChaveFiscalApi(tenantId: string, chave: string): void {
  const id = tenantId.trim();
  if (!id) return;
  try {
    if (typeof globalThis.localStorage === "undefined") return;
    const cleaned = chave.trim();
    if (!cleaned) {
      globalThis.localStorage.removeItem(`${STORAGE_PREFIX}${id}`);
    } else {
      globalThis.localStorage.setItem(`${STORAGE_PREFIX}${id}`, cleaned);
    }
  } catch {
    // Ignora falha de armazenamento em contexto restrito
  }
}

export function removerChaveLegadaFiscalApi(tenantId: string): void {
  salvarChaveFiscalApi(tenantId, "");
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function firstString(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function safeHttpsUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function inferirStatus(
  situacaoRaw: string,
  regularFlag: unknown,
): "regular" | "irregular" | "pending_review" {
  if (typeof regularFlag === "boolean") {
    return regularFlag ? "regular" : "irregular";
  }
  const norm = situacaoRaw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/_/g, " ")
    .toLowerCase();

  if (norm.includes("nao contribuinte") || norm.includes("sem certidao")) {
    return "pending_review";
  }
  if (
    norm.includes("positiva com efeitos de negativa") ||
    norm.includes("negativa") ||
    norm.includes("regular") ||
    norm.includes("nada consta")
  ) {
    return "regular";
  }
  if (
    norm.includes("positiva") ||
    norm.includes("irregular") ||
    norm.includes("consta debito") ||
    norm.includes("restricao") ||
    norm.includes("impedit") ||
    norm.includes("pendencia")
  ) {
    return "irregular";
  }
  return "pending_review";
}

export function normalizarRespostaFiscalApi(
  tipo: TipoCertidaoFiscal,
  payload: unknown,
): ResultadoCertidaoFiscal {
  const meta = META_CERTIDAO[tipo];
  const root = asRecord(payload);
  const dataNode = asRecord(root["data"]);
  const src = Object.keys(dataNode).length > 0 ? dataNode : root;

  const situacaoTexto =
    firstString(src, ["situacao", "status_texto", "status", "resultado", "mensagem"]) ??
    "Consulta processada";
  const status = inferirStatus(situacaoTexto, src["regular"] ?? src["negativa"]);
  const numeroCertidao = firstString(src, [
    "numero_certidao",
    "numeroCertidao",
    "numero",
    "codigo_controle",
    "protocolo",
  ]);
  const emissaoData = firstString(src, ["data_emissao", "emissao", "issued_at"]);
  const validadeData = firstString(src, ["data_validade", "validade", "valid_until", "vencimento"]);
  const pdfDownloadUrl = safeHttpsUrl(
    firstString(src, ["pdf_url", "url_pdf", "certidao_pdf_url", "download_url", "evidence_url"]),
  );

  return {
    sucesso: true,
    tipo,
    fonte: meta.fonte,
    fonteRotulo: meta.fonteRotulo,
    status,
    situacaoTexto,
    numeroCertidao,
    emissaoData,
    validadeData,
    pdfDownloadUrl,
    mensagem:
      status === "regular"
        ? `${meta.fonteRotulo}: situação regular confirmada.`
        : status === "irregular"
          ? `${meta.fonteRotulo}: apontada restrição ou débito na consulta.`
          : `${meta.fonteRotulo}: consulta retornada para análise manual.`,
  };
}

export async function consultarCertidaoFiscalApi(params: {
  tenantId: string;
  cnpj: string;
  uf?: string;
  tipo: TipoCertidaoFiscal;
  fetcher?: typeof fetch;
}): Promise<ResultadoCertidaoFiscal> {
  const meta = META_CERTIDAO[params.tipo];
  const cnpjLimpo = limparCnpjFiscalApi(params.cnpj);
  if (cnpjLimpo.length !== 14) {
    return {
      sucesso: false,
      tipo: params.tipo,
      fonte: meta.fonte,
      fonteRotulo: meta.fonteRotulo,
      status: "pending_review",
      situacaoTexto: "CNPJ inválido",
      numeroCertidao: null,
      emissaoData: null,
      validadeData: null,
      pdfDownloadUrl: meta.portalGratuito,
      mensagem: "Informe um CNPJ válido com 14 dígitos antes de consultar.",
    };
  }

  const chave = obterChaveFiscalApi(params.tenantId);
  if (!chave) {
    return {
      sucesso: false,
      tipo: params.tipo,
      fonte: meta.fonte,
      fonteRotulo: meta.fonteRotulo,
      status: "pending_review",
      situacaoTexto: "Chave FiscalAPI não configurada",
      numeroCertidao: null,
      emissaoData: null,
      validadeData: null,
      pdfDownloadUrl: meta.portalGratuito,
      mensagem: `Chave da FiscalAPI não configurada para esta Secretaria. Ative em Configurações → Integrações ou consulte gratuitamente em: ${meta.portalGratuito}`,
    };
  }

  const fetchFn = params.fetcher ?? fetch;
  const query = new URLSearchParams({ cnpj: cnpjLimpo });
  if (params.uf?.trim()) {
    query.set("uf", params.uf.trim().toUpperCase());
  }

  try {
    const resp = await fetchFn(`${FISCALAPI_BASE_URL}/${meta.endpointPath}?${query.toString()}`, {
      method: "GET",
      headers: {
        "X-API-Key": chave,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(15_000),
    });

    if (resp.status === 402 || resp.status === 403 || resp.status === 429) {
      return {
        sucesso: false,
        tipo: params.tipo,
        fonte: meta.fonte,
        fonteRotulo: meta.fonteRotulo,
        status: "pending_review",
        situacaoTexto: "Saldo ou autorização indisponível na FiscalAPI",
        numeroCertidao: null,
        emissaoData: null,
        validadeData: null,
        pdfDownloadUrl: meta.portalGratuito,
        mensagem: `FiscalAPI indisponível no momento (HTTP ${resp.status}). Use o portal público gratuito (${meta.portalGratuito}) para emissão manual.`,
      };
    }

    if (!resp.ok) {
      return {
        sucesso: false,
        tipo: params.tipo,
        fonte: meta.fonte,
        fonteRotulo: meta.fonteRotulo,
        status: "pending_review",
        situacaoTexto: `Erro HTTP ${resp.status}`,
        numeroCertidao: null,
        emissaoData: null,
        validadeData: null,
        pdfDownloadUrl: meta.portalGratuito,
        mensagem: `Não foi possível consultar ${meta.fonteRotulo} via FiscalAPI (HTTP ${resp.status}). Portal gratuito: ${meta.portalGratuito}`,
      };
    }

    const payload: unknown = await resp.json();
    return normalizarRespostaFiscalApi(params.tipo, payload);
  } catch {
    return {
      sucesso: false,
      tipo: params.tipo,
      fonte: meta.fonte,
      fonteRotulo: meta.fonteRotulo,
      status: "pending_review",
      situacaoTexto: "Falha de comunicação",
      numeroCertidao: null,
      emissaoData: null,
      validadeData: null,
      pdfDownloadUrl: meta.portalGratuito,
      mensagem: `Falha de rede ao consultar ${meta.fonteRotulo}. Você pode emitir gratuitamente no portal oficial: ${meta.portalGratuito}`,
    };
  }
}

export async function testarConexaoFiscalApi(
  chave: string,
  fetcher: typeof fetch = fetch,
): Promise<{ ok: boolean; mensagem: string }> {
  const cleaned = chave.trim();
  if (!cleaned) {
    return { ok: false, mensagem: "Informe uma chave de API (fapi_...) antes de testar." };
  }

  try {
    const resp = await fetcher(`${FISCALAPI_BASE_URL}/api/saldo`, {
      method: "GET",
      headers: {
        "X-API-Key": cleaned,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(10_000),
    });

    if (resp.status === 401 || resp.status === 403) {
      return { ok: false, mensagem: "Chave FiscalAPI inválida ou sem permissão de acesso." };
    }
    if (!resp.ok) {
      return {
        ok: false,
        mensagem: `FiscalAPI respondeu HTTP ${resp.status}. Verifique sua conta em app.fiscalapi.com.br.`,
      };
    }
    return { ok: true, mensagem: "Conexão com a FiscalAPI validada com sucesso!" };
  } catch {
    return {
      ok: false,
      mensagem: "Não foi possível conectar ao servidor da FiscalAPI. Verifique a conexão de rede.",
    };
  }
}

async function extractInvokeError(error: unknown, fallback: string): Promise<string> {
  const errObj = error as { message?: string; context?: Response } | null;
  let message = errObj?.message || fallback;
  if (errObj?.context && typeof errObj.context.json === "function") {
    const body = (await errObj.context.json().catch(() => null)) as Record<string, unknown> | null;
    if (body && typeof body["error"] === "string") {
      message = body["error"];
    }
  }
  return message;
}

export async function salvarChaveFiscalApiServidor(
  tenantId: string,
  chave: string,
  clear = false,
): Promise<{ hasFiscalApiKey: boolean; mensagem: string }> {
  const { data, error } = await supabase.functions.invoke<{
    has_fiscalapi_key?: boolean;
    mensagem?: string;
    error?: string;
  }>("tenant-integration-settings", {
    body: {
      action: "save_fiscalapi",
      tenant_id: tenantId,
      fiscalapi_api_key: chave.trim(),
      clear_fiscalapi_api_key: clear || !chave.trim(),
    },
  });

  if (error) {
    throw new Error(
      await extractInvokeError(error, "Falha ao salvar chave FiscalAPI no servidor."),
    );
  }
  if (data?.error) {
    throw new Error(data.error);
  }
  removerChaveLegadaFiscalApi(tenantId);
  return {
    hasFiscalApiKey: Boolean(data?.has_fiscalapi_key),
    mensagem: data?.mensagem ?? "Chave FiscalAPI atualizada no cofre do servidor.",
  };
}

export async function testarConexaoFiscalApiServidor(
  tenantId: string,
  chaveOpcional?: string,
): Promise<{
  ok: boolean;
  mensagem: string;
  disponivel?: number | null;
  consultasRestantes?: number | null;
}> {
  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    mensagem?: string;
    disponivel?: number | null;
    consultasRestantes?: number | null;
    error?: string;
  }>("tenant-integration-settings", {
    body: {
      action: "test_fiscalapi",
      tenant_id: tenantId,
      ...(chaveOpcional?.trim() ? { fiscalapi_api_key: chaveOpcional.trim() } : {}),
    },
  });

  if (error) {
    return {
      ok: false,
      mensagem: await extractInvokeError(error, "Falha ao testar conexão FiscalAPI no servidor."),
    };
  }
  if (data?.error) {
    return { ok: false, mensagem: data.error };
  }
  return {
    ok: Boolean(data?.ok),
    mensagem: data?.mensagem ?? "Teste concluído.",
    disponivel: data?.disponivel ?? null,
    consultasRestantes: data?.consultasRestantes ?? null,
  };
}

export async function consultarCertidoesViaServidor(params: {
  tenantId: string;
  cnpj: string;
  tipos: TipoCertidaoFiscal[];
  uf?: string | undefined;
  confirmoCusto: boolean;
}): Promise<ConsultaFiscalServidorResponse> {
  const cnpjLimpo = limparCnpjFiscalApi(params.cnpj);
  if (cnpjLimpo.length !== 14) {
    throw new Error("Informe um CNPJ válido com 14 dígitos antes de consultar.");
  }

  const { data, error } = await supabase.functions.invoke<
    ConsultaFiscalServidorResponse & { error?: string }
  >("check-supplier-regularity", {
    body: {
      tenant_id: params.tenantId,
      cnpj: cnpjLimpo,
      mode: "fiscalapi",
      tipos: params.tipos,
      confirmo_custo: params.confirmoCusto,
      ...(params.uf?.trim() ? { uf: params.uf.trim().toUpperCase() } : {}),
    },
  });

  if (error) {
    throw new Error(
      await extractInvokeError(error, "Falha ao consultar certidões oficiais via proxy seguro."),
    );
  }
  if (!data || typeof data !== "object") {
    throw new Error("Resposta inválida do serviço de certidões.");
  }
  if (data.error) {
    throw new Error(data.error);
  }
  return data;
}

export function baixarPdfBase64Certidao(pdfBase64: string, nomeArquivo: string): void {
  const clean = pdfBase64.replace(/^data:application\/pdf;base64,/i, "").replace(/\s+/g, "");
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes.buffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = nomeArquivo.endsWith(".pdf") ? nomeArquivo : `${nomeArquivo}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function baixarXmlNfeViaServidor(params: {
  tenantId: string;
  chaveNfe: string;
  confirmoCusto: boolean;
}): Promise<{
  ok: boolean;
  hasKey: boolean;
  chave?: string;
  xml?: string | null;
  status?: string;
  assinado?: boolean;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    hasKey?: boolean;
    chave?: string;
    xml?: string | null;
    status?: string;
    assinado?: boolean;
    error?: string;
  }>("check-supplier-regularity", {
    body: {
      tenant_id: params.tenantId,
      mode: "nfe_xml",
      chave_nfe: params.chaveNfe.replace(/\D/g, ""),
      confirmo_custo: params.confirmoCusto,
    },
  });

  if (error) {
    throw new Error(await extractInvokeError(error, "Falha ao baixar XML da NF-e."));
  }
  return {
    ok: Boolean(data?.ok),
    hasKey: data?.hasKey !== false,
    ...(data?.chave ? { chave: data.chave } : {}),
    xml: data?.xml ?? null,
    ...(data?.status ? { status: data.status } : {}),
    assinado: Boolean(data?.assinado),
    ...(data?.error ? { error: data.error } : {}),
  };
}

export async function consultarNfseViaServidor(params: {
  tenantId: string;
  chaveNfse: string;
  confirmoCusto: boolean;
}): Promise<{
  ok: boolean;
  hasKey: boolean;
  chave?: string;
  nfse?: Record<string, unknown> | null;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    hasKey?: boolean;
    chave?: string;
    nfse?: Record<string, unknown> | null;
    error?: string;
  }>("check-supplier-regularity", {
    body: {
      tenant_id: params.tenantId,
      mode: "nfse",
      chave_nfse: params.chaveNfse.replace(/\D/g, ""),
      confirmo_custo: params.confirmoCusto,
    },
  });

  if (error) {
    throw new Error(await extractInvokeError(error, "Falha ao consultar NFS-e."));
  }
  return {
    ok: Boolean(data?.ok),
    hasKey: data?.hasKey !== false,
    ...(data?.chave ? { chave: data.chave } : {}),
    nfse: data?.nfse ?? null,
    ...(data?.error ? { error: data.error } : {}),
  };
}

export async function consultarInscricaoEstadualViaServidor(params: {
  tenantId: string;
  cnpj: string;
  uf?: string;
  confirmoCusto: boolean;
}): Promise<{
  ok: boolean;
  hasKey: boolean;
  cnpj?: string;
  uf?: string;
  data?: Record<string, unknown> | null;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    hasKey?: boolean;
    cnpj?: string;
    uf?: string;
    data?: Record<string, unknown> | null;
    error?: string;
  }>("check-supplier-regularity", {
    body: {
      tenant_id: params.tenantId,
      cnpj: limparCnpjFiscalApi(params.cnpj),
      mode: "fiscalapi_ie",
      uf: params.uf?.trim() ? params.uf.trim().toUpperCase() : "TODOS",
      confirmo_custo: params.confirmoCusto,
    },
  });

  if (error) {
    throw new Error(
      await extractInvokeError(error, "Falha ao consultar Inscrição Estadual/SINTEGRA."),
    );
  }
  return {
    ok: Boolean(data?.ok),
    hasKey: data?.hasKey !== false,
    ...(data?.cnpj ? { cnpj: data.cnpj } : {}),
    ...(data?.uf ? { uf: data.uf } : {}),
    data: data?.data ?? null,
    ...(data?.error ? { error: data.error } : {}),
  };
}

export async function gerenciarMonitorNfeViaServidor(params: {
  tenantId: string;
  subaction: "add" | "list" | "check" | "remove";
  chaveNfe?: string;
  chaves?: string[];
  confirmoCusto?: boolean;
}): Promise<{
  ok: boolean;
  hasKey: boolean;
  subaction?: string;
  data?: Record<string, unknown> | null;
  error?: string;
}> {
  const { data, error } = await supabase.functions.invoke<{
    ok?: boolean;
    hasKey?: boolean;
    subaction?: string;
    data?: Record<string, unknown> | null;
    error?: string;
  }>("check-supplier-regularity", {
    body: {
      tenant_id: params.tenantId,
      mode: "fiscalapi_nfe_monitor",
      subaction: params.subaction,
      ...(params.chaveNfe ? { chave_nfe: params.chaveNfe.replace(/\D/g, "") } : {}),
      ...(params.chaves ? { chaves: params.chaves } : {}),
      confirmo_custo: Boolean(params.confirmoCusto),
    },
  });

  if (error) {
    throw new Error(await extractInvokeError(error, "Falha ao acessar Monitor NF-e."));
  }
  return {
    ok: Boolean(data?.ok),
    hasKey: data?.hasKey !== false,
    ...(data?.subaction ? { subaction: data.subaction } : {}),
    data: data?.data ?? null,
    ...(data?.error ? { error: data.error } : {}),
  };
}
