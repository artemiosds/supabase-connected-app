import { useMemo } from "react";
import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import {
  diagnosticarConformidadeContratoPncp,
  resumirConformidadeCarteiraPncp,
} from "@/lib/pncp-compliance-helper";

export interface PncpPortfolioContractInput {
  id: string;
  numero: string;
  modalidade: string;
  instrumentoTipo?: string | undefined;
  dataAssinatura?: string | null | undefined;
  numeroControlePncp?: string | null | undefined;
  dataPublicacaoPncp?: string | null | undefined;
}

export interface PncpPortfolioComplianceBannerProps {
  contratos: PncpPortfolioContractInput[];
  dataReferenciaISO?: string | undefined;
}

export function PncpPortfolioComplianceBanner({
  contratos,
  dataReferenciaISO,
}: PncpPortfolioComplianceBannerProps) {
  const resumo = useMemo(() => {
    const diagnosticos = contratos.map((c) =>
      diagnosticarConformidadeContratoPncp({
        contratoId: c.id,
        contratoNumero: c.numero,
        modalidade: c.modalidade,
        instrumentoTipo: c.instrumentoTipo,
        dataAssinatura: c.dataAssinatura,
        numeroControlePncp: c.numeroControlePncp,
        dataPublicacaoPncp: c.dataPublicacaoPncp,
        dataReferenciaISO,
      }),
    );
    return resumirConformidadeCarteiraPncp(diagnosticos);
  }, [contratos, dataReferenciaISO]);

  return (
    <Card className="border-border/70 bg-card/90 shadow-xs">
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" aria-hidden />
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Conformidade PNCP da Carteira (Art. 94 — Lei nº 14.133/2021)
              </h3>
              <p className="text-xs text-muted-foreground">
                A divulgação no PNCP é condição de eficácia jurídica dos contratos e termos aditivos
                da Saúde.
              </p>
            </div>
          </div>
          <Badge
            variant={resumo.atrasadosCriticos > 0 ? "destructive" : "secondary"}
            className="text-xs font-semibold"
          >
            Taxa de Conformidade: {resumo.taxaConformidadePercentual}%
          </Badge>
        </div>

        <Progress
          value={resumo.taxaConformidadePercentual}
          aria-label="Taxa de conformidade PNCP"
          className="h-2"
        />

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-md border bg-muted/25 p-2.5">
            <span className="block text-[11px] text-muted-foreground">Publicados</span>
            <strong className="text-base font-bold text-emerald-700 dark:text-emerald-400">
              {resumo.publicados}
            </strong>
          </div>
          <div className="rounded-md border bg-muted/25 p-2.5">
            <span className="block text-[11px] text-muted-foreground">No Prazo Legal</span>
            <strong className="text-base font-bold text-foreground">{resumo.emPrazo}</strong>
          </div>
          <div className="rounded-md border bg-muted/25 p-2.5">
            <span className="block text-[11px] text-muted-foreground">Atenção (&lt;= 3 dias)</span>
            <strong className="text-base font-bold text-amber-700 dark:text-amber-400">
              {resumo.atencaoPrazo}
            </strong>
          </div>
          <div className="rounded-md border bg-muted/25 p-2.5">
            <span className="block text-[11px] text-muted-foreground">
              Atraso Crítico (Art. 94)
            </span>
            <strong className="text-base font-bold text-rose-700 dark:text-rose-400">
              {resumo.atrasadosCriticos}
            </strong>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
