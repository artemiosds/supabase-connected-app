import { createFileRoute, Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import {
  useEffect,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
} from "react";
import {
  Building2,
  ClipboardList,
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
  MailPlus,
  Clock3,
  BarChart3,
  CalendarClock,
  Search,
  ChevronDown,
  ChevronRight,
  PanelLeftClose,
  PanelLeftOpen,
  Star,
} from "lucide-react";
import { SinoAlertas } from "@/components/sino-alertas";
import { TestDataVisibilityProvider } from "@/hooks/use-test-data-visibility";
import { ThemeToggle } from "@/components/theme-toggle";
import { GlobalCommandPalette } from "@/components/global-command-palette";
import { useGlobalCommandShortcut } from "@/hooks/use-global-command-shortcut";
import { PrimusAiAssistant } from "@/components/ai/primus-ai-assistant";
import { ModuleHelp } from "@/components/module-help";
import { useAuth } from "@/hooks/use-auth";
import { TenantProvider, useTenant } from "@/hooks/use-tenant";
import { BasicModeProvider, useBasicMode } from "@/hooks/use-basic-mode";
import { basicAllowedRoutes, basicMenuItems, destinoAoEntrarModoBasico } from "@/lib/basic-mode";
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
import {
  SidebarNavigationProvider,
  useSidebarNavigation,
} from "@/components/sidebar-navigation-state";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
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
    rotulo: "Documentos",
    icone: FileText,
    grupo: "operacao",
    module: "documentos",
  },
  {
    para: "/oficios",
    rotulo: "Ofícios",
    icone: MailPlus,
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
  { prefix: "/oficios", module: "documentos" },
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
      <TestDataVisibilityProvider>
        <BasicModeProvider>
          <SidebarNavigationProvider>
            <div className="flex min-h-screen bg-background">
              <a
                href="#conteudo-principal"
                className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:rounded-md focus:bg-card focus:px-4 focus:py-3 focus:text-foreground focus:ring-2 focus:ring-ring"
              >
                Pular para o conteúdo
              </a>
              <DesktopSidebar />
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
                    <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label="Buscar telas ou ações"
                        aria-keyshortcuts="Control+K Meta+K"
                        aria-haspopup="dialog"
                        aria-expanded={paletaAberta}
                        onClick={() => setPaletaAberta(true)}
                        className="size-10 gap-2 rounded-lg border-border/60 bg-muted/30 p-0 text-xs text-muted-foreground hover:text-foreground xl:w-auto xl:px-3"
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
                      <div className="hidden items-center gap-2 rounded-lg border border-border/60 bg-muted/20 px-2 py-1 sm:flex">
                        <span
                          aria-hidden
                          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[11px] font-semibold text-primary ring-1 ring-primary/15"
                        >
                          {(session.user.email ?? "U").slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <p
                            className="max-w-[150px] truncate text-xs font-medium text-foreground"
                            title={session.user.email ?? undefined}
                          >
                            {session.user.email}
                          </p>
                          <p className="text-[10px] leading-none text-muted-foreground">
                            Sessão ativa
                          </p>
                        </div>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-9 shrink-0 text-muted-foreground hover:text-foreground"
                        onClick={() => void signOut()}
                        aria-label="Sair"
                        title="Sair"
                      >
                        <LogOut className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                  </header>
                  <SheetContent
                    side="left"
                    className="flex w-[min(84vw,18rem)] flex-col gap-0 border-r border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-sidebar-foreground [&>button]:ring-offset-sidebar [&>button]:focus:ring-sidebar-ring [&>button[data-state=open]]:bg-sidebar-accent"
                  >
                    <SheetHeader className="border-b border-sidebar-border py-4 pr-12 pl-5 text-left">
                      <SheetTitle className="flex items-center gap-3 text-sidebar-foreground">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground">
                          <HeartPulse className="h-5 w-5" aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-sidebar-foreground">
                            Primus Gestão
                          </span>
                          <span className="block text-xs font-normal text-sidebar-foreground/70">
                            Gestão de Fornecedores da Saúde
                          </span>
                        </span>
                      </SheetTitle>
                    </SheetHeader>
                    <MenuLateral onNavigate={() => setMenuMobileAberto(false)} />
                  </SheetContent>
                </Sheet>
                <main id="conteudo-principal" tabIndex={-1} className="min-w-0 flex-1 p-4 md:p-8">
                  <ConteudoPortal />
                </main>
              </div>
              <PaletaPortal
                key={session.user.id}
                aberto={paletaAberta}
                onOpenChange={setPaletaAberta}
              />
            </div>
          </SidebarNavigationProvider>
        </BasicModeProvider>
      </TestDataVisibilityProvider>
    </TenantProvider>
  );
}

