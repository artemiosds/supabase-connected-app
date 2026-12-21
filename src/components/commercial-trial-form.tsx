import { useEffect, useState, type FormEvent } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  loadMyTrialRequest,
  loadPublicPlans,
  submitTrialRequest,
  type TrialRequest,
  type PublicCommercialPlan,
} from "@/lib/commercial-trial";
import { formatarMoeda } from "@/lib/contratacao";

export function CommercialTrialForm({
  userId,
  initialPlan,
  emailConfirmed,
}: {
  userId: string;
  initialPlan: string;
  emailConfirmed: boolean;
}) {
  const [plans, setPlans] = useState<PublicCommercialPlan[]>([]);
  const [request, setRequest] = useState<TrialRequest | null>(null);
  const [name, setName] = useState("");
  const [plan, setPlan] = useState(initialPlan);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setPlans([]);
    void loadMyTrialRequest(userId)
      .then(async (current) => {
        if (!active) return;
        setRequest(current);
        // An existing request stays accessible even when the catalogue is unavailable.
        if (current || !emailConfirmed) return;
        const catalog = await loadPublicPlans();
        if (!active) return;
        setPlans(catalog);
        setPlan((previous) => (catalog.some((p) => p.id === previous) ? previous : ""));
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Consulta indisponível.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, emailConfirmed, refresh]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving || !emailConfirmed || !plans.some((p) => p.id === plan)) return;
    setSaving(true);
    setError(null);
    try {
      await submitTrialRequest(name, plan);
      setRequest(await loadMyTrialRequest(userId));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Não foi possível solicitar a demonstração.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {loading ? (
        <p role="status">Consultando cadastro...</p>
      ) : request ? (
        <div className="space-y-2 rounded-md border p-4">
          <p className="font-semibold">
            {request.status === "approved"
              ? "Demonstração aprovada"
              : request.status === "rejected"
                ? "Solicitação não aprovada"
                : "Solicitação recebida"}
          </p>
          <p className="text-sm text-muted-foreground">
            {request.status === "approved"
              ? "Sua organização foi provisionada. Acesse o portal para começar."
              : request.status === "rejected"
                ? "O cadastro foi analisado pela equipe comercial. Entre em contato com o suporte para orientações."
                : "A equipe comercial analisará o cadastro. Os 15 dias começam somente após a aprovação."}
          </p>
          <p className="text-sm">{request.organization_name}</p>
          <Button variant="outline" size="sm" onClick={() => setRefresh((value) => value + 1)}>
            Consultar situação
          </Button>
        </div>
      ) : !emailConfirmed ? (
        <p role="status">Confirme o e-mail da conta antes de solicitar a demonstração.</p>
      ) : plans.length > 0 ? (
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="organization">Nome da organização</Label>
            <Input
              id="organization"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={3}
              maxLength={160}
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="plan-trial">Plano de interesse</Label>
            <select
              id="plan-trial"
              value={plan}
              onChange={(e) => setPlan(e.target.value)}
              required
              className="w-full rounded-md border bg-background p-2 text-sm"
            >
              <option value="" disabled>
                Selecione um plano
              </option>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatarMoeda(p.monthly_fee)}/mês
                </option>
              ))}
            </select>
          </div>
          <p className="text-sm text-muted-foreground">
            15 dias após aprovação, sem cobrança automática. Até 5 usuários durante a demonstração.
            Use apenas dados de teste ou dados autorizados.
          </p>
          <Button type="submit" className="w-full" disabled={saving || !plan}>
            {saving ? "Enviando..." : "Solicitar demonstração"}
          </Button>
        </form>
      ) : !error ? (
        <p role="status">Nenhum plano disponível.</p>
      ) : null}
      {error && (
        <div className="space-y-2">
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
          <Button variant="outline" size="sm" onClick={() => setRefresh((value) => value + 1)}>
            Consultar novamente
          </Button>
        </div>
      )}
      <Button asChild variant="outline" className="w-full">
        <Link to="/painel">Acessar portal operacional</Link>
      </Button>
    </div>
  );
}
