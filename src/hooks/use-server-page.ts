import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { db } from "@/lib/db";
import { normalizarCnpj } from "@/lib/cnpj";
import { ROTULOS_TIPO_ADITIVO } from "@/lib/contract-amendments";
import { CERTIDOES_ESSENCIAIS_ART68 } from "@/lib/document-expiry-cockpit-helper";

/**
 * `excludeIds`: registros segregados da exibição (dados de teste) removidos
 * na própria consulta paginada, para página, total e exportação fecharem.
 * A lista é a dos registros de teste já carregados pela tela (coleção
 * completa via carregarTodasAsPaginas); se ela crescer para centenas de IDs,
 * a URL da consulta cresce junto — nesse caso, migrar a marcação para uma
 * coluna no banco em vez de alongar esta lista.
 */
type Filter = (
  | {
      table: "contracts";
      level: string;
      mine: boolean;
      /** Sem gestor OU sem fiscal vinculado (pendência do admin). */
      semResponsavel?: boolean;
      supplier?: string;
      contract?: string;
    }
  | { table: "contract_amendments"; kind: string; contract?: string; status?: string }
  | { table: "suppliers"; status: string; category: string; contracted: boolean }
  | {
      table: "generated_documents";
      status: string;
      processes: boolean;
      contracts: boolean;
      contract?: string;
    }
) & { excludeIds?: readonly string[] };

const pageSize = 25;
const accents: Record<string, string> = {
  a: "[aáàâãä]",
  e: "[eéèêë]",
  i: "[iíìîï]",
  o: "[oóòôõö]",
  u: "[uúùûü]",
  c: "[cç]",
  n: "[nñ]",
};

