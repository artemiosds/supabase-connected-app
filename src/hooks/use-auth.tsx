import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { QueryClientContext } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

function traduzErro(mensagem: string): string {
  if (mensagem.includes("Invalid login credentials")) {
    return "E-mail ou senha incorretos.";
  }
  if (mensagem.includes("User already registered")) {
    return "Já existe uma conta com este e-mail.";
  }
  if (mensagem.toLowerCase().includes("rate limit")) {
    return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  }
  if (mensagem.toLowerCase().includes("password should be at least")) {
    return "A senha não atende ao tamanho mínimo exigido pelo sistema.";
  }
  if (mensagem.includes("Email not confirmed")) {
    return "Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada.";
  }
  return mensagem;
}

type AuthContextValue = {
  session: Session | null;
  loading: boolean;
  signIn: (email: string, senha: string) => Promise<string | null>;
  signUp: (
    email: string,
    senha: string,
    nome: string,
  ) => Promise<{ error: string | null; precisaConfirmarEmail: boolean }>;
  signOut: () => Promise<void>;
  requestPasswordReset: (email: string) => Promise<string | null>;
  updatePassword: (senha: string) => Promise<string | null>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useContext(QueryClientContext);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const limparEstadoSessaoLocal = useCallback(
    (limparDrafts = false) => {
      queryClient?.clear();
      if (!limparDrafts || typeof window === "undefined") return;
      try {
        window.localStorage.removeItem("gfs:organizacao-id");
        const chavesParaRemover: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const chave = window.localStorage.key(i);
          if (
            chave &&
            (chave.startsWith("primus_draft__") || chave.startsWith("primus_fiscalapi_key__"))
          ) {
            chavesParaRemover.push(chave);
          }
        }
        for (const chave of chavesParaRemover) {
          window.localStorage.removeItem(chave);
        }
      } catch {
        // Ignora indisponibilidade de storage local
      }
    },
    [queryClient],
  );

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((event, novaSessao) => {
      setSession(novaSessao);
      if (event === "SIGNED_OUT" || !novaSessao) {
        limparEstadoSessaoLocal(event === "SIGNED_OUT");
      }
    });
    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [limparEstadoSessaoLocal]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      loading,
      signIn: async (email, senha) => {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password: senha,
        });
        return error ? traduzErro(error.message) : null;
      },
      signUp: async (email, senha, nome) => {
        const { data, error } = await supabase.auth.signUp({
          email,
          password: senha,
          options: { data: { full_name: nome, display_name: nome } },
        });
        if (error) return { error: traduzErro(error.message), precisaConfirmarEmail: false };
        return { error: null, precisaConfirmarEmail: !!data.user && !data.session };
      },
      signOut: async () => {
        try {
          await supabase.auth.signOut();
        } finally {
          limparEstadoSessaoLocal(true);
        }
      },
      requestPasswordReset: async (email) => {
        const { error } = await supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}/redefinir-senha`,
        });
        return error ? traduzErro(error.message) : null;
      },
      updatePassword: async (senha) => {
        const { error } = await supabase.auth.updateUser({ password: senha });
        return error ? traduzErro(error.message) : null;
      },
    }),
    [session, loading, limparEstadoSessaoLocal],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de AuthProvider");
  return ctx;
}
