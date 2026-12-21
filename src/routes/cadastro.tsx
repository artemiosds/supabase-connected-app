import { createFileRoute, Link } from "@tanstack/react-router";
import { useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { CommercialTrialForm } from "@/components/commercial-trial-form";
import { AuthShell } from "@/components/auth-shell";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export const Route = createFileRoute("/cadastro")({
  validateSearch: (search: Record<string, unknown>): { plano?: string } =>
    typeof search["plano"] === "string" ? { plano: search["plano"] } : {},
  head: () => ({
    meta: [
      { title: "Criar conta — Gestão de Fornecedores da Saúde" },
      {
        name: "description",
        content: "Crie sua conta na plataforma de gestão de fornecedores para a saúde.",
      },
      { property: "og:title", content: "Criar conta — Gestão de Fornecedores da Saúde" },
      {
        property: "og:description",
        content: "Crie sua conta na plataforma de gestão de fornecedores para a saúde.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Cadastro,
});

function Cadastro() {
  const { signUp, session, loading } = useAuth();
  const { plano } = Route.useSearch();
  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [confirmacaoPendente, setConfirmacaoPendente] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const envioEmCurso = useRef(false);

  async function aoEnviar(e: FormEvent) {
    e.preventDefault();
    if (envioEmCurso.current) return;
    if (senha.length < 10) {
      setErro("A senha deve ter no mínimo 10 caracteres.");
      return;
    }
    envioEmCurso.current = true;
    setErro(null);
    setEnviando(true);
    try {
      const resultado = await signUp(email.trim(), senha, nome.trim());
      if (resultado.error) {
        setErro(resultado.error);
        return;
      }
      if (resultado.precisaConfirmarEmail) setConfirmacaoPendente(true);
      // The authenticated form appears when Auth publishes the new session.
    } catch {
      setErro("Não foi possível concluir o cadastro. Confira a conexão e tente novamente.");
    } finally {
      envioEmCurso.current = false;
      setEnviando(false);
    }
  }

  if (loading)
    return (
      <AuthShell title="Cadastro" subtitle="Consultando sessão.">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      </AuthShell>
    );

  if (session) {
    return (
      <AuthShell
        title="Demonstração de 15 dias"
        subtitle="Solicite seu ambiente institucional ou acesse o portal existente."
      >
        <CommercialTrialForm
          key={session.user.id}
          userId={session.user.id}
          initialPlan={plano ?? ""}
          emailConfirmed={!!session.user.email_confirmed_at}
        />
      </AuthShell>
    );
  }

  if (confirmacaoPendente) {
    return (
      <AuthShell
        title="Verifique seu e-mail"
        subtitle="Enviamos um link de confirmação para o e-mail informado."
      >
        <div className="flex items-start gap-3 rounded-md bg-primary/10 p-3 text-sm">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          <p className="text-foreground">
            Confirme seu cadastro acessando o link enviado a <strong>{email}</strong>. Depois, entre
            para completar a solicitação de demonstração.
          </p>
        </div>
        <Button asChild variant="outline" className="mt-4 w-full">
          <Link
            to="/entrar"
            search={plano ? { demonstracao: true, plano } : { demonstracao: true }}
          >
            Confirmar e entrar
          </Link>
        </Button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Criar conta"
      subtitle="Crie sua conta para solicitar 15 dias de demonstração, sem cobrança automática."
    >
      <form onSubmit={aoEnviar} className="space-y-4" aria-busy={enviando}>
        <div className="space-y-2">
          <Label htmlFor="nome">Nome completo</Label>
          <Input
            id="nome"
            required
            value={nome}
            onChange={(e) => setNome(e.target.value)}
            placeholder="Ex.: Maria Souza"
            autoComplete="name"
            className="h-11"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="email">E-mail</Label>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nome@orgao.gov.br"
            className="h-11"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="senha">Senha</Label>
          <Input
            id="senha"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            aria-describedby="senha-requisitos"
            className="h-11"
            value={senha}
            onChange={(e) => setSenha(e.target.value)}
          />
          <p id="senha-requisitos" className="text-xs text-muted-foreground">
            Mínimo de 10 caracteres.
          </p>
        </div>
        {erro && (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {erro}
          </p>
        )}
        <Button type="submit" className="h-11 w-full" disabled={enviando}>
          {enviando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {enviando ? "Criando conta..." : "Criar conta"}
        </Button>
      </form>
      <p className="mt-4 text-center text-sm text-muted-foreground">
        Já tem conta?{" "}
        <Link
          to="/entrar"
          search={plano ? { demonstracao: true, plano } : { demonstracao: true }}
          className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
        >
          Entrar
        </Link>
      </p>
    </AuthShell>
  );
}
