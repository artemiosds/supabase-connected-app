import { useEffect, useRef, useState } from "react";
import { Download, FileSpreadsheet, FileText, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { exportarCsv, imprimirRelatorio, type CsvColumn } from "@/lib/csv-export";
import { exportarXlsx } from "@/lib/xlsx-export";

export function ReportExportActions<Row>(props: {
  title: string;
  filename: string;
  columns: readonly CsvColumn<Row>[];
  rows: readonly Row[];
  loadRows?: (signal: AbortSignal) => Promise<readonly Row[]>;
  disabled?: boolean;
  onExportPdfOfficial?: () => Promise<void> | void;
  pdfOfficialLabel?: string;
  gerandoPdfOfficial?: boolean;
}) {
  const [exportando, setExportando] = useState(false);

  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function exportar(tipo: "csv" | "xlsx" | "print") {
    if (pending.current) return;
    const target = tipo === "print" && props.loadRows ? window.open("", "_blank") : null;
    if (tipo === "print" && props.loadRows && !target) {
      toast.error("Permita pop-ups para imprimir o relatório.");
      return;
    }
    if (target) target.opener = null;
    const controller = new AbortController();
    pending.current = controller;
    setExportando(true);
    try {
      const rows = props.loadRows ? await props.loadRows(controller.signal) : props.rows;
      controller.signal.throwIfAborted();
      if (tipo === "csv") exportarCsv(props.filename, props.columns, rows);
      else if (tipo === "xlsx") await exportarXlsx(props.filename, props.columns, rows);
      else if (!imprimirRelatorio(props.title, props.columns, rows, target ?? undefined)) {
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
    <div className="grid w-full min-w-0 gap-2 sm:flex sm:w-auto sm:flex-wrap">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={props.disabled || props.rows.length === 0 || exportando}
        onClick={() => void exportar("csv")}
      >
        <Download className="h-4 w-4" aria-hidden /> Baixar CSV
      </Button>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={props.disabled || props.rows.length === 0 || exportando}
        onClick={() => void exportar("xlsx")}
      >
        {exportando ? (
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
        ) : (
          <FileSpreadsheet className="h-4 w-4" aria-hidden />
        )}
        Baixar Excel (.xlsx)
      </Button>
      {props.onExportPdfOfficial && (
        <Button
          type="button"
          size="sm"
          variant="default"
          disabled={
            props.disabled || props.rows.length === 0 || props.gerandoPdfOfficial || exportando
          }
          onClick={() => void props.onExportPdfOfficial!()}
        >
          {props.gerandoPdfOfficial ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <FileText className="h-4 w-4" aria-hidden />
          )}
          {props.pdfOfficialLabel ?? "Baixar PDF Oficial"}
        </Button>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={props.disabled || props.rows.length === 0 || exportando}
        onClick={() => void exportar("print")}
      >
        <Printer className="h-4 w-4" aria-hidden /> Imprimir / salvar PDF
      </Button>
    </div>
  );
}
