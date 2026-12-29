import { FlaskConical } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

/**
 * Alternância reutilizável com aviso de quantidade oculta.
 * Não ocupa espaço quando não há dado de teste na tela.
 */
export function TestDataVisibilityToggle({
  showTestData,
  onShowTestDataChange,
  hiddenCount,
  className,
}: {
  showTestData: boolean;
  onShowTestDataChange: (show: boolean) => void;
  /** Quantidade de registros de teste segregados nesta tela. */
  hiddenCount: number;
  className?: string;
}) {
  if (hiddenCount === 0 && !showTestData) return null;
  return (
    <div
      className={cn(
        "flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-dashed bg-muted/20 px-3 py-2",
        className,
      )}
    >
      <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
        <FlaskConical className="size-4 shrink-0" aria-hidden />
        {showTestData
          ? `Mostrando ${hiddenCount} registro(s) de teste nesta tela.`
          : `${hiddenCount} registro(s) de teste oculto(s) nesta tela.`}
      </span>
      <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium">
        <Switch
          checked={showTestData}
          onCheckedChange={onShowTestDataChange}
          aria-label="Mostrar dados de teste"
        />
        Mostrar dados de teste
      </label>
    </div>
  );
}
