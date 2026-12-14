import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  Building2,
  FileText,
  History,
  HeartPulse,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Settings,
  ShieldCheck,
  Users,
  Truck,
  ScrollText,
  Workflow,
  ListTree,
  LockKeyhole,
  Clock3,
  BarChart3,
  CalendarClock,
  Search,
} from "lucide-react";
import { SinoAlertas } from "@/components/sino-alertas";
import { ThemeToggle } from "@/components/theme-toggle";
import { GlobalCommandPalette } from "@/components/global-command-palette";
import { useGlobalCommandShortcut } from "@/hooks/use-global-command-shortcut";
import { PrimusAiAssistant } from "@/components/ai/primus-ai-assistant";
import { useAuth } from "@/hooks/use-auth";
import { TenantProvider, useTenant } from "@/hooks/use-tenant";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { db } from "@/lib/db";
import {
  getTenantAccessState,
  getTrialDaysRemaining,
  type CommercialModule,
} from "@/lib/commercial-access";

type GrupoMenu = "visao-geral" | "operacao" | "administracao";

const gruposMenu: { id: GrupoMenu; rotulo: string }[] = [
  { id: "visao-geral", rotulo: "Visão geral" },
  { id: "operacao", rotulo: "Gestão operacional" },
  { id: "administracao", rotulo: "Administração" },
];

const itensMenu: {
  para: string;
  rotulo: string;
  icone: typeof LayoutDashboard;
  grupo: GrupoMenu;
  module?: CommercialModule;
}[] = [
  { para: "/painel", rotulo: "Painel", icone: LayoutDashboard, grupo: "visao-geral" },
  {
    para: "/relatorios",
    rotulo: "Relatórios & BI",
    icone: BarChart3,
    grupo: "visao-geral",
    module: "relatorios",
  },
  {
    para: "/fornecedores",
    rotulo: "Fornecedores",
    icone: Truck,
    grupo: "operacao",
    module: "fornecedores",
  },
  {
    para: "/pca",
    rotulo: "Plano Anual (PCA)",
    icone: CalendarClock,
    grupo: "operacao",
    module: "pca",
  },
  {
    para: "/processos",
    rotulo: "Processos de contratação",
    icone: Workflow,
    grupo: "operacao",
    module: "processos",
  },
  {
    para: "/fluxos",
    rotulo: "Fluxos personalizados",
    icone: ListTree,
    grupo: "operacao",
  },
  {
    para: "/contratos",
    rotulo: "Contratos e Atas",
    icone: ScrollText,
    grupo: "operacao",
    module: "contratos",
  },
  {
    para: "/documentos",
    rotulo: "Documentos e vencimentos",
    icone: FileText,
    grupo: "operacao",
    module: "documentos",
  },
  {
    para: "/organizacoes",
    rotulo: "Organizações",
    icone: Building2,
    grupo: "administracao",
  },
  {
    para: "/usuarios",
    rotulo: "Usuários e permissões",
    icone: Users,
    grupo: "administracao",
  },
  {
    para: "/historico",
    rotulo: "Histórico e auditoria",
    icone: History,
    grupo: "administracao",
    module: "auditoria",
  },
  {
    para: "/configuracoes",
    rotulo: "Configurações",
    icone: Settings,
    grupo: "administracao",
  },
];

const moduleByRoute: Array<{ prefix: string; module: CommercialModule }> = [
  { prefix: "/relatorios", module: "relatorios" },
  { prefix: "/fornecedores", module: "fornecedores" },
  { prefix: "/pca", module: "pca" },
  { prefix: "/processos", module: "processos" },
  { prefix: "/contratos", module: "contratos" },
  { prefix: "/documentos", module: "documentos" },
  { prefix: "/historico", module: "auditoria" },
];

function isTenantRouteModuleEnabled(
  enabledModules: Record<string, boolean>,
  module: CommercialModule,
): boolean {
  if (module === "relatorios" || module === "pca") {
    return enabledModules[module] !== false;
  }
  return enabledModules[module] === true;
}

function acompanharBrilhoMenu(event: ReactPointerEvent<HTMLElement>) {
  if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
  const rect = event.currentTarget.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
  const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
  event.currentTarget.style.setProperty("--primus-specular-x", String(x) + "%");
  event.currentTarget.style.setProperty("--primus-specular-y", String(y) + "%");
}

