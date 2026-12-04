import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  FileDown,
  Loader2,
  ThermometerSnowflake,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  avaliarConformidadeGeral,
  validarCadeiaFrio,
  validarValidadeMedicamento,
  type BlocoFinanciamentoFns,
  type CondicaoArmazenamento,
  type DadosTermoRecebimentoSaude,
  type ItemRecebimentoSaude,
  type TipoTermoRecebimento,
} from "@/lib/health-receipt-term-helper";
import { baixarPdfTermoRecebimento } from "@/lib/health-receipt-term-pdf-helper";

export interface HealthReceiptDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenantId?: string | undefined;
  tenantName?: string | undefined;
  contratoNumero: string;
  fornecedorNome: string;
  fornecedorCnpj?: string | undefined;
  ordemNumero?: string | undefined;
  processoNumero?: string | undefined;
  itensIniciais?:
    | Array<{
        description: string;
        unit: string;
        quantity: number;
      }>
    | undefined;
  onConcluir?: ((dados: DadosTermoRecebimentoSaude) => void) | undefined;
}

function getTodayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function getDefaultExpirationIso(): string {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() + 2);
  return date.toISOString().slice(0, 10);
}

function buildInitialItems(
  itensIniciais: HealthReceiptDialogProps["itensIniciais"],
): ItemRecebimentoSaude[] {
  if (!itensIniciais || itensIniciais.length === 0) {
    return [];
  }
  const defaultExp = getDefaultExpirationIso();
  return itensIniciais.map((item, index) => ({
    itemNumber: index + 1,
    description: item.description,
    unit: item.unit,
    quantityOrdered: item.quantity,
    quantityDelivered: item.quantity,
    lotNumber: `LOTE-${String(index + 1).padStart(2, "0")}`,
    expirationDate: defaultExp,
    storageCondition: "ambiente",
    conformsSpecification: true,
  }));
}

