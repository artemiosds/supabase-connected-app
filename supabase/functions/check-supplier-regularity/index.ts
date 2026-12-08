import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { getAllowedOrigins } from "../_shared/origins.ts";
import {
  hasAnyEnabledModule,
  isTenantInGoodStanding,
  type TenantAccessRecord,
} from "../_shared/tenant-access.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CNPJ_DIGITS = /^\d{14}$/;
const UF_CODE = /^[A-Z]{2}$/;
const FISCALAPI_BASE_URL = "https://api.fiscalapi.com.br";

type RegularitySource =
  | "rfb_cnpj"
  | "ceis_cgu"
  | "cnep_cgu"
  | "tst_cndt"
  | "caixa_fgts"
  | "sefaz_estadual"
  | "pref_municipal"
  | "outro";
type RegularityStatus = "regular" | "irregular" | "pending_review" | "not_found";
type FiscalTipo = "cndt" | "fgts" | "federal" | "estadual" | "simples";

type SicafCertidaoResumo = {
  source: RegularitySource;
  orgaoEmissor: string;
  abrangencia: string;
  situacao: string;
  dataValidade: string | null;
  ufSigla: string | null;
  regular: boolean;
};

type ComprasFornecedorResumo = {
  ativo: boolean;
  habilitacaoGeral: string | null;
  codigoCnae: string | null;
  nomeCnae: string | null;
  porteEmpresa: string | null;
  naturezaJuridica: string | null;
  linhasFornecimentoCount: number;
  linhasFornecimento: Array<{ codigo: string; nome: string }>;
};

type ContratacaoPublica14133 = {
  idContratacaoPncp: string;
  uf: string | null;
  quantidadeHomologada: number;
  valorUnitarioHomologado: number;
  valorTotalHomologado: number;
  dataResultado: string | null;
};

type SimplesNacionalInfo = {
  simplesOptante: boolean | null;
  simplesDataOpcao: string | null;
  simplesDataExclusao: string | null;
  meiOptante: boolean | null;
  meiDataOpcao: string | null;
  porte: string | null;
  fonte: string;
};

type AutomatedCheckItem = {
  source: RegularitySource;
  sourceLabel: string;
  status: RegularityStatus;
  certificateNumber: string | null;
  validUntil?: string | null;
  evidenceUrl: string | null;
  notes: string;
  requiresAction: boolean;
  rawSituation: string;
};

function response(payload: Record<string, unknown>, status: number, origin: string) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      Vary: "Origin",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "Content-Type": "application/json",
    },
  });
}

function mapTcuSituation(situation: string): { status: RegularityStatus; requiresAction: boolean } {
  const norm = situation.trim().toUpperCase();
  if (norm === "NADA_CONSTA") return { status: "regular", requiresAction: false };
  if (norm === "CONSTA") return { status: "irregular", requiresAction: true };
  return { status: "pending_review", requiresAction: true };
}

function mapRfbSituation(situation: string): { status: RegularityStatus; requiresAction: boolean } {
  const norm = situation.trim().toUpperCase();
  if (norm === "ATIVA") return { status: "regular", requiresAction: false };
  if (
    norm.includes("BAIXAD") ||
    norm.includes("INAPT") ||
    norm.includes("SUSPENS") ||
    norm.includes("NUL")
  ) {
    return { status: "irregular", requiresAction: true };
  }
  return { status: "pending_review", requiresAction: true };
}

async function fetchTcuConsolidated(cnpj: string): Promise<{
  razaoSocial: string | null;
  checks: AutomatedCheckItem[];
  warning?: string;
}> {
  const url = `https://certidoes-apf.apps.tcu.gov.br/api/rest/publico/certidoes/${cnpj}?seEmitirPDF=false`;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      return {
        razaoSocial: null,
        checks: [],
        warning: `Portal TCU respondeu HTTP ${res.status}.`,
      };
    }
    const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const certidoes = Array.isArray(payload?.["certidoes"]) ? payload["certidoes"] : [];
    const checks: AutomatedCheckItem[] = [];

    for (const raw of certidoes) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const tipo = typeof item["tipo"] === "string" ? item["tipo"] : "";
      const emissor = typeof item["emissor"] === "string" ? item["emissor"] : "";
      const descricao = typeof item["descricao"] === "string" ? item["descricao"] : tipo;
      const situacao = typeof item["situacao"] === "string" ? item["situacao"] : "INDISPONIVEL";
      const dataHora = typeof item["dataHoraEmissao"] === "string" ? item["dataHoraEmissao"] : "";
      const link =
        typeof item["linkConsultaManual"] === "string" ? item["linkConsultaManual"] : null;
      const obs = typeof item["observacao"] === "string" ? item["observacao"] : "";

      let source: RegularitySource = "outro";
      let sourceLabel = `${emissor || "TCU"} — ${descricao}`;
      if (tipo.toUpperCase() === "CEIS") {
        source = "ceis_cgu";
        sourceLabel = "CEIS (CGU)";
      } else if (tipo.toUpperCase() === "CNEP") {
        source = "cnep_cgu";
        sourceLabel = "CNEP (CGU)";
      } else if (tipo.toUpperCase() === "CNIA") {
        source = "outro";
        sourceLabel = "CNJ (CNIA — Improbidade Administrativa)";
      } else if (emissor.toUpperCase() === "TCU") {
        source = "outro";
        sourceLabel = "TCU (Licitantes Inidôneos)";
      }

      const mapped = mapTcuSituation(situacao);
      const noteParts = [
        `Consulta automática oficial (${emissor || "TCU"})`,
        `Situação: ${situacao}`,
        dataHora ? `Emissão: ${dataHora}` : null,
        obs || null,
      ].filter(Boolean);

      checks.push({
        source,
        sourceLabel,
        status: mapped.status,
        certificateNumber: dataHora ? `TCU-APF ${dataHora}` : "TCU-APF",
        evidenceUrl: link,
        notes: noteParts.join(" · "),
        requiresAction: mapped.requiresAction,
        rawSituation: situacao,
      });
    }

    const razao = typeof payload?.["razaoSocial"] === "string" ? payload["razaoSocial"] : null;
    return { razaoSocial: razao, checks };
  } catch {
    return {
      razaoSocial: null,
      checks: [],
      warning: "A consulta consolidada do TCU não respondeu dentro do tempo limite.",
    };
  }
}

