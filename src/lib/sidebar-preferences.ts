export type SidebarPreferences = {
  compact: boolean;
  favorites: string[];
  recent: string[];
  closedGroups: string[];
  closedModules: string[];
};

const ROUTES = new Set([
  "/painel",
  "/relatorios",
  "/fornecedores",
  "/pca",
  "/processos",
  "/fluxos",
  "/contratos",
  "/documentos",
  "/organizacoes",
  "/usuarios",
  "/historico",
  "/configuracoes",
]);
const GROUPS = new Set(["visao-geral", "operacao", "administracao"]);
const MODULES = new Set(["/painel", "/contratos", "/processos"]);

export function defaultSidebarPreferences(): SidebarPreferences {
  return {
    compact: false,
    favorites: [],
    recent: [],
    closedGroups: [],
    closedModules: ["/painel", "/contratos", "/processos"],
  };
}

function validList(value: unknown, allowed: Set<string>, max: number): string[] {
  return Array.isArray(value)
    ? [
        ...new Set(
          value.filter((item): item is string => typeof item === "string" && allowed.has(item)),
        ),
      ].slice(0, max)
    : [];
}

export function parseSidebarPreferences(raw: string | null): SidebarPreferences {
  const defaults = defaultSidebarPreferences();
  if (!raw) return defaults;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return defaults;
    const value = data as Record<string, unknown>;
    return {
      compact: value["compact"] === true,
      favorites: validList(value["favorites"], ROUTES, ROUTES.size),
      recent: validList(value["recent"], ROUTES, 5),
      closedGroups: validList(value["closedGroups"], GROUPS, GROUPS.size),
      closedModules: Array.isArray(value["closedModules"])
        ? validList(value["closedModules"], MODULES, MODULES.size)
        : defaults.closedModules,
    };
  } catch {
    return defaults;
  }
}
