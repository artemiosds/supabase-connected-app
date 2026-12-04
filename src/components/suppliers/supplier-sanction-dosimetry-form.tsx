import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HeartPulse,
  Scale,
} from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  calcularDosimetriaSancao,
  formatarMoeda,
  validarLimitesLegaisSancao,
  type InfractionSeverity,
  type SanctionAggravatingFactor,
  type SanctionMitigatingFactor,
  type SanctionType,
} from "@/lib/administrative-sanction-dosimetry-helper";

export interface SupplierSanctionDosimetryFormProps {
  onApplyDosimetry: (result: {
    measure: string;
    legal_basis: string;
    reason: string;
    endDate?: string | undefined;
  }) => void;
  contractValueSuggestion?: number | undefined;
  startDate?: string | undefined;
}

const MITIGATING_OPTIONS: Array<{
  id: SanctionMitigatingFactor;
  label: string;
}> = [
  {
    id: "reparacao_integral_dano",
    label: "Reparação espontânea e integral do dano",
  },
  {
    id: "cooperacao_processual",
    label: "Colaboração efetiva na instrução processual",
  },
  {
    id: "primariedade",
    label: "Primariedade do fornecedor",
  },
  {
    id: "programa_integridade_ativo",
    label: "Programa de integridade comprovado e eficaz",
  },
];

const AGGRAVATING_OPTIONS: Array<{
  id: SanctionAggravatingFactor;
  label: string;
  highlight?: boolean;
}> = [
  {
    id: "reincidencia_especifica",
    label: "Reincidência específica",
  },
  {
    id: "dolo_ou_ma_fe",
    label: "Dolo ou má-fé comprovada",
  },
  {
    id: "dano_erario_relevante",
    label: "Prejuízo relevante ao erário",
  },
  {
    id: "resistencia_injustificada",
    label: "Resistência injustificada a notificações",
  },
  {
    id: "impacto_saude_desabastecimento",
    label: "Impacto na Rede Municipal de Saúde / Risco de Desabastecimento",
    highlight: true,
  },
];

function addMonthsToIsoDate(baseIso: string, months: number): string {
  const safeBase = /^\d{4}-\d{2}-\d{2}$/.test(baseIso)
    ? baseIso
    : new Date().toISOString().slice(0, 10);
  const [y, m, d] = safeBase.split("-").map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1 + months, d!));
  return dt.toISOString().slice(0, 10);
}

function formatMeasureText(
  sanctionType: SanctionType,
  finePct: number,
  fineVal: number,
  periodMonths: number | null,
): string {
  switch (sanctionType) {
    case "advertencia":
      return "Advertência por Escrito (Art. 156, I)";
    case "multa":
      return `Multa Administrativa de ${finePct.toFixed(2).replace(".", ",")}% (${formatarMoeda(fineVal)})`;
    case "impedimento_licitar":
      return `Impedimento de Licitar e Contratar (${periodMonths ?? 12} meses)`;
    case "declaracao_inidoneidade":
      return `Declaração de Inidoneidade (${periodMonths ?? 36} meses)`;
  }
}

