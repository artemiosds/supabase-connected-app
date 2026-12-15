import { describe, expect, it } from "vitest";
import { indexProcessChecklist } from "./process-checklist-index";

describe("índice de checklist de processos", () => {
  it("preserva a ordem e calcula o progresso separadamente por processo", () => {
    const items = [
      { id: "a", process_id: "p1", is_done: true },
      { id: "b", process_id: "p2", is_done: false },
      { id: "c", process_id: "p1", is_done: false },
      { id: "d", process_id: "p1", is_done: true },
    ];
    const index = indexProcessChecklist(items);
    expect(index.get("p1")?.items.map((item) => item.id)).toEqual(["a", "c", "d"]);
    expect(index.get("p1")?.progress).toBe(67);
    expect(index.get("p2")?.progress).toBe(0);
    expect(index.get("missing")).toBeUndefined();
  });

  it("trata checklist vazio e reflete alterações de conclusão", () => {
    expect(indexProcessChecklist([]).size).toBe(0);
    const items = [{ process_id: "p", is_done: false }];
    expect(indexProcessChecklist(items).get("p")?.progress).toBe(0);
    expect(indexProcessChecklist([{ process_id: "p", is_done: true }]).get("p")?.progress).toBe(
      100,
    );
  });
});
