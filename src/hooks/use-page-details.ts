import { useQuery } from "@tanstack/react-query";

type VersionedRow = { id: string; updated_at: string };

export function usePageDetails<T extends VersionedRow>({
  resource,
  tenantId,
  userId,
  rows,
  selected,
  read,
}: {
  resource: string;
  tenantId: string | undefined;
  userId: string | undefined;
  rows: readonly VersionedRow[];
  selected: VersionedRow | undefined;
  read: (
    tenant: string,
    ids: string[],
    signal: AbortSignal,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>;
}) {
  const targets =
    selected && !rows.some((row) => row.id === selected.id) ? [...rows, selected] : rows;
  const versions = targets.map(({ id, updated_at }) => [id, updated_at]);
  return useQuery({
    queryKey: ["page-details", resource, tenantId, userId, versions],
    enabled: Boolean(tenantId && userId && targets.length),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      if (!tenantId || !userId) throw new Error("Sessão indisponível.");
      const { data, error } = await read(
        tenantId,
        targets.map((row) => row.id),
        signal,
      );
      if (error) throw error;
      const byId = new Map(data?.map((row) => [row.id, row]));
      for (const row of targets) {
        const current = byId.get(row.id);
        if (!current || current.updated_at !== row.updated_at) {
          throw new Error("A lista mudou. Atualize os registros.");
        }
      }
      return byId;
    },
  });
}