function formatCnpjDisplay(digits: string): string {
  if (digits.length !== 14) return digits;
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

function deriveMatrizCnpj(cnpj: string): string | null {
  if (!CNPJ_DIGITS.test(cnpj)) return null;
  if (cnpj.slice(8, 12) === "0001") return cnpj;
  const base12 = `${cnpj.slice(0, 8)}0001`;
  const calcDv = (nums: string, weights: number[]) => {
    let sum = 0;
    for (let i = 0; i < weights.length; i += 1) {
      sum += Number(nums[i]) * weights[i]!;
    }
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  const dv1 = calcDv(base12, [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const base13 = `${base12}${dv1}`;
  const dv2 = calcDv(base13, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return `${base13}${dv2}`;
}

async function fetchCnjCniaDirect(cnpj: string): Promise<{
  check: AutomatedCheckItem | null;
  warning?: string;
}> {
  const urlBase = "https://www.cnj.jus.br/improbidade_adm";
  const form = new URLSearchParams();
  form.append("rs", "verificaRequeridoPossuiCertidao");
  form.append("rst", "");
  form.append("rsrnd", String(Date.now()));
  for (const arg of [
    cnpj,
    "",
    "J",
    "I",
    "POSICAO_INICIAL_PAGINACAO_PHP0",
    "QUANTIDADE_REGISTROS_PAGINACAO15",
  ]) {
    form.append("rsargs[]", arg);
  }

  try {
    const res = await fetch(`${urlBase}/consultar_requerido.php?validar=form`, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "PrimusGestao/1.0",
      },
      body: form.toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return {
        check: null,
        warning: `Portal CNJ (CNIA) respondeu HTTP ${res.status}.`,
      };
    }
    const buf = await res.arrayBuffer();
    const texto = new TextDecoder("iso-8859-1").decode(buf);
    const match = /\+:var res = '([^']*)';/.exec(texto);
    if (!match) {
      return {
        check: null,
        warning: "Resposta inesperada do portal CNJ (CNIA).",
      };
    }

    const val = match[1]!.trim();
    if (val === "") {
      return {
        check: {
          source: "outro",
          sourceLabel: "CNJ (CNIA — Improbidade Administrativa)",
          status: "regular",
          certificateNumber: `CNJ-CNIA ${new Date().toISOString().slice(0, 10)}`,
          evidenceUrl: `${urlBase}/certidao.php?tipoCertidao=N&cpfCnpj=${cnpj}&tipoPessoa=J`,
          notes: "Consulta direta automática no CNJ (sem captcha) · Situação: Nada consta.",
          requiresAction: false,
          rawSituation: "NADA_CONSTA",
        },
      };
    }

    if (/^\d+$/.test(val) && Number(val) > 0) {
      return {
        check: {
          source: "outro",
          sourceLabel: "CNJ (CNIA — Improbidade Administrativa)",
          status: "irregular",
          certificateNumber: `CNJ-CNIA (${val} reg.)`,
          evidenceUrl: `${urlBase}/certidao.php?tipoCertidao=P&cpfCnpj=${cnpj}&tipoPessoa=J`,
          notes: `Consulta direta automática no CNJ · Consta(m) ${val} registro(s) de condenação por improbidade administrativa.`,
          requiresAction: true,
          rawSituation: "CONSTA",
        },
      };
    }

    return {
      check: null,
      warning: "Não foi possível interpretar o retorno do portal CNJ (CNIA).",
    };
  } catch {
    return {
      check: null,
      warning: "A consulta direta ao portal CNJ (CNIA) não respondeu dentro do tempo limite.",
    };
  }
}

function parseSimplesFlag(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return null;
  const norm = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  if (norm === "sim" || norm === "true" || norm === "optante") return true;
  if (norm === "nao" || norm === "false" || norm === "nao optante") return false;
  return null;
}

function asText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function fromBase64(value: string): Uint8Array {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

async function decryptTenantSecret(ciphertext: string): Promise<string> {
  const encoded = Deno.env.get("INTEGRATION_SECRETS_KEY") ?? "";
  const raw = fromBase64(encoded);
  if (raw.length !== 32) throw new Error("INTEGRATION_SECRETS_KEY_INVALID");
  const key = await crypto.subtle.importKey("raw", asArrayBuffer(raw), "AES-GCM", false, [
    "decrypt",
  ]);
  const parts = ciphertext.split(".");
  if (parts.length !== 3 || parts[0] !== "v1") throw new Error("CIPHERTEXT_INVALID");
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: asArrayBuffer(fromBase64(parts[1]!)) },
    key,
    asArrayBuffer(fromBase64(parts[2]!)),
  );
  return new TextDecoder().decode(decrypted);
}

async function fetchRfbStatus(cnpj: string): Promise<{
  check: AutomatedCheckItem | null;
  isMatriz: boolean | null;
  uf: string | null;
  simplesNacional: SimplesNacionalInfo | null;
  warning?: string;
}> {
  const parseBrasilFormat = (data: Record<string, unknown>, sourceName: string) => ({
    situacao:
      typeof data["descricao_situacao_cadastral"] === "string"
        ? data["descricao_situacao_cadastral"]
        : "",
    dataSituacao:
      typeof data["data_situacao_cadastral"] === "string" ? data["data_situacao_cadastral"] : "",
    razao: typeof data["razao_social"] === "string" ? data["razao_social"] : "",
    uf: typeof data["uf"] === "string" ? data["uf"].trim().toUpperCase() : null,
    isMatriz:
      typeof data["identificador_matriz_filial"] === "number"
        ? data["identificador_matriz_filial"] === 1
        : typeof data["identificador_matriz_filial"] === "string"
          ? data["identificador_matriz_filial"] === "1"
          : null,
    porte: asText(data["porte"]) ?? asText(data["descricao_porte"]),
    simplesOptante: parseSimplesFlag(data["opcao_pelo_simples"]),
    simplesDataOpcao: asText(data["data_opcao_pelo_simples"]),
    simplesDataExclusao: asText(data["data_exclusao_do_simples"]),
    meiOptante: parseSimplesFlag(data["opcao_pelo_mei"]),
    meiDataOpcao: asText(data["data_opcao_pelo_mei"]),
    fonte: sourceName,
  });

  const sources = [
    {
      name: "BrasilAPI / Receita Federal",
      url: `https://brasilapi.com.br/api/cnpj/v1/${cnpj}`,
      parse: (data: Record<string, unknown>) => parseBrasilFormat(data, "BrasilAPI / RFB"),
    },
    {
      name: "Minha Receita / RFB",
      url: `https://minhareceita.org/${cnpj}`,
      parse: (data: Record<string, unknown>) => parseBrasilFormat(data, "Minha Receita / RFB"),
    },
    {
      name: "CNPJ.ws / Receita Federal",
      url: `https://publica.cnpj.ws/cnpj/${cnpj}`,
      parse: (data: Record<string, unknown>) => {
        const est =
          data["estabelecimento"] && typeof data["estabelecimento"] === "object"
            ? (data["estabelecimento"] as Record<string, unknown>)
            : {};
        const estado =
          est["estado"] && typeof est["estado"] === "object"
            ? (est["estado"] as Record<string, unknown>)
            : {};
        const simplesNode =
          data["simples"] && typeof data["simples"] === "object"
            ? (data["simples"] as Record<string, unknown>)
            : {};
        const porteNode =
          data["porte"] && typeof data["porte"] === "object"
            ? (data["porte"] as Record<string, unknown>)
            : {};
        return {
          situacao: typeof est["situacao_cadastral"] === "string" ? est["situacao_cadastral"] : "",
          dataSituacao:
            typeof est["data_situacao_cadastral"] === "string"
              ? est["data_situacao_cadastral"]
              : "",
          razao: typeof data["razao_social"] === "string" ? data["razao_social"] : "",
          uf: typeof estado["sigla"] === "string" ? estado["sigla"].trim().toUpperCase() : null,
          isMatriz: typeof est["tipo"] === "string" ? est["tipo"].toLowerCase() === "matriz" : null,
          porte: asText(porteNode["descricao"]) ?? asText(data["porte"]),
          simplesOptante: parseSimplesFlag(simplesNode["simples"]),
          simplesDataOpcao: asText(simplesNode["data_opcao_simples"]),
          simplesDataExclusao: asText(simplesNode["data_exclusao_simples"]),
          meiOptante: parseSimplesFlag(simplesNode["mei"]),
          meiDataOpcao: asText(simplesNode["data_opcao_mei"]),
          fonte: "CNPJ.ws / RFB",
        };
      },
    },
  ];

  for (const src of sources) {
    try {
      const res = await fetch(src.url, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) continue;
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!data) continue;
      const parsed = src.parse(data);
      if (!parsed.situacao) continue;

      const mapped = mapRfbSituation(parsed.situacao);
      const isMatriz = parsed.isMatriz !== null ? parsed.isMatriz : cnpj.slice(8, 12) === "0001";
      const matrizCnpj = deriveMatrizCnpj(cnpj);
      const filialNota =
        !isMatriz && matrizCnpj
          ? ` · Filial (CND Federal/PGFN na RFB deve ser emitida pelo CNPJ da Matriz ${formatCnpjDisplay(matrizCnpj)})`
          : isMatriz
            ? " · Matriz"
            : "";

      const simplesRotulo =
        parsed.meiOptante === true
          ? " · MEI (SIMEI)"
          : parsed.simplesOptante === true
            ? " · Optante Simples Nacional (LC 123/2006)"
            : parsed.simplesOptante === false
              ? " · Não optante Simples"
              : "";
      const porteRotulo = parsed.porte ? ` · Porte: ${parsed.porte}` : "";

      return {
        isMatriz,
        uf: parsed.uf,
        simplesNacional: {
          simplesOptante: parsed.simplesOptante,
          simplesDataOpcao: parsed.simplesDataOpcao,
          simplesDataExclusao: parsed.simplesDataExclusao,
          meiOptante: parsed.meiOptante,
          meiDataOpcao: parsed.meiDataOpcao,
          porte: parsed.porte,
          fonte: parsed.fonte,
        },
        check: {
          source: "rfb_cnpj",
          sourceLabel: "Receita Federal (CNPJ)",
          status: mapped.status,
          certificateNumber: parsed.dataSituacao ? `RFB ${parsed.dataSituacao}` : "RFB-CNPJ",
          evidenceUrl:
            "https://solucoes.receita.fazenda.gov.br/Servicos/cnpjreva/cnpjreva_solicitacao.asp",
          notes: `Consulta automática (${src.name}) · Situação Cadastral: ${parsed.situacao}${parsed.razao ? ` · Razão Social: ${parsed.razao}` : ""}${porteRotulo}${simplesRotulo}${filialNota}`,
          requiresAction: mapped.requiresAction,
          rawSituation: parsed.situacao,
        },
      };
    } catch {
      // try next provider
    }
  }

  return {
    check: null,
    isMatriz: cnpj.slice(8, 12) === "0001",
    uf: null,
    simplesNacional: null,
    warning: "Não foi possível consultar a situação cadastral na Receita Federal neste momento.",
  };
}

