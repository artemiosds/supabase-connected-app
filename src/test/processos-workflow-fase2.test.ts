import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const processos = readFileSync("src/routes/_authenticated/processos.tsx", "utf8");
const cockpit = readFileSync("src/components/procurement/process-workflow-cockpit.tsx", "utf8");
const migration = readFileSync(
  "supabase/migrations/20261230120000_process_stage_handoff_history.sql",
  "utf8",
);

describe("workflow de processos — fase 2", () => {
  it("detalhe abre na etapa atual e recolhe o resto", () => {
    expect(processos).toContain("processo-etapa-atual");
    expect(processos).toContain("open={atual}");
    expect(processos).toContain("Documentos, anexos e histórico do processo");
    expect(processos).toContain("Análises de IA");
  });
  it("progresso único sem percentual contraditório", () => {
    expect(cockpit).toContain("progressoProcessoTexto");
    expect(cockpit).not.toContain("percentualFluxo");
    expect(cockpit).not.toContain("Checklist geral");
  });
  it("concluir desabilitado com motivo enquanto houver pendência", () => {
    expect(processos).toContain("motivoBloqueioConclusaoProcesso");
    expect(processos).toContain("motivo-bloqueio-conclusao");
    expect(processos).toContain("disabled={motivoBloqueio !== null}");
  });
  it("passagem registrada com degradação honesta", () => {
    expect(processos).toContain("transition_process_stage");
    expect(processos).toContain("ainda não fica gravada no histórico");
    expect(processos).toContain("Motivo da devolução (obrigatório)");
    expect(migration).toContain("process.stage_advanced");
    expect(migration).toContain("DOWN");
  });
});
