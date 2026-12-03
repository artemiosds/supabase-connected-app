export interface FeriadoNacional {
  date: string;
  name: string;
  type: string;
  weekday?: string | undefined;
}

const BRASILAPI_FERIADOS_URL = "https://brasilapi.com.br/api/feriados/v1";
const feriadosCache = new Map<number, FeriadoNacional[]>();

/**
 * Consulta feriados nacionais oficiais pela BrasilAPI com cache em memória por ano.
 * Em caso de falha de rede, retorna lista vazia sem interromper o cálculo local.
 */
export async function carregarFeriadosNacionais(ano: number): Promise<FeriadoNacional[]> {
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100) return [];
  const cached = feriadosCache.get(ano);
  if (cached) return cached;

  try {
    const resp = await fetch(`${BRASILAPI_FERIADOS_URL}/${ano}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(6_000),
    });
    if (!resp.ok) return [];
    const raw = (await resp.json().catch(() => [])) as unknown;
    if (!Array.isArray(raw)) return [];
    const items: FeriadoNacional[] = raw
      .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
      .map((e) => ({
        date: typeof e["date"] === "string" ? e["date"].slice(0, 10) : "",
        name: typeof e["name"] === "string" ? e["name"].trim() : "",
        type: typeof e["type"] === "string" ? e["type"].trim() : "national",
        weekday: typeof e["weekday"] === "string" ? e["weekday"].trim() : undefined,
      }))
      .filter((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.date) && Boolean(f.name));
    feriadosCache.set(ano, items);
    return items;
  } catch {
    return [];
  }
}

/** Carrega o conjunto de datas YYYY-MM-DD de feriados nacionais cobrindo dois anos consecutivos. */
export async function carregarConjuntoFeriados(anoBase: number): Promise<Set<string>> {
  const [a1, a2] = await Promise.all([
    carregarFeriadosNacionais(anoBase),
    carregarFeriadosNacionais(anoBase + 1),
  ]);
  return new Set([...a1, ...a2].map((f) => f.date));
}

/**
 * Soma dias úteis a uma data YYYY-MM-DD descontando sábados, domingos e os feriados informados.
 */
export function adicionarDiasUteis(
  dataBaseISO: string,
  diasUteis: number,
  feriados?: ReadonlySet<string>,
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dataBaseISO.trim());
  if (!match || !Number.isFinite(diasUteis) || diasUteis < 1) return null;
  const data = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (!Number.isFinite(data.getTime())) return null;

  let restantes = Math.floor(diasUteis);
  let guard = 0;
  while (restantes > 0 && guard < 1500) {
    guard += 1;
    data.setUTCDate(data.getUTCDate() + 1);
    const diaSemana = data.getUTCDay();
    if (diaSemana === 0 || diaSemana === 6) continue;
    const iso = [
      String(data.getUTCFullYear()).padStart(4, "0"),
      String(data.getUTCMonth() + 1).padStart(2, "0"),
      String(data.getUTCDate()).padStart(2, "0"),
    ].join("-");
    if (feriados?.has(iso)) continue;
    restantes -= 1;
  }

  return [
    String(data.getUTCFullYear()).padStart(4, "0"),
    String(data.getUTCMonth() + 1).padStart(2, "0"),
    String(data.getUTCDate()).padStart(2, "0"),
  ].join("-");
}
