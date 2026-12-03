import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { getAllowedOrigins } from "../_shared/origins.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_BR = /^\d{2}\/\d{2}\/\d{4}$/;
const CPF_DIGITS = /^\d{11}$/;

const TCU_ACORDAOS_URL = "https://dados-abertos.apps.tcu.gov.br/api/acordao/recupera-acordaos";
const TCU_DEBITO_URL =
  "https://divida.apps.tcu.gov.br/api/publico/calculadora/calcular-saldos-debito";
const TCU_CADIRREG_URL = "https://dados-abertos.apps.tcu.gov.br/api/recuperapessoacadirreg";
const TCU_INABILITADOS_URL = "https://contas.tcu.gov.br/ords/condenacao/consulta/inabilitados";
const QUERIDO_DIARIO_URL = "https://queridodiario.ok.org.br/api/gazettes";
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
    .select("id")
    .eq("id", tenantId)
    .maybeSingle();
  if (tenantError || !tenantRow) {
    return response({ error: "Sem permissão para consultar dados nesta Secretaria." }, 403, origin);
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

  return response(
    {
      error: "Modo inválido. Use tcu_acordaos, diarios_oficiais, tcu_debito ou tcu_cadirreg.",
    },
    400,
    origin,
  );
});
