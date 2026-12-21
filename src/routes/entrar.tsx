import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { PortalAuthShell } from "@/components/portal-auth-shell";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

declare const __PRIMUS_REVISION__: string;

type PortalEntrada = "master" | "secretaria" | "suporte";

type EntradaSearch = { portal?: PortalEntrada; demonstracao?: boolean; plano?: string };

function parsePortalEntrada(value: unknown): PortalEntrada | undefined {
  if (value === "master" || value === "secretaria" || value === "suporte") return value;
  return undefined;
}

export const Route = createFileRoute("/entrar")({
  validateSearch: (search: Record<string, unknown>): EntradaSearch => {
    const portal = parsePortalEntrada(search["portal"]);
    return portal
      ? { portal }
      : search["demonstracao"] === true || search["demonstracao"] === "true"
        ? {
            demonstracao: true,
            ...(typeof search["plano"] === "string" ? { plano: search["plano"] } : {}),
          }
        : {};
  },
  head: () => ({
    meta: [
      { title: "Entrar — Gestão de Fornecedores da Saúde" },
      {
        name: "description",
        content: "Acesse sua conta na plataforma de gestão de fornecedores para a saúde.",
      },
      { property: "og:title", content: "Entrar — Gestão de Fornecedores da Saúde" },
      {
        property: "og:description",
        content: "Acesse sua conta na plataforma de gestão de fornecedores para a saúde.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex, nofollow" },
    ],
  }),
  component: Entrar,
});

function Entrar() {
  const { portal, demonstracao, plano } = Route.useSearch();
  const { signIn, session, loading } = useAuth();
  const navigate = useNavigate();
  const irParaPortal = useCallback(
    (replace = false) => {
      if (portal === "master") {
        void navigate({ to: "/admin-master", replace });
        return;
      }
      if (portal === "suporte") {
        void navigate({ to: "/suporte", replace });
        return;
      }
      if (demonstracao) {
        void navigate({ to: "/cadastro", search: plano ? { plano } : {}, replace });
        return;
      }
      void navigate({ to: "/painel", replace });
    },
    [navigate, portal, demonstracao, plano],
  );
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const envioEmCurso = useRef(false);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    if (!loading && session) irParaPortal(true);
  }, [loading, session, irParaPortal]);

  const convitePendente =
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).get("convite") === "1";

  async function aoEnviar(e: FormEvent) {
    e.preventDefault();
    if (envioEmCurso.current) return;
    envioEmCurso.current = true;
    setErro(null);
    setEnviando(true);
    try {
      const erroLogin = await signIn(email.trim(), senha);
      if (erroLogin) {
        setErro(erroLogin);
        return;
      }
      irParaPortal();
    } catch {
      setErro("Não foi possível concluir o acesso. Confira a conexão e tente novamente.");
    } finally {
      envioEmCurso.current = false;
      setEnviando(false);
    }
  }

  return (
    <PortalAuthShell portal={portal}>
      <form onSubmit={aoEnviar} className="space-y-4" aria-busy={enviando}>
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
          <div className="relative">
            <Input
              id="senha"
              type={mostrarSenha ? "text" : "password"}
              autoComplete="current-password"
              required
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              className="h-11 pr-12"
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              specular={false}
              className="absolute right-0 top-1/2 h-11 w-11 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              onClick={() => setMostrarSenha((visivel) => !visivel)}
              aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
              aria-controls="senha"
            >
              {mostrarSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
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
          {enviando ? "Entrando..." : "Entrar"}
        </Button>
      </form>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-sm">
        <Link
          to="/recuperar-senha"
          className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline"
        >
          Esqueci minha senha
        </Link>
        <Link
          to="/cadastro"
          search={plano ? { plano } : {}}
          className="inline-flex min-h-11 items-center text-muted-foreground underline-offset-4 hover:underline"
        >
          Criar conta
        </Link>
      </div>
      {typeof __PRIMUS_REVISION__ === "string" && __PRIMUS_REVISION__ && (
        <p className="mt-4 text-center text-xs text-muted-foreground">
          Versão {__PRIMUS_REVISION__.slice(0, 12)}
        </p>
      )}
    </PortalAuthShell>
  );
}
