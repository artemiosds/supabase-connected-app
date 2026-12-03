export interface BancoBrasil {
  ispb: string;
  name: string;
  code: number | null;
  fullName: string;
}

const BRASILAPI_BANKS_URL = "https://brasilapi.com.br/api/banks/v1";

const BANCOS_FALLBACK: BancoBrasil[] = [
  { ispb: "00000000", name: "BCO DO BRASIL S.A.", code: 1, fullName: "Banco do Brasil S.A." },
  { ispb: "04902979", name: "BCO DA AMAZONIA S.A.", code: 3, fullName: "Banco da Amazônia S.A." },
  {
    ispb: "00360305",
    name: "CAIXA ECONOMICA FEDERAL",
    code: 104,
    fullName: "Caixa Econômica Federal",
  },
  { ispb: "60746948", name: "BCO BRADESCO S.A.", code: 237, fullName: "Banco Bradesco S.A." },
  { ispb: "60701190", name: "ITAÚ UNIBANCO S.A.", code: 341, fullName: "Itaú Unibanco S.A." },
  {
    ispb: "90400888",
    name: "BCO SANTANDER (BRASIL) S.A.",
    code: 33,
    fullName: "Banco Santander (Brasil) S.A.",
  },
  {
    ispb: "02038232",
    name: "BANCO SICOOB S.A.",
    code: 756,
    fullName: "Banco Cooperativo Sicoob S.A.",
  },
  {
    ispb: "01181521",
    name: "BCO COOPERATIVO SICREDI S.A.",
    code: 748,
    fullName: "Banco Cooperativo Sicredi S.A.",
  },
  { ispb: "00416968", name: "BANCO INTER S.A.", code: 77, fullName: "Banco Inter S.A." },
  {
    ispb: "18236120",
    name: "NU PAGAMENTOS - IP",
    code: 260,
    fullName: "Nu Pagamentos S.A. - Instituição de Pagamento",
  },
];

let bancosCache: BancoBrasil[] | null = null;

/**
 * Carrega a tabela oficial de bancos (COMPE e ISPB) da BrasilAPI com fallback local imediato.
 */
export async function listarBancosOficiais(): Promise<{
  bancos: BancoBrasil[];
  source: "brasilapi" | "fallback";
}> {
  if (bancosCache && bancosCache.length > 0) {
    return { bancos: bancosCache, source: "brasilapi" };
  }
  try {
    const resp = await fetch(BRASILAPI_BANKS_URL, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    if (!resp.ok) return { bancos: BANCOS_FALLBACK, source: "fallback" };
    const raw = (await resp.json().catch(() => [])) as unknown;
    if (!Array.isArray(raw)) return { bancos: BANCOS_FALLBACK, source: "fallback" };
    const list: BancoBrasil[] = raw
      .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
      .map((e) => ({
        ispb: typeof e["ispb"] === "string" ? e["ispb"].trim() : "",
        name: typeof e["name"] === "string" ? e["name"].trim() : "",
        code: typeof e["code"] === "number" && Number.isFinite(e["code"]) ? e["code"] : null,
        fullName: typeof e["fullName"] === "string" ? e["fullName"].trim() : "",
      }))
      .filter((b) => Boolean(b.name || b.fullName));
    if (list.length === 0) return { bancos: BANCOS_FALLBACK, source: "fallback" };
    bancosCache = list;
    return { bancos: list, source: "brasilapi" };
  } catch {
    return { bancos: BANCOS_FALLBACK, source: "fallback" };
  }
}

export function filtrarBancosOficiais(bancos: BancoBrasil[], termo: string): BancoBrasil[] {
  const clean = termo.trim().toLowerCase();
  if (!clean) {
    return bancos.filter((b) => b.code !== null).slice(0, 30);
  }
  const cleanNum = clean.replace(/^0+/, "");
  return bancos
    .filter((b) => {
      const codeStr = b.code !== null ? String(b.code).padStart(3, "0") : "";
      const rawCodeStr = b.code !== null ? String(b.code) : "";
      return (
        codeStr.includes(clean) ||
        (cleanNum && rawCodeStr === cleanNum) ||
        b.ispb.toLowerCase().includes(clean) ||
        b.name.toLowerCase().includes(clean) ||
        b.fullName.toLowerCase().includes(clean)
      );
    })
    .slice(0, 30);
}