export function SupplierSanctionDosimetryForm({
  onApplyDosimetry,
  contractValueSuggestion,
  startDate,
}: SupplierSanctionDosimetryFormProps) {
  const [sanctionType, setSanctionType] = useState<SanctionType>("multa");
  const [severity, setSeverity] = useState<InfractionSeverity>("media");
  const [contractValueInput, setContractValueInput] = useState(() =>
    String(contractValueSuggestion ?? 100000),
  );
  const [requestedFineInput, setRequestedFineInput] = useState("");
  const [requestedMonthsInput, setRequestedMonthsInput] = useState("");
  const [mitigatingFactors, setMitigatingFactors] = useState<SanctionMitigatingFactor[]>([]);
  const [aggravatingFactors, setAggravatingFactors] = useState<SanctionAggravatingFactor[]>([]);
  const [showDraft, setShowDraft] = useState(false);

  const parsedContractValue = useMemo(() => {
    const raw = contractValueInput.trim().replace(",", ".");
    const num = Number(raw);
    return Number.isFinite(num) && num >= 0 ? num : 0;
  }, [contractValueInput]);

  const parsedFinePercentage = useMemo(() => {
    const raw = requestedFineInput.trim().replace(",", ".");
    if (!raw) return undefined;
    const num = Number(raw);
    return Number.isFinite(num) ? num : undefined;
  }, [requestedFineInput]);

  const parsedPeriodMonths = useMemo(() => {
    const raw = requestedMonthsInput.trim();
    if (!raw) return undefined;
    const num = Number(raw);
    return Number.isFinite(num) ? num : undefined;
  }, [requestedMonthsInput]);

  const resultado = useMemo(
    () =>
      calcularDosimetriaSancao({
        sanctionType,
        contractValue: parsedContractValue,
        severity,
        mitigatingFactors,
        aggravatingFactors,
        requestedFinePercentage: parsedFinePercentage,
        requestedPeriodMonths: parsedPeriodMonths,
      }),
    [
      sanctionType,
      parsedContractValue,
      severity,
      mitigatingFactors,
      aggravatingFactors,
      parsedFinePercentage,
      parsedPeriodMonths,
    ],
  );

  const limitesLegais = useMemo(
    () => validarLimitesLegaisSancao(sanctionType, parsedFinePercentage, parsedPeriodMonths),
    [sanctionType, parsedFinePercentage, parsedPeriodMonths],
  );

  const toggleMitigating = (factor: SanctionMitigatingFactor, checked: boolean) => {
    setMitigatingFactors((prev) =>
      checked ? Array.from(new Set([...prev, factor])) : prev.filter((item) => item !== factor),
    );
  };

  const toggleAggravating = (factor: SanctionAggravatingFactor, checked: boolean) => {
    setAggravatingFactors((prev) =>
      checked ? Array.from(new Set([...prev, factor])) : prev.filter((item) => item !== factor),
    );
  };

  const handleApply = () => {
    const measure = formatMeasureText(
      resultado.sanctionType,
      resultado.suggestedFinePercentage,
      resultado.suggestedFineValue,
      resultado.suggestedPeriodMonths,
    );
    const endDate =
      resultado.suggestedPeriodMonths !== null
        ? addMonthsToIsoDate(
            startDate || new Date().toISOString().slice(0, 10),
            resultado.suggestedPeriodMonths,
          )
        : undefined;

    onApplyDosimetry({
      measure,
      legal_basis: resultado.legalBasis,
      reason: resultado.technicalOpinionDraft.slice(0, 3900),
      endDate,
    });
  };

  const hasPeriodField =
    sanctionType === "impedimento_licitar" || sanctionType === "declaracao_inidoneidade";

  return (
    <div className="space-y-4 rounded-lg border border-primary/20 bg-muted/20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Scale className="h-4 w-4 text-primary" aria-hidden />
          <h4 className="text-sm font-semibold">
            Calculadora de Dosimetria (Art. 156 — Lei nº 14.133/2021)
          </h4>
        </div>
        <Badge variant="outline" className="text-[11px]">
          {resultado.legalBasis}
        </Badge>
      </div>

      {/* Tipo, Gravidade e Base Financeira/Temporal */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-1.5">
          <Label htmlFor="dosimetria-tipo" className="text-xs">
            Tipo de Sanção
          </Label>
          <select
            id="dosimetria-tipo"
            value={sanctionType}
            onChange={(e) => setSanctionType(e.target.value as SanctionType)}
            className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="advertencia">Advertência (Art. 156, I)</option>
            <option value="multa">Multa (Art. 156, II)</option>
            <option value="impedimento_licitar">Impedimento de Licitar (Art. 156, III)</option>
            <option value="declaracao_inidoneidade">
              Declaração de Inidoneidade (Art. 156, IV)
            </option>
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dosimetria-gravidade" className="text-xs">
            Gravidade da Infração
          </Label>
          <select
            id="dosimetria-gravidade"
            value={severity}
            onChange={(e) => setSeverity(e.target.value as InfractionSeverity)}
            className="flex h-8 w-full rounded-md border border-input bg-background px-2.5 text-xs shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <option value="leve">Leve</option>
            <option value="media">Média</option>
            <option value="grave">Grave</option>
            <option value="gravissima">Gravíssima</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="dosimetria-valor-contrato" className="text-xs">
            Valor Contratual Base (R$)
          </Label>
          <Input
            id="dosimetria-valor-contrato"
            type="number"
            min="0"
            step="0.01"
            value={contractValueInput}
            onChange={(e) => setContractValueInput(e.target.value)}
            className="h-8 text-xs"
          />
        </div>

        {sanctionType === "multa" && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor="dosimetria-percentual" className="text-xs">
                % Pretendido (opcional)
              </Label>
              <Badge
                variant={
                  parsedFinePercentage === undefined ||
                  (parsedFinePercentage >= 0.5 && parsedFinePercentage <= 30)
                    ? "secondary"
                    : "destructive"
                }
                className="text-[10px]"
              >
                0,5% a 30%
              </Badge>
            </div>
            <Input
              id="dosimetria-percentual"
              type="number"
              step="0.1"
              value={requestedFineInput}
              onChange={(e) => setRequestedFineInput(e.target.value)}
              placeholder="Automático"
              className="h-8 text-xs"
            />
          </div>
        )}

        {hasPeriodField && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-1">
              <Label htmlFor="dosimetria-prazo" className="text-xs">
                Prazo (meses)
              </Label>
              <Badge
                variant={limitesLegais.valid ? "secondary" : "destructive"}
                className="text-[10px]"
              >
                {sanctionType === "impedimento_licitar" ? "Até 36m" : "36m a 72m"}
              </Badge>
            </div>
            <Input
              id="dosimetria-prazo"
              type="number"
              min="1"
              value={requestedMonthsInput}
              onChange={(e) => setRequestedMonthsInput(e.target.value)}
              placeholder="Automático"
              className="h-8 text-xs"
            />
          </div>
        )}
      </div>

      {/* Atenuantes e Agravantes */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2 rounded-md border bg-background p-3">
          <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Circunstâncias Atenuantes (§ 1º, IV)
          </p>
          <div className="space-y-2">
            {MITIGATING_OPTIONS.map((opt) => (
              <label key={opt.id} className="flex cursor-pointer items-center gap-2 text-xs">
                <Checkbox
                  checked={mitigatingFactors.includes(opt.id)}
                  onCheckedChange={(checked) => toggleMitigating(opt.id, checked === true)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="space-y-2 rounded-md border bg-background p-3">
          <p className="text-xs font-semibold text-rose-700 dark:text-rose-400">
            Circunstâncias Agravantes (§ 1º, III)
          </p>
          <div className="space-y-2">
            {AGGRAVATING_OPTIONS.map((opt) => (
              <label
                key={opt.id}
                className={`flex cursor-pointer items-center gap-2 rounded text-xs ${
                  opt.highlight
                    ? "border border-rose-500/30 bg-rose-500/10 px-2 py-1 font-medium text-rose-800 dark:text-rose-300"
                    : ""
                }`}
              >
                <Checkbox
                  checked={aggravatingFactors.includes(opt.id)}
                  onCheckedChange={(checked) => toggleAggravating(opt.id, checked === true)}
                />
                {opt.highlight && <HeartPulse className="h-3.5 w-3.5 shrink-0" aria-hidden />}
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Painel de Resultado em Tempo Real */}
      <div className="grid gap-3 rounded-lg border bg-background p-3 sm:grid-cols-3">
        <div>
          <p className="text-[11px] text-muted-foreground">Percentual Líquido Sugerido</p>
          <p className="text-base font-bold text-foreground">
            {resultado.suggestedFinePercentage.toFixed(2).replace(".", ",")}%
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">Valor Estimado da Multa</p>
          <p className="text-base font-bold text-primary">
            {formatarMoeda(resultado.suggestedFineValue)}
          </p>
        </div>
        <div>
          <p className="text-[11px] text-muted-foreground">Vigência Sugerida</p>
          <p className="text-base font-bold text-foreground">
            {resultado.suggestedPeriodMonths !== null
              ? `${resultado.suggestedPeriodMonths} mês(es)`
              : "Sem restrição temporal"}
          </p>
        </div>
      </div>

      {(!limitesLegais.valid || resultado.warnings.length > 0) && (
        <Alert variant={!limitesLegais.valid ? "destructive" : "default"}>
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle className="text-xs font-semibold">
            Observações e Travas Legais (Art. 156)
          </AlertTitle>
          <AlertDescription className="text-xs">
            <ul className="mt-1 list-disc space-y-0.5 pl-4">
              {limitesLegais.errors.map((err) => (
                <li key={err}>{err}</li>
              ))}
              {resultado.warnings.map((warn) => (
                <li key={warn}>{warn}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      {/* Visualização expansível da Minuta */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setShowDraft((prev) => !prev)}
            className="h-8 px-2 text-xs"
          >
            {showDraft ? (
              <ChevronUp className="mr-1 h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="mr-1 h-3.5 w-3.5" />
            )}
            {showDraft
              ? "Ocultar Minuta do Parecer Técnico"
              : "Visualizar Minuta do Parecer Técnico"}
          </Button>

          <Button type="button" size="sm" onClick={handleApply} className="gap-1.5">
            <CheckCircle2 className="h-4 w-4" aria-hidden />
            Aplicar Dosimetria ao Registro
          </Button>
        </div>

        {showDraft && (
          <pre className="max-h-56 overflow-y-auto whitespace-pre-wrap rounded-md border bg-background p-3 font-sans text-xs text-muted-foreground">
            {resultado.technicalOpinionDraft}
          </pre>
        )}
      </div>

      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <Calculator className="h-3.5 w-3.5" aria-hidden />O cálculo preenche os campos de medida,
        fundamento legal, vigência e motivo no registro abaixo sem gravar automaticamente.
      </p>
    </div>
  );
}
