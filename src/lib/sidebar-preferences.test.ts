import { describe, expect, it } from "vitest";
import { defaultSidebarPreferences, parseSidebarPreferences } from "@/lib/sidebar-preferences";

describe("preferências locais da navegação", () => {
  it("usa defaults seguros sem armazenamento ou com JSON inválido", () => {
    expect(parseSidebarPreferences(null)).toEqual(defaultSidebarPreferences());
    expect(parseSidebarPreferences("{")).toEqual(defaultSidebarPreferences());
    expect(parseSidebarPreferences("null")).toEqual(defaultSidebarPreferences());
  });
  it("aceita apenas caminhos e grupos conhecidos, sem duplicatas", () => {
    expect(
      parseSidebarPreferences(
        JSON.stringify({
          compact: true,
          favorites: ["/contratos", "/admin-master", "/contratos", "https://example.com", 42],
          recent: ["/painel", "/painel", "/fluxos", "/suporte"],
          closedGroups: ["operacao", "fake", "operacao"],
          closedModules: ["/painel", "/fornecedores"],
        }),
      ),
    ).toEqual({
      compact: true,
      favorites: ["/contratos"],
      recent: ["/painel", "/fluxos"],
      closedGroups: ["operacao"],
      closedModules: ["/painel"],
    });
  });
  it("limita recentes a cinco e conserva submenus fechados por padrão", () => {
    const recent = ["/painel", "/relatorios", "/fornecedores", "/pca", "/processos", "/fluxos"];
    const parsed = parseSidebarPreferences(JSON.stringify({ recent }));
    expect(parsed.recent).toEqual(recent.slice(0, 5));
    expect(parsed.closedModules).toEqual(["/painel", "/contratos", "/processos"]);
  });
});