const FISCAL_META: Record<
  FiscalTipo,
  {
    fonte: "tst_cndt" | "caixa_fgts" | "rfb_cnpj" | "sefaz_estadual";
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

function inferirStatusFiscal(
  situacaoRaw: string,
  regularFlag: unknown,
  tipo: FiscalTipo,
): "regular" | "irregular" | "pending_review" {
  if (tipo === "simples") {
    return "regular";
  }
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

function firstStringFromObj(obj: Record<string, unknown>, keys: string[]): string | null {
  for (const key of keys) {
    const val = obj[key];
    if (typeof val === "string" && val.trim().length > 0) return val.trim();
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

async function consultarUmTipoFiscalApi(params: {
  apiKey: string;
  cnpj: string;
  uf?: string;
  tipo: FiscalTipo;
}) {
  const meta = FISCAL_META[params.tipo];
  if (params.tipo === "estadual" && !UF_CODE.test(params.uf ?? "")) {
    return {
      sucesso: false,
      tipo: params.tipo,
      fonte: meta.fonte,
      fonteRotulo: meta.fonteRotulo,
      status: "pending_review" as const,
      situacaoTexto: "UF não informada",
      numeroCertidao: null,
      emissaoData: null,
      validadeData: null,
      pdfDownloadUrl: meta.portalGratuito,
      pdfBase64: null,
      mensagem: "Selecione a UF (2 letras) para consultar a CND Estadual.",
    };
  }

  const targetCnpj =
    params.tipo === "federal" || params.tipo === "simples"
      ? (deriveMatrizCnpj(params.cnpj) ?? params.cnpj)
      : params.cnpj;
  const query = new URLSearchParams({ cnpj: targetCnpj });
  if (params.tipo === "estadual" && params.uf) {
    query.set("uf", params.uf);
  }

  try {
    const resp = await fetch(`${FISCALAPI_BASE_URL}/${meta.endpointPath}?${query.toString()}`, {
      method: "GET",
      headers: {
        "X-API-Key": params.apiKey,
        Accept: "application/json",
        "User-Agent": "PrimusGestao/1.0",
      },
      signal: AbortSignal.timeout(20_000),
    });

    if (resp.status === 402 || resp.status === 403 || resp.status === 429) {
      return {
        sucesso: false,
        tipo: params.tipo,
        fonte: meta.fonte,
        fonteRotulo: meta.fonteRotulo,
        status: "pending_review" as const,
        situacaoTexto: "Saldo ou autorização indisponível na FiscalAPI",
        numeroCertidao: null,
        emissaoData: null,
        validadeData: null,
        pdfDownloadUrl: meta.portalGratuito,
        pdfBase64: null,
        mensagem: `FiscalAPI indisponível no momento (HTTP ${resp.status}). Use o portal público gratuito (${meta.portalGratuito}) para emissão manual.`,
      };
    }

    if (!resp.ok) {
      return {
        sucesso: false,
        tipo: params.tipo,
        fonte: meta.fonte,
        fonteRotulo: meta.fonteRotulo,
        status: "pending_review" as const,
        situacaoTexto: `Erro HTTP ${resp.status}`,
        numeroCertidao: null,
        emissaoData: null,
        validadeData: null,
        pdfDownloadUrl: meta.portalGratuito,
        pdfBase64: null,
        mensagem: `Não foi possível consultar ${meta.fonteRotulo} via FiscalAPI (HTTP ${resp.status}). Portal gratuito: ${meta.portalGratuito}`,
      };
    }

    const raw = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
    const dataNode =
      raw && typeof raw["data"] === "object" && raw["data"] !== null && !Array.isArray(raw["data"])
        ? (raw["data"] as Record<string, unknown>)
        : (raw ?? {});

    if (params.tipo === "simples") {
      const simplesNode =
        typeof dataNode["simples_nacional"] === "object" && dataNode["simples_nacional"] !== null
          ? (dataNode["simples_nacional"] as Record<string, unknown>)
          : dataNode;
      const simeiNode =
        typeof dataNode["simei"] === "object" && dataNode["simei"] !== null
          ? (dataNode["simei"] as Record<string, unknown>)
          : dataNode;
      const optanteSimples = parseSimplesFlag(
        simplesNode["optante"] ?? dataNode["optante_simples"] ?? dataNode["simples_optante"],
      );
      const optanteMei = parseSimplesFlag(
        simeiNode["optante"] ?? dataNode["optante_simei"] ?? dataNode["mei_optante"],
      );
      const dataOpcaoSimples = firstStringFromObj(simplesNode, [
        "data_opcao",
        "data_opcao_simples",
        "inicio",
      ]);
      const dataOpcaoMei = firstStringFromObj(simeiNode, ["data_opcao", "data_opcao_simei"]);

      const situacaoTexto = optanteMei
        ? `Optante pelo MEI (SIMEI)${dataOpcaoMei ? ` desde ${dataOpcaoMei}` : ""}`
        : optanteSimples
          ? `Optante pelo Simples Nacional${dataOpcaoSimples ? ` desde ${dataOpcaoSimples}` : ""}`
          : "Não optante pelo Simples Nacional / SIMEI";

      return {
        sucesso: true,
        tipo: params.tipo,
        fonte: meta.fonte,
        fonteRotulo: meta.fonteRotulo,
        status: "regular" as const,
        situacaoTexto,
        numeroCertidao: `SIMPLES-${targetCnpj}`,
        emissaoData: new Date().toISOString().slice(0, 10),
        validadeData: null,
        pdfDownloadUrl: meta.portalGratuito,
        pdfBase64: null,
        simplesNacional: {
          simplesOptante: optanteSimples,
          simplesDataOpcao: dataOpcaoSimples,
          simplesDataExclusao: firstStringFromObj(simplesNode, ["data_exclusao"]),
          meiOptante: optanteMei,
          meiDataOpcao: dataOpcaoMei,
          porte: null,
          fonte: "FiscalAPI / Receita Federal",
        },
        mensagem: `${meta.fonteRotulo}: ${situacaoTexto}.`,
      };
    }

    const situacaoTexto =
      firstStringFromObj(dataNode, [
        "situacao",
        "status_texto",
        "status",
        "resultado",
        "mensagem",
      ]) ?? "Consulta processada";
    const status = inferirStatusFiscal(
      situacaoTexto,
      dataNode["regular"] ?? dataNode["negativa"],
      params.tipo,
    );
    const numeroCertidao = firstStringFromObj(dataNode, [
      "numero_certidao",
      "numeroCertidao",
      "numero",
      "codigo_controle",
      "protocolo",
    ]);
    const emissaoData = firstStringFromObj(dataNode, ["data_emissao", "emissao", "issued_at"]);
    const validadeData = firstStringFromObj(dataNode, [
      "data_validade",
      "validade",
      "valid_until",
      "vencimento",
    ]);
    const pdfDownloadUrl = safeHttpsUrl(
      firstStringFromObj(dataNode, [
        "pdf_url",
        "url_pdf",
        "certidao_pdf_url",
        "download_url",
        "evidence_url",
      ]),
    );
    const pdfBase64Raw =
      typeof dataNode["pdf_base64"] === "string" && dataNode["pdf_base64"].length <= 3_000_000
        ? dataNode["pdf_base64"]
        : null;
    const matrizPrefix =
      params.tipo === "federal" && targetCnpj !== params.cnpj
        ? ` (consultada na Matriz ${formatCnpjDisplay(targetCnpj)})`
        : "";

    return {
      sucesso: true,
      tipo: params.tipo,
      fonte: meta.fonte,
      fonteRotulo:
        params.tipo === "estadual" && params.uf
          ? `CND Estadual (SEFAZ/${params.uf})`
          : meta.fonteRotulo,
      status,
      situacaoTexto: `${situacaoTexto}${matrizPrefix}`,
      numeroCertidao,
      emissaoData,
      validadeData,
      pdfDownloadUrl,
      pdfBase64: pdfBase64Raw,
      mensagem:
        status === "regular"
          ? `${meta.fonteRotulo}: situação regular confirmada${matrizPrefix}.`
          : status === "irregular"
            ? `${meta.fonteRotulo}: apontada restrição ou débito na consulta${matrizPrefix}.`
            : `${meta.fonteRotulo}: consulta retornada para análise manual${matrizPrefix}.`,
    };
  } catch {
    return {
      sucesso: false,
      tipo: params.tipo,
      fonte: meta.fonte,
      fonteRotulo: meta.fonteRotulo,
      status: "pending_review" as const,
      situacaoTexto: "Falha de comunicação",
      numeroCertidao: null,
      emissaoData: null,
      validadeData: null,
      pdfDownloadUrl: meta.portalGratuito,
      pdfBase64: null,
      mensagem: `Falha de rede ao consultar ${meta.fonteRotulo}. Você pode emitir gratuitamente no portal oficial: ${meta.portalGratuito}`,
    };
  }
}

async function fetchComprasGovIntelligence(cnpj: string): Promise<{
  fornecedor: ComprasFornecedorResumo | null;
  sicafCertidoes: SicafCertidaoResumo[];
  contratacoes: ContratacaoPublica14133[];
}> {
  const hojeIso = new Date().toISOString().slice(0, 10);
  const inicioIso = new Date(Date.now() - 360 * 86_400_000).toISOString().slice(0, 10);
  const hdrs = { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" };

  const [fornRes, sicafRes, res14133] = await Promise.all([
    fetch(
      `https://dadosabertos.compras.gov.br/modulo-fornecedor/1_consultarFornecedor?pagina=1&tamanhoPagina=10&ativo=true&cnpj=${cnpj}`,
      { headers: hdrs, signal: AbortSignal.timeout(9_000) },
    ).catch(() => null),
    fetch(
      `https://dadosabertos.compras.gov.br/modulo-fornecedor/2_consultarComprovanteNivelCadastramento?pagina=1&tamanhoPagina=50&niFornecedor=${cnpj}`,
      { headers: hdrs, signal: AbortSignal.timeout(9_000) },
    ).catch(() => null),
    fetch(
      `https://dadosabertos.compras.gov.br/modulo-contratacoes/3_consultarResultadoItensContratacoes_PNCP_14133?pagina=1&tamanhoPagina=10&dataResultadoPncpInicial=${inicioIso}&dataResultadoPncpFinal=${hojeIso}&niFornecedor=${cnpj}`,
      { headers: hdrs, signal: AbortSignal.timeout(10_000) },
    ).catch(() => null),
  ]);

  let fornecedor: ComprasFornecedorResumo | null = null;
  if (fornRes?.ok) {
    const json = (await fornRes.json().catch(() => null)) as Record<string, unknown> | null;
    const rows = Array.isArray(json?.["resultado"]) ? json["resultado"] : [];
    const first =
      rows[0] && typeof rows[0] === "object" ? (rows[0] as Record<string, unknown>) : null;
    if (first) {
      const linhasRaw = Array.isArray(first["linhasFornecimento"])
        ? first["linhasFornecimento"]
        : [];
      const linhas = linhasRaw
        .filter((l): l is Record<string, unknown> => Boolean(l && typeof l === "object"))
        .slice(0, 12)
        .map((l) => ({
          codigo: String(l["codigoCatmat"] ?? l["codigoCatser"] ?? l["codigoPdm"] ?? ""),
          nome:
            asText(l["nomeClasse"]) ??
            asText(l["nomeGrupo"]) ??
            asText(l["descricaoLinhaFornecimento"]) ??
            "Linha cadastrada",
        }));
      fornecedor = {
        ativo: Boolean(first["ativo"]),
        habilitacaoGeral: asText(first["statusHabilitacaoGeral"]),
        codigoCnae: first["codigoCnae"] ? String(first["codigoCnae"]) : null,
        nomeCnae: asText(first["nomeCnae"]),
        porteEmpresa: asText(first["porteEmpresaNome"]),
        naturezaJuridica: asText(first["naturezaJuridicaNome"]),
        linhasFornecimentoCount: linhasRaw.length,
        linhasFornecimento: linhas,
      };
    }
  }

  const sicafMap = new Map<string, SicafCertidaoResumo>();
  if (sicafRes?.ok) {
    const json = (await sicafRes.json().catch(() => null)) as Record<string, unknown> | null;
    const rows = Array.isArray(json?.["resultado"]) ? json["resultado"] : [];
    for (const raw of rows) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const orgaoId = Number(item["orgaoEmissorId"] ?? 0);
      const orgaoNome = asText(item["orgaoEmissorNome"]) ?? "Órgão SICAF";
      const dataValidade = asText(item["dataValidade"])?.slice(0, 10) ?? null;
      const situacao = asText(item["situacao"]) ?? "";
      const key = `${orgaoId || orgaoNome}`;
      const prev = sicafMap.get(key);
      if (prev && prev.dataValidade && dataValidade && prev.dataValidade >= dataValidade) {
        continue;
      }
      let source: RegularitySource = "outro";
      if (orgaoId === 1) source = "rfb_cnpj";
      else if (orgaoId === 2) source = "caixa_fgts";
      else if (orgaoId === 4) source = "sefaz_estadual";
      else if (orgaoId === 5) source = "pref_municipal";
      else if (orgaoId === 7) source = "tst_cndt";

      const sitUpper = situacao.toUpperCase();
      const regular = sitUpper.includes("VÁLID") || sitUpper.includes("VALID");
      sicafMap.set(key, {
        source,
        orgaoEmissor: orgaoNome,
        abrangencia: asText(item["abrangencia"]) ?? "",
        situacao,
        dataValidade,
        ufSigla: asText(item["ufSigla"]),
        regular,
      });
    }
  }

  const contratacoes: ContratacaoPublica14133[] = [];
  if (res14133?.ok) {
    const json = (await res14133.json().catch(() => null)) as Record<string, unknown> | null;
    const rows = Array.isArray(json?.["resultado"]) ? json["resultado"] : [];
    for (const raw of rows.slice(0, 10)) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const idPncp = asText(item["idContratacaoPNCP"]) ?? asText(item["idCompra"]) ?? "";
      if (!idPncp) continue;
      contratacoes.push({
        idContratacaoPncp: idPncp,
        uf: asText(item["unidadeOrgaoUfSigla"]),
        quantidadeHomologada: Number(item["quantidadeHomologada"] ?? 0),
        valorUnitarioHomologado: Number(item["valorUnitarioHomologado"] ?? 0),
        valorTotalHomologado: Number(item["valorTotalHomologado"] ?? 0),
        dataResultado: asText(item["dataResultadoPncp"])?.slice(0, 10) ?? null,
      });
    }
  }

  return {
    fornecedor,
    sicafCertidoes: Array.from(sicafMap.values()),
    contratacoes,
  };
}

Deno.serve(async (request: Request) => {
  let origin = "";
  try {
    origin = new URL(request.headers.get("Origin") ?? "").origin;
  } catch {
    origin = "";
  }
  if (!origin || !getAllowedOrigins((name) => Deno.env.get(name)).has(origin)) {
    return new Response("Origem não autorizada.", {
      status: 403,
      headers: { "X-Content-Type-Options": "nosniff" },
    });
  }

  if (request.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
        "Access-Control-Allow-Methods": "POST, OPTIONS",
        Vary: "Origin",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (request.method !== "POST") {
    return response({ error: "Método não permitido." }, 405, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (!supabaseUrl || !anonKey) {
    return response({ error: "Serviço de consulta indisponível." }, 503, origin);
  }

  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return response({ error: "Sessão autenticada obrigatória." }, 401, origin);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("invalid");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return response({ error: "Corpo da solicitação inválido." }, 400, origin);
  }

  const tenantId = typeof body["tenant_id"] === "string" ? body["tenant_id"].trim() : "";
  const cnpj = typeof body["cnpj"] === "string" ? body["cnpj"].replace(/\D/g, "") : "";
  const rawMode = typeof body["mode"] === "string" ? body["mode"] : "free";
  const mode =
    rawMode === "fiscalapi" ||
    rawMode === "nfe_xml" ||
    rawMode === "nfse" ||
    rawMode === "fiscalapi_ie" ||
    rawMode === "fiscalapi_nfe_monitor"
      ? rawMode
      : "free";

  if (!UUID.test(tenantId)) {
    return response({ error: "Secretaria inválida." }, 400, origin);
  }
  if (
    (mode === "free" || mode === "fiscalapi" || mode === "fiscalapi_ie") &&
    !CNPJ_DIGITS.test(cnpj)
  ) {
    return response({ error: "Informe um CNPJ válido com 14 dígitos para consulta." }, 400, origin);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: auth, error: authError } = await userClient.auth.getUser(token);
  if (authError || !auth.user || auth.user.is_anonymous || !auth.user.email_confirmed_at) {
    return response(
      { error: "Entre com uma conta confirmada para consultar certidões." },
      401,
      origin,
    );
  }

  const { data: tenantRow, error: tenantError } = await userClient
    .from("tenants")
    .select("id,status,commercial_status,trial_starts_at,trial_ends_at,enabled_modules")
    .eq("id", tenantId)
    .maybeSingle();
  if (tenantError || !tenantRow) {
    return response(
      { error: "Sem permissão para consultar regularidade nesta Secretaria." },
      403,
      origin,
    );
  }

  const typedTenant = tenantRow as TenantAccessRecord;
  if (
    !isTenantInGoodStanding(typedTenant) ||
    !hasAnyEnabledModule(typedTenant.enabled_modules, ["fornecedores"])
  ) {
    return response(
      { error: "O módulo de Fornecedores não está ativo ou a assinatura encontra-se suspensa." },
      403,
      origin,
    );
  }

  const { data: supplierCaps, error: capsError } = await userClient.rpc(
    "get_supplier_capabilities",
    { p_tenant_id: tenantId },
  );
  const capRow = Array.isArray(supplierCaps) ? supplierCaps[0] : supplierCaps;
  const requiresUpdate = mode === "fiscalapi_nfe_monitor";
  const allowed = requiresUpdate ? Boolean(capRow?.can_update) : Boolean(capRow?.can_view);
  if (capsError || !allowed) {
    return response(
      { error: "Sem permissão funcional no módulo de fornecedores desta Secretaria." },
      403,
      origin,
    );
  }

  if (
    mode === "nfe_xml" ||
    mode === "nfse" ||
    mode === "fiscalapi_ie" ||
    mode === "fiscalapi_nfe_monitor"
  ) {
    const subaction = typeof body["subaction"] === "string" ? body["subaction"] : "";
    const requiresConfirm =
      mode === "nfe_xml" ||
      mode === "nfse" ||
      mode === "fiscalapi_ie" ||
      (mode === "fiscalapi_nfe_monitor" && subaction === "add");
    if (requiresConfirm && body["confirmo_custo"] !== true) {
      return response(
        { error: "Confirme o consumo de saldo na FiscalAPI antes de executar esta consulta." },
        400,
        origin,
      );
    }

    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!serviceRoleKey) {
      return response({ error: "Serviço de cofre indisponível." }, 503, origin);
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const { data: settingsRow, error: settingsErr } = await admin
      .from("tenant_integration_settings")
      .select("fiscalapi_api_key_ciphertext")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (settingsErr || !settingsRow?.fiscalapi_api_key_ciphertext) {
      return response(
        {
          ok: false,
          hasKey: false,
          error:
            "Chave FiscalAPI não configurada no cofre desta Secretaria. Configure em Configurações → Integrações ou envie o arquivo .xml diretamente.",
        },
        200,
        origin,
      );
    }

    let apiKey: string;
    try {
      apiKey = await decryptTenantSecret(String(settingsRow.fiscalapi_api_key_ciphertext));
    } catch {
      return response(
        { error: "Não foi possível decifrar a chave FiscalAPI configurada para esta Secretaria." },
        500,
        origin,
      );
    }

    if (mode === "fiscalapi_ie") {
      const ufParam = typeof body["uf"] === "string" ? body["uf"].trim().toUpperCase() : "TODOS";
      try {
        const endpoint =
          ufParam === "TODOS"
            ? `${FISCALAPI_BASE_URL}/api/consultar-ie-todos?cnpj=${cnpj}`
            : `${FISCALAPI_BASE_URL}/api/consultar?cnpj=${cnpj}&uf=${encodeURIComponent(ufParam)}`;
        const resp = await fetch(endpoint, {
          method: "GET",
          headers: {
            "X-API-Key": apiKey,
            Accept: "application/json",
            "User-Agent": "PrimusGestao/1.0",
          },
          signal: AbortSignal.timeout(45_000),
        });
        const payload = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
        if (!resp.ok) {
          return response(
            {
              ok: false,
              hasKey: true,
              error:
                (typeof payload?.["detail"] === "string" && payload["detail"]) ||
                (typeof payload?.["message"] === "string" && payload["message"]) ||
                `FiscalAPI respondeu HTTP ${resp.status} ao consultar Inscrição Estadual.`,
            },
            200,
            origin,
          );
        }
        return response({ ok: true, hasKey: true, cnpj, uf: ufParam, data: payload }, 200, origin);
      } catch {
        return response(
          { ok: false, hasKey: true, error: "Tempo limite excedido ao consultar SINTEGRA/IE." },
          200,
          origin,
        );
      }
    }

    if (mode === "fiscalapi_nfe_monitor") {
      const chavesRaw = Array.isArray(body["chaves"])
        ? body["chaves"].map((c) => String(c).replace(/\D/g, "")).filter((c) => /^\d{44}$/.test(c))
        : [];
      const chaveSingle =
        typeof body["chave_nfe"] === "string" ? body["chave_nfe"].replace(/\D/g, "") : "";
      try {
        let endpoint = `${FISCALAPI_BASE_URL}/api/monitor-nfe/chaves`;
        let method = "GET";
        let reqBody: string | undefined;

        if (subaction === "add") {
          const list = chavesRaw.length > 0 ? chavesRaw : chaveSingle ? [chaveSingle] : [];
          if (list.length === 0) {
            return response(
              { error: "Informe ao menos uma chave NF-e válida de 44 dígitos." },
              400,
              origin,
            );
          }
          method = "POST";
          reqBody = JSON.stringify({ chaves: list });
        } else if (subaction === "remove") {
          const list = chavesRaw.length > 0 ? chavesRaw : chaveSingle ? [chaveSingle] : [];
          if (list.length === 0) {
            return response(
              { error: "Informe a chave NF-e para remover do monitor." },
              400,
              origin,
            );
          }
          endpoint = `${FISCALAPI_BASE_URL}/api/monitor-nfe/chaves/remover`;
          method = "POST";
          reqBody = JSON.stringify({ chaves: list });
        } else if (subaction === "check") {
          if (!/^\d{44}$/.test(chaveSingle)) {
            return response({ error: "Chave NF-e inválida (44 dígitos)." }, 400, origin);
          }
          endpoint = `${FISCALAPI_BASE_URL}/api/monitor-nfe/chaves/${chaveSingle}`;
        }

        const resp = await fetch(endpoint, {
          method,
          headers: {
            "X-API-Key": apiKey,
            Accept: "application/json",
            ...(reqBody ? { "Content-Type": "application/json" } : {}),
            "User-Agent": "PrimusGestao/1.0",
          },
          ...(reqBody ? { body: reqBody } : {}),
          signal: AbortSignal.timeout(25_000),
        });
        const payload = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
        if (!resp.ok) {
          return response(
            {
              ok: false,
              hasKey: true,
              error:
                (typeof payload?.["detail"] === "string" && payload["detail"]) ||
                `FiscalAPI respondeu HTTP ${resp.status} no Monitor NF-e.`,
            },
            200,
            origin,
          );
        }
        return response({ ok: true, hasKey: true, subaction, data: payload }, 200, origin);
      } catch {
        return response(
          { ok: false, hasKey: true, error: "Tempo limite excedido ao acessar o Monitor NF-e." },
          200,
          origin,
        );
      }
    }

    if (mode === "nfe_xml") {
      const chaveNfe =
        typeof body["chave_nfe"] === "string" ? body["chave_nfe"].replace(/\D/g, "") : "";
      if (!/^\d{44}$/.test(chaveNfe)) {
        return response(
          { error: "A chave de acesso da NF-e deve conter exatamente 44 dígitos." },
          400,
          origin,
        );
      }

      try {
        const resp = await fetch(`${FISCALAPI_BASE_URL}/api/consultar-nfe-xml-sem-certificado`, {
          method: "POST",
          headers: {
            "X-API-Key": apiKey,
            "Content-Type": "application/json",
            Accept: "application/json",
            "User-Agent": "PrimusGestao/1.0",
          },
          body: JSON.stringify({ chave: chaveNfe }),
          signal: AbortSignal.timeout(30_000),
        });
        const payload = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
        if (!resp.ok) {
          return response(
            {
              ok: false,
              hasKey: true,
              error:
                (typeof payload?.["detail"] === "string" && payload["detail"]) ||
                (typeof payload?.["message"] === "string" && payload["message"]) ||
                `FiscalAPI respondeu HTTP ${resp.status} ao consultar XML da NF-e.`,
            },
            200,
            origin,
          );
        }
        const xmlRaw =
          typeof payload?.["xml"] === "string"
            ? payload["xml"]
            : typeof (payload?.["data"] as Record<string, unknown> | undefined)?.["xml"] ===
                "string"
              ? String((payload?.["data"] as Record<string, unknown>)["xml"])
              : null;
        return response(
          {
            ok: Boolean(xmlRaw),
            hasKey: true,
            chave: chaveNfe,
            xml: xmlRaw,
            status: payload?.["status"] ?? (xmlRaw ? "ok" : "nao_encontrado"),
            assinado: Boolean(payload?.["assinado"]),
          },
          200,
          origin,
        );
      } catch {
        return response(
          {
            ok: false,
            hasKey: true,
            error: "Tempo limite excedido ao baixar XML da NF-e na FiscalAPI.",
          },
          200,
          origin,
        );
      }
    }

    const chaveNfse =
      typeof body["chave_nfse"] === "string" ? body["chave_nfse"].replace(/\D/g, "") : "";
    if (!/^\d{50}$/.test(chaveNfse)) {
      return response(
        { error: "A chave de acesso da NFS-e nacional deve conter exatamente 50 dígitos." },
        400,
        origin,
      );
    }

    try {
      const resp = await fetch(
        `${FISCALAPI_BASE_URL}/api/consultar-nfse?chave=${encodeURIComponent(chaveNfse)}`,
        {
          method: "GET",
          headers: {
            "X-API-Key": apiKey,
            Accept: "application/json",
            "User-Agent": "PrimusGestao/1.0",
          },
          signal: AbortSignal.timeout(45_000),
        },
      );
      const payload = (await resp.json().catch(() => null)) as Record<string, unknown> | null;
      if (!resp.ok) {
        return response(
          {
            ok: false,
            hasKey: true,
            error:
              (typeof payload?.["detail"] === "string" && payload["detail"]) ||
              `FiscalAPI respondeu HTTP ${resp.status} ao consultar NFS-e.`,
          },
          200,
          origin,
        );
      }
      return response(
        {
          ok: true,
          hasKey: true,
          chave: chaveNfse,
          nfse: payload,
        },
        200,
        origin,
      );
    } catch {
      return response(
        {
          ok: false,
          hasKey: true,
          error: "Tempo limite excedido ao consultar NFS-e na FiscalAPI.",
        },
        200,
        origin,
      );
    }
  }

  if (mode === "fiscalapi") {
    if (body["confirmo_custo"] !== true) {
      return response(
        {
          error: "Confirme o consumo de saldo na FiscalAPI antes de executar a consulta oficial.",
        },
        400,
        origin,
      );
    }

    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    if (!serviceRoleKey) {
      return response({ error: "Serviço de cofre indisponível." }, 503, origin);
    }

    const rawTipos = Array.isArray(body["tipos"]) ? body["tipos"] : [];
    const allowedTipos = new Set<FiscalTipo>(["cndt", "fgts", "federal", "estadual", "simples"]);
    const tipos = rawTipos.filter(
      (item): item is FiscalTipo =>
        typeof item === "string" && allowedTipos.has(item as FiscalTipo),
    );
    if (tipos.length === 0) {
      return response(
        { error: "Selecione ao menos um tipo de certidão para consultar." },
        400,
        origin,
      );
    }
    const ufRaw = typeof body["uf"] === "string" ? body["uf"].trim().toUpperCase() : "";

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    });
    const { data: settingsRow, error: settingsErr } = await admin
      .from("tenant_integration_settings")
      .select("fiscalapi_api_key_ciphertext")
      .eq("tenant_id", tenantId)
      .maybeSingle();

    if (settingsErr || !settingsRow?.fiscalapi_api_key_ciphertext) {
      return response(
        {
          checkedAt: new Date().toISOString(),
          mode: "fiscalapi",
          hasKey: false,
          cnpj,
          results: tipos.map((tipo) => {
            const meta = FISCAL_META[tipo];
            return {
              sucesso: false,
              tipo,
              fonte: meta.fonte,
              fonteRotulo: meta.fonteRotulo,
              status: "pending_review",
              situacaoTexto: "Chave FiscalAPI não configurada",
              numeroCertidao: null,
              emissaoData: null,
              validadeData: null,
              pdfDownloadUrl: meta.portalGratuito,
              pdfBase64: null,
              mensagem: `Chave da FiscalAPI não configurada no cofre desta Secretaria. Ative em Configurações → Integrações ou consulte gratuitamente em: ${meta.portalGratuito}`,
            };
          }),
        },
        200,
        origin,
      );
    }

    let apiKey: string;
    try {
      apiKey = await decryptTenantSecret(String(settingsRow.fiscalapi_api_key_ciphertext));
    } catch {
      return response(
        { error: "Não foi possível decifrar a chave FiscalAPI configurada para esta Secretaria." },
        500,
        origin,
      );
    }

    const results = await Promise.all(
      tipos.map((tipo) =>
        consultarUmTipoFiscalApi({
          apiKey,
          cnpj,
          uf: ufRaw || undefined,
          tipo,
        }),
      ),
    );

    const simplesRes = results.find((r) => r.tipo === "simples" && r.sucesso);
    return response(
      {
        checkedAt: new Date().toISOString(),
        mode: "fiscalapi",
        hasKey: true,
        cnpj,
        results,
        simplesNacional:
          simplesRes && "simplesNacional" in simplesRes ? simplesRes.simplesNacional : null,
      },
      200,
      origin,
    );
  }

  const [tcuResult, rfbResult, cnjDirectResult, comprasGovResult] = await Promise.all([
    fetchTcuConsolidated(cnpj),
    fetchRfbStatus(cnpj),
    fetchCnjCniaDirect(cnpj),
    fetchComprasGovIntelligence(cnpj),
  ]);

  // Se o TCU retornou CNIA como indisponível/pendente ou não retornou, prioriza o resultado direto do CNJ
  const tcuFiltered = cnjDirectResult.check
    ? tcuResult.checks.filter((c) => !c.sourceLabel.startsWith("CNJ (CNIA"))
    : tcuResult.checks;

  const sicafChecks: AutomatedCheckItem[] = comprasGovResult.sicafCertidoes
    .filter((cert) => cert.orgaoEmissor !== "Balanço")
    .map((cert) => ({
      source: cert.source,
      sourceLabel: `SICAF · ${cert.orgaoEmissor}${cert.ufSigla ? ` (${cert.ufSigla})` : ""}`,
      status: cert.regular ? ("regular" as const) : ("irregular" as const),
      certificateNumber: cert.dataValidade ? `SICAF val. ${cert.dataValidade}` : "SICAF",
      validUntil: cert.dataValidade,
      evidenceUrl:
        "https://www3.comprasnet.gov.br/sicaf-web/public/pages/consultas/consultarCRC.jsf",
      notes: `Espelho oficial SICAF/Compras.gov.br (${cert.abrangencia || "Federal"}) · Situação: ${cert.situacao}.`,
      requiresAction: !cert.regular,
      rawSituation: cert.situacao,
    }));

  const checks: AutomatedCheckItem[] = [
    ...(rfbResult.check ? [rfbResult.check] : []),
    ...tcuFiltered,
    ...(cnjDirectResult.check ? [cnjDirectResult.check] : []),
    ...sicafChecks,
  ];
  const warnings = [
    tcuResult.warning,
    rfbResult.warning,
    cnjDirectResult.check ? undefined : cnjDirectResult.warning,
  ].filter((w): w is string => Boolean(w));

  return response(
    {
      checkedAt: new Date().toISOString(),
      cnpj,
      razaoSocial: tcuResult.razaoSocial,
      isMatriz: rfbResult.isMatriz,
      matrizCnpj: deriveMatrizCnpj(cnpj),
      uf: rfbResult.uf,
      simplesNacional: rfbResult.simplesNacional,
      sicafFornecedor: comprasGovResult.fornecedor,
      sicafCertidoes: comprasGovResult.sicafCertidoes,
      contratacoesPublicas: comprasGovResult.contratacoes,
      checks,
      warnings,
    },
    200,
    origin,
  );
});
