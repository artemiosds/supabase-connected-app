import { useEffect, useRef, useState } from "react";
import { ChevronDown, Download, FileSpreadsheet, FileText, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  exportarCsv,
  imprimirRelatorio,
  type CsvColumn,
  type PrintReportOptions,
} from "@/lib/csv-export";
import { exportarXlsx } from "@/lib/xlsx-export";

type ExportGroup<Row> = {
  label?: string;
  title: string;
  filename: string;
  columns: readonly CsvColumn<Row>[];
  rows: readonly Row[];
  loadRows?: (signal: AbortSignal) => Promise<readonly Row[]>;
  disabled?: boolean;
  /** Cabeçalho profissional da impressão deste grupo (filtros/totais/notas). */
  printOptions?: PrintReportOptions;
};

/** Um único ponto de exportação por tela, com formato/escopo no menu. */
export function ReportExportActions<Row>(
  props: ExportGroup<Row> & {
    groups?: readonly ExportGroup<never>[];
    onExportPdfOfficial?: () => Promise<void> | void;
    /** Exportações distintas do mesmo escopo, no mesmo menu (ex.: PDF consolidado). */
    extraActions?: readonly { label: string; disabled?: boolean; onSelect: () => void }[];
    pdfOfficialLabel?: string;
    gerandoPdfOfficial?: boolean;
  },
) {
  const [exportando, setExportando] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const groups = [props, ...(props.groups ?? [])] as ExportGroup<never>[];
  const allDisabled =
    groups.every((group) => group.disabled || group.rows.length === 0) &&
    !(props.extraActions ?? []).some((action) => !action.disabled);

  async function exportar(group: ExportGroup<never>, tipo: "csv" | "xlsx" | "print") {
    if (pending.current) return;
    const target = tipo === "print" && group.loadRows ? window.open("", "_blank") : null;
    if (tipo === "print" && group.loadRows && !target) {
      toast.error("Permita pop-ups para imprimir o relatório.");
      return;
    }
    if (target) target.opener = null;
    const controller = new AbortController();
    pending.current = controller;
    setExportando(true);
    try {
      const rows = group.loadRows ? await group.loadRows(controller.signal) : group.rows;
      controller.signal.throwIfAborted();
      if (tipo === "csv") exportarCsv(group.filename, group.columns, rows);
      else if (tipo === "xlsx") await exportarXlsx(group.filename, group.columns, rows);
      else if (
        !imprimirRelatorio(
          group.title,
          group.columns,
          rows,
          target ?? undefined,
          group.printOptions,
        )
      ) {
        toast.error("Permita pop-ups para imprimir o relatório.");
      }
    } catch (error) {
      target?.close();
      if (!controller.signal.aborted) {
        toast.error(error instanceof Error ? error.message : "Não foi possível gerar o relatório.");
      }
    } finally {
      pending.current = null;
      setExportando(false);
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={allDisabled || exportando || props.gerandoPdfOfficial}
          aria-label="Exportar relatório"
        >
          {exportando || props.gerandoPdfOfficial ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <Download className="h-4 w-4" aria-hidden />
          )}
          Exportar <ChevronDown className="h-4 w-4" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        {groups.map((group, index) => (
          <div key={`${group.filename}-${index}`}>
            {index > 0 && <DropdownMenuSeparator />}
            {groups.length > 1 && (
              <DropdownMenuLabel>{group.label ?? group.title}</DropdownMenuLabel>
            )}
            <DropdownMenuItem
              disabled={group.disabled || group.rows.length === 0}
              onSelect={() => void exportar(group, "xlsx")}
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden /> Excel (.xlsx)
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={group.disabled || group.rows.length === 0}
              onSelect={() => void exportar(group, "csv")}
            >
              <Download className="h-4 w-4" aria-hidden /> CSV
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={group.disabled || group.rows.length === 0}
              onSelect={() => void exportar(group, "print")}
            >
              <Printer className="h-4 w-4" aria-hidden /> Imprimir tabela / salvar PDF
            </DropdownMenuItem>
          </div>
        ))}
        {(props.extraActions ?? []).length > 0 && (
          <>
            <DropdownMenuSeparator />
            {(props.extraActions ?? []).map((action) => (
              <DropdownMenuItem
                key={action.label}
                disabled={action.disabled ?? false}
                onSelect={action.onSelect}
              >
                <FileText className="h-4 w-4" aria-hidden />
                {action.label}
              </DropdownMenuItem>
            ))}
          </>
        )}
        {props.onExportPdfOfficial && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              disabled={props.disabled || props.rows.length === 0}
              onSelect={() => void props.onExportPdfOfficial!()}
            >
              <FileText className="h-4 w-4" aria-hidden />
              {props.pdfOfficialLabel ?? "PDF oficial"}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
