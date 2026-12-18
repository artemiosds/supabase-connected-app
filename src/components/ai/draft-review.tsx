import { useState } from "react";
import { Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export function DraftReview({
  content,
  download,
}: {
  content: string;
  download: (text: string, format: "docx" | "pdf") => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(content);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const ready = checked && !!text.trim() && !busy;

  async function exportDraft(format: "docx" | "pdf") {
    if (!ready) return;
    setBusy(true);
    try {
      await download(text.trim(), format);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 border-t pt-3">
      <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>
        Revisar e exportar
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Revisar rascunho da IA</DialogTitle>
            <DialogDescription>
              Confira fontes, valores, datas e normas. As edições são locais e se perdem ao encerrar
              a conversa. A exportação não aprova, assina ou altera o registro.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            aria-label="Texto para revisão"
            className="h-[42dvh] resize-y"
            value={text}
            disabled={busy}
            onChange={(event) => {
              setText(event.target.value);
              setChecked(false);
            }}
          />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={checked}
              disabled={busy || !text.trim()}
              onChange={(event) => setChecked(event.target.checked)}
            />
            Conferi o conteúdo desta versão do rascunho
          </label>
          <DialogFooter className="primus-form-footer">
            <Button
              type="button"
              variant="outline"
              disabled={!ready}
              onClick={() => void exportDraft("docx")}
            >
              <FileText aria-hidden />
              Baixar DOCX timbrado
            </Button>
            <Button type="button" disabled={!ready} onClick={() => void exportDraft("pdf")}>
              <Download aria-hidden />
              Baixar PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
