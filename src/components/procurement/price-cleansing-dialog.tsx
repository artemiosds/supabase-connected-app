import { useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  FileDown,
  Loader2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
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
import { formatarMoeda } from "@/lib/contratacao";
import { precoUnitarioComFrete } from "@/lib/pesquisa-precos";
import type { MatrixItem, MatrixQuote } from "@/lib/price-matrix-helper";
import {
  sanearCestaPrecos,
  type AmostraPrecoEntrada,
  type ParametrosEstatisticosCesta,
  type ResultadoSaneamentoPrecos,
  type StatusAmostraPreco,
} from "@/lib/price-statistical-cleansing-helper";
import { baixarPdfCertidaoSaneamentoPrecos } from "@/lib/price-statistical-cleansing-pdf-helper";

export interface PriceCleansingDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  item: MatrixItem | null;
  quotes: MatrixQuote[];
  processoNumero?: string | undefined;
  processoTitulo?: string | undefined;
  tenantId?: string | undefined;
  tenantName?: string | undefined;
}

function formatMoney(value: number | null): string {
  return value === null ? "—" : formatarMoeda(value);
}

function formatPercent(value: number | null): string {
  return value === null ? "—" : `${value.toFixed(2).replace(".", ",")}%`;
}

function renderStatusBadge(status: StatusAmostraPreco) {
  if (status === "valida") {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
      >
        <Check className="h-3 w-3" aria-hidden />
        Válida
      </Badge>
    );
  }
  if (status === "outlier_inferior") {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300"
      >
        <AlertTriangle className="h-3 w-3" aria-hidden />
        Outlier Inferior
      </Badge>
    );
  }
  return (
    <Badge variant="destructive" className="gap-1">
      <AlertTriangle className="h-3 w-3" aria-hidden />
      Outlier Superior
    </Badge>
  );
}

