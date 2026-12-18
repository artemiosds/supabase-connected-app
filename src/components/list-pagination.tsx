import { ChevronsLeft, ChevronsRight } from "lucide-react";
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
      className="grid grid-cols-[auto_1fr_1fr_auto] items-center gap-2 sm:grid-cols-[auto_auto_1fr_auto_auto]"
    >
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-10"
        aria-label="Primeira página"
        title="Primeira página"
        disabled={pagination.page === 1}
        onClick={() => pagination.setPage(1)}
      >
        <ChevronsLeft aria-hidden />
      </Button>
      <Button
        type="button"
        size="sm"
        className="h-10"
        variant="outline"
        disabled={pagination.page === 1}
        onClick={() => pagination.setPage(pagination.page - 1)}
      >
        Anterior
      </Button>
      <p
        className="col-span-4 row-start-1 text-center text-sm text-muted-foreground sm:col-span-1 sm:col-start-3 sm:row-start-auto"
        aria-live="polite"
        aria-atomic="true"
      >
        Página {pagination.page} de {pagination.totalPages} · Registros {pagination.start}–
        {pagination.end}
      </p>
      <Button
        type="button"
        size="sm"
        className="h-10"
        variant="outline"
        disabled={pagination.page === pagination.totalPages}
        onClick={() => pagination.setPage(pagination.page + 1)}
      >
        Próxima
      </Button>
      <Button
        type="button"
        variant="outline"
        size="icon"
        className="size-10"
        aria-label="Última página"
        title="Última página"
        disabled={pagination.page === pagination.totalPages}
        onClick={() => pagination.setPage(pagination.totalPages)}
      >
        <ChevronsRight aria-hidden />
      </Button>
    </nav>
  );
}