export function HealthReceiptDialog({
  open,
  onOpenChange,
  tenantId,
  tenantName,
  contratoNumero,
  fornecedorNome,
  fornecedorCnpj,
  ordemNumero,
  processoNumero,
  itensIniciais,
  onConcluir,
}: HealthReceiptDialogProps) {
  const [termoType, setTermoType] = useState<TipoTermoRecebimento>("provisorio");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [invoiceDate, setInvoiceDate] = useState(getTodayIso);
  const [invoiceTotalValue, setInvoiceTotalValue] = useState("");
  const [healthUnitName, setHealthUnitName] = useState("Almoxarifado Central / FMS");
  const [blockFns, setBlockFns] = useState<BlocoFinanciamentoFns>("Geral");
  const [fiscalName, setFiscalName] = useState("");
  const [fiscalRegistration, setFiscalRegistration] = useState("");
  const [conclusionText, setConclusionText] = useState("");
  const [items, setItems] = useState<ItemRecebimentoSaude[]>(() =>
    buildInitialItems(itensIniciais),
  );
  const [validationError, setValidationError] = useState<string | null>(null);
  const [gerandoPdf, setGerandoPdf] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTermoType("provisorio");
    setInvoiceNumber("");
    setInvoiceDate(getTodayIso());
    setInvoiceTotalValue("");
    setHealthUnitName("Almoxarifado Central / FMS");
    setBlockFns("Geral");
    setFiscalName("");
    setFiscalRegistration("");
    setConclusionText("");
    setItems(buildInitialItems(itensIniciais));
    setValidationError(null);
  }, [open, itensIniciais]);

  const conformidade = useMemo(() => avaliarConformidadeGeral(items), [items]);

  const updateItem = (
    index: number,
    updater: (current: ItemRecebimentoSaude) => ItemRecebimentoSaude,
  ) => {
    setItems((prev) => prev.map((item, idx) => (idx === index ? updater(item) : item)));
  };

  const buildValidatedPayload = (): DadosTermoRecebimentoSaude | null => {
    const nf = invoiceNumber.trim();
    const dtNf = invoiceDate.trim();
    const fiscal = fiscalName.trim();

    if (!nf) {
      setValidationError("Informe o número da Nota Fiscal para emitir o termo.");
      return null;
    }
    if (!dtNf) {
      setValidationError("Informe a data de emissão da Nota Fiscal.");
      return null;
    }
    if (!fiscal) {
      setValidationError("Informe o nome do Fiscal Responsável pelo recebimento.");
      return null;
    }

    setValidationError(null);
    const todayIso = getTodayIso();
    const ano = todayIso.slice(0, 4);
    const prefix = termoType === "provisorio" ? "TRP" : "TRD";
    const parsedValor = Number(invoiceTotalValue.replace(",", "."));
    const totalValue = Number.isFinite(parsedValor) && parsedValor >= 0 ? parsedValor : 0;

    const conclusaoPadrao = conformidade.todosConformes
      ? termoType === "provisorio"
        ? "Recebimento provisório efetuado para posterior verificação definitiva nos termos do art. 140 da Lei nº 14.133/2021."
        : "Recebimento definitivo atestado com plena conformidade física, quantitativa e sanitária, autorizando o prosseguimento para liquidação."
      : `Recebimento registrado com ${conformidade.pendencias.length} pendência(s) técnica(s)/sanitária(s) apontada(s) na conferência.`;

    return {
      termoType,
      termNumber: `${prefix}-${ano}/${String(Date.now()).slice(-4)}`,
      issueDate: todayIso,
      contractNumber: contratoNumero,
      processNumber: processoNumero?.trim() || undefined,
      supplyOrderNumber: ordemNumero?.trim() || undefined,
      supplierName: fornecedorNome,
      supplierCnpj: fornecedorCnpj?.trim() || "Não informado",
      invoiceNumber: nf,
      invoiceDate: dtNf,
      invoiceTotalValue: totalValue,
      healthUnitName: healthUnitName.trim() || "Almoxarifado Central / FMS",
      blockFns,
      items,
      fiscalName: fiscal,
      fiscalRegistration: fiscalRegistration.trim() || "Não informada",
      conclusionText: conclusionText.trim() || conclusaoPadrao,
      isApproved: conformidade.todosConformes,
    };
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const dados = buildValidatedPayload();
    if (!dados) return;

    onConcluir?.(dados);
    toast.success(
      `${termoType === "provisorio" ? "Termo Provisório" : "Termo Definitivo"} emitido com sucesso!`,
      {
        description: `Documento ${dados.termNumber} referente à NF ${dados.invoiceNumber}.`,
      },
    );
    onOpenChange(false);
  };

  const handleBaixarPdf = async () => {
    const dados = buildValidatedPayload();
    if (!dados) return;

    setGerandoPdf(true);
    try {
      await baixarPdfTermoRecebimento(dados, {
        tenantId,
        tenantName: tenantName ?? "Fundo Municipal de Saúde",
      });
      toast.success("PDF Timbrado do Termo de Recebimento baixado!", {
        description: `Arquivo gerado para ${dados.termNumber} (Art. 140).`,
      });
    } catch (err) {
      console.error("Erro ao gerar PDF do termo de recebimento:", err);
      toast.error("Não foi possível gerar o PDF timbrado do termo.");
    } finally {
      setGerandoPdf(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col overflow-hidden p-0">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <ClipboardCheck
              className="h-5 w-5 text-emerald-600 dark:text-emerald-400"
              aria-hidden
            />
            Conferência &amp; Termo de Recebimento (Art. 140)
          </DialogTitle>
          <DialogDescription className="text-xs">
            Contrato <strong>{contratoNumero}</strong>
            {ordemNumero ? (
              <>
                {" "}
                · Ordem de Fornecimento <strong>{ordemNumero}</strong>
              </>
            ) : null}{" "}
            · Fornecedor: {fornecedorNome}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-4">
            {/* Seletor de Tipo */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold">
                Modalidade do Termo (Lei nº 14.133/2021)
              </Label>
              <Tabs
                value={termoType}
                onValueChange={(value) =>
                  setTermoType(value === "definitivo" ? "definitivo" : "provisorio")
                }
              >
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="provisorio" className="text-xs">
                    Termo Provisório (Art. 140, I, &quot;a&quot;)
                  </TabsTrigger>
                  <TabsTrigger value="definitivo" className="text-xs">
                    Termo Definitivo (Art. 140, I, &quot;b&quot;)
                  </TabsTrigger>
                </TabsList>
              </Tabs>
              <p className="text-xs text-muted-foreground">
                {termoType === "provisorio"
                  ? "Recebimento pelo responsável para efeito de posterior verificação da conformidade."
                  : "Atesto definitivo da conformidade com a especificação e autorização para liquidação."}
              </p>
            </div>

            {/* Dados da Entrega e Bloco FNS */}
            <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="health-receipt-nf" className="text-xs">
                  Número da Nota Fiscal *
                </Label>
                <Input
                  id="health-receipt-nf"
                  value={invoiceNumber}
                  onChange={(e) => setInvoiceNumber(e.target.value)}
                  placeholder="Ex: NF-e 000.123.456"
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="health-receipt-nf-date" className="text-xs">
                  Data de Emissão da NF *
                </Label>
                <Input
                  id="health-receipt-nf-date"
                  type="date"
                  value={invoiceDate}
                  onChange={(e) => setInvoiceDate(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="health-receipt-nf-value" className="text-xs">
                  Valor Total da NF (R$)
                </Label>
                <Input
                  id="health-receipt-nf-value"
                  type="number"
                  step="0.01"
                  min="0"
                  value={invoiceTotalValue}
                  onChange={(e) => setInvoiceTotalValue(e.target.value)}
                  placeholder="0,00"
                  className="h-8 text-xs"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="health-receipt-unit" className="text-xs">
                  Unidade de Saúde Solicitante
                </Label>
                <Input
                  id="health-receipt-unit"
                  value={healthUnitName}
                  onChange={(e) => setHealthUnitName(e.target.value)}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="health-receipt-block" className="text-xs">
                  Bloco de Financiamento FNS
                </Label>
                <select
                  id="health-receipt-block"
                  value={blockFns}
                  onChange={(e) => setBlockFns(e.target.value as BlocoFinanciamentoFns)}
                  className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                >
                  <option value="Geral">Geral / FMS</option>
                  <option value="APS">Atenção Primária (APS)</option>
                  <option value="MAC">Média e Alta Complexidade (MAC)</option>
                  <option value="FarmaciaBasica">Assistência Farmacêutica (Farmácia Básica)</option>
                  <option value="Vigilancia">Vigilância em Saúde</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1.5">
                  <Label htmlFor="health-receipt-fiscal" className="text-xs">
                    Fiscal Responsável *
                  </Label>
                  <Input
                    id="health-receipt-fiscal"
                    value={fiscalName}
                    onChange={(e) => setFiscalName(e.target.value)}
                    placeholder="Nome completo"
                    className="h-8 text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="health-receipt-reg" className="text-xs">
                    Matrícula
                  </Label>
                  <Input
                    id="health-receipt-reg"
                    value={fiscalRegistration}
                    onChange={(e) => setFiscalRegistration(e.target.value)}
                    placeholder="Ex: MAT-123"
                    className="h-8 text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Conferência dos Itens */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Conferência Física e Sanitária dos Itens ({items.length})
                </h4>
              </div>

              {items.length === 0 ? (
                <p className="rounded-md border border-dashed p-4 text-center text-xs text-muted-foreground">
                  Nenhum item inicial vinculado a esta ordem de fornecimento.
                </p>
              ) : (
                <div className="space-y-3">
                  {items.map((item, idx) => {
                    const validadeInfo = validarValidadeMedicamento(
                      item.expirationDate,
                      invoiceDate || getTodayIso(),
                    );
                    const frioInfo = validarCadeiaFrio(
                      item.storageCondition,
                      item.temperatureObserved,
                    );

                    return (
                      <div
                        key={`${item.itemNumber}-${item.description}`}
                        className="space-y-3 rounded-lg border p-3"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium">
                              Item {item.itemNumber}: {item.description}
                            </p>
                            <p className="text-xs text-muted-foreground">
                              Unidade: {item.unit} · Solicitado: {item.quantityOrdered}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!validadeInfo.valido && (
                              <Badge variant="destructive" className="text-[11px]">
                                Validade vencida/inválida
                              </Badge>
                            )}
                            {validadeInfo.valido && validadeInfo.alerta && (
                              <Badge
                                variant="outline"
                                className="border-amber-500/40 bg-amber-500/10 text-[11px] text-amber-700 dark:text-amber-300"
                              >
                                <AlertTriangle className="mr-1 h-3 w-3" />
                                Vida útil &lt; 12 meses ({validadeInfo.mesesRestantes}m)
                              </Badge>
                            )}
                            {!frioInfo.conforme && (
                              <Badge variant="destructive" className="text-[11px]">
                                <ThermometerSnowflake className="mr-1 h-3 w-3" />
                                {frioInfo.mensagem}
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div className="grid gap-2 sm:grid-cols-6">
                          <div className="space-y-1">
                            <Label htmlFor={`item-qty-${idx}`} className="text-[11px]">
                              Qtd. Entregue
                            </Label>
                            <Input
                              id={`item-qty-${idx}`}
                              type="number"
                              min="0"
                              step="any"
                              value={item.quantityDelivered}
                              onChange={(e) => {
                                const val = Number(e.target.value);
                                updateItem(idx, (cur) => ({
                                  ...cur,
                                  quantityDelivered: Number.isFinite(val) ? val : 0,
                                }));
                              }}
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <Label htmlFor={`item-lot-${idx}`} className="text-[11px]">
                              Lote
                            </Label>
                            <Input
                              id={`item-lot-${idx}`}
                              value={item.lotNumber}
                              onChange={(e) =>
                                updateItem(idx, (cur) => ({
                                  ...cur,
                                  lotNumber: e.target.value,
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <Label htmlFor={`item-exp-${idx}`} className="text-[11px]">
                              Validade
                            </Label>
                            <Input
                              id={`item-exp-${idx}`}
                              type="date"
                              value={item.expirationDate}
                              onChange={(e) =>
                                updateItem(idx, (cur) => ({
                                  ...cur,
                                  expirationDate: e.target.value,
                                }))
                              }
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <Label htmlFor={`item-storage-${idx}`} className="text-[11px]">
                              Armazenamento
                            </Label>
                            <select
                              id={`item-storage-${idx}`}
                              value={item.storageCondition}
                              onChange={(e) =>
                                updateItem(idx, (cur) => ({
                                  ...cur,
                                  storageCondition: e.target.value as CondicaoArmazenamento,
                                }))
                              }
                              className="flex h-8 w-full rounded-md border border-input bg-background px-2 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                            >
                              <option value="ambiente">Ambiente</option>
                              <option value="refrigerado_2_a_8">Refrigerado (+2°C a +8°C)</option>
                              <option value="congelado">Congelado (&lt;= -15°C)</option>
                            </select>
                          </div>

                          <div className="space-y-1">
                            <Label htmlFor={`item-temp-${idx}`} className="text-[11px]">
                              Temp. (°C)
                            </Label>
                            <Input
                              id={`item-temp-${idx}`}
                              type="number"
                              step="0.1"
                              value={item.temperatureObserved ?? ""}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                const parsed = Number(raw);
                                updateItem(idx, (cur) => ({
                                  ...cur,
                                  temperatureObserved:
                                    raw === "" || !Number.isFinite(parsed) ? undefined : parsed,
                                }));
                              }}
                              placeholder="Ex: 4.0"
                              className="h-8 text-xs"
                            />
                          </div>

                          <div className="space-y-1">
                            <Label htmlFor={`item-anvisa-${idx}`} className="text-[11px]">
                              Reg. ANVISA
                            </Label>
                            <Input
                              id={`item-anvisa-${idx}`}
                              value={item.anvisaRegistration ?? ""}
                              onChange={(e) =>
                                updateItem(idx, (cur) => ({
                                  ...cur,
                                  anvisaRegistration: e.target.value || undefined,
                                }))
                              }
                              placeholder="MS/ANVISA"
                              className="h-8 text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-4 pt-1">
                          <label className="flex cursor-pointer items-center gap-2 text-xs">
                            <Checkbox
                              checked={item.conformsSpecification}
                              onCheckedChange={(checked) =>
                                updateItem(idx, (cur) => ({
                                  ...cur,
                                  conformsSpecification: checked === true,
                                }))
                              }
                            />
                            <span>Conforme especificação do edital/TR</span>
                          </label>
                          <Input
                            value={item.observations ?? ""}
                            onChange={(e) =>
                              updateItem(idx, (cur) => ({
                                ...cur,
                                observations: e.target.value || undefined,
                              }))
                            }
                            placeholder="Observações técnicas do item (opcional)"
                            className="h-7 flex-1 text-xs"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Resumo de Conformidade */}
            <Alert variant={conformidade.todosConformes ? "default" : "destructive"}>
              {conformidade.todosConformes ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              ) : (
                <XCircle className="h-4 w-4" />
              )}
              <AlertTitle className="text-xs font-semibold">
                Resumo de Conformidade: {conformidade.itensConformes} de {conformidade.totalItens}{" "}
                item(ns) aprovado(s)
              </AlertTitle>
              <AlertDescription className="text-xs">
                {conformidade.pendencias.length > 0 ? (
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {conformidade.pendencias.map((pendencia) => (
                      <li key={pendencia}>{pendencia}</li>
                    ))}
                  </ul>
                ) : (
                  "Todos os itens conferidos atendem às quantidades, especificações e condições térmicas."
                )}
              </AlertDescription>
            </Alert>

            <div className="space-y-1.5">
              <Label htmlFor="health-receipt-conclusion" className="text-xs">
                Parecer Conclusivo Adicional (opcional)
              </Label>
              <Textarea
                id="health-receipt-conclusion"
                rows={2}
                value={conclusionText}
                onChange={(e) => setConclusionText(e.target.value)}
                placeholder="Deixe em branco para usar o texto padrão fundamentado no Art. 140 da Lei nº 14.133/2021."
                className="text-xs"
              />
            </div>

            {validationError && (
              <Alert variant="destructive">
                <AlertDescription className="text-xs font-medium">
                  {validationError}
                </AlertDescription>
              </Alert>
            )}
          </div>

          <DialogFooter className="gap-2 border-t px-6 py-3">
            <Button
              type="button"
              variant="outline"
              disabled={gerandoPdf}
              onClick={() => onOpenChange(false)}
            >
              Cancelar
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={gerandoPdf}
              onClick={() => void handleBaixarPdf()}
            >
              {gerandoPdf ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <FileDown className="mr-1 h-4 w-4" />
              )}
              Baixar Termo em PDF Timbrado
            </Button>
            <Button type="submit" disabled={gerandoPdf}>
              Confirmar &amp; Emitir Termo
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
