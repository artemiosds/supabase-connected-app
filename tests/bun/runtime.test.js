import { describe, expect, test } from "bun:test";
import { indexProcessChecklist } from "../../src/lib/process-checklist-index";
import { parseSidebarPreferences } from "../../src/lib/sidebar-preferences";

describe("Primus no runtime nativo do Bun", () => {
  test("calcula o progresso sem dependência do navegador", () => {
    const result = indexProcessChecklist([
      { process_id: "p1", is_done: true },
      { process_id: "p1", is_done: false },
      { process_id: "p2", is_done: true },
    ]);
    expect(result.get("p1")?.progress).toBe(50);
    expect(result.get("p2")?.progress).toBe(100);
  });

  test("rejeita atalhos externos ou administrativos nas preferências", () => {
    const preferences = parseSidebarPreferences(
      JSON.stringify({ favorites: ["/painel", "/admin-master", "https://example.com"] }),
    );
    expect(preferences.favorites).toEqual(["/painel"]);
  });
});