function limparBrilhoMenu(event: ReactPointerEvent<HTMLElement>) {
  event.currentTarget.style.removeProperty("--primus-specular-x");
  event.currentTarget.style.removeProperty("--primus-specular-y");
}

export const Route = createFileRoute("/_authenticated")({
  head: () => ({
    meta: [{ name: "robots", content: "noindex, nofollow" }],
  }),
  component: LayoutAutenticado,
});

function LayoutAutenticado() {
  const { session, loading, signOut } = useAuth();
  const navigate = useNavigate();
  const [menuMobileAberto, setMenuMobileAberto] = useState(false);
  const [paletaAberta, setPaletaAberta] = useState(false);
  useGlobalCommandShortcut(setPaletaAberta, !loading && !!session);

  useEffect(() => {
    if (!loading && !session) navigate({ to: "/entrar", replace: true });
  }, [loading, session, navigate]);

  if (loading || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  return (
    <TenantProvider>
      <div className="flex min-h-screen bg-background">
        <aside className="relative isolate hidden w-64 shrink-0 flex-col overflow-hidden border-r border-border/60 bg-sidebar md:flex">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-52 bg-gradient-to-b from-primary/10 via-primary/5 to-transparent"
          />
          <div className="flex items-center gap-3 border-b border-border/60 bg-sidebar/80 px-5 py-4 backdrop-blur supports-[backdrop-filter]:bg-sidebar/70">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm ring-1 ring-primary/25">
              <HeartPulse className="h-5 w-5" aria-hidden />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-semibold text-foreground">Gestão de Fornecedores</p>
              <p className="text-xs text-muted-foreground">da Saúde</p>
            </div>
          </div>
          <MenuLateral />
          <div className="border-t border-border/60 bg-sidebar/80 p-3">
            <div className="flex items-center gap-2.5 px-2">
              <span
                aria-hidden
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary ring-1 ring-primary/15"
              >
                {(session.user.email ?? "U").slice(0, 2).toUpperCase()}
              </span>
              <div className="min-w-0">
                <p
                  className="truncate text-sm font-medium text-foreground"
                  title={session.user.email ?? undefined}
                >
                  {session.user.email}
                </p>
                <p className="text-[11px] text-muted-foreground">Sessão ativa</p>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              className="mt-2 w-full justify-start text-muted-foreground hover:text-foreground"
              onClick={() => void signOut()}
            >
              <LogOut className="h-4 w-4" aria-hidden />
              Sair
            </Button>
          </div>
        </aside>
        <div className="flex min-w-0 flex-1 flex-col">
          <Sheet open={menuMobileAberto} onOpenChange={setMenuMobileAberto}>
            <header className="flex h-14 items-center justify-between gap-2 border-b bg-card px-3 md:gap-4 md:px-6">
              <div className="flex min-w-0 items-center gap-2">
                <SheetTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="shrink-0 md:hidden"
                    aria-label="Abrir menu de navegação"
                  >
                    <Menu className="h-5 w-5" aria-hidden />
                  </Button>
                </SheetTrigger>
                <SeletorOrganizacao />
              </div>
              <div className="ml-auto flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  aria-label="Buscar telas ou ações"
                  aria-keyshortcuts="Control+K Meta+K"
                  aria-haspopup="dialog"
                  aria-expanded={paletaAberta}
                  onClick={() => setPaletaAberta(true)}
                  className="h-9 w-9 gap-2 rounded-lg border-border/60 bg-muted/30 p-0 text-xs text-muted-foreground hover:text-foreground xl:w-auto xl:px-3"
                >
                  <Search className="h-4 w-4" aria-hidden />
                  <span className="hidden xl:inline">Buscar telas ou ações...</span>
                  <kbd className="pointer-events-none hidden h-5 select-none items-center rounded border bg-muted px-1.5 font-mono text-[10px] font-medium text-muted-foreground xl:inline-flex">
                    Ctrl/⌘ K
                  </kbd>
                </Button>
                <PrimusAiAssistant />
                <SinoAlertas />
                <ThemeToggle />
                <AtalhoCentralSuporte />
              </div>
            </header>
            <SheetContent
              side="left"
              className="flex w-[min(84vw,18rem)] flex-col gap-0 border-r border-border/60 bg-sidebar p-0"
            >
              <SheetHeader className="border-b px-5 py-4 text-left">
                <SheetTitle className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
                    <HeartPulse className="h-5 w-5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold">Gestão de Fornecedores</span>
                    <span className="block text-xs font-normal text-muted-foreground">
                      da Saúde
                    </span>
                  </span>
                </SheetTitle>
              </SheetHeader>
              <MenuLateral onNavigate={() => setMenuMobileAberto(false)} />
              <div className="border-t p-3">
                <p
                  className="truncate px-2 text-sm font-medium text-foreground"
                  title={session.user.email ?? undefined}
                >
                  {session.user.email}
                </p>
                <Button
                  variant="ghost"
                  size="sm"
                  className="mt-1 w-full justify-start text-muted-foreground"
                  onClick={() => void signOut()}
                >
                  <LogOut className="h-4 w-4" aria-hidden />
                  Sair
                </Button>
              </div>
            </SheetContent>
          </Sheet>
          <main className="flex-1 p-4 md:p-8">
            <ConteudoPortal />
          </main>
        </div>
        <PaletaPortal aberto={paletaAberta} onOpenChange={setPaletaAberta} />
      </div>
    </TenantProvider>
  );
}

function filtrarItensMenu(
  selecionado: ReturnType<typeof useTenant>["selecionado"],
  supportAccess: ReturnType<typeof useTenant>["supportAccess"],
) {
  const supportOnly = !!supportAccess?.is_agent || !!supportAccess?.session_id;
  return itensMenu.filter((item) => {
    if (supportOnly) return !!supportAccess?.session_id && item.para === "/fornecedores";
    if (!item.module || !selecionado) return true;
    return isTenantRouteModuleEnabled(selecionado.enabled_modules, item.module);
  });
}

function PaletaPortal({
  aberto,
  onOpenChange,
}: {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
}) {
  const { selecionado, loading, supportAccess } = useTenant();
  const acessoPermitido =
    !loading && (!selecionado || getTenantAccessState(selecionado) === "allowed");
  const rotasPermitidas = acessoPermitido
    ? filtrarItensMenu(selecionado, supportAccess).map((item) => item.para)
    : [];

  return (
    <GlobalCommandPalette
      aberto={aberto}
      onOpenChange={onOpenChange}
      rotasPermitidas={rotasPermitidas}
      acoesPermitidas={!!selecionado && !supportAccess?.is_agent && !supportAccess?.session_id}
    />
  );
}

function AtalhoCentralSuporte() {
  const { supportAccess } = useTenant();
  if (!supportAccess?.is_agent && !supportAccess?.session_id) return null;

  return (
    <Button
      asChild
      variant="outline"
      size="sm"
      className="inline-flex h-9 w-9 p-0 sm:w-auto sm:px-3"
    >
      <Link to="/suporte" aria-label="Abrir Central de Suporte">
        <ShieldCheck className="h-4 w-4 sm:mr-2" aria-hidden />
        <span className="hidden sm:inline">
          {supportAccess.session_id ? "Sessão de suporte" : "Central de Suporte"}
        </span>
      </Link>
    </Button>
  );
}

function MenuLateral({ onNavigate }: { onNavigate?: () => void } = {}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { session } = useAuth();
  const navigate = useNavigate();
  const { selecionado, supportAccess } = useTenant();
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [isPlatformStaff, setIsPlatformStaff] = useState(false);

  useEffect(() => {
    let current = true;
    const userId = session?.user.id;
    if (!userId) {
      setIsPlatformAdmin(false);
      setIsPlatformStaff(false);
      return;
    }
    const authenticatedUserId: string = userId;
    async function checkPlatformAccess() {
      const { data: admin } = await db
        .from("platform_admins")
        .select("user_id")
        .eq("user_id", authenticatedUserId)
        .eq("is_active", true)
        .maybeSingle();
      if (!current) return;
      setIsPlatformAdmin(!!admin);
      if (admin) {
        setIsPlatformStaff(false);
        return;
      }
      const { data: staff } = await db.rpc("get_my_platform_staff_access");
      if (current) {
        const activeStaff = staff?.[0]?.is_staff === true && staff[0]?.staff_status === "active";
        setIsPlatformStaff(activeStaff);
        if (activeStaff && pathname === "/painel") {
          void navigate({ to: "/admin-master", replace: true });
        }
      }
    }
    void checkPlatformAccess();
    return () => {
      current = false;
    };
  }, [session?.user.id, pathname, navigate]);

  const allowedItems = filtrarItensMenu(selecionado, supportAccess);

  return (
    <nav className="flex-1 space-y-1 overflow-y-auto p-3">
      {(isPlatformAdmin || isPlatformStaff) && !supportAccess?.session_id && (
        <Link
          to="/admin-master"
          onClick={onNavigate}
          onPointerMove={acompanharBrilhoMenu}
          onPointerLeave={limparBrilhoMenu}
          data-specular-variant="ghost"
          className={cn(
            "primus-specular-button mb-3 flex items-center gap-3 rounded-md border border-primary/20 bg-primary/5 px-3 py-2.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/10",
            pathname.startsWith("/admin-master") && "bg-primary/10",
          )}
        >
          <ShieldCheck className="h-4 w-4" aria-hidden />
          {isPlatformStaff && !isPlatformAdmin ? "Portal Interno" : "Painel Master"}
        </Link>
      )}
      {(supportAccess?.is_agent || supportAccess?.is_platform_admin) && (
        <Link
          to="/suporte"
          onClick={onNavigate}
          onPointerMove={acompanharBrilhoMenu}
          onPointerLeave={limparBrilhoMenu}
          data-specular-variant="ghost"
          className={cn(
            "primus-specular-button mb-2 flex items-center gap-3 rounded-md border px-3 py-2.5 text-sm font-semibold transition-colors",
            pathname === "/suporte"
              ? "border-primary/30 bg-primary/10 text-primary"
              : "border-transparent text-muted-foreground hover:bg-sidebar-accent/60",
          )}
        >
          <ShieldCheck className="h-4 w-4" aria-hidden />
          Central de Suporte
        </Link>
      )}
      {gruposMenu.map((grupo) => {
        const itensDoGrupo = allowedItems.filter((item) => item.grupo === grupo.id);
        if (itensDoGrupo.length === 0) return null;

        return (
          <section key={grupo.id} className="space-y-1">
            <p className="px-3 pt-4 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground/80">
              {grupo.rotulo}
            </p>
            {itensDoGrupo.map(({ para, rotulo, icone: Icone }) => {
              const ativo =
                pathname === para || (para !== "/painel" && pathname.startsWith(`${para}/`));
              return (
                <Link
                  key={para}
                  to={para as never}
                  onClick={onNavigate}
                  onPointerMove={acompanharBrilhoMenu}
                  onPointerLeave={limparBrilhoMenu}
                  data-specular-variant="ghost"
                  aria-current={ativo ? "page" : undefined}
                  className={cn(
                    "primus-specular-button flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    ativo
                      ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-2xs ring-1 ring-sidebar-border/70"
                      : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                  )}
                >
                  <Icone className="h-4 w-4" aria-hidden />
                  {rotulo}
                </Link>
              );
            })}
          </section>
        );
      })}
    </nav>
  );
}

function ConteudoPortal() {
  const { selecionado, loading, supportAccess } = useTenant();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const supportOnly = !!supportAccess?.is_agent || !!supportAccess?.session_id;

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
      </div>
    );
  }

  if (
    supportOnly &&
    supportAccess?.is_agent &&
    !supportAccess.session_id &&
    pathname !== "/suporte"
  ) {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-xl items-center justify-center">
        <div className="w-full rounded-xl border bg-card p-6 text-center sm:p-8">
          <ShieldCheck className="mx-auto h-8 w-8 text-primary" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold">Inicie um atendimento autorizado</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Sua conta técnica não possui uma sessão temporária aberta. Acesse a central, selecione
            uma Secretaria atribuída e informe o motivo do atendimento.
          </p>
          <Button asChild className="mt-4">
            <Link to="/suporte">Abrir Central de Suporte</Link>
          </Button>
        </div>
      </div>
    );
  }
  if (supportOnly && pathname !== "/suporte" && pathname !== "/fornecedores") {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-xl items-center justify-center">
        <div className="w-full rounded-xl border bg-card p-6 text-center sm:p-8">
          <LockKeyhole className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold">Acesso limitado ao suporte</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Durante uma sessão, esta conta só pode acessar a Central de Suporte e o módulo
            Fornecedores da organização atendida.
          </p>
          <Button asChild className="mt-4" variant="outline">
            <Link to="/suporte">Ver sessão de suporte</Link>
          </Button>
        </div>
      </div>
    );
  }
  if (supportOnly && pathname === "/fornecedores" && !supportAccess?.session_id) {
    return (
      <div className="mx-auto max-w-xl">
        <Button asChild variant="outline">
          <Link to="/suporte">Iniciar sessão de suporte</Link>
        </Button>
      </div>
    );
  }
  if (!selecionado) return <Outlet />;

  const accessState = getTenantAccessState(selecionado);
  if (accessState !== "allowed") {
    const trialExpired = accessState === "trial_expired";
    const title = trialExpired
      ? "Período de Demonstração Encerrado"
      : accessState === "billing_blocked"
        ? "Acesso Temporariamente Suspenso"
        : accessState === "cancelled"
          ? "Contrato Cancelado"
          : "Acesso Temporariamente Indisponível";
    const description = trialExpired
      ? "O período de avaliação gratuita da plataforma para esta Secretaria chegou ao fim. Entre em contato com a equipe comercial para contratar um plano e manter seus dados e processos preservados."
      : accessState === "billing_blocked"
        ? "O acesso desta Secretaria está suspenso por pendência administrativa ou financeira. Para regularizar a situação e restabelecer o acesso da equipe, entre em contato com a central de atendimento."
        : accessState === "cancelled"
          ? "O acesso operacional desta Secretaria foi encerrado. Seus dados permanecem preservados conforme as regras de retenção da plataforma."
          : "O acesso operacional desta Secretaria está suspenso. Entre em contato com o suporte da plataforma.";
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center">
        <div className="w-full rounded-xl border bg-card p-6 text-center shadow-sm sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <LockKeyhole className="h-7 w-7" aria-hidden />
          </div>
          <Badge variant="destructive" className="mt-5">
            Acesso operacional bloqueado
          </Badge>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">{description}</p>
          <p className="mt-4 text-xs text-muted-foreground">Organização: {selecionado.nome}</p>
        </div>
      </div>
    );
  }

  const requiredModule = moduleByRoute.find((entry) => pathname.startsWith(entry.prefix))?.module;
  if (requiredModule && !isTenantRouteModuleEnabled(selecionado.enabled_modules, requiredModule)) {
    return (
      <div className="mx-auto flex min-h-[50vh] max-w-xl items-center justify-center">
        <div className="w-full rounded-xl border bg-card p-6 text-center sm:p-8">
          <LockKeyhole className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden />
          <h1 className="mt-4 text-xl font-semibold">Módulo não contratado</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Este recurso não está habilitado no plano da {selecionado.nome}. Fale com o gestor
            comercial da plataforma para solicitar a ativação.
          </p>
        </div>
      </div>
    );
  }

  const trialDays =
    selecionado.commercial_status === "trial"
      ? getTrialDaysRemaining(selecionado.trial_ends_at)
      : null;

  return (
    <div className="space-y-4">
      {trialDays !== null && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm">
          <span className="flex items-center gap-2 text-foreground">
            <Clock3 className="h-4 w-4 text-amber-600" aria-hidden />
            Versão de Demonstração: restam{" "}
            <strong>
              {trialDays} {trialDays === 1 ? "dia" : "dias"}
            </strong>{" "}
            de teste.
          </span>
          <span className="text-muted-foreground">
            Entre em contato para oficializar a contratação.
          </span>
        </div>
      )}
      <Outlet />
    </div>
  );
}