function StatsBlock({
  title,
  stats,
  highlightMedian = false,
}: {
  title: string;
  stats: ParametrosEstatisticosCesta;
  highlightMedian?: boolean;
}) {
  return (
    <div
      className={`space-y-2 rounded-lg border p-3 ${
        highlightMedian ? "border-emerald-500/30 bg-emerald-500/5" : "bg-muted/20"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {title}
        </h4>
        <Badge variant="secondary" className="text-[10px]">
          {stats.quantidadeTotal} amostra(s)
        </Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
        <div>
          <span className="block text-[11px] text-muted-foreground">Menor</span>
          <strong className="text-foreground">{formatMoney(stats.menor)}</strong>
        </div>
        <div>
          <span className="block text-[11px] text-muted-foreground">Mediana</span>
          <strong
            className={
              highlightMedian ? "text-emerald-700 dark:text-emerald-400" : "text-foreground"
            }
          >
            {formatMoney(stats.mediana)}
          </strong>
        </div>
        <div>
          <span className="block text-[11px] text-muted-foreground">Média</span>
          <strong className="text-foreground">{formatMoney(stats.media)}</strong>
        </div>
        <div>
          <span className="block text-[11px] text-muted-foreground">Desvio Padrão</span>
          <strong className="text-foreground">{formatMoney(stats.desvioPadrao)}</strong>
        </div>
        <div>
          <span className="block text-[11px] text-muted-foreground">CV%</span>
          <strong
            className={
              stats.dispersaoElevada ? "text-amber-700 dark:text-amber-400" : "text-foreground"
            }
          >
            {formatPercent(stats.coeficienteVariacao)}
          </strong>
        </div>
      </div>
    </div>
  );
}

export function PriceCleansingDialog({
  open,
  onOpenChange,
  item,
  quotes,
  processoNumero,
  processoTitulo,
  tenantId,
  tenantName,
}: PriceCleansingDialogProps) {
  const [copiado, setCopiado] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  const amostras: AmostraPrecoEntrada[] = useMemo(() => {
    if (!item) return [];
    return quotes
      .filter(
        (q) =>
          q.is_active !== false &&
          q.procurement_item_id === item.id &&
          precoUnitarioComFrete(q) !== null &&
          (precoUnitarioComFrete(q) ?? 0) > 0,
      )
      .map((q) => ({
        id: q.id,
        identificadorFonte: q.source_name,
        tipoFonte: q.source_type,
        precoUnitario: precoUnitarioComFrete(q)!,
      }));
  }, [item, quotes]);

  const resultado: ResultadoSaneamentoPrecos = useMemo(
    () => sanearCestaPrecos(amostras),
    [amostras],
  );

  const handleCopiarJustificativa = async () => {
    try {
      await navigator.clipboard.writeText(resultado.fundamentacaoLegalResumida);
      setCopiado(true);
      toast.success("Justificativa técnica copiada!", {
        description: "Pronta para anexação aos autos e justificativa da cesta.",
      });
      window.setTimeout(() => setCopiado(false), 2500);
    } catch {
      toast.error("Não foi possível copiar automaticamente a justificativa.");
    }
  };

  const handleEmitirCertidaoPdf = async () => {
    if (!item || isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await baixarPdfCertidaoSaneamentoPrecos(
        {
          processoNumero,
          processoTitulo,
          itemNumero: item.line_number,
          itemDescricao: item.description,
          itemQuantidade: item.quantity,
          itemUnidade: item.unit,
          resultado,
        },
        {
          tenantId,
          tenantName,
        },
      );
      toast.success("Certidão Técnica de Saneamento emitida em PDF timbrado!");
    } catch (err) {
      console.error("Erro ao gerar certidão de saneamento de preços:", err);
      toast.error("Não foi possível gerar a Certidão Técnica em PDF.");
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] max-w-4xl flex-col overflow-hidden p-0">
        <DialogHeader className="border-b px-6 py-4">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Sparkles className="h-5 w-5 text-primary" aria-hidden />
            Saneamento Estatístico de Preços (Método IQR)
          </DialogTitle>
          <DialogDescription className="text-xs">
            {item ? (
              <>
                Item <strong>{item.line_number}</strong>: {item.description} · {item.quantity}{" "}
                {item.unit}
              </>
            ) : (
              "Análise de dispersão e expurgo objetivo de outliers conforme Art. 23 da Lei nº 14.133/2021."
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {resultado.quantidadeOutliers > 0 ? (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              <AlertTitle className="text-xs font-semibold">
                {resultado.quantidadeOutliers} outlier(s) detectado(s) pelo método IQR
              </AlertTitle>
              <AlertDescription className="text-xs">
                Recomenda-se o expurgo das cotações discrepantes destacadas abaixo nos termos do
                Art. 23, § 1º da Lei nº 14.133/2021 e Art. 6º da IN SEGES/ME nº 65/2021.
              </AlertDescription>
            </Alert>
          ) : (
            <Alert className="border-emerald-500/30 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <AlertTitle className="text-xs font-semibold">
                Cesta estatisticamente homogênea
              </AlertTitle>
              <AlertDescription className="text-xs">
                Nenhuma amostra ultrapassou os limites interquartis (Q1 - 1,5·IQR a Q3 + 1,5·IQR).
              </AlertDescription>
            </Alert>
          )}

          {/* Tabela Comparativa de Cotações */}
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-muted/50 text-xs">
                <tr>
                  <th scope="col" className="p-2.5 font-medium">
                    Fonte / Fornecedor
                  </th>
                  <th scope="col" className="p-2.5 font-medium">
                    Preço Unitário
                  </th>
                  <th scope="col" className="p-2.5 font-medium">
                    Classificação
                  </th>
                  <th scope="col" className="p-2.5 font-medium">
                    Justificativa Sugerida
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {resultado.amostrasClassificadas.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-xs text-muted-foreground">
                      Nenhuma cotação ativa com preço válido para este item.
                    </td>
                  </tr>
                ) : (
                  resultado.amostrasClassificadas.map((amostra) => (
                    <tr key={amostra.id}>
                      <td className="p-2.5">
                        <span className="block font-medium">{amostra.identificadorFonte}</span>
                        {amostra.tipoFonte && (
                          <span className="text-[11px] text-muted-foreground">
                            {amostra.tipoFonte}
                          </span>
                        )}
                      </td>
                      <td className="p-2.5 whitespace-nowrap font-medium">
                        {formatarMoeda(amostra.precoUnitario)}
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        {renderStatusBadge(amostra.status)}
                      </td>
                      <td className="p-2.5 text-xs text-muted-foreground">
                        {amostra.justificativaSugerida ??
                          "Dentro do intervalo estatístico de aceitação."}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Comparativo Cesta Bruta vs Cesta Saneada */}
          <div className="grid gap-3 md:grid-cols-[1fr_auto_1fr] md:items-center">
            <StatsBlock title="Cesta Bruta" stats={resultado.estatisticasBrutas} />
            <ArrowRight className="hidden h-5 w-5 text-muted-foreground md:block" aria-hidden />
            <StatsBlock
              title="Cesta Saneada"
              stats={resultado.estatisticasSaneadas}
              highlightMedian
            />
          </div>

          {/* Preço de Referência Sugerido */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-primary/25 bg-primary/5 px-4 py-3">
            <div>
              <p className="text-xs font-medium text-muted-foreground">
                Preço de Referência Sugerido (Mediana da Cesta Saneada)
              </p>
              <p className="text-lg font-bold text-primary">
                {formatMoney(resultado.precoReferenciaSugerido.mediana)}
              </p>
            </div>
            <div className="text-right text-xs text-muted-foreground">
              <p>
                Média Saneada:{" "}
                <strong className="text-foreground">
                  {formatMoney(resultado.precoReferenciaSugerido.media)}
                </strong>
              </p>
              <p>
                Menor Saneado:{" "}
                <strong className="text-foreground">
                  {formatMoney(resultado.precoReferenciaSugerido.menor)}
                </strong>
              </p>
            </div>
          </div>

          {/* Fundamentação Legal Resumida */}
          <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-foreground">
                Fundamentação Legal Sugerida (Art. 23 Lei 14.133 / IN 65)
              </p>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void handleCopiarJustificativa()}
                className="h-7 gap-1.5 text-xs"
              >
                {copiado ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiado ? "Copiada!" : "Copiar Justificativa Técnica"}
              </Button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {resultado.fundamentacaoLegalResumida}
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 border-t px-6 py-3">
          <Button
            type="button"
            variant="outline"
            disabled={!item || isGeneratingPdf}
            onClick={() => void handleEmitirCertidaoPdf()}
          >
            {isGeneratingPdf ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <FileDown className="mr-1.5 h-4 w-4" aria-hidden />
            )}
            Emitir Certidão Técnica (PDF)
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={isGeneratingPdf}
            onClick={() => onOpenChange(false)}
          >
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
