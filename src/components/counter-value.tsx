import { Skeleton } from "@/components/ui/skeleton";

/** Loading, erro e zero real são estados visuais distintos. */
export function CounterValue({
  value,
  loading = false,
  error = false,
  suffix = "",
}: {
  value: number | string;
  loading?: boolean;
  error?: boolean;
  suffix?: string;
}) {
  if (loading)
    return (
      <Skeleton
        className="inline-block h-4 w-8 align-middle"
        aria-label="Carregando contador"
        role="status"
      />
    );
  if (error)
    return (
      <span className="text-destructive" title="Erro ao carregar" aria-label="Erro ao carregar">
        —
      </span>
    );
  return (
    <>
      {value}
      {suffix}
    </>
  );
}
