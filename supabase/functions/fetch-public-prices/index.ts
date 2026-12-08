import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { getAllowedOrigins } from "../_shared/origins.ts";
import {
  hasAnyEnabledModule,
  isTenantInGoodStanding,
  type TenantAccessRecord,
} from "../_shared/tenant-access.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_CODE = /^\d{1,12}$/;
const UF_CODE = /^[A-Z]{2}$/;
const COMPRAS_GOV_BASE = "https://dadosabertos.compras.gov.br";
const BPS_MS_URL = "https://apidadosabertos.saude.gov.br/economia-da-saude/bps";
const ANVISA_BULARIO_URL = "https://consultas.anvisa.gov.br/api/consulta/bulario";
const BRASILAPI_NCM_URL = "https://brasilapi.com.br/api/ncm/v1";
const COMPRAS_ARP_URL = `${COMPRAS_GOV_BASE}/modulo-arp/1_consultarARP`;
const BPS_MUNICIPIO_KEY = `nome_do_munica\u00adpio_da_instituicao`;

type SearchMode = "catmat" | "pdm" | "catser" | "bps" | "anvisa" | "ncm" | "arp";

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

function isoDateDaysAgo(days: number): string {
  const date = new Date(Date.now() - days * 86_400_000);
  return date.toISOString().slice(0, 10);
}

function normalizeText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function formatCnpj(value: string): string {
  const digits = value.replace(/\D/g, "");
  if (digits.length !== 14) return value.trim();
  return `${digits.slice(0, 2)}.${digits.slice(2, 5)}.${digits.slice(5, 8)}/${digits.slice(8, 12)}-${digits.slice(12, 14)}`;
}