function fold(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function pattern(value: string, insensitive = false) {
  const literal = value.replace(/[.*+?^${}()[\]|\\]/g, "\\$&");
  const regex = insensitive ? literal.replace(/[aeioucn]/g, (c) => accents[c] ?? c) : literal;
  return JSON.stringify(regex);
}

function datePlus(today: string, days: number) {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

type Request = {
  tenant: string;
  user: string;
  today: string;
  filter: Filter;
  search: string;
};

async function readPage(request: Request, start: number, size: number, signal: AbortSignal) {
  const { filter, tenant, user, today, search } = request;
  const fields = ["id"];
  const rules: [string, string, string][] = [];
  const groups: [string, string?][] = [];
  let order = "created_at";
  let ascending = false;
  if (filter.table === "suppliers") {
    order = "legal_name";
    ascending = true;
    if (filter.category !== "todas") rules.push(["category", "eq", filter.category]);
    if (filter.status !== "todos") rules.push(["status", "eq", filter.status]);
    if (filter.contracted) {
      fields.push("live:contracts!inner()");
      rules.push(["live.status", "eq", "vigente"]);
    }
    if (search) {
      const term = pattern(search);
      const names = ["legal_name.imatch." + term, "trade_name.imatch." + term];
      const tax = normalizarCnpj(search);
      if (tax) names.push("cnpj.match." + pattern(tax));
      groups.push([names.join(",")]);
    }
  } else if (filter.table === "generated_documents") {
    if (filter.contract) rules.push(["contract_id", "eq", filter.contract]);
    if (filter.status !== "todos") {
      const draft = filter.status === "draft";
      fields.push(
        draft ? "wf:generated_document_workflows()" : "wf:generated_document_workflows!inner()",
      );
      rules.push(["wf.status", draft ? "neq" : "eq", filter.status]);
      if (draft) rules.push(["wf", "is", "null"]);
    }
    if (search) {
      const term = pattern(search);
      const matches = ["title.imatch." + term, "document_type.imatch." + term];
      const relation = (name: string, column: string) => {
        fields.push(name + "()");
        rules.push([name + "." + column, "imatch", search.replace(/[.*+?^${}()[\]|\\]/g, "\\$&")]);
        matches.push(name + ".not.is.null");
      };
      relation("suppliers", "legal_name");
      if (filter.contracts) relation("contracts", "number");
      if (filter.processes) {
        relation("procurement_processes", "number");
        rules.push(["procurement_processes.status", "neq", "arquivado"]);
      }
      groups.push([matches.join(",")]);
    }
  } else {
    if (filter.table === "contracts") {
      order = "end_date";
      ascending = true;
      if (filter.supplier) rules.push(["supplier_id", "eq", filter.supplier]);
      if (filter.contract) rules.push(["id", "eq", filter.contract]);
      if (filter.mine)
        groups.push(["manager_user_id.eq." + user + ",inspector_user_id.eq." + user]);
      if (filter.semResponsavel) {
        rules.push(["status", "eq", "vigente"]);
        groups.push(["manager_user_id.is.null,inspector_user_id.is.null"]);
      }
      const level = filter.level;
      if (level === "irregular") {
        const aliases = CERTIDOES_ESSENCIAIS_ART68.map((doc, i) => {
          const key = "cert" + i;
          const path = "vendor." + key;
          rules.push([path + ".document_type", "eq", doc.tipo], [path + ".status", "eq", "active"]);
          groups.push(["expires_at.is.null,expires_at.gte." + today, path]);
          return key;
        });
        const embeds = aliases.map((key) => key + ":supplier_documents()");
        fields.push("vendor:suppliers!inner(" + embeds.join(",") + ")");
        groups.push([aliases.map((key) => key + ".is.null").join(","), "vendor"]);
      } else if (level === "ok") {
        groups.push(["status.neq.vigente,end_date.gt." + datePlus(today, 180)]);
      } else if (level !== "todos") {
        rules.push(["status", "eq", "vigente"]);
        if (level === "vencido") rules.push(["end_date", "lt", today]);
        else {
          const end = level === "alerta" ? 180 : Number(level);
          rules.push(["end_date", "lte", datePlus(today, end)]);
          if (level !== "alerta") {
            rules.push(["end_date", "gte", datePlus(today, end === 30 ? 0 : end - 29)]);
          }
        }
      }
    } else {
      order = "signed_at";
      fields.push("parent:contracts!inner()");
      if (filter.contract) rules.push(["contract_id", "eq", filter.contract]);
      if (filter.kind !== "todos") rules.push(["kind", "eq", filter.kind]);
      // Fase 7: só enviado quando a migration existe (coluna status).
      if (filter.status && filter.status !== "todos") rules.push(["status", "eq", filter.status]);
    }

    const terms = [...new Set(fold(search).split(/\s+/).filter(Boolean))];
    terms.forEach((part, i) => {
      const term = pattern(part, true);
      const vendor = "s" + i;
      const process = "p" + i;
      const parent = "c" + i;
      const join = vendor + ":suppliers()," + process + ":procurement_processes()";
      const amendment = filter.table === "contract_amendments";
      fields.push(amendment ? parent + ":contracts(" + join + ")" : join);
      const prefix = amendment ? parent + "." : "";
      const raw = JSON.parse(term) as string;
      rules.push([prefix + vendor + ".legal_name", "imatch", raw]);
      rules.push([prefix + process + ".number", "imatch", raw]);
      rules.push([prefix + process + ".status", "neq", "arquivado"]);
      const parts = ["number", "object", "manager_name", "inspector_name"].map(
        (key) => key + ".imatch." + term,
      );
      parts.push(vendor + ".not.is.null", process + ".not.is.null");
      if (!amendment) groups.push([parts.join(",")]);
      else {
        groups.push([parts.join(","), parent]);
        const kinds = Object.keys(ROTULOS_TIPO_ADITIVO).filter((key) =>
          fold(ROTULOS_TIPO_ADITIVO[key] ?? "").includes(part),
        );
        const values = ["number.imatch." + term, "notes.imatch." + term, parent + ".not.is.null"];
        if (kinds.length) values.push("kind.in.(" + kinds.join(",") + ")");
        groups.push([values.join(",")]);
      }
    });
  }

  const excludeIds = (filter.excludeIds ?? []).filter((id) => /^[A-Za-z0-9-]+$/.test(id));
  if (excludeIds.length > 0) {
    rules.push(["id", "not.in", `(${excludeIds.map((id) => `"${id}"`).join(",")})`]);
  }

  const query = db
    .from(filter.table)
    .select(fields.join(","), { count: "exact" })
    .eq("tenant_id", tenant);
  for (const [field, operator, value] of rules) query.filter(field, operator, value);
  for (const [group, table] of groups) {
    if (table) query.or(group, { referencedTable: table });
    else query.or(group);
  }
  const { data, error, count } = await query
    .order(order, { ascending })
    .order("id", { ascending })
    .range(start, start + size - 1)
    .abortSignal(signal);
  if (error) throw error;
  if (count == null) throw new Error("Não foi possível contar os registros.");
  const ids = data.map((row: unknown) => {
    if (!row || typeof row !== "object" || !("id" in row) || typeof row.id !== "string") {
      throw new Error("Identificador inválido.");
    }
    return row.id;
  });
  return { ids, count };
}

export function useServerPage<T extends { id: string }>(
  source: readonly T[],
  tenantId: string | undefined,
  userId: string | undefined,
  input: string,
  filter: Filter,
) {
  const [search, setSearch] = useState(input.trim());
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input.trim()), 220);
    return () => clearTimeout(timer);
  }, [input]);
  const pending = search !== input.trim();
  const request = {
    tenant: tenantId ?? "",
    user: userId ?? "",
    filter,
    search,
    today: new Date().toLocaleDateString("sv-SE"),
  };
  const index = useMemo(() => new Map(source.map((row) => [row.id, row])), [source]);
  function resolve(ids: string[]) {
    return ids.map((id) => {
      const row = index.get(id);
      if (!row) throw new Error("A lista mudou. Atualize os registros.");
      return row;
    });
  }
  const scope = JSON.stringify(request);
  const [cursor, setCursor] = useState({ scope, page: 1 });
  const page = cursor.scope === scope ? cursor.page : 1;
  const start = (page - 1) * pageSize;
  const enabled = Boolean(tenantId && userId && !pending);
  const query = useQuery({
    queryKey: ["server-page", request, page],
    enabled,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const result = await readPage(request, start, pageSize, signal);
      return { rows: resolve(result.ids), total: result.count };
    },
  });
  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (scope !== cursor.scope) setCursor({ scope, page: 1 });
    else if (query.data && page > totalPages) setCursor({ scope, page: totalPages });
  }, [cursor.scope, scope, page, totalPages, query.data]);

  async function exportRows(signal: AbortSignal) {
    if (!enabled || !query.data) throw new Error("Aguarde a consulta.");
    if (total <= pageSize) return query.data.rows;
    const ids = new Set<string>();
    for (let offset = 0; offset < total; offset += 500) {
      const batch = await readPage(request, offset, 500, signal);
      if (batch.count !== total) throw new Error("A lista mudou. Atualize os registros.");
      for (const id of batch.ids) ids.add(id);
    }
    if (ids.size !== total) throw new Error("A lista mudou. Atualize os registros.");
    return resolve([...ids]);
  }

  return {
    rows: enabled ? (query.data?.rows ?? []) : [],
    total,
    page,
    start: total ? start + 1 : 0,
    end: Math.min(start + pageSize, total),
    totalPages,
    setPage: (next: number) => setCursor({ scope, page: next }),
    isError: query.isError,
    isLoading: pending || query.isLoading,
    exportRows,
  };
}
