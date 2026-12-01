import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Building2, Check, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { db, bancoNaoConfigurado } from "@/lib/db";
import { useTenant } from "@/hooks/use-tenant";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_authenticated/organizacoes")({
  head: () => ({
    meta: [
      { title: "Organizações — Gestão de Fornecedores da Saúde" },
      {
        name: "description",
        content: "Organizações às quais você tem acesso na plataforma.",
      },
      { property: "og:title", content: "Organizações — Gestão de Fornecedores da Saúde" },
      {
        property: "og:description",
        content: "Organizações às quais você tem acesso na plataforma.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Organizacoes,
});

function gerarSlug(nome: string): string {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

type PerfilAdministrador = {
  id: string;
  full_name: string;
  email: string;
};

function Organizacoes() {
  const { session } = useAuth();
  const { tenants, loading, bancoPendente, erro, selecionado, selecionar, recarregar } =
    useTenant();
  const [aberto, setAberto] = useState(false);
  const [nome, setNome] = useState("");
  const [slug, setSlug] = useState("");
  const [adminUserId, setAdminUserId] = useState("");
  const [administradores, setAdministradores] = useState<PerfilAdministrador[]>([]);
  const [carregandoAdministradores, setCarregandoAdministradores] = useState(false);
  const [erroAdministradores, setErroAdministradores] = useState<string | null>(null);
  const [verificandoPermissao, setVerificandoPermissao] = useState(true);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [erroPermissao, setErroPermissao] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [erroCriacao, setErroCriacao] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // A criacao de organizacoes e exclusiva do superadministrador global ativo.
  useEffect(() => {
    let ativo = true;

    async function verificarPermissao() {
      if (loading) return;
      if (!session?.user.id || bancoPendente) {
        setIsPlatformAdmin(false);
        setVerificandoPermissao(false);
        return;
      }

      setVerificandoPermissao(true);
      setErroPermissao(null);
      const { data, error } = await db
        .from("platform_admins")
        .select("user_id")
        .eq("user_id", session.user.id)
        .eq("is_active", true)
        .maybeSingle();

      if (!ativo) return;
      if (error) setErroPermissao(error.message);
      setIsPlatformAdmin(!error && data?.user_id === session.user.id);
      setVerificandoPermissao(false);
    }

    void verificarPermissao().catch((error: unknown) => {
      if (!ativo) return;
      setIsPlatformAdmin(false);
      setErroPermissao(
        error instanceof Error ? error.message : "Não foi possível verificar a permissão global.",
      );
      setVerificandoPermissao(false);
    });

    return () => {
      ativo = false;
    };
  }, [session?.user.id, bancoPendente, loading, refreshTick]);

  // O administrador municipal deve ser um usuario cadastrado e nao pode ser superadmin global.
  useEffect(() => {
    let ativo = true;

    async function carregarAdministradores() {
      if (!isPlatformAdmin) {
        setAdministradores([]);
        setAdminUserId("");
        setCarregandoAdministradores(false);
        return;
      }

      setCarregandoAdministradores(true);
      setErroAdministradores(null);

      const { data, error: candidatesError } = await db.rpc("list_tenant_admin_candidates");

      if (!ativo) return;

      if (candidatesError) {
        setAdministradores([]);
        setAdminUserId("");
        setErroAdministradores(candidatesError.message);
      } else {
        const disponiveis = (data ?? []).map((perfil) => ({
          id: perfil.user_id,
          full_name: perfil.full_name,
          email: perfil.email ?? "",
        }));
        setAdministradores(disponiveis);
        setAdminUserId((atual) =>
          disponiveis.some((perfil) => perfil.id === atual) ? atual : (disponiveis[0]?.id ?? ""),
        );
      }

      setCarregandoAdministradores(false);
    }

    void carregarAdministradores().catch((error: unknown) => {
      if (!ativo) return;
      setErroAdministradores(
        error instanceof Error ? error.message : "Não foi possível carregar os usuários.",
      );
      setAdministradores([]);
      setAdminUserId("");
      setCarregandoAdministradores(false);
    });

    return () => {
      ativo = false;
    };
  }, [isPlatformAdmin, refreshTick]);

  async function aoCriar(e: FormEvent) {
    e.preventDefault();
    setErroCriacao(null);

    if (!adminUserId) {
      setErroCriacao("Selecione um usuário cadastrado para administrar esta organização.");
      return;
    }

    setCriando(true);
    try {
      const { data: created, error } = await db.rpc("create_tenant_with_admin", {
        p_name: nome.trim(),
        p_slug: slug.trim(),
        p_admin_user_id: adminUserId,
      });

      if (error) {
        if (bancoNaoConfigurado(error.message)) {
          setErroCriacao(
            "Não foi possível acessar a estrutura de organizações no momento. Verifique a conexão e as permissões do banco antes de tentar novamente.",
          );
        } else {
          setErroCriacao(error.message);
        }
        return;
      }

      const tenantId =
        created && typeof created === "object" && !Array.isArray(created)
          ? (created as { tenant_id?: unknown }).tenant_id
          : null;
      if (typeof tenantId === "string" && tenantId) {
        const { error: onboardingError } = await db.rpc("apply_tenant_onboarding_defaults", {
          p_tenant_id: tenantId,
        });
        if (onboardingError) {
          toast.warning(
            "Organização criada, mas os papéis e modelos padrão precisam ser aplicados manualmente.",
          );
        }
      }

      toast.success("Organização criada com papéis e modelos iniciais.");
      setAberto(false);
      setNome("");
      setSlug("");
      setAdminUserId("");
      setRefreshTick((t) => t + 1);
      recarregar();
    } catch (error) {
      setErroCriacao(
        error instanceof Error ? error.message : "Não foi possível criar a organização.",
      );
    } finally {
      setCriando(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">Organizações</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Organizações às quais você tem acesso.
          </p>
        </div>
        {isPlatformAdmin && !verificandoPermissao && (
          <Dialog open={aberto} onOpenChange={setAberto}>
            <DialogTrigger asChild>
              <Button>
                <Plus className="h-4 w-4" aria-hidden />
                Nova organização
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Nova organização</DialogTitle>
                <DialogDescription>
                  Escolha uma conta municipal já cadastrada para ser o administrador. A conta global
                  não será membro desta Secretaria.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={aoCriar} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="nome-org">Nome</Label>
                  <Input
                    id="nome-org"
                    required
                    minLength={3}
                    maxLength={160}
                    value={nome}
                    onChange={(e) => {
                      setNome(e.target.value);
                      setSlug(gerarSlug(e.target.value));
                    }}
                    placeholder="Ex.: Secretaria Municipal de Saúde de Exemplo"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="slug-org">Identificador amigável</Label>
                  <Input
                    id="slug-org"
                    required
                    minLength={3}
                    maxLength={63}
                    value={slug}
                    onChange={(e) => setSlug(gerarSlug(e.target.value))}
                    placeholder="ex.: sms-exemplo"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="admin-org">Administrador municipal</Label>
                  <Select
                    value={adminUserId}
                    onValueChange={setAdminUserId}
                    disabled={carregandoAdministradores || administradores.length === 0}
                  >
                    <SelectTrigger id="admin-org">
                      <SelectValue
                        placeholder={
                          carregandoAdministradores
                            ? "Carregando usuários..."
                            : "Selecione um usuário cadastrado"
                        }
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {administradores.map((perfil) => (
                        <SelectItem key={perfil.id} value={perfil.id}>
                          {perfil.full_name} · {perfil.email}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    O usuário precisa ter uma conta criada antes de ser selecionado.
                  </p>
                  {administradores.length === 0 &&
                    !carregandoAdministradores &&
                    !erroAdministradores && (
                      <p className="text-xs text-muted-foreground">
                        Nenhuma conta municipal confirmada disponível. Crie outra conta pela tela
                        pública de cadastro, confirme o e-mail e atualize esta lista.
                      </p>
                    )}
                </div>
                {erroAdministradores && (
                  <Alert variant="destructive">
                    <AlertDescription>{erroAdministradores}</AlertDescription>
                  </Alert>
                )}
                {erroCriacao && (
                  <Alert variant="destructive">
                    <AlertDescription>{erroCriacao}</AlertDescription>
                  </Alert>
                )}
                <DialogFooter>
                  <Button
                    type="submit"
                    disabled={
                      criando || carregandoAdministradores || !adminUserId || !!erroAdministradores
                    }
                  >
                    {criando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                    Criar organização
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        )}
      </div>

      {!verificandoPermissao && !isPlatformAdmin && (
        <Alert variant="destructive">
          <AlertTitle>Esta conta não está reconhecida como administradora global</AlertTitle>
          <AlertDescription>
            {erroPermissao
              ? `Não foi possível consultar sua permissão no banco: ${erroPermissao}`
              : `O login atual (${session?.user.email ?? "sem e-mail"}) não possui autorização de administrador global cadastrada. Entre com a conta global autorizada.`}
          </AlertDescription>
          <div className="mt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                setRefreshTick((t) => t + 1);
                recarregar();
              }}
            >
              Verificar novamente
            </Button>
          </div>
        </Alert>
      )}

      {isPlatformAdmin && !carregandoAdministradores && administradores.length === 0 && (
        <Alert>
          <AlertTitle>Falta cadastrar o primeiro administrador municipal</AlertTitle>
          <AlertDescription>
            Sua conta global está reconhecida. No momento não existe outra conta de usuário para
            receber a administração da Secretaria. Cadastre uma segunda conta com outro e-mail,
            confirme o endereço e atualize a lista abaixo. A conta global não pode ser selecionada
            como administrador municipal.
          </AlertDescription>
          <div className="mt-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setRefreshTick((t) => t + 1)}
            >
              Atualizar lista de usuários
            </Button>
          </div>
        </Alert>
      )}

      {bancoPendente && (
        <Alert variant="destructive">
          <AlertTitle>Estrutura do banco não aplicada</AlertTitle>
          <AlertDescription>
            A estrutura inicial da Fase 1 (organizações, vínculos, permissões e auditoria) aguarda
            aprovação e implantação controlada no banco. Enquanto isso, esta lista ficará vazia.
          </AlertDescription>
        </Alert>
      )}
      {erro && !bancoPendente && (
        <Alert variant="destructive">
          <AlertTitle>Erro ao carregar organizações</AlertTitle>
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {!bancoPendente && !erro && (
        <div className="overflow-hidden rounded-2xl border border-border/70 bg-card/90 shadow-2xs">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nome</TableHead>
                <TableHead className="hidden sm:table-cell">Identificador</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="text-right">Ação</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <TableRow key={i} aria-busy="true">
                    <TableCell>
                      <Skeleton className="h-4 w-52 rounded" />
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <Skeleton className="h-3.5 w-28 rounded" />
                    </TableCell>
                    <TableCell>
                      <Skeleton className="h-5 w-16 rounded-full" />
                    </TableCell>
                    <TableCell className="text-right">
                      <Skeleton className="ml-auto h-8 w-24 rounded-md" />
                    </TableCell>
                  </TableRow>
                ))
              ) : tenants.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-8">
                    <EmptyState
                      icon={Building2}
                      title="Nenhuma organização vinculada"
                      description={
                        isPlatformAdmin
                          ? "Nenhuma organização cadastrada ainda. Crie a primeira Secretaria para começar a operar."
                          : "Sua conta ainda não possui vínculo ativo com nenhuma Secretaria ou Órgão público."
                      }
                      {...(isPlatformAdmin
                        ? {
                            action: {
                              label: "Nova organização",
                              onClick: () => setAberto(true),
                              icon: Plus,
                            },
                          }
                        : {})}
                    />
                  </TableCell>
                </TableRow>
              ) : (
                tenants.map((t) => (
                  <TableRow key={t.id} className="transition-colors hover:bg-muted/40">
                    <TableCell className="font-medium text-foreground">{t.nome}</TableCell>
                    <TableCell className="hidden text-muted-foreground sm:table-cell">
                      {t.slug}
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={t.status === "active" ? "secondary" : "outline"}
                        className={
                          t.status === "active"
                            ? ""
                            : "border-muted-foreground/40 text-muted-foreground"
                        }
                      >
                        {t.status === "active"
                          ? "Ativa"
                          : t.status === "suspended"
                            ? "Suspensa"
                            : t.status === "closed"
                              ? "Encerrada"
                              : "Situação desconhecida"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      {selecionado?.id === t.id ? (
                        <Badge
                          variant="secondary"
                          className="gap-1 border-primary/20 bg-primary/10 text-primary"
                        >
                          <Check className="h-3 w-3" />
                          Selecionada
                        </Badge>
                      ) : (
                        <Button variant="outline" size="sm" onClick={() => selecionar(t.id)}>
                          Selecionar
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
