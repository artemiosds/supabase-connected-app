import { AlertCircle, Settings2 } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { PlatformPlanTemplate } from "@/lib/admin-master-helper";

type ModuleOption = { key: string; label: string; description: string };

interface AdminMasterPlansProps {
  plans: readonly PlatformPlanTemplate[];
  plansBackedByDatabase: boolean;
  planosMrr: readonly { plano: string; mrr: number }[];
  modules: readonly ModuleOption[];
  planCounts: Record<string, number>;
  money: (value: number) => string;
  abrirEdicaoPlano: (plan: PlatformPlanTemplate) => void;
}

export function AdminMasterPlans({
  plans,
  plansBackedByDatabase,
  planosMrr,
  modules,
  planCounts,
  money,
  abrirEdicaoPlano,
}: AdminMasterPlansProps) {
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">Planos comerciais</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Configure preços padrão, limites de usuários, cotas de IA e pacotes de módulos aplicados
            automaticamente ao cadastrar novas Secretarias.
          </p>
        </div>
        <Badge variant={plansBackedByDatabase ? "default" : "secondary"}>
          {plansBackedByDatabase ? "Catálogo sincronizado no banco" : "Padrão local"}
        </Badge>
      </div>
      {!plansBackedByDatabase && (
        <Alert>
          <AlertCircle className="h-4 w-4" aria-hidden />
          <AlertTitle>Aguardando migration do catálogo de planos no banco</AlertTitle>
          <AlertDescription>
            Os valores padrão abaixo já preenchem novos cadastros automaticamente. Para persistir
            alterações no catálogo, aplique a migration SQL{" "}
            <code>20261124130000_platform_plans_modules_ai_quota.sql</code> no Supabase.
          </AlertDescription>
        </Alert>
      )}
      <div className="grid gap-4 md:grid-cols-2">
        {plans.map((plan) => {
          const mrrPlano = planosMrr.find((p) => p.plano === plan.id)?.mrr ?? 0;
          const activeModules = modules.filter((m) => plan.default_modules[m.key] === true);
          return (
            <Card key={plan.id} className="flex flex-col justify-between">
              <CardHeader className="flex flex-row items-start justify-between gap-3 space-y-0">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-lg">{plan.name}</CardTitle>
                    <Badge variant={plan.is_active ? "outline" : "secondary"}>
                      {plan.is_active ? "Ativo" : "Oculto"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{plan.description}</p>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!plansBackedByDatabase}
                  onClick={() => abrirEdicaoPlano(plan)}
                >
                  <Settings2 className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  Editar padrão
                </Button>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3 rounded-lg bg-muted/40 p-3 text-xs sm:grid-cols-4">
                  <div>
                    <p className="text-muted-foreground">Mensalidade</p>
                    <p className="mt-0.5 font-semibold">{money(plan.default_monthly_fee)}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Usuários padrão</p>
                    <p className="mt-0.5 font-semibold">{plan.default_max_users}</p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Cota IA / mês</p>
                    <p className="mt-0.5 font-semibold">
                      {plan.default_ai_monthly_budget_usd != null
                        ? `US$ ${plan.default_ai_monthly_budget_usd.toFixed(0)}`
                        : "Livre"}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">Clientes (MRR)</p>
                    <p className="mt-0.5 font-semibold text-primary">
                      {planCounts[plan.id]} ({money(mrrPlano)})
                    </p>
                  </div>
                </div>
                <div>
                  <p className="mb-1.5 text-xs font-medium text-muted-foreground">
                    Módulos inclusos ({activeModules.length}/{modules.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {modules.map((module) => {
                      const included = plan.default_modules[module.key] === true;
                      return (
                        <Badge
                          key={module.key}
                          variant={included ? "secondary" : "outline"}
                          className={included ? "" : "opacity-45"}
                        >
                          {module.label}
                        </Badge>
                      );
                    })}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </>
  );
}
