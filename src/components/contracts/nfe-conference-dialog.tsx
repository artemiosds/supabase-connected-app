import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileCheck2,
  FileText,
  KeyRound,
  Loader2,
  Radio,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { useTenant } from "@/hooks/use-tenant";
import { db } from "@/lib/db";
import { dataHojeLocalISO, formatarMoeda } from "@/lib/contratacao";
import { formatarCnpj } from "@/lib/cnpj";
import { baixarXmlNfeViaServidor, gerenciarMonitorNfeViaServidor } from "@/lib/fiscalapi-client";
import {
  buildTermoRecebimentoText,
  conferirNfeComContrato,
  parseNfeXml,
  validarChaveAcessoNfe,
  type ItemContratoConferencia,
  type NfeResumo,
  type ResultadoConferenciaNfe,
} from "@/lib/nfe-parser";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface Props {
  tenantId: string;
  contractNumber: string;
  supplierId?: string | null | undefined;
  items: ItemContratoConferencia[];
  disabled?: boolean;
}

export function NfeConferenceDialog({
  tenantId,
  contractNumber,
  supplierId,
  items,
  disabled,
}: Props) {
  const { selecionado } = useTenant();
  const [open, setOpen] = useState(false);
  const [supplierCnpj, setSupplierCnpj] = useState<string | null>(null);
  const [chaveInput, setChaveInput] = useState("");
  const [confirmoCusto, setConfirmoCusto] = useState(false);
  const [baixandoXml, setBaixandoXml] = useState(false);
  const [monitorandoNfe, setMonitorandoNfe] = useState(false);
  const [monitorStatusText, setMonitorStatusText] = useState<string | null>(null);
  const [xmlText, setXmlText] = useState("");
  const [nfe, setNfe] = useState<NfeResumo | null>(null);
  const [conferencia, setConferencia] = useState<ResultadoConferenciaNfe | null>(null);
  const [erroParse, setErroParse] = useState<string | null>(null);

  const [tipoTermo, setTipoTermo] = useState<"provisorio" | "definitivo">("definitivo");
  const [ordemRef, setOrdemRef] = useState("");
  const [fiscalNome, setFiscalNome] = useState("");
  const [observacoes, setObservacoes] = useState("");
  const [gerandoPdf, setGerandoPdf] = useState(false);

  useEffect(() => {
    let active = true;
    if (!open || !supplierId || !tenantId) return;
    void db
      .from("suppliers")
      .select("cnpj")
      .eq("tenant_id", tenantId)
      .eq("id", supplierId)
      .maybeSingle()
      .then(({ data }) => {
        if (active && data?.cnpj) {
          setSupplierCnpj(data.cnpj);
        }
      });
    return () => {
      active = false;
    };
  }, [open, supplierId, tenantId]);

  const chaveDecodificada =
    chaveInput.replace(/\D/g, "").length > 0 ? validarChaveAcessoNfe(chaveInput) : null;

  function processarXml(rawXml: string) {
    setErroParse(null);
    try {
      const parsed = parseNfeXml(rawXml);
      const conf = conferirNfeComContrato(parsed, {
        supplierCnpj,
        itens: items,
      });
      setNfe(parsed);
      setConferencia(conf);
      if (parsed.chaveAcesso) {
        setChaveInput(parsed.chaveAcesso);
      }
      toast.success(`NF-e ${parsed.numero || ""} interpretada (${parsed.itens.length} itens).`);
    } catch (e) {
      setNfe(null);
      setConferencia(null);
      setErroParse(e instanceof Error ? e.message : "Não foi possível ler o XML da NF-e.");
    }
  }

  async function handleFileUpload(file: File | undefined) {
    if (!file) return;
    if (file.size > 4_000_000) {
      toast.error("O arquivo XML excede o limite de 4 MB.");
      return;
    }
    const text = await file.text();
    setXmlText(text);
    processarXml(text);
  }

  async function handleBaixarXmlFiscalApi() {
    if (!chaveDecodificada?.valida) {
      toast.warning("Informe uma chave de acesso NF-e válida com 44 dígitos.");
      return;
    }
    if (!confirmoCusto) {
      toast.warning("Marque a confirmação de consumo de saldo na FiscalAPI antes de baixar o XML.");
      return;
    }
    setBaixandoXml(true);
    setErroParse(null);
    try {
      const res = await baixarXmlNfeViaServidor({
        tenantId,
        chaveNfe: chaveDecodificada.chave,
        confirmoCusto: true,
      });
      if (!res.ok || !res.xml) {
        toast.warning(res.error || "XML não encontrado ou indisponível na FiscalAPI.");
        return;
      }
      setXmlText(res.xml);
      processarXml(res.xml);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao baixar XML da NF-e.");
    } finally {
      setBaixandoXml(false);
    }
  }

  async function handleMonitorarNfe(subaction: "add" | "check") {
    const chaveLimpa = chaveInput.replace(/\D/g, "");
    if (chaveLimpa.length !== 44) {
      toast.error("Informe uma chave NF-e válida de 44 dígitos.");
      return;
    }
    if (subaction === "add" && !confirmoCusto) {
      toast.warning("Marque a confirmação de consumo FiscalAPI antes de ativar o monitor.");
      return;
    }
    setMonitorandoNfe(true);
    try {
      const res = await gerenciarMonitorNfeViaServidor({
        tenantId,
        subaction,
        chaveNfe: chaveLimpa,
        confirmoCusto: subaction === "add",
      });
      if (!res.ok) {
        toast.warning(res.error || "Não foi possível consultar o Monitor NF-e na FiscalAPI.");
        return;
      }
      const resumo = JSON.stringify(res.data ?? {}).slice(0, 260);
      setMonitorStatusText(resumo);
      toast.success(
        subaction === "add"
          ? "NF-e incluída no monitoramento contínuo da SEFAZ (180 dias)!"
          : "Situação atualizada do Monitor NF-e consultada.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao acessar Monitor NF-e.");
    } finally {
      setMonitorandoNfe(false);
    }
  }

  async function handleGerarTermoPdf() {
    if (!nfe || !conferencia || gerandoPdf) return;
    setGerandoPdf(true);
    try {
      const [{ carregarTimbradoSecretaria }, { buildDocxFromText, docxToModel, renderPdf }] =
        await Promise.all([import("@/lib/document-branding"), import("@/lib/docx-engine")]);
      const tenantName = selecionado?.nome || "Secretaria Municipal de Saúde";
      const branding = await carregarTimbradoSecretaria(tenantId, tenantName);
      const texto = buildTermoRecebimentoText({
        tenantName,
        tipo: tipoTermo,
        contractNumber,
        ordemReferencia: ordemRef.trim() || undefined,
        fiscalNome: fiscalNome.trim(),
        observacoes: observacoes.trim() || undefined,
        nfe,
        conferencia,
        generatedAt: new Date(),
      });
      const titulo = `Termo de Recebimento ${tipoTermo === "definitivo" ? "Definitivo" : "Provisório"} — NF-e ${nfe.numero || "S/N"}`;
      const docxBytes = await buildDocxFromText(texto, titulo);
      const model = await docxToModel(docxBytes);
      const pdfBytes = await renderPdf(model, {
        branding,
        title: titulo,
        useTemplatePageSize: true,
      });
      const blob = new Blob([pdfBytes.slice().buffer as ArrayBuffer], {
        type: "application/pdf",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `termo-recebimento-${tipoTermo}-nfe-${nfe.numero || "sem-numero"}-${dataHojeLocalISO()}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success("Termo de Recebimento gerado em PDF timbrado!");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o PDF do Termo.");
    } finally {
      setGerandoPdf(false);
    }
  }

  return (
    <>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || items.length === 0}
        onClick={() => {
          setErroParse(null);
          setOpen(true);
        }}
        title="Importar XML da NF-e ou consultar pela chave de 44 dígitos, conferir contra os itens do contrato e gerar Termo de Recebimento (Art. 140)"
      >
        <FileCheck2 className="mr-1.5 h-4 w-4" aria-hidden />
        Conferir NF-e / Recebimento
      </Button>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!baixandoXml && !gerandoPdf) setOpen(next);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-3xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileCheck2 className="h-4 w-4 text-primary" aria-hidden />
              Conferência de NF-e &amp; Termo de Recebimento (Art. 140)
            </DialogTitle>
            <DialogDescription>
              Instrumento {contractNumber}: envie o arquivo XML da NF-e (100% gratuito) ou baixe
              pela chave de 44 dígitos via FiscalAPI para conferir preços e saldos.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Bloco 1: XML local ou Chave 44 dígitos */}
            <div className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="nfe-xml-file" className="flex items-center gap-1.5 text-xs">
                  <Upload className="h-3.5 w-3.5" aria-hidden />
                  Enviar arquivo XML da NF-e (Gratuito)
                </Label>
                <Input
                  id="nfe-xml-file"
                  type="file"
                  accept=".xml,text/xml,application/xml"
                  onChange={(e) => void handleFileUpload(e.target.files?.[0])}
                  className="h-9 text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  Leitura local instantânea no navegador, sem custo nem certificado.
                </p>
              </div>

              <div className="space-y-2">
                <Label htmlFor="nfe-chave-44" className="flex items-center gap-1.5 text-xs">
                  <KeyRound className="h-3.5 w-3.5" aria-hidden />
                  Chave de Acesso NF-e (44 dígitos)
                </Label>
                <Input
                  id="nfe-chave-44"
                  value={chaveInput}
                  onChange={(e) => setChaveInput(e.target.value)}
                  placeholder="Digite os 44 dígitos da NF-e..."
                  className="h-9 font-mono text-xs"
                />
                {chaveDecodificada && (
                  <p
                    className={`text-[11px] ${chaveDecodificada.valida ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}`}
                  >
                    {chaveDecodificada.valida
                      ? `Chave válida · UF ${chaveDecodificada.uf} · ${chaveDecodificada.anoMes} · CNPJ ${formatarCnpj(chaveDecodificada.cnpjEmitente)} · NF ${chaveDecodificada.numero}`
                      : chaveDecodificada.mensagem}
                  </p>
                )}
                {chaveDecodificada?.valida && (
                  <div className="space-y-1.5 pt-1">
                    <label className="flex cursor-pointer items-start gap-2 text-[11px] text-amber-900 dark:text-amber-300">
                      <input
                        type="checkbox"
                        checked={confirmoCusto}
                        onChange={(e) => setConfirmoCusto(e.target.checked)}
                        className="mt-0.5"
                      />
                      <span>
                        Confirmo consumo de saldo FiscalAPI para baixar XML pela chave (cópia para
                        leitura).
                      </span>
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        disabled={baixandoXml || !confirmoCusto}
                        onClick={() => void handleBaixarXmlFiscalApi()}
                        className="h-7 text-xs"
                      >
                        {baixandoXml && <Loader2 className="mr-1.5 h-3 w-3 animate-spin" />}
                        Baixar XML pela FiscalAPI
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={monitorandoNfe || !confirmoCusto}
                        onClick={() => void handleMonitorarNfe("add")}
                        className="h-7 text-xs"
                        title="Monitora automaticamente na SEFAZ por até 180 dias para detectar cancelamentos após o recebimento"
                      >
                        {monitorandoNfe ? (
                          <Loader2 className="mr-1 h-3 w-3 animate-spin" />
                        ) : (
                          <Radio className="mr-1 h-3 w-3" />
                        )}
                        Monitorar SEFAZ (180d)
                      </Button>
                    </div>
                    {monitorStatusText && (
                      <p className="rounded border bg-background p-1.5 font-mono text-[10px] break-all">
                        Monitor NF-e: {monitorStatusText}
                      </p>
                    )}
                  </div>
                )}
              </div>
            </div>

            <details className="rounded-md border p-2.5 text-xs">
              <summary className="cursor-pointer font-medium text-muted-foreground">
                Ou colar conteúdo XML manualmente
              </summary>
              <div className="mt-2 space-y-2">
                <Textarea
                  rows={4}
                  value={xmlText}
                  onChange={(e) => setXmlText(e.target.value)}
                  placeholder="<nfeProc>...</nfeProc>"
                  className="font-mono text-[11px]"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={!xmlText.trim()}
                  onClick={() => processarXml(xmlText)}
                >
                  Interpretar XML colado
                </Button>
              </div>
            </details>

            {erroParse && (
              <Alert variant="destructive">
                <AlertTriangle className="h-4 w-4" />
                <AlertTitle>Erro na leitura da NF-e</AlertTitle>
                <AlertDescription>{erroParse}</AlertDescription>
              </Alert>
            )}

            {nfe && conferencia && (
              <div className="space-y-3">
                <Alert variant={conferencia.aprovadoAutomaticamente ? "default" : "destructive"}>
                  {conferencia.aprovadoAutomaticamente ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : (
                    <AlertTriangle className="h-4 w-4" />
                  )}
                  <AlertTitle>
                    NF-e nº {nfe.numero || "—"} (Série {nfe.serie}) ·{" "}
                    {formatarMoeda(nfe.valorTotalNota)}
                  </AlertTitle>
                  <AlertDescription className="space-y-1 text-xs">
                    <p>
                      Emitente: <strong>{nfe.emitente.nome}</strong>
                      {nfe.emitente.cnpj ? ` (${formatarCnpj(nfe.emitente.cnpj)})` : ""} · Emissão:{" "}
                      {nfe.dataEmissao || "—"}
                    </p>
                    <p>{conferencia.observacaoCnpj}</p>
                    <p>
                      Resultado: <strong>{conferencia.totalConformes}</strong> item(ns) conforme(s)
                      e <strong>{conferencia.totalDivergencias}</strong> ocorrência(s).
                    </p>
                  </AlertDescription>
                </Alert>

                <div className="max-h-56 overflow-auto rounded-md border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/50 text-[11px]">
                      <tr>
                        <th className="p-2">Item NF-e</th>
                        <th className="p-2">Qtd / Unid</th>
                        <th className="p-2">V. Unit NF-e</th>
                        <th className="p-2">Vínculo Contrato</th>
                        <th className="p-2">Situação</th>
                      </tr>
                    </thead>
                    <tbody>
                      {conferencia.linhas.map((linha) => (
                        <tr key={linha.nfeItem.numero} className="border-t">
                          <td className="p-2">
                            <p className="font-medium">{linha.nfeItem.descricao}</p>
                            <p className="text-[10px] text-muted-foreground">
                              NCM {linha.nfeItem.ncm || "—"} · CFOP {linha.nfeItem.cfop || "—"}
                            </p>
                          </td>
                          <td className="p-2 tabular-nums">
                            {linha.nfeItem.quantidade} {linha.nfeItem.unidade}
                          </td>
                          <td className="p-2 tabular-nums">
                            {formatarMoeda(linha.nfeItem.valorUnitario)}
                          </td>
                          <td className="p-2">
                            {linha.contratoItem ? (
                              <span>
                                #{linha.contratoItem.lineNumber} —{" "}
                                {linha.contratoItem.description.slice(0, 45)} (
                                {formatarMoeda(linha.contratoItem.unitValue)})
                              </span>
                            ) : (
                              <span className="text-muted-foreground">Sem vínculo direto</span>
                            )}
                          </td>
                          <td className="p-2">
                            <Badge
                              variant={linha.status === "conforme" ? "default" : "destructive"}
                              className="text-[10px]"
                            >
                              {linha.status === "conforme"
                                ? "Conforme"
                                : linha.status === "divergencia_preco"
                                  ? "Diverg. Preço"
                                  : linha.status === "saldo_insuficiente"
                                    ? "Saldo Insuf."
                                    : "Conferir"}
                            </Badge>
                            <p className="mt-0.5 text-[10px] text-muted-foreground">
                              {linha.observacao}
                            </p>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Gerador do Termo de Recebimento PDF */}
                <div className="space-y-3 rounded-lg border bg-muted/15 p-3">
                  <p className="text-xs font-semibold">
                    Emitir Termo de Recebimento em PDF Timbrado (Art. 140, Lei nº 14.133/2021)
                  </p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <div className="space-y-1">
                      <Label htmlFor="termo-tipo" className="text-xs">
                        Modalidade do Termo
                      </Label>
                      <Select
                        value={tipoTermo}
                        onValueChange={(v) => setTipoTermo(v as "provisorio" | "definitivo")}
                      >
                        <SelectTrigger id="termo-tipo" className="h-8 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="definitivo">Recebimento Definitivo</SelectItem>
                          <SelectItem value="provisorio">Recebimento Provisório</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="termo-of" className="text-xs">
                        Nº Ordem Fornecimento / Empenho
                      </Label>
                      <Input
                        id="termo-of"
                        value={ordemRef}
                        onChange={(e) => setOrdemRef(e.target.value)}
                        placeholder="Ex: OF 042/2026"
                        className="h-8 text-xs"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="termo-fiscal" className="text-xs">
                        Fiscal / Responsável pelo Atesto
                      </Label>
                      <Input
                        id="termo-fiscal"
                        value={fiscalNome}
                        onChange={(e) => setFiscalNome(e.target.value)}
                        placeholder="Nome completo e matrícula"
                        className="h-8 text-xs"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="termo-obs" className="text-xs">
                      Observações / Ressalvas do Recebimento
                    </Label>
                    <Textarea
                      id="termo-obs"
                      rows={2}
                      value={observacoes}
                      onChange={(e) => setObservacoes(e.target.value)}
                      placeholder="Ex: Lotes e validades conferidos no almoxarifado..."
                      className="text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={gerandoPdf}
                    onClick={() => void handleGerarTermoPdf()}
                  >
                    {gerandoPdf ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
                    ) : (
                      <FileText className="mr-1.5 h-4 w-4" aria-hidden />
                    )}
                    Gerar Termo de Recebimento (PDF Timbrado)
                  </Button>
                </div>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
