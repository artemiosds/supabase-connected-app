import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { getAllowedOrigins } from "../_shared/origins.ts";
import {
  hasAnyEnabledModule,
  isTenantInGoodStanding,
  type TenantAccessRecord,
} from "../_shared/tenant-access.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_BR = /^\d{2}\/\d{2}\/\d{4}$/;
const CPF_DIGITS = /^\d{11}$/;

const TCU_ACORDAOS_URL = "https://dados-abertos.apps.tcu.gov.br/api/acordao/recupera-acordaos";
const TCU_DEBITO_URL =
  "https://divida.apps.tcu.gov.br/api/publico/calculadora/calcular-saldos-debito";
const TCU_CADIRREG_URL = "https://dados-abertos.apps.tcu.gov.br/api/recuperapessoacadirreg";
const TCU_INABILITADOS_URL = "https://contas.tcu.gov.br/ords/condenacao/consulta/inabilitados";
const QUERIDO_DIARIO_URL = "https://queridodiario.ok.org.br/api/gazettes";
const SICONFI_BASE_URL = "https://apidatalake.tesouro.gov.br/ords/siconfi/tt";
const TRANSFEREGOV_PLANO_URL =
  "https://api.transferegov.gestao.gov.br/transferenciasespeciais/plano_acao_especial";
const BCB_PTAX_PERIODO_URL =
  "https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(dataInicial=@di,dataFinalCotacao=@df)";
const IBGE_CNAE_SUBCLASSE_URL = "https://servicodados.ibge.gov.br/api/v2/cnae/subclasses";
const IBGE_DIGIT = /^\d{7}$/;
const CNPJ_DIGITS = /^\d{14}$/;
const UF_CODE = /^[A-Z]{2}$/;
const DOU_SEARCH_URL = "https://www.in.gov.br/consulta/-/buscar/dou";
const DOU_ARTICLE_URL = "https://www.in.gov.br/en/web/dou/-";
const DOU_SCRIPT_RE =
  /<script[^>]+id="_br_com_seatecnologia_in_buscadou_BuscaDouPortlet_params"[^>]*>(.*?)<\/script>/s;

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

function textVal(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function toBrDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (DATE_BR.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split("-");
    return `${d}/${m}/${y}`;
  }
  return null;
}

