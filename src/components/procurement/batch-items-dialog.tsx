import { useMemo, useRef, useState } from "react";
import { ListPagination, useListPagination } from "@/components/list-pagination";
import { institutionalAddress } from "@/lib/institutional-address";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useTenant } from "@/hooks/use-tenant";
import { useAuth } from "@/hooks/use-auth";
import { db } from "@/lib/db";
import { formatarMoeda } from "@/lib/contratacao";
import { parsePastedItems } from "@/lib/procurement-items-parser";
import type { TablesInsert } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Table,
  TableHeader,
  TableBody,
  TableHead,
  TableRow,
  TableCell,
} from "@/components/ui/table";

type Props = {
  tenantId: string;
  processId: string;
  userId: string;
  canCreate?: boolean;
  onSaved: () => Promise<void>;
};
const template =
  "\uFEFFDescrição;Unidade;Quantidade;Preço;Especificação técnica;Local de entrega\n";
const MAX_IMPORT_BYTES = 1024 * 1024;
type Insert = TablesInsert<"procurement_items">;
const unitPriceFormat = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 2,
  maximumFractionDigits: 4,
});

export function BatchItemsDialog({
  tenantId,
  processId,
  userId,
  canCreate = true,
  onSaved,
}: Props) {
  const { selecionado } = useTenant();
  const { session } = useAuth();
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState("");
  const [readingFile, setReadingFile] = useState(false);
  const fileRequest = useRef(0);
  const [delivery, setDelivery] = useState("");
  const [onlyInvalid, setOnlyInvalid] = useState(false);
  const [loadingAddress, setLoadingAddress] = useState(false);
  const deliveryRevision = useRef(0);
  const deliveryRef = useRef(delivery);
  deliveryRef.current = delivery;
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<Insert[] | null>(null);
  const [message, setMessage] = useState("");
  const lock = useRef(false);
  const scope = useRef({ tenantId: selecionado?.id, userId: session?.user.id, processId });
  scope.current = { tenantId: selecionado?.id, userId: session?.user.id, processId };
  const previews = useMemo(() => parsePastedItems(raw, delivery), [raw, delivery]);
  const valid = previews.filter((row) => row.isValid);
  const displayed = onlyInvalid ? previews.filter((row) => !row.isValid) : previews;
  const pagination = useListPagination(
    displayed,
    JSON.stringify([tenantId, userId, processId, raw, delivery, onlyInvalid]),
  );
  const total = valid.reduce((sum, row) => sum + (row.estimated_total ?? 0), 0);
  const missingPrices = valid.filter((row) => row.estimated_total === null).length;
  const inScope = () =>
    scope.current.tenantId === tenantId &&
    scope.current.userId === userId &&
    scope.current.processId === processId;
  async function suggestDelivery() {
    if (!canCreate || !inScope() || deliveryRef.current.trim() || loadingAddress || pending) return;
    const revision = deliveryRevision.current;
    setLoadingAddress(true);
    try {
      const { data, error } = await db
        .from("tenants")
        .select("street,municipality,state")
        .eq("id", tenantId)
        .maybeSingle();
      if (!inScope() || deliveryRevision.current !== revision || deliveryRef.current.trim()) return;
      if (error) throw error;
      const address = institutionalAddress(data);
      if (!address) {
        setMessage("O endereço institucional ainda não está completo.");
        return;
      }
      setDelivery(address);
      setMessage("");
    } catch {
      if (inScope()) setMessage("Não foi possível consultar o endereço institucional.");
    } finally {
      setLoadingAddress(false);
    }
  }

  async function importFile(file: File) {
    if (!canCreate || !inScope() || lock.current || pending || readingFile) return;
    if (!/\.(csv|tsv|txt)$/i.test(file.name) || file.size > MAX_IMPORT_BYTES) {
      setMessage("Selecione um arquivo CSV, TSV ou TXT de até 1 MB.");
      return;
    }
    if (raw.trim() && !window.confirm("Substituir as linhas atuais pelo arquivo selecionado?"))
      return;
    const request = ++fileRequest.current;
    setReadingFile(true);
    setMessage("");
    try {
      const bytes = await file.arrayBuffer();
      const content = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (request !== fileRequest.current || !inScope()) return;
      if (!content.trim() || content.includes("\u0000")) {
        throw new Error("Arquivo vazio ou inválido.");
      }
      setRaw(content);
    } catch {
      if (request === fileRequest.current && inScope()) {
        setMessage("Não foi possível ler o arquivo. Exporte a planilha como CSV UTF-8.");
      }
    } finally {
      if (request === fileRequest.current) setReadingFile(false);
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([template], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "primus-modelo-itens.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  async function save() {
    if (
      lock.current ||
      readingFile ||
      loadingAddress ||
      !canCreate ||
      !inScope() ||
      (!pending && (!valid.length || valid.length !== previews.length))
    )
      return;
    lock.current = true;
    setSaving(true);
    setMessage("");
    let rows = pending;
    try {
      const access = await db.rpc("get_document_capabilities", { p_tenant_id: tenantId });
      if (access.error || !access.data?.[0]?.can_create)
        throw new Error("Seu perfil não permite cadastrar itens nesta Secretaria.");
      const parent = await db
        .from("procurement_processes")
        .select("id,status")
        .eq("tenant_id", tenantId)
        .eq("id", processId)
        .single();
      if (parent.error || !parent.data) throw new Error("Processo indisponível nesta Secretaria.");
      if (["concluido", "arquivado"].includes(parent.data.status))
        throw new Error("O processo está concluído ou arquivado.");
      if (!inScope()) return;
      if (!rows)
        rows = valid.map((row) => ({
          id: crypto.randomUUID(),
          tenant_id: tenantId,
          process_id: processId,
          line_number: 1,
          description: row.description,
          technical_specification: row.technical_specification || null,
          unit: row.unit,
          quantity: row.quantity,
          estimated_unit_price: row.estimated_unit_price,
          delivery_location: row.delivery_location || null,
          created_by: userId,
          updated_by: userId,
        }));
      const existing = await db
        .from("procurement_items")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("process_id", processId)
        .in(
          "id",
          rows.map((row) => row.id!),
        );
      if (existing.error)
        throw new Error(
          "Não foi possível conferir a gravação anterior. Tente verificar novamente.",
        );
      let complete = existing.data.length === rows.length;
      if (existing.data.length && !complete)
        throw new Error(
          "A conferência retornou parte do lote. Reabra o processo antes de continuar.",
        );
      for (let attempt = 0; !complete && attempt < 3; attempt++) {
        const last = await db
          .from("procurement_items")
          .select("line_number")
          .eq("tenant_id", tenantId)
          .eq("process_id", processId)
          .order("line_number", { ascending: false })
          .limit(1);
        if (last.error) throw new Error(last.error.message);
        const start = last.data[0]?.line_number ?? 0;
        if (start + rows.length > 99999)
          throw new Error("A numeração do processo excederia o limite de 99.999.");
        rows = rows.map((row, index) => ({ ...row, line_number: start + index + 1 }));
        if (!inScope()) return;
        setPending(rows);
        const result = await db.from("procurement_items").insert(rows);
        if (!result.error) {
          complete = true;
          break;
        }
        if (result.error.code === "23505") {
          const confirmed = await db
            .from("procurement_items")
            .select("id")
            .eq("tenant_id", tenantId)
            .eq("process_id", processId)
            .in(
              "id",
              rows.map((row) => row.id!),
            );
          if (confirmed.error)
            throw new Error("Não foi possível conferir o lote. Verifique a gravação novamente.");
          if (confirmed.data.length === rows.length) {
            complete = true;
            break;
          }
          if (confirmed.data.length)
            throw new Error(
              "A conferência retornou parte do lote. Reabra o processo antes de continuar.",
            );
          // A different insert reserved the same line numbers. Our statement rolled back.
          if (attempt === 2) {
            setPending(null);
            throw new Error("Outro profissional está cadastrando itens. Tente salvar novamente.");
          }
          continue;
        }
        if (result.error.code && /^\d|^P/.test(result.error.code)) setPending(null);
        throw new Error(
          result.error.message ||
            "Resultado do envio incerto. Verifique a gravação antes de reenviar.",
        );
      }
      if (complete && inScope()) {
        setPending(null);
        setRaw("");
        setOpen(false);
        toast.success(rows.length + " itens inseridos no processo.");
        try {
          await onSaved();
        } catch {
          toast.info("Os itens foram gravados. Atualize o processo para conferir a lista.");
        }
      }
    } catch (error) {
      if (inScope())
        setMessage(error instanceof Error ? error.message : "Não foi possível gravar o lote.");
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!saving && !readingFile && !loadingAddress) {
          setOpen(value);
          setMessage("");
        }
      }}
    >
      <Button type="button" variant="outline" disabled={!canCreate} onClick={() => setOpen(true)}>
        <FileSpreadsheet className="h-4 w-4" />
        Importar Planilha
      </Button>
      <DialogContent
        className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl"
        onEscapeKeyDown={(event) => {
          if (saving || readingFile || loadingAddress) event.preventDefault();
        }}
        onInteractOutside={(event) => {
          if (saving || readingFile || loadingAddress) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Importar itens em lote</DialogTitle>
          <DialogDescription>
            Confira as linhas antes de gravar. Ordem sem cabeçalho: Descrição, Unidade, Quantidade e
            Preço. Separe por TAB, ponto-e-vírgula ou CSV entre aspas.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="batch-delivery">Local de entrega padrão</Label>
          <Input
            id="batch-delivery"
            value={delivery}
            disabled={saving || readingFile || !!pending}
            onChange={(e) => {
              deliveryRevision.current += 1;
              deliveryRef.current = e.target.value;
              setDelivery(e.target.value);
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              saving ||
              readingFile ||
              loadingAddress ||
              !!pending ||
              !canCreate ||
              !!delivery.trim()
            }
            onClick={() => void suggestDelivery()}
          >
            {loadingAddress ? "Consultando endereço…" : "Sugerir endereço da Secretaria"}
          </Button>
          <p className="text-xs text-muted-foreground">
            Confira se o endereço institucional corresponde ao local real de entrega. Endereços
            específicos da planilha prevalecem.
          </p>
        </div>
        <div className="space-y-2">
          <Label htmlFor="batch-paste">Itens da planilha</Label>
          <Textarea
            id="batch-paste"
            rows={7}
            value={raw}
            disabled={saving || readingFile || !!pending}
            onChange={(e) => setRaw(e.target.value)}
            placeholder="Cole aqui as linhas do Excel ou Google Sheets (Ex: Amoxicilina 500mg [TAB] COMPRIMIDO [TAB] 5000 [TAB] 0,45)"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="batch-file">Ou selecionar arquivo CSV, TSV ou TXT</Label>
          <Input
            id="batch-file"
            type="file"
            accept=".csv,.tsv,.txt"
            disabled={saving || readingFile || !!pending || !canCreate}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (file) void importFile(file);
            }}
          />
          {readingFile && <p role="status">Lendo arquivo local…</p>}
          <Button type="button" variant="outline" size="sm" onClick={downloadTemplate}>
            Baixar modelo CSV vazio
          </Button>
          <p className="text-xs text-muted-foreground">
            Exporte sua planilha como CSV UTF-8 (até 1 MB). Confira a prévia antes de gravar.
          </p>
        </div>
        {!!previews.length && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm" aria-live="polite">
                {previews.length} linhas · {previews.length - valid.length} inválidas
              </p>
              <Button
                type="button"
                size="sm"
                variant={onlyInvalid ? "secondary" : "outline"}
                aria-pressed={onlyInvalid}
                onClick={() => setOnlyInvalid((value) => !value)}
              >
                {onlyInvalid ? "Mostrar todas as linhas" : "Mostrar somente inválidas"}
              </Button>
            </div>
            {onlyInvalid && !displayed.length && (
              <p className="text-sm text-muted-foreground">Nenhuma linha inválida.</p>
            )}
            <div className="overflow-x-auto rounded border">
              <Table>
                <TableHeader>
                  <TableRow>
                    {[
                      "Linha",
                      "Descrição",
                      "Unidade",
                      "Qtd",
                      "Preço unit. (R$)",
                      "Subtotal (R$)",
                    ].map((label) => (
                      <TableHead key={label}>{label}</TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagination.rows.map((row) => (
                    <TableRow
                      key={row.sourceLine}
                      className={row.isValid ? "" : "bg-destructive/10 text-foreground"}
                    >
                      <TableCell>{row.sourceLine}</TableCell>
                      <TableCell className="min-w-48 whitespace-normal">
                        {row.description || "Descrição vazia"}
                        {row.erros.map((error) => (
                          <p key={error} className="text-xs" role="alert">
                            {error}
                          </p>
                        ))}
                      </TableCell>
                      <TableCell>{row.unit}</TableCell>
                      <TableCell>
                        {Number.isFinite(row.quantity)
                          ? row.quantity.toLocaleString("pt-BR", { maximumFractionDigits: 4 })
                          : "Inválida"}
                      </TableCell>
                      <TableCell>
                        {row.estimated_unit_price === null
                          ? "Não informado"
                          : Number.isFinite(row.estimated_unit_price)
                            ? unitPriceFormat.format(row.estimated_unit_price)
                            : "Inválido"}
                      </TableCell>
                      <TableCell>
                        {row.estimated_total === null
                          ? "Não informado"
                          : Number.isFinite(row.estimated_total)
                            ? formatarMoeda(row.estimated_total)
                            : "Inválido"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <ListPagination pagination={pagination} label="Prévia da importação" />
          </div>
        )}
        <div className="flex flex-wrap justify-between gap-3 rounded border p-3">
          <Badge variant="outline">{valid.length} itens válidos</Badge>
          <p className="font-semibold">
            {missingPrices ? "Valor parcial informado" : "Valor total previsto da contratação"}:{" "}
            {formatarMoeda(total)}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">Valor referente aos itens desta importação.</p>
        {missingPrices > 0 && (
          <p className="text-sm">
            {missingPrices} item(ns) sem preço estimado. O total completo depende desses valores.
          </p>
        )}
        {valid.length !== previews.length && (
          <p className="text-sm text-destructive">
            Corrija todas as linhas inválidas antes de salvar o lote.
          </p>
        )}
        {message && (
          <p role="alert" className="text-sm text-destructive">
            {message}
          </p>
        )}
        {pending && !saving && (
          <p role="status" className="text-sm">
            Confira o resultado do envio com o botão abaixo antes de alterar o lote.
          </p>
        )}
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={saving || readingFile || loadingAddress}
            onClick={() => setOpen(false)}
          >
            Cancelar
          </Button>
          <Button
            type="button"
            disabled={
              saving ||
              readingFile ||
              loadingAddress ||
              !canCreate ||
              !valid.length ||
              valid.length !== previews.length
            }
            onClick={() => void save()}
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {pending && !saving
              ? "Verificar gravação"
              : "Salvar " + valid.length + " Itens no Processo"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