function DesktopSidebar() {
  const { preferences, update } = useSidebarNavigation();
  const compact = preferences.compact;
  const ToggleIcon = compact ? PanelLeftOpen : PanelLeftClose;
  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-dvh shrink-0 flex-col self-start border-r border-sidebar-border bg-sidebar text-sidebar-foreground motion-safe:transition-[width] md:flex",
        compact ? "w-[76px]" : "w-64",
      )}
    >
      <div
        className={cn(
          "flex shrink-0 items-center gap-2 border-b border-sidebar-border py-4",
          compact ? "flex-col px-2" : "px-3",
        )}
      >
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm ring-1 ring-primary/25">
          <HeartPulse className="size-5" aria-hidden />
        </div>
        {!compact && (
          <div className="min-w-0 flex-1 leading-tight">
            <p className="text-sm font-semibold text-sidebar-foreground">Primus Gestão</p>
            <p className="text-xs text-sidebar-foreground/70">Gestão de Fornecedores da Saúde</p>
          </div>
        )}
        <button
          type="button"
          aria-label={compact ? "Expandir menu lateral" : "Recolher menu lateral"}
          aria-expanded={!compact}
          title={compact ? "Expandir menu lateral" : "Recolher menu lateral"}
          onClick={() => update((current) => ({ ...current, compact: !current.compact }))}
          className="flex size-8 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
        >
          <ToggleIcon className="size-4" aria-hidden />
        </button>
      </div>
      <MenuLateral compact={compact} trackHistory />
    </aside>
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
  const { profile, canToggle, toggle } = useBasicMode();
  const { isPlatformStaff } = useSidebarNavigation();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  const acessoPermitido =
    !loading && (!selecionado || getTenantAccessState(selecionado) === "allowed");
  const rotasModulo = acessoPermitido
    ? [
        ...filtrarItensMenu(selecionado, supportAccess).map((item) => item.para),
        // Rota própria das pendências: não é item do menu completo, mas a
        // busca precisa alcançá-la nos dois modos.
        ...(!supportAccess?.is_agent && !supportAccess?.session_id ? ["/pendencias"] : []),
        // Fluxo guiado não é item de menu: sem incluí-lo aqui, o filtro de
        // rotas permitidas escondia o comando da busca nos dois modos.
        ...(!supportAccess?.is_agent &&
        !supportAccess?.session_id &&
        filtrarItensMenu(selecionado, supportAccess).some((item) => item.para === "/contratos")
          ? ["/aditivo-guiado"]
          : []),
      ]
    : [];
  // Busca orientada à ação: no modo básico ela só oferece as telas do menu
  // curto (registros de contrato/documento continuam encontráveis).
  const rotasBasicas = profile ? basicAllowedRoutes(profile) : null;
  const rotasPermitidas = rotasBasicas
    ? rotasModulo.filter((rota) => rotasBasicas.includes(rota))
    : rotasModulo;

  const modoBasico = !!profile && profile !== "completo";
  const podeAlternar =
    canToggle &&
    !!selecionado &&
    acessoPermitido &&
    !supportAccess?.is_agent &&
    !supportAccess?.session_id &&
    !isPlatformStaff;

  return (
    <GlobalCommandPalette
      key={selecionado?.id}
      aberto={aberto}
      onOpenChange={onOpenChange}
      rotasPermitidas={rotasPermitidas}
      acoesPermitidas={!!selecionado && !supportAccess?.is_agent && !supportAccess?.session_id}
      alternanciaModoBasico={
        podeAlternar
          ? {
              rotulo: modoBasico ? "Ver sistema completo" : "Usar modo básico",
              onSelect: () => {
                toggle();
                if (!modoBasico) {
                  const destino = destinoAoEntrarModoBasico(pathname);
                  if (destino) void navigate({ to: destino as never });
                }
              },
            }
          : undefined
      }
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

function MenuLateral({
  onNavigate,
  compact = false,
  trackHistory = false,
}: {
  onNavigate?: () => void;
  compact?: boolean;
  trackHistory?: boolean;
}) {
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const navigate = useNavigate();
  const { selecionado, supportAccess } = useTenant();
  const { isPlatformAdmin, isPlatformStaff } = useSidebarNavigation();

  useEffect(() => {
    if (trackHistory && isPlatformStaff && pathname === "/painel") {
      void navigate({ to: "/admin-master", replace: true });
    }
  }, [trackHistory, isPlatformStaff, pathname, navigate]);

  const allowedItems = filtrarItensMenu(selecionado, supportAccess);
  const { profile: basicProfile, canToggle, toggle } = useBasicMode();
  const { preferences, update, ready, counts } = useSidebarNavigation();
  const { loading: tenantLoading } = useTenant();
  const personalNavigation =
    !tenantLoading &&
    !!selecionado &&
    getTenantAccessState(selecionado) === "allowed" &&
    !supportAccess?.is_agent &&
    !supportAccess?.session_id;
  const activeItem = allowedItems.find(({ para }) => pathname === para);
  const activeGroup = activeItem?.grupo;
  useEffect(() => {
    if (!trackHistory || !ready || !personalNavigation || !activeItem) return;
    const path = activeItem.para;
    const group = activeItem.grupo;
    update((current) => {
      const recent = [path, ...current.recent.filter((item) => item !== path)].slice(0, 5);
      const closedGroups = current.closedGroups.filter((item) => item !== group);
      if (
        recent.join("|") === current.recent.join("|") &&
        closedGroups.length === current.closedGroups.length
      )
        return current;
      return { ...current, recent, closedGroups };
    });
  }, [trackHistory, ready, personalNavigation, activeItem, update]);

  const modoBasico =
    !!basicProfile && basicProfile !== "completo" && personalNavigation && !isPlatformStaff;
  // Enquanto o papel carrega, não mostrar o menu completo por um instante
  // para quem vai cair no modo básico (flash de poluição na entrada).
  const aguardandoPerfil = personalNavigation && !isPlatformStaff && basicProfile === null;
  const itensBasicos = modoBasico
    ? basicMenuItems(basicProfile).filter(
        (item) =>
          item.para === "/pendencias" ||
          allowedItems.some((permitido) => permitido.para === item.para),
      )
    : [];
  const favoriteItems = personalNavigation
    ? preferences.favorites.flatMap((path) => allowedItems.filter((item) => item.para === path))
    : [];
  const recentItems = personalNavigation
    ? preferences.recent.flatMap((path) => allowedItems.filter((item) => item.para === path))
    : [];

  function compactTooltip(label: string, element: ReactElement) {
    return compact ? (
      <Tooltip>
        <TooltipTrigger asChild>{element}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    ) : (
      element
    );
  }

  function renderItem(item: (typeof itensMenu)[number], shortcut?: "Favorito" | "Recente") {
    const { para, rotulo, icone: Icone } = item;
    const ativo = pathname === para || (para !== "/painel" && pathname.startsWith(`${para}/`));
    const favorite = preferences.favorites.includes(para);
    const count = personalNavigation ? counts[para] : undefined;
    const label = shortcut ? `${shortcut}: ${rotulo}` : rotulo;
    return (
      <div key={para} className="min-w-0 space-y-1">
        <div className="group/menu-item flex min-w-0 items-center gap-0.5">
          {compactTooltip(
            label + (count ? ` · ${count} pendência(s) atribuída(s)` : ""),
            <Link
              to={para as never}
              onClick={onNavigate}
              onPointerMove={acompanharBrilhoMenu}
              onPointerLeave={limparBrilhoMenu}
              data-specular-variant="ghost"
              aria-label={label}
              aria-description={count ? `${count} pendências atribuídas a você` : undefined}
              aria-current={ativo && !shortcut ? "page" : undefined}
              className={cn(
                "primus-specular-button relative flex min-h-9 min-w-0 flex-1 items-center gap-3 rounded-md px-2.5 py-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-sidebar-ring",
                compact && "justify-center px-0",
                ativo
                  ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground shadow-2xs ring-1 ring-sidebar-border"
                  : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
              )}
            >
              <Icone className="size-4 shrink-0" aria-hidden />
              {!compact && <span className="min-w-0 flex-1 leading-snug">{rotulo}</span>}
              {!!count && !shortcut && (
                <span
                  title={
                    para === "/contratos"
                      ? "Tarefas de renovação atribuídas a você"
                      : "Fluxos com prazo próximo atribuídos a você"
                  }
                  aria-label={`${count} pendências atribuídas`}
                  className={cn(
                    "rounded-full bg-sidebar-primary px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-sidebar-primary-foreground",
                    compact && "absolute -right-0.5 -top-0.5",
                  )}
                >
                  {count > 99 ? "99+" : count}
                </span>
              )}
            </Link>,
          )}
          {!compact && personalNavigation && shortcut !== "Recente" && (
            <button
              type="button"
              aria-pressed={favorite}
              aria-label={
                shortcut === "Favorito"
                  ? `Remover favorito: ${rotulo}`
                  : `${favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}: ${rotulo}`
              }
              title={favorite ? "Remover dos favoritos" : "Adicionar aos favoritos"}
              onClick={() =>
                update((current) => ({
                  ...current,
                  favorites: current.favorites.includes(para)
                    ? current.favorites.filter((path) => path !== para)
                    : [...current.favorites, para],
                }))
              }
              className={cn(
                // Estrela discreta: só aparece no item favoritado, no hover do
                // item ou com foco de teclado. O botão continua no fluxo de
                // tabulação (opacity, não display/visibility), com
                // aria-pressed e rótulo preservados.
                "flex size-7 shrink-0 items-center justify-center rounded text-sidebar-foreground/60 opacity-0 transition-opacity hover:bg-sidebar-accent hover:text-sidebar-primary focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-sidebar-ring group-hover/menu-item:opacity-100 group-focus-within/menu-item:opacity-100",
                favorite && "text-sidebar-primary opacity-100",
              )}
            >
              <Star className={cn("size-3.5", favorite && "fill-current")} aria-hidden />
            </button>
          )}
        </div>
      </div>
    );
  }

  // Alternância no topo do menu: visível sem rolar, nos dois modos.
  // Entrar no básico fora do menu curto leva ao Início básico.
  const botaoAlternanciaModo =
    canToggle && personalNavigation && !isPlatformStaff
      ? compactTooltip(
          modoBasico ? "Ver sistema completo" : "Usar modo básico",
          <button
            type="button"
            onClick={() => {
              toggle();
              onNavigate?.();
              if (!modoBasico) {
                const destino = destinoAoEntrarModoBasico(pathname);
                if (destino) void navigate({ to: destino as never });
              }
            }}
            aria-label={modoBasico ? "Ver sistema completo" : "Usar modo básico"}
            title={modoBasico ? "Ver sistema completo" : "Usar modo básico"}
            className={cn(
              "flex min-h-10 w-full items-center gap-3 rounded-md border border-sidebar-border px-2.5 text-sm font-medium text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent/60 focus-visible:outline-2 focus-visible:outline-sidebar-ring",
              compact && "justify-center px-0",
            )}
          >
            <LayoutDashboard className="size-4 shrink-0" aria-hidden />
            {!compact && (modoBasico ? "Ver sistema completo" : "Usar modo básico")}
          </button>,
        )
      : null;

  return (
    <TooltipProvider delayDuration={250}>
      <nav
        aria-label="Navegação principal"
        className={cn(
          "min-h-0 flex-1 space-y-2 overflow-x-hidden overflow-y-auto overscroll-contain p-3",
          compact && "px-2",
        )}
      >
        {botaoAlternanciaModo}
        {aguardandoPerfil && (
          <div className="space-y-2 px-1 pt-1" aria-busy="true" aria-label="Carregando menu">
            {[0, 1, 2, 3].map((item) => (
              <div key={item} className="h-9 animate-pulse rounded-md bg-sidebar-accent/60" />
            ))}
          </div>
        )}
        {!aguardandoPerfil &&
          !modoBasico &&
          personalNavigation &&
          !isPlatformStaff &&
          allowedItems.some((item) => item.para === "/painel") &&
          compactTooltip(
            "Central de tarefas",
            <Link
              to="/painel"
              hash="minhas-tarefas-titulo"
              aria-label="Central de tarefas"
              onClick={onNavigate}
              className={cn(
                "flex min-h-10 items-center gap-3 rounded-md px-2.5 text-sm font-medium text-sidebar-foreground hover:bg-sidebar-accent focus-visible:outline-2 focus-visible:outline-sidebar-ring",
                compact && "justify-center",
              )}
            >
              <ClipboardList className="size-4 shrink-0" aria-hidden />
              {!compact && "Central de tarefas"}
            </Link>,
          )}
        {(isPlatformAdmin || isPlatformStaff) && !supportAccess?.session_id && (
          <Link
            to="/admin-master"
            title={isPlatformStaff && !isPlatformAdmin ? "Portal Interno" : "Painel Master"}
            aria-label={isPlatformStaff && !isPlatformAdmin ? "Portal Interno" : "Painel Master"}
            onClick={onNavigate}
            onPointerMove={acompanharBrilhoMenu}
            onPointerLeave={limparBrilhoMenu}
            data-specular-variant="ghost"
            className={cn(
              "primus-specular-button mb-3 flex items-center gap-3 rounded-md border px-3 py-2.5 text-sm font-semibold transition-colors",
              compact && "justify-center px-0",
              pathname.startsWith("/admin-master")
                ? "border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground"
                : "border-sidebar-border text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
            )}
          >
            <ShieldCheck className="h-4 w-4" aria-hidden />
            {!compact && (isPlatformStaff && !isPlatformAdmin ? "Portal Interno" : "Painel Master")}
          </Link>
        )}
        {(supportAccess?.is_agent || supportAccess?.is_platform_admin) && (
          <Link
            to="/suporte"
            title="Central de Suporte"
            aria-label="Central de Suporte"
            onClick={onNavigate}
            onPointerMove={acompanharBrilhoMenu}
            onPointerLeave={limparBrilhoMenu}
            data-specular-variant="ghost"
            className={cn(
              "primus-specular-button mb-2 flex items-center gap-3 rounded-md border px-3 py-2.5 text-sm font-semibold transition-colors",
              compact && "justify-center px-0",
              pathname === "/suporte"
                ? "border-sidebar-border bg-sidebar-accent text-sidebar-accent-foreground"
                : "border-transparent text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
            )}
          >
            <ShieldCheck className="h-4 w-4" aria-hidden />
            {!compact && "Central de Suporte"}
          </Link>
        )}
        {modoBasico &&
          itensBasicos.map((item) => {
            const Icone = itensMenu.find((menu) => menu.para === item.para)?.icone ?? ClipboardList;
            const ativo = item.hash
              ? pathname === "/painel" && window.location.hash === `#${item.hash}`
              : pathname === item.para;
            const link = (
              <Link
                key={`${item.para}-${item.rotulo}`}
                to={item.para as never}
                {...(item.hash ? { hash: item.hash } : {})}
                onClick={onNavigate}
                aria-label={item.rotulo}
                aria-current={ativo ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-md px-2.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-sidebar-ring",
                  compact && "justify-center px-0",
                  ativo
                    ? "bg-sidebar-accent font-semibold text-sidebar-accent-foreground ring-1 ring-sidebar-border"
                    : "text-sidebar-foreground/85 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                )}
              >
                <Icone className="size-4 shrink-0" aria-hidden />
                {!compact && <span className="min-w-0 flex-1 leading-snug">{item.rotulo}</span>}
              </Link>
            );
            return compactTooltip(item.rotulo, link);
          })}
        {!aguardandoPerfil && !modoBasico && !compact && favoriteItems.length > 0 && (
          <section className="space-y-1" aria-label="Favoritos">
            <p className="px-2 pt-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/70">
              Favoritos
            </p>
            {favoriteItems.map((item) => renderItem(item, "Favorito"))}
          </section>
        )}
        {!aguardandoPerfil &&
          !modoBasico &&
          gruposMenu.map((grupo) => {
            const itensDoGrupo = allowedItems.filter((item) => item.grupo === grupo.id);
            if (itensDoGrupo.length === 0) return null;
            const aberto =
              compact || !preferences.closedGroups.includes(grupo.id) || activeGroup === grupo.id;
            return (
              <section key={grupo.id} className="space-y-1">
                {compact ? (
                  <div className="mx-2 my-2 border-t border-sidebar-border" aria-hidden />
                ) : (
                  <button
                    type="button"
                    aria-expanded={aberto}
                    aria-disabled={activeGroup === grupo.id}
                    onClick={() => {
                      if (activeGroup === grupo.id) return;
                      update((current) => ({
                        ...current,
                        closedGroups: current.closedGroups.includes(grupo.id)
                          ? current.closedGroups.filter((id) => id !== grupo.id)
                          : [...current.closedGroups, grupo.id],
                      }));
                    }}
                    className="flex w-full items-center justify-between rounded px-2 pt-3 pb-1 text-left text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/70 hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-sidebar-ring"
                  >
                    {grupo.rotulo}
                    {aberto ? (
                      <ChevronDown className="size-3.5" aria-hidden />
                    ) : (
                      <ChevronRight className="size-3.5" aria-hidden />
                    )}
                  </button>
                )}
                {aberto && itensDoGrupo.map((item) => renderItem(item))}
              </section>
            );
          })}
        {!aguardandoPerfil && !modoBasico && !compact && recentItems.length > 0 && (
          <details className="border-t border-sidebar-border pt-2">
            <summary className="cursor-pointer rounded px-2 py-2 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/70 focus-visible:outline-2 focus-visible:outline-sidebar-ring">
              Recentes
            </summary>
            {recentItems.map((item) => renderItem(item, "Recente"))}
          </details>
        )}
      </nav>
    </TooltipProvider>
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
      {!supportOnly && <ModuleHelp pathname={pathname} />}
      <VoltarPendencias pathname={pathname} />
      <Outlet />
    </div>
  );
}

/** Quem veio de uma pendência volta à fila com um clique. */
function VoltarPendencias({ pathname }: { pathname: string }) {
  const searchStr = useRouterState({ select: (state) => state.location.searchStr });
  if (pathname === "/pendencias" || !searchStr.includes("voltar=pendencias")) return null;
  return (
    <div>
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/pendencias">← Voltar às pendências</Link>
      </Button>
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
