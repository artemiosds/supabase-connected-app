import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowLeft, Loader2 } from "lucide-react";
import { MyTasks } from "@/components/dashboard/my-tasks";
import { useAuth } from "@/hooks/use-auth";
import { useTenant } from "@/hooks/use-tenant";
import { useTestDataVisibility } from "@/hooks/use-test-data-visibility";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

// Rota própria do detalhe de pendências: a entrada do modo básico mostra
// só o resumo clicável, e a lista completa (filtros, administração e
// qualidade de dados) vive aqui, sem empilhar na tela inicial.
export const Route = createFileRoute("/_authenticated/pendencias")({
  head: () => ({ meta: [{ title: "Minhas pendências — Primus Gestão" }] }),
  component: Pendencias,
});

function Pendencias() {
  const { session } = useAuth();
  const { selecionado, loading: carregandoTenant } = useTenant();
  const { showTestData } = useTestDataVisibility();

  if (carregandoTenant) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 pb-10">
      <header className="space-y-2">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to="/painel">
            <ArrowLeft className="size-4" aria-hidden />
            Voltar ao início
          </Link>
        </Button>
        <h1 className="text-3xl font-bold tracking-tight">Minhas pendências</h1>
        <p className="text-base text-muted-foreground">
          {selecionado
            ? `${selecionado.nome} — o que está sob sua responsabilidade, uma pendência por vez.`
            : "O que está sob sua responsabilidade, uma pendência por vez."}
        </p>
      </header>
      {!selecionado || !session?.user.id ? (
        <Alert>
          <AlertTitle>Nenhuma Secretaria selecionada</AlertTitle>
          <AlertDescription>
            Selecione uma Secretaria vinculada para ver suas pendências.
          </AlertDescription>
        </Alert>
      ) : (
        <MyTasks
          key={`${selecionado.id}:${session.user.id}`}
          tenantId={selecionado.id}
          userId={session.user.id}
          showTestData={showTestData}
        />
      )}
    </div>
  );
}
