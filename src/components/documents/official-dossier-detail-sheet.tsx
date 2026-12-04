import { Link } from "@tanstack/react-router";
import {
  BarChart3,
  BookOpen,
  Calculator,
  Calendar,
  ClipboardCheck,
  ExternalLink,
  FileCheck2,
  FileSpreadsheet,
  FileDown,
  HeartPulse,
  Layers,
  Loader2,
  Scale,
  ShieldCheck,
  User,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  getMetadadosTipoDossie,
  type OfficialDossierItem,
  type OfficialDossierType,
} from "@/lib/unified-dossier-helper";

interface OfficialDossierDetailSheetProps {
  item: OfficialDossierItem | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onBaixarPdf?: ((item: OfficialDossierItem) => Promise<void> | void) | undefined;
  isDownloading?: boolean | undefined;
}

function getIconePorTipo(type: OfficialDossierType) {
  switch (type) {
    case "processo":
      return <Layers className="size-5 text-blue-600 dark:text-blue-400" aria-hidden />;
    case "pesquisa_precos":
      return <Calculator className="size-5 text-cyan-600 dark:text-cyan-400" aria-hidden />;
    case "contrato":
      return <FileCheck2 className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden />;
    case "conformidade_pncp":
      return <ShieldCheck className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden />;
    case "ordem_fornecimento":
      return (
        <FileSpreadsheet className="size-5 text-indigo-600 dark:text-indigo-400" aria-hidden />
      );
    case "termo_recebimento":
      return (
        <ClipboardCheck className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden />
      );
    case "habilitacao_fiscal":
      return <ShieldCheck className="size-5 text-amber-600 dark:text-amber-400" aria-hidden />;
    case "sancao_administrativa":
      return <Scale className="size-5 text-amber-600 dark:text-amber-400" aria-hidden />;
    case "fiscalizacao_contrato":
      return <BookOpen className="size-5 text-sky-600 dark:text-sky-400" aria-hidden />;
    case "parecer_saude":
      return <HeartPulse className="size-5 text-rose-600 dark:text-rose-400" aria-hidden />;
    case "relatorio_executivo":
      return <BarChart3 className="size-5 text-purple-600 dark:text-purple-400" aria-hidden />;
  }
}

function getEnquadramentoLegal(type: OfficialDossierType): string {
  switch (type) {
    case "processo":
      return "Lei Federal nº 14.133/2021 (Fase Preparatória / TCE)";
    case "pesquisa_precos":
      return "Lei Federal nº 14.133/2021, art. 23 e IN SEGES/ME nº 65/2021 (Pesquisa e Saneamento IQR)";
    case "contrato":
      return "Lei Federal nº 14.133/2021, arts. 89 a 136 (Contratos e Aditivos)";
    case "conformidade_pncp":
      return "Lei Federal nº 14.133/2021, arts. 54, 94, 174 e 175 (Publicidade e Eficácia no PNCP)";
    case "ordem_fornecimento":
      return "Lei Federal nº 14.133/2021, art. 95 e art. 140 (Execução/Recebimento)";
    case "termo_recebimento":
      return "Lei Federal nº 14.133/2021, art. 140 (Recebimento Provisório e Definitivo)";
    case "habilitacao_fiscal":
      return "Lei Federal nº 14.133/2021, art. 68 (Habilitação Fiscal e Trabalhista)";
    case "sancao_administrativa":
      return "Lei Federal nº 14.133/2021, arts. 155 a 163 (Sanções Administrativas e Dosimetria)";
    case "fiscalizacao_contrato":
      return "Lei Federal nº 14.133/2021, art. 117 (Acompanhamento e Fiscalização da Execução Contratual)";
    case "parecer_saude":
      return "EC nº 29/2000, LC nº 141/2012 (SIOPS 15%) e Lei nº 8.080/1990 (FNS)";
    case "relatorio_executivo":
      return "Prestação de Contas, Transparência Pública e Auditoria Interna";
  }
}