function stripTags(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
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
    return response({ error: "Serviço indisponível." }, 503, origin);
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

  const tenantId = textVal(body["tenant_id"]);
  const mode = textVal(body["mode"]);
  if (!UUID.test(tenantId)) {
    return response({ error: "Secretaria inválida." }, 400, origin);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: auth, error: authError } = await userClient.auth.getUser(token);
  if (authError || !auth.user || auth.user.is_anonymous || !auth.user.email_confirmed_at) {
    return response({ error: "Sessão confirmada obrigatória." }, 401, origin);
  }

  const { data: tenantRow, error: tenantError } = await userClient
    .from("tenants")
    .select("id,status,commercial_status,trial_starts_at,trial_ends_at,enabled_modules")
    .eq("id", tenantId)
    .maybeSingle();
  if (tenantError || !tenantRow) {
    return response({ error: "Sem permissão para consultar dados nesta Secretaria." }, 403, origin);
  }

  const typedTenant = tenantRow as TenantAccessRecord;
  if (
    !isTenantInGoodStanding(typedTenant) ||
    !hasAnyEnabledModule(typedTenant.enabled_modules, [
      "processos",
      "contratos",
      "fornecedores",
    ])
  ) {
    return response(
      { error: "Assinatura suspensa ou módulos habilitados insuficientes." },
      403,
      origin,
    );
  }

  const [{ data: supCaps }, { data: docCaps }] = await Promise.all([
    userClient.rpc("get_supplier_capabilities", { p_tenant_id: tenantId }),
    userClient.rpc("get_document_capabilities", { p_tenant_id: tenantId }),
  ]);
  const supRow = Array.isArray(supCaps) ? supCaps[0] : supCaps;
  const docRow = Array.isArray(docCaps) ? docCaps[0] : docCaps;
  if (!supRow?.can_view && !docRow?.can_view) {
    return response(
      { error: "Sem permissão funcional de leitura nesta Secretaria." },
      403,
      origin,
    );
  }

  if (mode === "tcu_acordaos") {
    const query = textVal(body["query"]);
    const colegiado = textVal(body["colegiado"]);
    const ano = textVal(body["ano"]);
    const hasFilter = Boolean(query || colegiado || ano);
    const qtdFetch = hasFilter ? 200 : 25;

    try {
      const url = new URL(TCU_ACORDAOS_URL);
      url.searchParams.set("inicio", "0");
      url.searchParams.set("quantidade", String(qtdFetch));
      const res = await fetch(url.href, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 429) {
        return response(
          {
            error:
              "O portal de Acórdãos do TCU limitou temporariamente as requisições (429). Aguarde alguns segundos e tente novamente.",
          },
          429,
          origin,
        );
      }
      if (!res.ok) {
        return response({ error: `Portal TCU respondeu HTTP ${res.status}.` }, 502, origin);
      }
      const raw = (await res.json().catch(() => null)) as unknown[] | null;
      let list = Array.isArray(raw)
        ? raw.filter((item): item is Record<string, unknown> =>
            Boolean(item && typeof item === "object"),
          )
        : [];

      if (colegiado) {
        const cUpper = colegiado.toUpperCase();
        list = list.filter((a) => textVal(a["colegiado"]).toUpperCase().includes(cUpper));
      }
      if (ano) {
        list = list.filter((a) => String(a["anoAcordao"] ?? "") === ano);
      }
      if (query) {
        const qUpper = query.toUpperCase();
        list = list.filter(
          (a) =>
            textVal(a["sumario"]).toUpperCase().includes(qUpper) ||
            textVal(a["titulo"]).toUpperCase().includes(qUpper),
        );
      }

      const items = list.slice(0, 20).map((a) => ({
        key: textVal(a["key"]),
        numeroAcordao: String(a["numeroAcordao"] ?? ""),
        anoAcordao: String(a["anoAcordao"] ?? ""),
        colegiado: textVal(a["colegiado"]),
        dataSessao: textVal(a["dataSessao"]),
        relator: textVal(a["relator"]),
        titulo: textVal(a["titulo"]),
        sumario: textVal(a["sumario"]),
        urlAcordao: textVal(a["urlAcordao"]),
      }));

      return response({ mode, totalMatched: list.length, items }, 200, origin);
    } catch {
      return response(
        { error: "O portal de Acórdãos do TCU não respondeu dentro do tempo limite." },
        504,
        origin,
      );
    }
  }

  if (mode === "diarios_oficiais") {
    const query = textVal(body["query"]);
    const escopo = textVal(body["escopo"]) || "ambos";
    const dataInicio = textVal(body["data_inicio"]);
    const dataFim = textVal(body["data_fim"]);
    if (query.length < 2) {
      return response(
        { error: "Informe ao menos 2 caracteres para pesquisar nos Diários Oficiais." },
        400,
        origin,
      );
    }

    const qdPromise =
      escopo === "municipal" || escopo === "ambos"
        ? (async () => {
            const qdUrl = new URL(QUERIDO_DIARIO_URL);
            qdUrl.searchParams.set("querystring", query);
            qdUrl.searchParams.set("size", "10");
            qdUrl.searchParams.set("excerpt_size", "400");
            if (dataInicio) qdUrl.searchParams.set("since", dataInicio);
            if (dataFim) qdUrl.searchParams.set("until", dataFim);
            const r = await fetch(qdUrl.href, {
              headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
              signal: AbortSignal.timeout(12_000),
            });
            if (!r.ok) {
              return {
                total: 0,
                items: [],
                unavailable: true,
                portalUrl: `https://queridodiario.ok.org.br/pesquisa?q=${encodeURIComponent(query)}`,
                note: `API do Querido Diário respondeu HTTP ${r.status}.`,
              };
            }
            const data = (await r.json().catch(() => null)) as Record<string, unknown> | null;
            const gazettes = Array.isArray(data?.["gazettes"]) ? data["gazettes"] : [];
            return {
              total: Number(data?.["total_gazettes"] ?? gazettes.length),
              items: gazettes
                .filter((g): g is Record<string, unknown> => Boolean(g && typeof g === "object"))
                .slice(0, 10)
                .map((g) => ({
                  municipio: textVal(g["territory_name"]) || "Município",
                  uf: textVal(g["state_code"]),
                  data: textVal(g["date"]),
                  edicao: textVal(g["edition_number"]),
                  extra: Boolean(g["is_extra_edition"]),
                  trecho:
                    Array.isArray(g["excerpts"]) && typeof g["excerpts"][0] === "string"
                      ? stripTags(g["excerpts"][0]).slice(0, 380)
                      : "",
                  url: textVal(g["txt_url"]) || textVal(g["url"]) || null,
                })),
              unavailable: false,
              portalUrl: `https://queridodiario.ok.org.br/pesquisa?q=${encodeURIComponent(query)}`,
              note: null,
            };
          })().catch(() => ({
            total: 0,
            items: [],
            unavailable: true,
            portalUrl: `https://queridodiario.ok.org.br/pesquisa?q=${encodeURIComponent(query)}`,
            note: "A API do Querido Diário não respondeu dentro do tempo limite.",
          }))
        : Promise.resolve({ total: 0, items: [], unavailable: false, portalUrl: null, note: null });

    const douPromise =
      escopo === "federal" || escopo === "ambos"
        ? (async () => {
            const douUrl = new URL(DOU_SEARCH_URL);
            douUrl.searchParams.set("q", query);
            douUrl.searchParams.set("s", "todos");
            douUrl.searchParams.set("exactDate", dataInicio && dataFim ? "personalizado" : "ano");
            douUrl.searchParams.set("sortType", "0");
            douUrl.searchParams.set("delta", "10");
            if (dataInicio && dataFim) {
              const ini = toBrDate(dataInicio);
              const fim = toBrDate(dataFim);
              if (ini && fim) {
                douUrl.searchParams.set("publishFrom", ini.replaceAll("/", "-"));
                douUrl.searchParams.set("publishTo", fim.replaceAll("/", "-"));
              }
            }
            const r = await fetch(douUrl.href, {
              headers: {
                Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
                Referer: "https://www.in.gov.br/consulta",
                "User-Agent": "PrimusGestao/1.0",
              },
              signal: AbortSignal.timeout(12_000),
            });
            if (!r.ok) {
              return {
                total: 0,
                items: [],
                blocked: true,
                portalUrl: douUrl.href,
                note: `Portal DOU (in.gov.br) respondeu HTTP ${r.status}. Consulte diretamente no link oficial.`,
              };
            }
            const html = await r.text();
            if (html.includes("Request Rejected")) {
              return {
                total: 0,
                items: [],
                blocked: true,
                portalUrl: douUrl.href,
                note: "O firewall da Imprensa Nacional (in.gov.br) bloqueia consultas automáticas em servidor. Utilize o link oficial para pesquisar no DOU pelo navegador.",
              };
            }
            const match = DOU_SCRIPT_RE.exec(html);
            if (!match?.[1]) {
              return {
                total: 0,
                items: [],
                blocked: true,
                portalUrl: douUrl.href,
                note: "Não foi possível extrair os resultados do portal DOU. Utilize o link oficial para pesquisar diretamente.",
              };
            }
            const parsed = JSON.parse(match[1]) as Record<string, unknown>;
            const arr = Array.isArray(parsed["jsonArray"]) ? parsed["jsonArray"] : [];
            return {
              total: Number(parsed["total"] ?? arr.length),
              items: arr
                .filter((p): p is Record<string, unknown> => Boolean(p && typeof p === "object"))
                .slice(0, 10)
                .map((p) => ({
                  titulo: stripTags(textVal(p["title"])),
                  resumo: stripTags(textVal(p["abstract"])).slice(0, 320),
                  orgao: textVal(p["pubName"]),
                  tipo: textVal(p["artType"]),
                  data: textVal(p["pubDate"]),
                  url: textVal(p["urlTitle"])
                    ? `${DOU_ARTICLE_URL}/${textVal(p["urlTitle"])}`
                    : null,
                })),
              blocked: false,
              portalUrl: douUrl.href,
              note: null,
            };
          })().catch(() => ({
            total: 0,
            items: [],
            blocked: true,
            portalUrl: `${DOU_SEARCH_URL}?q=${encodeURIComponent(query)}`,
            note: "A consulta automática ao DOU (in.gov.br) não respondeu a tempo. Utilize o link oficial abaixo.",
          }))
        : Promise.resolve({ total: 0, items: [], blocked: false, portalUrl: null, note: null });

    const [municipais, dou] = await Promise.all([qdPromise, douPromise]);
    return response({ mode, query, municipais, dou }, 200, origin);
  }

  if (mode === "tcu_debito") {
    const dataFato = toBrDate(textVal(body["data_fato"]));
    const dataAtualizacao = toBrDate(textVal(body["data_atualizacao"]));
    const valorOriginal = Number(body["valor_original"]);
    const aplicaJuros = body["aplica_juros"] !== false;

    if (!dataFato || !dataAtualizacao || !Number.isFinite(valorOriginal) || valorOriginal <= 0) {
      return response(
        { error: "Informe data do fato, data de atualização e valor original maior que zero." },
        400,
        origin,
      );
    }

    try {
      const res = await fetch(TCU_DEBITO_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": "PrimusGestao/1.0",
        },
        body: JSON.stringify({
          dataAtualizacao,
          aplicaJuros,
          parcelasDebito: [
            {
              dataFato,
              indicativoDebitoCredito: "D",
              valorOriginal,
            },
          ],
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        return response({ error: `Calculadora do TCU respondeu HTTP ${res.status}.` }, 502, origin);
      }
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!data) {
        return response({ error: "Resposta inválida da Calculadora do TCU." }, 502, origin);
      }
      return response(
        {
          mode,
          dataFato,
          dataAtualizacao,
          aplicaJuros,
          saldoDebito: Number(data["saldoDebito"] ?? valorOriginal),
          saldoVariacaoSelic: Number(data["saldoVariacaoSelic"] ?? 0),
          saldoJuros: Number(data["saldoJuros"] ?? 0),
          saldoTotal: Number(data["saldoTotal"] ?? valorOriginal),
        },
        200,
        origin,
      );
    } catch {
      return response(
        { error: "A Calculadora de Débitos do TCU não respondeu a tempo." },
        504,
        origin,
      );
    }
  }

  if (mode === "tcu_cadirreg") {
    const cpf = textVal(body["cpf"]).replace(/\D/g, "");
    if (!CPF_DIGITS.test(cpf)) {
      return response({ error: "Informe um CPF válido com 11 dígitos." }, 400, origin);
    }

    try {
      const [cadRes, inabRes] = await Promise.all([
        fetch(`${TCU_CADIRREG_URL}/${cpf}`, {
          headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null),
        fetch(`${TCU_INABILITADOS_URL}/${cpf}`, {
          headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null),
      ]);

      let cadItems: unknown[] = [];
      let cadirregAvailable = false;
      if (cadRes) {
        const ct = (cadRes.headers.get("content-type") ?? "").toLowerCase();
        if (cadRes.ok && ct.includes("application/json")) {
          const cadRaw = (await cadRes.json().catch(() => null)) as unknown;
          if (Array.isArray(cadRaw)) {
            cadItems = cadRaw;
            cadirregAvailable = true;
          }
        } else if (cadRes.status === 404 && ct.includes("application/json")) {
          // Spring Boot /recuperapessoacadirreg/{cpf} returns 404 JSON when CPF is absent from CADIRREG
          cadItems = [];
          cadirregAvailable = true;
        }
      }

      let inabItems: unknown[] = [];
      let inabilitadosAvailable = false;
      if (inabRes) {
        const ct = (inabRes.headers.get("content-type") ?? "").toLowerCase();
        if (inabRes.ok && ct.includes("application/json")) {
          const inabRaw = (await inabRes.json().catch(() => null)) as Record<
            string,
            unknown
          > | null;
          if (inabRaw && Array.isArray(inabRaw["items"])) {
            inabItems = inabRaw["items"];
            inabilitadosAvailable = true;
          }
        }
      }

      const regular = cadirregAvailable ? cadItems.length === 0 && inabItems.length === 0 : null;

      return response(
        {
          mode,
          cpfMascarado: `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`,
          cadirregCount: cadItems.length,
          inabilitadosCount: inabItems.length,
          cadirregAvailable,
          inabilitadosAvailable,
          regular,
          cadirreg: cadItems,
          inabilitados: inabItems,
          cadirregPortalUrl: "https://contasirregulares.tcu.gov.br/ordsext/f?p=105:2",
          inabilitadosPortalUrl: "https://contas.tcu.gov.br/ords/f?p=704144:3:0",
        },
        200,
        origin,
      );
    } catch {
      return response(
        { error: "Não foi possível consultar CADIRREG/Inabilitados no TCU." },
        504,
        origin,
      );
    }
  }

  if (mode === "siconfi_fiscal") {
    let codIbge = textVal(body["cod_ibge"]).replace(/\D/g, "");
    const uf = textVal(body["uf"]).toUpperCase();
    const municipio = textVal(body["municipio"]);
    const yearRaw = Number(body["exercicio"]);
    const exercicio =
      Number.isInteger(yearRaw) && yearRaw >= 2015 && yearRaw <= 2030
        ? yearRaw
        : new Date().getUTCFullYear() - 1;

    if (!IBGE_DIGIT.test(codIbge) && (!UF_CODE.test(uf) || municipio.length < 2)) {
      return response(
        {
          error:
            "Informe o código IBGE (7 dígitos) da Prefeitura ou informe UF e nome do município.",
        },
        400,
        origin,
      );
    }

    try {
      let enteInfo: Record<string, unknown> | null = null;
      if (!IBGE_DIGIT.test(codIbge)) {
        const entesRes = await fetch(`${SICONFI_BASE_URL}/entes`, {
          headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
          signal: AbortSignal.timeout(15_000),
        });
        if (!entesRes.ok) {
          return response(
            { error: `SICONFI/Tesouro Nacional respondeu HTTP ${entesRes.status}.` },
            502,
            origin,
          );
        }
        const entesJson = (await entesRes.json().catch(() => null)) as { items?: unknown[] } | null;
        const list = Array.isArray(entesJson?.items) ? entesJson.items : [];
        const munUpper = municipio
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toUpperCase();
        const found = list.find((e) => {
          if (!e || typeof e !== "object") return false;
          const rec = e as Record<string, unknown>;
          if (String(rec["uf"] ?? "").toUpperCase() !== uf) return false;
          const nameNorm = String(rec["ente"] ?? "")
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toUpperCase();
          return nameNorm.includes(munUpper);
        }) as Record<string, unknown> | undefined;
        if (!found?.["cod_ibge"]) {
          return response(
            { error: `Município "${municipio}/${uf}" não encontrado no cadastro do SICONFI.` },
            404,
            origin,
          );
        }
        codIbge = String(found["cod_ibge"]);
        enteInfo = found;
      }

      const rreoUrl = `${SICONFI_BASE_URL}/rreo?an_exercicio=${exercicio}&nr_periodo=6&co_tipo_demonstrativo=RREO&no_anexo=${encodeURIComponent("RREO-Anexo 01")}&id_ente=${codIbge}`;
      const rgfUrl = `${SICONFI_BASE_URL}/rgf?an_exercicio=${exercicio}&in_periodicidade=Q&nr_periodo=3&co_tipo_demonstrativo=RGF&co_poder=E&id_ente=${codIbge}`;

      const [rreoRes, rgfRes] = await Promise.all([
        fetch(rreoUrl, {
          headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
          signal: AbortSignal.timeout(15_000),
        }).catch(() => null),
        fetch(rgfUrl, {
          headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
          signal: AbortSignal.timeout(15_000),
        }).catch(() => null),
      ]);

      const rreoJson = rreoRes?.ok
        ? ((await rreoRes.json().catch(() => null)) as { items?: unknown[] } | null)
        : null;
      const rgfJson = rgfRes?.ok
        ? ((await rgfRes.json().catch(() => null)) as { items?: unknown[] } | null)
        : null;

      const rreoItems = (Array.isArray(rreoJson?.items) ? rreoJson.items : []).filter(
        (i): i is Record<string, unknown> => Boolean(i && typeof i === "object"),
      );
      const rgfItems = (Array.isArray(rgfJson?.items) ? rgfJson.items : []).filter(
        (i): i is Record<string, unknown> => Boolean(i && typeof i === "object"),
      );

      const firstItem = rreoItems[0] ?? rgfItems[0] ?? enteInfo;
      const findValor = (
        rows: Record<string, unknown>[],
        codConta: string,
        colunaPart: string,
      ): number | null => {
        const hit = rows.find(
          (r) =>
            String(r["cod_conta"] ?? "") === codConta &&
            String(r["coluna"] ?? "")
              .toUpperCase()
              .includes(colunaPart.toUpperCase()),
        );
        return typeof hit?.["valor"] === "number" ? hit["valor"] : null;
      };

      const rreoResumo = {
        previsaoAtualizadaReceita: findValor(
          rreoItems,
          "ReceitasExcetoIntraOrcamentarias",
          "PREVISÃO ATUALIZADA",
        ),
        receitaRealizadaBimestre: findValor(
          rreoItems,
          "ReceitasExcetoIntraOrcamentarias",
          "Até o Bimestre",
        ),
        despesaDotacaoAtualizada: findValor(
          rreoItems,
          "DespesasExcetoIntraOrcamentarias",
          "DOTAÇÃO ATUALIZADA",
        ),
        despesaEmpenhada: findValor(
          rreoItems,
          "DespesasExcetoIntraOrcamentarias",
          "DESPESAS EMPENHADAS ATÉ",
        ),
        despesaLiquidada: findValor(
          rreoItems,
          "DespesasExcetoIntraOrcamentarias",
          "DESPESAS LIQUIDADAS ATÉ",
        ),
        despesaPaga: findValor(rreoItems, "DespesasExcetoIntraOrcamentarias", "DESPESAS PAGAS ATÉ"),
      };

      const rgfResumo = {
        despesaLiquidaPessoal: findValor(rgfItems, "DespesaComPessoalLiquida", "VALOR"),
        receitaCorrenteLiquida: findValor(rgfItems, "ReceitaCorrenteLiquida", "VALOR"),
        percentualPessoalRcl: findValor(rgfItems, "DespesaComPessoalLiquida", "% sobre"),
      };

      return response(
        {
          mode,
          codIbge,
          exercicio,
          instituicao:
            textVal(firstItem?.["instituicao"]) ||
            textVal(firstItem?.["ente"]) ||
            `IBGE ${codIbge}`,
          uf: textVal(firstItem?.["uf"]) || uf || null,
          populacao: typeof firstItem?.["populacao"] === "number" ? firstItem["populacao"] : null,
          rreoTotalItens: rreoItems.length,
          rgfTotalItens: rgfItems.length,
          rreoResumo,
          rgfResumo,
          rreoAmostra: rreoItems.slice(0, 15).map((r) => ({
            conta: textVal(r["conta"]),
            coluna: textVal(r["coluna"]),
            valor: typeof r["valor"] === "number" ? r["valor"] : null,
          })),
          rgfAmostra: rgfItems.slice(0, 15).map((r) => ({
            conta: textVal(r["conta"]),
            coluna: textVal(r["coluna"]),
            valor: typeof r["valor"] === "number" ? r["valor"] : null,
          })),
        },
        200,
        origin,
      );
    } catch {
      return response(
        { error: "O Tesouro Nacional (SICONFI) não respondeu a tempo. Tente novamente." },
        504,
        origin,
      );
    }
  }

  if (mode === "transferegov") {
    const cnpj = textVal(body["cnpj"]).replace(/\D/g, "");
    const uf = textVal(body["uf"]).toUpperCase();
    const ano = textVal(body["ano"]).replace(/\D/g, "");

    if (!CNPJ_DIGITS.test(cnpj) && !UF_CODE.test(uf)) {
      return response(
        {
          error:
            "Informe o CNPJ da Prefeitura/Secretaria (14 dígitos) ou uma UF válida (2 letras).",
        },
        400,
        origin,
      );
    }

    try {
      const url = new URL(TRANSFEREGOV_PLANO_URL);
      if (CNPJ_DIGITS.test(cnpj)) {
        url.searchParams.set("cnpj_beneficiario_plano_acao", `eq.${cnpj}`);
      } else {
        url.searchParams.set("uf_beneficiario_plano_acao", `eq.${uf}`);
      }
      if (/^\d{4}$/.test(ano)) {
        url.searchParams.set("ano_plano_acao", `eq.${ano}`);
      }
      url.searchParams.set("order", "ano_plano_acao.desc,id_plano_acao.desc");
      url.searchParams.set("limit", "25");

      const tRes = await fetch(url.href, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!tRes.ok) {
        return response(
          { error: `Portal Transferegov respondeu HTTP ${tRes.status}.` },
          502,
          origin,
        );
      }
      const raw = (await tRes.json().catch(() => [])) as unknown;
      const items = (Array.isArray(raw) ? raw : [])
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map((p) => {
          const custeio =
            typeof p["valor_custeio_plano_acao"] === "number" ? p["valor_custeio_plano_acao"] : 0;
          const investimento =
            typeof p["valor_investimento_plano_acao"] === "number"
              ? p["valor_investimento_plano_acao"]
              : 0;
          return {
            id: Number(p["id_plano_acao"] ?? 0),
            codigo: textVal(p["codigo_plano_acao"]),
            ano: Number(p["ano_plano_acao"] ?? 0),
            situacao: textVal(p["situacao_plano_acao"]),
            cnpjBeneficiario: textVal(p["cnpj_beneficiario_plano_acao"]),
            beneficiario: textVal(p["nome_beneficiario_plano_acao"]),
            uf: textVal(p["uf_beneficiario_plano_acao"]),
            banco: textVal(p["nome_banco_plano_acao"]),
            parlamentar: textVal(p["nome_parlamentar_emenda_plano_acao"]) || null,
            emenda: textVal(p["numero_emenda_parlamentar_plano_acao"]) || null,
            areas: textVal(p["codigo_descricao_areas_politicas_publicas_plano_acao"]) || null,
            impedimento: textVal(p["motivo_impedimento_plano_acao"]) || null,
            valorCusteio: custeio,
            valorInvestimento: investimento,
            valorTotal: custeio + investimento,
          };
        });

      return response({ mode, sourceUrl: url.href, total: items.length, items }, 200, origin);
    } catch {
      return response(
        { error: "O portal Transferegov não respondeu a tempo. Tente novamente." },
        504,
        origin,
      );
    }
  }

  if (mode === "bcb_ptax") {
    const now = new Date();
    const past = new Date(now.getTime() - 12 * 86_400_000);
    const fmt = (d: Date) =>
      `${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}-${d.getUTCFullYear()}`;
    const url = `${BCB_PTAX_PERIODO_URL}?@di='${fmt(past)}'&@df='${fmt(now)}'&$top=10&$orderby=${encodeURIComponent("dataHoraCotacao desc")}&$format=json`;
    try {
      const bRes = await fetch(url, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!bRes.ok) {
        return response(
          { error: `Banco Central PTAX respondeu HTTP ${bRes.status}.` },
          502,
          origin,
        );
      }
      const json = (await bRes.json().catch(() => null)) as { value?: unknown[] } | null;
      const cotacoes = (Array.isArray(json?.value) ? json.value : [])
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map((c) => ({
          compra: typeof c["cotacaoCompra"] === "number" ? c["cotacaoCompra"] : null,
          venda: typeof c["cotacaoVenda"] === "number" ? c["cotacaoVenda"] : null,
          dataHora: textVal(c["dataHoraCotacao"]),
        }));
      return response({ mode, cotacoes }, 200, origin);
    } catch {
      return response(
        { error: "O Banco Central (Olinda PTAX) não respondeu a tempo." },
        504,
        origin,
      );
    }
  }

  if (mode === "ibge_cnae") {
    const cnaeDigits = textVal(body["cnae"]).replace(/\D/g, "");
    if (!IBGE_DIGIT.test(cnaeDigits)) {
      return response(
        { error: "Informe um código CNAE subclasse válido com 7 dígitos (ex.: 4751201)." },
        400,
        origin,
      );
    }
    try {
      const cRes = await fetch(`${IBGE_CNAE_SUBCLASSE_URL}/${cnaeDigits}`, {
        headers: { Accept: "application/json", "User-Agent": "PrimusGestao/1.0" },
        signal: AbortSignal.timeout(10_000),
      });
      if (cRes.status === 404) {
        return response(
          { error: `CNAE ${cnaeDigits} não encontrado na base do IBGE.` },
          404,
          origin,
        );
      }
      if (!cRes.ok) {
        return response({ error: `Portal IBGE CNAE respondeu HTTP ${cRes.status}.` }, 502, origin);
      }
      const raw = (await cRes.json().catch(() => null)) as Record<string, unknown> | null;
      if (!raw) {
        return response({ error: "Resposta inválida do IBGE para CNAE." }, 502, origin);
      }
      const classe = (raw["classe"] as Record<string, unknown> | undefined) ?? {};
      const grupo = (classe["grupo"] as Record<string, unknown> | undefined) ?? {};
      const divisao = (grupo["divisao"] as Record<string, unknown> | undefined) ?? {};
      const secao = (divisao["secao"] as Record<string, unknown> | undefined) ?? {};
      return response(
        {
          mode,
          id: textVal(raw["id"]) || cnaeDigits,
          descricao: textVal(raw["descricao"]),
          classe: textVal(classe["descricao"]) || null,
          grupo: textVal(grupo["descricao"]) || null,
          divisao: textVal(divisao["descricao"]) || null,
          secao: textVal(secao["descricao"]) || null,
          atividades: Array.isArray(raw["atividades"])
            ? raw["atividades"].map((a) => String(a)).slice(0, 15)
            : [],
          observacoes: Array.isArray(raw["observacoes"])
            ? raw["observacoes"].map((o) => String(o)).slice(0, 8)
            : [],
        },
        200,
        origin,
      );
    } catch {
      return response({ error: "O serviço IBGE CNAE não respondeu a tempo." }, 504, origin);
    }
  }

  return response(
    {
      error:
        "Modo inválido. Use tcu_acordaos, diarios_oficiais, tcu_debito, tcu_cadirreg, siconfi_fiscal, transferegov, bcb_ptax ou ibge_cnae.",
    },
    400,
    origin,
  );
});