function SeletorOrganizacao() {
  const { tenants, selecionado, selecionar, loading, bancoPendente, supportAccess } = useTenant();

  if (supportAccess?.session_id) {
    return (
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">Atendimento temporário</p>
        <p
          className="max-w-[280px] truncate text-sm font-semibold"
          title={supportAccess.tenant_name ?? undefined}
        >
          {supportAccess.tenant_name ?? selecionado?.nome ?? "Organização"}
        </p>
      </div>
    );
  }
  if (bancoPendente)
    return (
      <span className="text-sm text-muted-foreground">
        Organizações: aguardando estrutura do banco
      </span>
    );
  if (loading) return <span className="text-sm text-muted-foreground">Carregando…</span>;
  if (tenants.length === 0)
    return <span className="text-sm text-muted-foreground">Nenhuma organização vinculada</span>;

  return (
    <Select value={selecionado?.id ?? ""} onValueChange={selecionar}>
      <SelectTrigger
        className="w-[min(40vw,16rem)] min-w-0 md:w-64"
        aria-label="Organização selecionada"
      >
        <SelectValue placeholder="Selecione a organização" />
      </SelectTrigger>
      <SelectContent>
        {tenants.map((tenant) => (
          <SelectItem key={tenant.id} value={tenant.id}>
            {tenant.nome}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