function getRotaModulo(
  type: OfficialDossierType,
): { to: "/processos" | "/contratos" | "/fornecedores"; label: string } | null {
  switch (type) {
    case "processo":
    case "pesquisa_precos":
      return { to: "/processos", label: "Abrir em Processos" };
    case "contrato":
    case "conformidade_pncp":
    case "ordem_fornecimento":
    case "termo_recebimento":
    case "fiscalizacao_contrato":
      return { to: "/contratos", label: "Abrir em Contratos" };
    case "habilitacao_fiscal":
    case "sancao_administrativa":
      return { to: "/fornecedores", label: "Abrir em Fornecedores" };
    default:
      return null;
  }
}

export function OfficialDossierDetailSheet({
  item,
  open,
  onOpenChange,
  onBaixarPdf,
  isDownloading = false,
}: OfficialDossierDetailSheetProps) {
  if (!item) return null;

  const meta = getMetadadosTipoDossie(item.type);
  const enquadramento = getEnquadramentoLegal(item.type);
  const rotaModulo = getRotaModulo(item.type);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex w-full flex-col justify-between overflow-y-auto sm:max-w-lg">
        <div className="space-y-5">
          <SheetHeader className="space-y-3 border-b pb-4 text-left">
            <div className="flex items-start gap-3 pr-6">
              <div className="rounded-xl border bg-muted/40 p-2.5">
                {getIconePorTipo(item.type)}
              </div>
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge variant={item.badgeVariant} className="text-[10px]">
                    {item.badgeLabel}
                  </Badge>
                  <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
                    {meta.formatoPadrao}
                  </Badge>
                </div>
                <SheetTitle className="text-base leading-snug">{item.title}</SheetTitle>
                <SheetDescription className="font-mono text-xs">
                  Referência: {item.referenceNumber} · {meta.label}
                </SheetDescription>
              </div>
            </div>
          </SheetHeader>

          {/* Grid de Metadados Oficiais */}
          <div className="grid gap-3 rounded-xl border bg-muted/20 p-3.5 text-xs sm:grid-cols-2">
            <div className="space-y-0.5">
              <p className="text-[11px] font-medium uppercase text-muted-foreground">Categoria</p>
              <p className="font-medium text-foreground">{item.category}</p>
            </div>
            <div className="space-y-0.5">
              <p className="flex items-center gap-1 text-[11px] font-medium uppercase text-muted-foreground">
                <Calendar className="size-3" aria-hidden />
                Data de Referência
              </p>
              <p className="font-medium text-foreground">{item.date || "Não informada"}</p>
            </div>
            <div className="space-y-0.5">
              <p className="flex items-center gap-1 text-[11px] font-medium uppercase text-muted-foreground">
                <User className="size-3" aria-hidden />
                Responsável / Unidade
              </p>
              <p className="font-medium text-foreground">
                {item.responsibleName || "Secretaria Municipal"}
              </p>
            </div>
            <div className="space-y-0.5 sm:col-span-2">
              <p className="flex items-center gap-1 text-[11px] font-medium uppercase text-muted-foreground">
                <Scale className="size-3" aria-hidden />
                Enquadramento Legal / Normativo
              </p>
              <p className="font-medium text-foreground">{enquadramento}</p>
            </div>
          </div>

          {/* Resumo Executivo */}
          <div className="space-y-2 rounded-xl border bg-card p-3.5">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Resumo Executivo da Peça
            </p>
            <p className="text-sm leading-relaxed text-foreground">{item.summary}</p>
            <p className="text-xs text-muted-foreground">{meta.descricao}</p>
          </div>
        </div>

        <SheetFooter className="mt-6 flex flex-col gap-2 border-t pt-4 sm:flex-col">
          {onBaixarPdf && (
            <Button
              type="button"
              className="w-full gap-2"
              disabled={isDownloading}
              onClick={() => void onBaixarPdf(item)}
            >
              {isDownloading ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <FileDown className="size-4" aria-hidden />
              )}
              {isDownloading ? "Gerando PDF Timbrado..." : "Baixar PDF Oficial Timbrado"}
            </Button>
          )}
          <div className="flex w-full flex-wrap gap-2">
            {rotaModulo && (
              <Button type="button" variant="secondary" className="flex-1 gap-1.5" asChild>
                <Link to={rotaModulo.to}>
                  <ExternalLink className="size-3.5" aria-hidden />
                  {rotaModulo.label}
                </Link>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className={rotaModulo ? "flex-1" : "w-full"}
              onClick={() => onOpenChange(false)}
            >
              Fechar
            </Button>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
