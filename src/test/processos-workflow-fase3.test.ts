import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { checklistDoRoteiro } from "@/lib/contratacao";

// Tela fatiada: rota + diálogo de novo processo extraído.
const processos =
  readFileSync("src/routes/_authenticated/processos.tsx", "utf8") +
  readFileSync("src/components/procurement/new-process-dialog.tsx", "utf8");
const migration = readFileSync(
  "supabase/migrations/20261230130000_process_route_by_modality.sql",
  "utf8",
);

describe("workflow de processos — fase 3, roteiro por modalidade", () => {
  it("detalhe, avanço e devolução usam etapas aplicáveis", () => {
    expect(processos).toContain("etapasAplicaveisProcesso(");
    expect(processos).toContain("proximaEtapaAplicavel(");
    expect(processos).toContain("etapaAnteriorAplicavel(");
    expect(processos).toContain("roteiro completo (legado)");
  });

  it("criação mostra o roteiro e confere o que foi gravado, sem fingir", () => {
    expect(processos).toContain("Roteiro previsto da modalidade");
    expect(processos).toContain("nasceuLegado");
    expect(processos).toContain(
      "a migration do roteiro por modalidade ainda não foi aplicada no banco",
    );
    expect(processos).toContain(
      "depende da migration do roteiro por modalidade, ainda não aplicada no banco",
    );
  });

  it("migration semeia o mesmo checklist da tela, por modalidade", () => {
    for (const modalidade of ["pregao", "dispensa", "inexigibilidade", "adesao_ata"]) {
      for (const item of checklistDoRoteiro(modalidade)) {
        expect(migration).toContain(item.title);
      }
    }
    expect(migration).toContain("process_route_stages");
    expect(migration).toContain("skipped_stages");
    expect(migration).toContain("A modalidade não pode ser alterada após a criação");
    expect(migration).toContain("DOWN");
  });

  it("migration preserva legado e trava de checklist", () => {
    expect(migration).toContain("v_legado");
    expect(migration).toContain("Conclua todos os itens da etapa atual antes de avançar");
    expect(migration).toContain("Conclua os itens pendentes da etapa atual antes de avançar");
  });
});
