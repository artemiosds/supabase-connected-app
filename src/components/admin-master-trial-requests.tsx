import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { loadTrialRequests, reviewTrialRequest, type TrialRequest } from "@/lib/commercial-trial";

export function AdminMasterTrialRequests({ onChange }: { onChange: () => Promise<void> | void }) {
  const [requests, setRequests] = useState<TrialRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState(false);
  const [selected, setSelected] = useState<{ id: string; approve: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const reload = useCallback(async () => {
    setLoading(true);
    setFailure(false);
    try {
      setRequests(await loadTrialRequests());
    } catch {
      setRequests([]);
      setFailure(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);

  async function confirm() {
    if (!selected || busy) return;
    setBusy(true);
    try {
      await reviewTrialRequest(selected.id, selected.approve);
      toast.success(
        selected.approve ? "Organização de demonstração provisionada." : "Solicitação recusada.",
      );
      setSelected(null);
      await reload();
      await onChange();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Não foi possível analisar a solicitação.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-lg">Solicitações de demonstração</CardTitle>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void reload()}
          disabled={loading || busy}
        >
          Atualizar solicitações
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          A aprovação cria uma Secretaria isolada por 15 dias, com até 5 usuários e cotas de IA
          limitadas. Não gera cobrança.
        </p>
        {loading ? (
          <p role="status">Carregando solicitações...</p>
        ) : failure ? (
          <p role="alert">Consulta de solicitações indisponível.</p>
        ) : requests.length === 0 ? (
          <p role="status">Nenhuma solicitação registrada.</p>
        ) : (
          <div className="divide-y rounded-lg border">
            {requests.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
                <div className="min-w-0 space-y-1">
                  <p className="font-medium break-words">{r.organization_name}</p>
                  <p className="text-sm text-muted-foreground break-all">
                    {r.contact_email} · {r.plan_id}
                  </p>
                  <Badge variant="outline">
                    {r.status === "pending"
                      ? "Pendente"
                      : r.status === "approved"
                        ? "Aprovada"
                        : "Recusada"}
                  </Badge>
                </div>
                {r.status === "pending" &&
                  (selected?.id === r.id ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs">
                        {selected.approve ? "Confirmar provisionamento?" : "Confirmar recusa?"}
                      </span>
                      <Button size="sm" disabled={busy} onClick={() => void confirm()}>
                        Confirmar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setSelected(null)}
                      >
                        Voltar
                      </Button>
                    </div>
                  ) : (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        disabled={busy}
                        onClick={() => setSelected({ id: r.id, approve: true })}
                      >
                        Aprovar
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => setSelected({ id: r.id, approve: false })}
                      >
                        Recusar
                      </Button>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
