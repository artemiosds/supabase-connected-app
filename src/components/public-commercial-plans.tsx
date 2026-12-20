import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { loadPublicPlans, type PublicCommercialPlan } from "@/lib/commercial-trial";
import { formatarMoeda } from "@/lib/contratacao";

export function PublicCommercialPlans() {
  const [plans, setPlans] = useState<PublicCommercialPlan[] | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    void loadPublicPlans()
      .then((data) => {
        if (active) setPlans(data);
      })
      .catch(() => {
        if (active) setUnavailable(true);
      });
    return () => {
      active = false;
    };
  }, []);
  return (
    <section id="planos" className="border-t bg-background px-4 py-14 sm:px-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            Planos para sua organização
          </h2>
          <p className="mt-2 max-w-3xl text-muted-foreground">
            Solicite uma demonstração gratuita de 15 dias. O acesso é liberado após análise do
            cadastro, sem cartão ou cobrança automática. Valores mensais de referência para
            contratação posterior.
          </p>
        </div>
        {unavailable ? (
          <p role="status" className="text-muted-foreground">
            Catálogo temporariamente indisponível.
          </p>
        ) : plans === null ? (
          <p role="status" className="text-muted-foreground">
            Carregando planos...
          </p>
        ) : plans.length === 0 ? (
          <p role="status">Nenhum plano disponível no momento.</p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {plans.map((plan) => (
              <article key={plan.id} className="flex flex-col gap-4 rounded-xl border bg-card p-5">
                <h3 className="text-lg font-semibold">{plan.name}</h3>
                <p className="text-sm text-muted-foreground">{plan.description}</p>
                <p className="text-2xl font-bold">
                  {formatarMoeda(plan.monthly_fee)}
                  <span className="text-sm font-normal text-muted-foreground"> / mês</span>
                </p>
                <p className="text-sm text-muted-foreground">
                  Até {plan.max_users} usuários no plano contratado.
                </p>
                <Link
                  to="/cadastro"
                  search={{ plano: plan.id }}
                  className="mt-auto rounded-md bg-primary px-3 py-2.5 text-center text-sm font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  Solicitar demonstração
                </Link>
              </article>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