function computeStats(prices: number[]) {
  if (prices.length === 0) {
    return { count: 0, min: null, median: null, average: null, max: null, cvPercent: null };
  }
  const sorted = [...prices].sort((a, b) => a - b);
  const count = sorted.length;
  const min = sorted[0]!;
  const max = sorted[count - 1]!;
  const sum = sorted.reduce((acc, val) => acc + val, 0);
  const average = sum / count;
  const mid = Math.floor(count / 2);
  const median = count % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
  const variance =
    count > 1 ? sorted.reduce((acc, val) => acc + (val - average) ** 2, 0) / (count - 1) : 0;
  const stddev = Math.sqrt(variance);
  const cvPercent = average > 0 ? (stddev / average) * 100 : 0;
  return {
    count,
    min: Number(min.toFixed(4)),
    median: Number(median.toFixed(4)),
    average: Number(average.toFixed(4)),
    max: Number(max.toFixed(4)),
    cvPercent: Number(cvPercent.toFixed(2)),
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

  const tenantId = typeof body.tenant_id === "string" ? body.tenant_id.trim() : "";
  const modeRaw = typeof body.mode === "string" ? body.mode.trim() : "";
  const queryText = typeof body.query === "string" ? body.query.trim() : "";
  const codeRaw = typeof body.code === "string" ? body.code.trim() : "";
  const code = (codeRaw || queryText).replace(/\D/g, "");
  const bpsSearchText = (queryText || codeRaw).trim();
  const ufRaw = typeof body.uf === "string" ? body.uf.trim().toUpperCase() : "";
  const monthsRaw = typeof body.months === "number" ? body.months : 12;
  const pageRaw = typeof body.page === "number" ? Math.trunc(body.page) : 1;
  const pageSizeRaw = typeof body.page_size === "number" ? Math.trunc(body.page_size) : 20;

  if (!UUID.test(tenantId)) {
    return response({ error: "Secretaria inválida para consulta." }, 400, origin);
  }
  if (
    modeRaw !== "catmat" &&
    modeRaw !== "pdm" &&
    modeRaw !== "catser" &&
    modeRaw !== "bps" &&
    modeRaw !== "anvisa" &&
    modeRaw !== "ncm" &&
    modeRaw !== "arp"
  ) {
    return response(
      { error: "Modo de busca inválido. Use catmat, pdm, catser, bps, anvisa, ncm ou arp." },
      400,
      origin,
    );
  }
  const mode: SearchMode = modeRaw;

  if (mode === "bps" || mode === "anvisa" || mode === "ncm" || mode === "arp") {
    if (bpsSearchText.length < 2) {
      return response(
        {
          error:
            mode === "anvisa"
              ? "Informe o nome do medicamento ou princípio ativo (mínimo 2 caracteres)."
              : mode === "ncm"
                ? "Informe o código ou descrição do NCM (mínimo 2 caracteres)."
                : mode === "arp"
                  ? "Informe palavra-chave do objeto para pesquisar Atas de Registro de Preços (mínimo 2 caracteres)."
                  : "Informe o código BR/CATMAT ou nome do medicamento para buscar no BPS.",
        },
        400,
        origin,
      );
    }
  } else if (!NUMERIC_CODE.test(code)) {
    return response(
      { error: "Informe um código numérico CATMAT, PDM ou CATSER válido." },
      400,
      origin,
    );
  }
  if (ufRaw && !UF_CODE.test(ufRaw)) {
    return response({ error: "UF inválida. Informe 2 letras (ex: PA, SP)." }, 400, origin);
  }

  const months = monthsRaw === 6 || monthsRaw === 24 ? monthsRaw : 12;
  const page = Math.min(Math.max(pageRaw, 1), 50);
  const pageSize = Math.min(Math.max(pageSizeRaw, 10), 50);

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: auth, error: authError } = await userClient.auth.getUser(token);
  if (authError || !auth.user || auth.user.is_anonymous || !auth.user.email_confirmed_at) {
    return response(
      { error: "Entre com uma conta confirmada para consultar preços públicos." },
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
      { error: "Sem permissão para consultar preços nesta Secretaria." },
      403,
      origin,
    );
  }

  const typedTenant = tenantRow as TenantAccessRecord;
  if (
    !isTenantInGoodStanding(typedTenant) ||
    !hasAnyEnabledModule(typedTenant.enabled_modules, ["processos", "contratos"])
  ) {
    return response(
      { error: "Assinatura suspensa ou módulo de Compras/Contratos desabilitado." },
      403,
      origin,
    );
  }

  const { data: docCaps, error: capsError } = await userClient.rpc("get_document_capabilities", {
    p_tenant_id: tenantId,
  });
  const capRow = Array.isArray(docCaps) ? docCaps[0] : docCaps;
  if (capsError || !capRow?.can_view) {
    return response(
      { error: "Sem permissão de leitura documental/compras nesta Secretaria." },
      403,
      origin,
    );
  }

  const dataFim = new Date().toISOString().slice(0, 10);
  const dataInicio = isoDateDaysAgo(months * 30);

  if (mode === "ncm") {
    const ncmUrl = new URL(BRASILAPI_NCM_URL);
    ncmUrl.searchParams.set("search", bpsSearchText);
    try {
      const nResp = await fetch(ncmUrl.href, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!nResp.ok) {
        return response(
          { error: `Portal NCM respondeu HTTP ${nResp.status}. Tente novamente.` },
          502,
          origin,
        );
      }
      const rawNcm = (await nResp.json().catch(() => [])) as unknown;
      const items = (Array.isArray(rawNcm) ? rawNcm : [])
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .slice(0, 30)
        .map((item) => ({
          codigo: normalizeText(item.codigo),
          descricao: normalizeText(item.descricao),
          dataInicio: normalizeText(item.data_inicio) || null,
          tipoAto: normalizeText(item.tipo_ato) || null,
          numeroAto: normalizeText(item.numero_ato) || null,
          anoAto: normalizeText(item.ano_ato) || null,
        }))
        .filter((r) => Boolean(r.codigo && r.descricao));

      return response(
        {
          queriedAt: new Date().toISOString(),
          sourceUrl: ncmUrl.href,
          mode,
          code: bpsSearchText,
          catalogItem: null,
          records: [],
          ncmRecords: items,
          stats: computeStats([]),
          totalRegistros: items.length,
          totalPaginas: 1,
          pagina: 1,
        },
        200,
        origin,
      );
    } catch {
      return response(
        {
          error: "A consulta de NCM não respondeu dentro do tempo limite.",
        },
        504,
        origin,
      );
    }
  }

  if (mode === "arp") {
    const arpInicio = isoDateDaysAgo(Math.min(months, 12) * 30);
    const arpUrl = new URL(COMPRAS_ARP_URL);
    arpUrl.searchParams.set("pagina", String(page));
    arpUrl.searchParams.set("tamanhoPagina", String(pageSize));
    arpUrl.searchParams.set("dataVigenciaInicialMin", arpInicio);
    arpUrl.searchParams.set("dataVigenciaInicialMax", dataFim);
    arpUrl.searchParams.set("palavraChave", bpsSearchText);
    try {
      const aResp = await fetch(arpUrl.href, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(15_000),
      });
      if (aResp.status === 204 || aResp.status === 404) {
        return response(
          {
            queriedAt: new Date().toISOString(),
            sourceUrl: arpUrl.href,
            mode,
            code: bpsSearchText,
            arpRecords: [],
            totalRegistros: 0,
            totalPaginas: 0,
            pagina: page,
          },
          200,
          origin,
        );
      }
      if (!aResp.ok) {
        return response(
          { error: `Portal ARP Compras.gov.br respondeu HTTP ${aResp.status}. Tente novamente.` },
          502,
          origin,
        );
      }
      const rawArp = (await aResp.json().catch(() => null)) as Record<string, unknown> | null;
      const rows = Array.isArray(rawArp?.resultado) ? rawArp.resultado : [];
      const arpRecords = rows
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .filter((item) => item.ataExcluido !== true)
        .map((item) => ({
          id: `${normalizeText(item.idCompra)}-${normalizeText(item.numeroAtaRegistroPreco)}`,
          numeroAta: normalizeText(item.numeroAtaRegistroPreco),
          codigoUnidadeGerenciadora: normalizeText(item.codigoUnidadeGerenciadora),
          nomeUnidadeGerenciadora: normalizeText(item.nomeUnidadeGerenciadora),
          nomeOrgao: normalizeText(item.nomeOrgao) || normalizeText(item.nomeUnidadeGerenciadora),
          modalidade: normalizeText(item.nomeModalidadeCompra) || "Pregão",
          numeroCompra: normalizeText(item.numeroCompra),
          anoCompra: normalizeText(item.anoCompra),
          objeto: normalizeText(item.objeto),
          valorTotal: toFiniteNumber(item.valorTotal),
          quantidadeItens: toFiniteNumber(item.quantidadeItens),
          dataVigenciaInicial: normalizeText(item.dataVigenciaInicial).slice(0, 10) || null,
          dataVigenciaFinal: normalizeText(item.dataVigenciaFinal).slice(0, 10) || null,
          linkAtaPNCP: normalizeText(item.linkAtaPNCP) || null,
          linkCompraPNCP: normalizeText(item.linkCompraPNCP) || null,
          numeroControlePncpAta: normalizeText(item.numeroControlePncpAta) || null,
        }));

      return response(
        {
          queriedAt: new Date().toISOString(),
          sourceUrl: arpUrl.href,
          mode,
          code: bpsSearchText,
          arpRecords,
          totalRegistros: toFiniteNumber(rawArp?.totalRegistros) ?? arpRecords.length,
          totalPaginas: toFiniteNumber(rawArp?.totalPaginas) ?? 1,
          pagina: page,
        },
        200,
        origin,
      );
    } catch {
      return response(
        { error: "O portal de Atas de Registro de Preços (Compras.gov.br) não respondeu a tempo." },
        504,
        origin,
      );
    }
  }

  if (mode === "anvisa") {
    const anvisaUrl = new URL(ANVISA_BULARIO_URL);
    anvisaUrl.searchParams.set("nome", bpsSearchText);
    anvisaUrl.searchParams.set("pagina", String(page));
    anvisaUrl.searchParams.set("limit", String(Math.min(pageSize, 20)));
    const manualAnvisaUrl = `https://consultas.anvisa.gov.br/#/bulario/q/?nomeProduto=${encodeURIComponent(bpsSearchText)}`;
    try {
      const aResp = await fetch(anvisaUrl.href, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(12_000),
      });
      const contentType = (aResp.headers.get("content-type") ?? "").toLowerCase();
      if (
        aResp.status === 403 ||
        aResp.status === 429 ||
        aResp.status === 503 ||
        contentType.includes("text/html")
      ) {
        return response(
          {
            queriedAt: new Date().toISOString(),
            sourceUrl: manualAnvisaUrl,
            mode,
            code: bpsSearchText,
            catalogItem: null,
            records: [],
            anvisaRecords: [],
            blocked: true,
            portalUrl: manualAnvisaUrl,
            notice:
              "O portal da ANVISA aplica proteção antibot para consultas automáticas em servidor. Utilize o link oficial para abrir o Bulário no navegador ou consulte o número de Registro ANVISA diretamente nos resultados do BPS.",
            stats: computeStats([]),
            totalRegistros: 0,
            totalPaginas: 1,
            pagina: page,
          },
          200,
          origin,
        );
      }
      if (!aResp.ok) {
        return response(
          { error: `Portal ANVISA respondeu HTTP ${aResp.status}. Tente novamente.` },
          502,
          origin,
        );
      }
      const rawAnvisa = (await aResp.json().catch(() => null)) as Record<string, unknown> | null;
      const content = Array.isArray(rawAnvisa?.content) ? rawAnvisa.content : [];
      const anvisaRecords = content
        .map((entry: unknown) => {
          if (!entry || typeof entry !== "object") return null;
          const item = entry as Record<string, unknown>;
          return {
            idProduto: String(item.idProduto ?? ""),
            nomeProduto: normalizeText(item.nomeProduto),
            principioAtivo: normalizeText(item.principioAtivo) || null,
            razaoSocial: normalizeText(item.razaoSocial) || null,
            cnpj: item.cnpj ? formatCnpj(String(item.cnpj)) : null,
            numeroRegistro: normalizeText(item.numeroRegistro) || null,
            dataVencimentoRegistro: normalizeText(item.dataVencimentoRegistro) || null,
            categoriaRegulatoria: normalizeText(item.categoriaRegulatoria) || null,
            numeroProcesso: normalizeText(item.numeroProcesso) || null,
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null && Boolean(r.nomeProduto));

      return response(
        {
          queriedAt: new Date().toISOString(),
          sourceUrl: anvisaUrl.href,
          mode,
          code: bpsSearchText,
          catalogItem: null,
          records: [],
          anvisaRecords,
          stats: computeStats([]),
          totalRegistros: toFiniteNumber(rawAnvisa?.totalElements) ?? anvisaRecords.length,
          totalPaginas: toFiniteNumber(rawAnvisa?.totalPages) ?? 1,
          pagina: page,
        },
        200,
        origin,
      );
    } catch {
      return response(
        { error: "O portal ANVISA não respondeu dentro do tempo limite. Tente novamente." },
        504,
        origin,
      );
    }
  }

  if (mode === "bps") {
    const cleanBpsDigits = bpsSearchText.toUpperCase().startsWith("BR")
      ? bpsSearchText.slice(2).replace(/\D/g, "").replace(/^0+/, "") || "0"
      : bpsSearchText.replace(/\D/g, "");
    const hasLetters = /[a-zA-Z]/.test(bpsSearchText.replace(/^BR\s*/i, ""));

    if (
      hasLetters ||
      (cleanBpsDigits.length !== 14 && (cleanBpsDigits.length < 3 || cleanBpsDigits.length > 10))
    ) {
      return response(
        {
          error:
            "A API oficial do BPS (Ministério da Saúde) exige o código numérico CATMAT/BR (ex.: 267203 ou BR0267203) ou o CNPJ de 14 dígitos da instituição compradora.",
        },
        400,
        origin,
      );
    }

    const offset = (page - 1) * 100;
    const bpsUrl = new URL(BPS_MS_URL);
    if (cleanBpsDigits.length === 14) {
      bpsUrl.searchParams.set("cnpjInstituicao", cleanBpsDigits);
    } else {
      bpsUrl.searchParams.set("codigoCatmat", cleanBpsDigits);
    }
    if (ufRaw) {
      bpsUrl.searchParams.set("estado", ufRaw);
    }
    bpsUrl.searchParams.set("limit", "100");
    bpsUrl.searchParams.set("offset", String(offset));

    let bpsResp: Response;
    try {
      bpsResp = await fetch(bpsUrl.href, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return response(
        { error: "O portal BPS (Ministério da Saúde) não respondeu a tempo. Tente novamente." },
        504,
        origin,
      );
    }

    if (!bpsResp.ok) {
      return response(
        { error: `Falha ao consultar o BPS / Ministério da Saúde (HTTP ${bpsResp.status}).` },
        502,
        origin,
      );
    }

    const rawBps = (await bpsResp.json().catch(() => null)) as
      Record<string, unknown> | unknown[] | null;
    const rawItems = Array.isArray(rawBps)
      ? rawBps
      : Array.isArray((rawBps as Record<string, unknown> | null)?.bps)
        ? ((rawBps as Record<string, unknown>).bps as unknown[])
        : [];

    const records = rawItems
      .map((entry: unknown, idx: number) => {
        if (!entry || typeof entry !== "object") return null;
        const item = entry as Record<string, unknown>;
        const codigoCatmat =
          normalizeText(item.codigoCatmat) ||
          normalizeText(item.codigo_br) ||
          String(item.codigoCatmat ?? item.codigo_br ?? "");
        const desc = normalizeText(item.descricaoItem) || normalizeText(item.descricao_catmat);
        const ufItem = (
          normalizeText(item.estado) || normalizeText(item.uf_da_instituicao)
        ).toUpperCase();

        if (ufRaw && ufItem && ufItem !== ufRaw) return null;

        const unitPrice = toFiniteNumber(item.precoUnitario ?? item.preco_unitario);
        if (unitPrice === null || unitPrice <= 0) return null;

        const rawDate =
          normalizeText(item.dataCompra) || normalizeText(item.data_da_compra) || dataFim;
        const purchaseDate = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : dataFim;
        if (purchaseDate < dataInicio) return null;
        const clampedDate = purchaseDate > dataFim ? dataFim : purchaseDate;

        const municipio =
          normalizeText(item.municipio) ||
          normalizeText(item[BPS_MUNICIPIO_KEY]) ||
          normalizeText(item.nome_do_municipio_da_instituicao);
        const anvisaNum = normalizeText(item.registroAnvisa) || normalizeText(item.anvisa) || null;
        const fabricante =
          normalizeText(item.nomeFabricante) || normalizeText(item.fabricante) || null;
        const supplierCnpjRaw =
          normalizeText(item.cnpjFornecedor) || normalizeText(item.cnpj_do_fornecedor);
        const supplierName =
          normalizeText(item.nomeFornecedor) || normalizeText(item.fornecedor) || null;
        const organName =
          normalizeText(item.nomeInstituicao) ||
          normalizeText(item.nome_da_instituicao) ||
          "Secretaria / Órgão SUS";
        const organCnpj =
          normalizeText(item.cnpjInstituicao) || normalizeText(item.cnpj_da_instituicao);
        const unit =
          normalizeText(item.unidadeFornecimento) ||
          normalizeText(item.unidade_de_fornecimento) ||
          "UN";
        const quantity = toFiniteNumber(item.quantidade ?? item.quantidade_itens_comprados) ?? 1;
        const modalidade =
          normalizeText(item.modalidade) ||
          normalizeText(item.modalidade_da_compra) ||
          "Compra Saúde";
        const processo = normalizeText(item.numeroProcessoCompra);
        const ata = normalizeText(item.numeroAta);
        const esfera = normalizeText(item.esfera) || "SUS / BPS";

        const summaryParts = [
          modalidade,
          processo ? `Proc. ${processo}` : null,
          ata ? `Ata ${ata}` : null,
          anvisaNum ? `Reg. ANVISA: ${anvisaNum}` : null,
        ].filter(Boolean);

        return {
          id: `bps-${offset}-${idx}-${codigoCatmat}`,
          idCompra: `BPS-${codigoCatmat || idx}`,
          numeroItemCompra: idx + 1,
          codigoItemCatalogo: codigoCatmat || cleanBpsDigits,
          description: desc || "Item cadastrado no BPS",
          unit,
          quantity,
          unitPrice,
          brand: fabricante,
          supplierName,
          supplierCnpj: supplierCnpjRaw ? formatCnpj(supplierCnpjRaw) : null,
          organName,
          uasgCode: organCnpj,
          uasgName: organName,
          uf: ufItem,
          municipio,
          esfera,
          poder: "Executivo",
          purchaseDate: clampedDate,
          objectSummary: summaryParts.join(" · "),
          referenceIdentifier: `BPS/MS · CATMAT ${codigoCatmat || cleanBpsDigits}${anvisaNum ? ` · ANVISA ${anvisaNum}` : ""}`,
          referenceUrl: bpsUrl.href,
          anvisaNumber: anvisaNum,
          sourcePortal: "bps_ms" as const,
        };
      })
      .filter((row): row is NonNullable<typeof row> => row !== null);

    const sliced = records.slice(0, pageSize);
    return response(
      {
        queriedAt: new Date().toISOString(),
        sourceUrl: bpsUrl.href,
        mode,
        code: cleanBpsDigits,
        catalogItem: null,
        records: sliced,
        stats: computeStats(sliced.map((r) => r.unitPrice)),
        totalRegistros: records.length,
        totalPaginas: rawItems.length >= 100 ? page + 1 : page,
        pagina: page,
      },
      200,
      origin,
    );
  }

  const priceUrl =
    mode === "catser"
      ? new URL(`${COMPRAS_GOV_BASE}/modulo-pesquisa-preco/3_consultarServico`)
      : new URL(`${COMPRAS_GOV_BASE}/modulo-pesquisa-preco/1_consultarMaterial`);

  priceUrl.searchParams.set("pagina", String(page));
  priceUrl.searchParams.set("tamanhoPagina", String(pageSize));
  priceUrl.searchParams.set("dataCompraInicio", dataInicio);
  priceUrl.searchParams.set("dataCompraFim", dataFim);

  if (mode === "catser") {
    priceUrl.searchParams.set("codigoItemCatalogo", code);
  } else {
    priceUrl.searchParams.set("tipo", mode === "pdm" ? "codigoPdm" : "codigoItemCatalogo");
    priceUrl.searchParams.set("codigo", code);
  }
  if (ufRaw) {
    priceUrl.searchParams.set("estado", ufRaw);
  }

  const catalogUrl =
    mode === "catmat"
      ? new URL(
          `${COMPRAS_GOV_BASE}/modulo-material/4_consultarItemMaterial?pagina=1&tamanhoPagina=10&codigoItem=${encodeURIComponent(code)}`,
        )
      : null;

  let priceResp: Response;
  let catalogPayload: Record<string, unknown> | null = null;
  try {
    const [pResp, cResp] = await Promise.all([
      fetch(priceUrl.href, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(15_000),
      }),
      catalogUrl
        ? fetch(catalogUrl.href, {
            headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
            signal: AbortSignal.timeout(10_000),
          }).catch(() => null)
        : Promise.resolve(null),
    ]);
    priceResp = pResp;
    if (cResp?.ok) {
      catalogPayload = (await cResp.json().catch(() => null)) as Record<string, unknown> | null;
    }
  } catch {
    return response(
      { error: "O portal Dados Abertos Compras.gov.br não respondeu a tempo. Tente novamente." },
      504,
      origin,
    );
  }

  if (priceResp.status === 204 || priceResp.status === 404) {
    return response(
      {
        queriedAt: new Date().toISOString(),
        sourceUrl: priceUrl.href,
        mode,
        code,
        catalogItem: null,
        records: [],
        stats: computeStats([]),
        totalRegistros: 0,
        totalPaginas: 0,
        pagina: page,
      },
      200,
      origin,
    );
  }

  if (priceResp.status === 429) {
    return response(
      { error: "Limite momentâneo de consultas no Compras.gov.br. Aguarde alguns segundos." },
      429,
      origin,
    );
  }

  if (!priceResp.ok) {
    return response(
      { error: `Falha ao consultar Compras.gov.br (HTTP ${priceResp.status}).` },
      502,
      origin,
    );
  }

  const rawData = (await priceResp.json().catch(() => null)) as Record<string, unknown> | null;
  const rows = Array.isArray(rawData?.resultado) ? rawData.resultado : [];
  const kindLabel = mode === "catser" ? "CATSER" : mode === "pdm" ? "PDM" : "CATMAT";

  const records = rows
    .map((entry: unknown) => {
      if (!entry || typeof entry !== "object") return null;
      const item = entry as Record<string, unknown>;
      const unitPrice = toFiniteNumber(item.precoUnitario);
      if (unitPrice === null || unitPrice <= 0) return null;

      const idCompra = normalizeText(item.idCompra) || String(item.idCompra ?? "");
      const idItemCompra = normalizeText(item.idItemCompra) || String(item.idItemCompra ?? "");
      const numeroItemCompra = toFiniteNumber(item.numeroItemCompra) ?? 1;
      const catalogCode = String(item.codigoItemCatalogo ?? code);
      const organName =
        normalizeText(item.nomeOrgao) || normalizeText(item.nomeUasg) || "Órgão Público";
      const uf = normalizeText(item.estado);
      const municipio = normalizeText(item.municipio);
      const supplierCnpjRaw = normalizeText(item.niFornecedor);
      const purchaseDate =
        normalizeText(item.dataResultado) || normalizeText(item.dataCompra) || dataFim;

      return {
        id: `${idCompra}-${idItemCompra || numeroItemCompra}`,
        idCompra,
        numeroItemCompra,
        codigoItemCatalogo: catalogCode,
        description: normalizeText(item.descricaoItem),
        unit:
          normalizeText(item.siglaUnidadeFornecimento) ||
          normalizeText(item.nomeUnidadeFornecimento) ||
          normalizeText(item.siglaUnidadeMedida) ||
          normalizeText(item.nomeUnidadeMedida) ||
          "UN",
        quantity: toFiniteNumber(item.quantidade) ?? 1,
        unitPrice,
        brand: normalizeText(item.marca) || null,
        supplierName: normalizeText(item.nomeFornecedor) || null,
        supplierCnpj: supplierCnpjRaw ? formatCnpj(supplierCnpjRaw) : null,
        organName,
        uasgCode: normalizeText(item.codigoUasg),
        uasgName: normalizeText(item.nomeUasg),
        uf,
        municipio,
        esfera: normalizeText(item.esfera),
        poder: normalizeText(item.poder),
        purchaseDate: purchaseDate.slice(0, 10),
        objectSummary: normalizeText(item.objetoCompra),
        referenceIdentifier: `Compras.gov.br #${idCompra} · ${kindLabel} ${catalogCode} · Item ${numeroItemCompra}`,
        referenceUrl: priceUrl.href,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row !== null);

  const catalogRows = Array.isArray(catalogPayload?.resultado) ? catalogPayload.resultado : [];
  const firstCatalog =
    catalogRows[0] && typeof catalogRows[0] === "object"
      ? (catalogRows[0] as Record<string, unknown>)
      : null;

  const catalogItem = firstCatalog
    ? {
        code: String(firstCatalog.codigoItem ?? code),
        pdmCode: firstCatalog.codigoPdm ? String(firstCatalog.codigoPdm) : null,
        pdmName: normalizeText(firstCatalog.nomePdm) || null,
        description: normalizeText(firstCatalog.descricaoItem),
        className: normalizeText(firstCatalog.nomeClasse) || null,
        ncm: normalizeText(firstCatalog.codigo_ncm) || null,
      }
    : null;

  const stats = computeStats(records.map((r) => r.unitPrice));

  return response(
    {
      queriedAt: new Date().toISOString(),
      sourceUrl: priceUrl.href,
      mode,
      code,
      catalogItem,
      records,
      stats,
      totalRegistros: toFiniteNumber(rawData?.totalRegistros) ?? records.length,
      totalPaginas: toFiniteNumber(rawData?.totalPaginas) ?? 1,
      pagina: page,
    },
    200,
    origin,
  );
});
