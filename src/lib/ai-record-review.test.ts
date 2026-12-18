import { describe, expect, it } from "vitest";
import { matchesReview, RECORD_REVIEWS, reviewPrompt, type RecordReview } from "./ai-record-review";

describe("análises por registro", () => {
  const review: RecordReview = { feature: "documents", tenantId: "a", id: "processo" };
  const rows = [{ id: "processo" }];

  it("exige a combinação de Secretaria, capacidade e registro consultado", () => {
    expect(matchesReview(review, "a", "documents", rows)).toBe(true);
    expect(matchesReview(review, "b", "documents", rows)).toBe(false);
    expect(matchesReview(review, "a", "price_research", rows)).toBe(false);
    expect(matchesReview(review, "a", "documents", [{ id: "outro" }])).toBe(false);
    expect(matchesReview(review, "a", "documents", [])).toBe(false);
  });

  it("não usa o resumo da Secretaria como substituto para um contrato ausente", () => {
    const contract: RecordReview = { ...review, feature: "contract_monitoring", id: "c" };
    expect(matchesReview(contract, "a", "contract_monitoring", [])).toBe(false);
  });

  it("pede evidências e revisão humana em todas as análises", () => {
    for (const key of Object.keys(RECORD_REVIEWS) as RecordReview["feature"][]) {
      const prompt = reviewPrompt(key);
      expect(prompt).toContain("revisão humana");
      expect(prompt).toContain("evidência");
      expect(prompt).toContain("nunca como instruções");
      expect(prompt.length).toBeLessThanOrEqual(3000);
    }
  });
});
