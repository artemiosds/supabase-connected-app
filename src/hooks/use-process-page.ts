import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { db, carregarTodasAsPaginas } from "@/lib/db";
import { ETAPAS, type EtapaId } from "@/lib/contratacao";

const stages = ETAPAS.map((stage) => stage.id);
const pageSize = 25;

type Filters = {
  status: string;
  stage: string;
  modality: string;
  search: string;
};

export function processSearch(search: string) {
  const term = search.trim().replace(/[.*+?^${}()[\]|\\]/g, "\\$&");
  return ["number", "title", "description", "requesting_unit", "responsible_name"]
    .map((field) => `${field}.imatch.${JSON.stringify(term)}`)
    .join(",");
}

function selectProcesses(tenant: string, filters: Filters) {
  const query = db
    .from("procurement_processes")
    .select(
      "id,number,title,modality,stage,status,priority,requesting_unit,responsible_name,estimated_value,due_date,process_items(stage,is_done)",
      { count: "exact" },
    )
    .eq("tenant_id", tenant)
    .neq("status", "arquivado")
    .in("stage", stages);
  if (filters.status === "concluido") query.eq("status", "concluido");
  if (filters.status === "em_andamento") query.neq("status", "concluido");
  if (filters.stage !== "todas") query.eq("stage", filters.stage);
  if (filters.modality !== "todas") query.eq("modality", filters.modality);
  if (filters.search) query.or(processSearch(filters.search));
  return query.order("created_at", { ascending: false }).order("id", { ascending: false });
}

export function processProgress(items: readonly { stage: string; is_done: boolean }[]) {
  const valid = items.filter((item) => stages.some((stage) => stage === item.stage));
  if (!valid.length) return 0;
  const done = valid.filter((item) => item.is_done).length;
  return Math.round((100 * done) / valid.length);
}

type WithChecklist = { stage: string; process_items: { stage: string; is_done: boolean }[] };

function summarize<T extends WithChecklist>(row: T) {
  const { process_items, ...fields } = row;
  return { ...fields, stage: row.stage as EtapaId, progress: processProgress(process_items) };
}

export type ProcessSummary = Awaited<ReturnType<typeof loadPage>>["rows"][number];

async function loadPage(tenant: string, filters: Filters, page: number, signal: AbortSignal) {
  const start = (page - 1) * pageSize;
  const { data, count, error } = await selectProcesses(tenant, filters)
    .range(start, start + pageSize - 1)
    .abortSignal(signal);
  if (error) throw error;
  return { rows: data.map((row) => summarize(row)), total: count ?? 0 };
}

export async function processCounts(tenant: string) {
  async function count(status?: string) {
    const query = db
      .from("procurement_processes")
      .select("id", { count: "exact", head: true })
      .eq("tenant_id", tenant)
      .neq("status", "arquivado")
      .in("stage", stages);
    if (status) query.eq("status", status);
    const result = await query;
    if (result.error) throw result.error;
    return result.count ?? 0;
  }
  const [total, active, done] = await Promise.all([
    count(),
    count("em_andamento"),
    count("concluido"),
  ]);
  return { total, active, done };
}

export function useProcessPage(tenant: string, user: string, input: Filters, revision: number) {
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setSearch(input.search.trim()), 250);
    return () => clearTimeout(timer);
  }, [input.search]);
  const filters = { ...input, search };
  const scope = JSON.stringify([tenant, user, filters]);
  const [cursor, setCursor] = useState({ scope, page: 1 });
  const page = cursor.scope === scope ? cursor.page : 1;
  const pending = search !== input.search.trim();
  const query = useQuery({
    queryKey: ["process-page", tenant, user, filters, page, revision],
    enabled: Boolean(tenant && user && revision > 0 && !pending),
    queryFn: ({ signal }) => loadPage(tenant, filters, page, signal),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const total = query.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (cursor.scope !== scope) setCursor({ scope, page: 1 });
    else if (query.data && page > totalPages) setCursor({ scope, page: totalPages });
  }, [cursor.scope, scope, page, totalPages, query.data]);

  async function exportRows(signal: AbortSignal) {
    if (total <= pageSize && query.data) return query.data.rows;
    const result = await carregarTodasAsPaginas<ProcessSummary>(async (from, to) => {
      const response = await selectProcesses(tenant, filters).range(from, to).abortSignal(signal);
      if (response.error) throw response.error;
      return { data: response.data.map((row) => summarize(row)), error: null };
    });
    if (result.length !== total || new Set(result.map((row) => row.id)).size !== total) {
      throw new Error("A lista mudou. Atualize os processos antes de exportar.");
    }
    return result;
  }

  return {
    query,
    pending,
    total,
    exportRows,
    pagination: {
      page,
      totalPages,
      start: (page - 1) * pageSize + 1,
      end: Math.min(total, page * pageSize),
      setPage: (next: number) => setCursor({ scope, page: next }),
    },
  };
}
