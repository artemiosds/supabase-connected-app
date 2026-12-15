import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { paginateRows } from "@/lib/paginate-rows";

export function useListPagination<T>(rows: readonly T[], scope: string, pageSize = 25) {
  const [state, setState] = useState({ scope, page: 1 });
  const result = paginateRows(rows, state.scope === scope ? state.page : 1, pageSize);
  useEffect(() => {
    setState((current) =>
      current.scope === scope && current.page === result.page
        ? current
        : { scope, page: result.page },
    );
  }, [scope, result.page]);
  return {
    ...result,
    setPage: (page: number) => setState({ scope, page }),
  };
}

type Pagination = {
  page: number;
  totalPages: number;
  start: number;
  end: number;
  setPage: (page: number) => void;
};

export function ListPagination({ pagination, label }: { pagination: Pagination; label: string }) {
  if (pagination.totalPages <= 1) return null;
  return (
    <nav
      aria-label={`Paginação: ${label}`}
      className="flex flex-wrap items-center justify-between gap-2"
    >
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pagination.page === 1}
        onClick={() => pagination.setPage(pagination.page - 1)}
      >
        Anterior
      </Button>
      <p className="text-center text-sm text-muted-foreground" aria-live="polite">
        Página {pagination.page} de {pagination.totalPages} · Registros {pagination.start}–
        {pagination.end}
      </p>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pagination.page === pagination.totalPages}
        onClick={() => pagination.setPage(pagination.page + 1)}
      >
        Próxima
      </Button>
    </nav>
  );
}
