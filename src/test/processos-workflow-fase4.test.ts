import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sugerirDadosContrato } from "@/lib/contract-process-prefill";

const processos = readFileSync("src/routes/_authenticated/processos.tsx", "utf8");
const contratos = readFileSync("src/routes/_authenticated/contratos.tsx", "utf8");
const painel = readFileSync("src/components/procurement/process-evidence-panel.tsx", "utf8");
const migration = readFileSync(
  "supabase/migrations/20261230140000_process_minimum_proof.sql",
  "utf8",
);

describe("workflow de processos — fase 4, prova mínima e fim ligado", () => {
  it("documento assinado baixa só o item correspondente", () => {
    expect(processos).toContain("itensBaixaveisPorDocumentos");
    expect(processos).not.toContain("docsAssinadosStages");
    expect(processos).toContain("sem correspondência clara não baixaram item algum");
  });

  it("painel registra publicação, resultado, contrato e exceção sem fingir antes da migration", () => {
    expect(painel).toContain("Registrar publicação");
    expect(painel).toContain("Registrar resultado");
    expect(painel).toContain("Criar contrato/ata a partir do processo");
    expect(painel).toContain("Registrar exceção justificada");
    expect(painel).toContain("aguardando a migration da Fase 4");
    expect(processos).toContain("processo-prova-detalhe");
  });

  it("contrato nasce do processo pré-preenchido e sem duplicar vínculo", () => {
    expect(contratos).toContain("initialProcessId");
    expect(contratos).toContain("já tem contrato/ata vinculado");
    const sugestao = sugerirDadosContrato(
      {
        title: "Aquisição de insumos",
        modality: "pregao",
        result_supplier_id: "fornecedor-1",
        result_value: 123456.78,
      },
      { pregao: "Pregão" },
    );
    expect(sugestao).toMatchObject({
      supplier_id: "fornecedor-1",
      total_value: "123456.78",
      modality: "pregao",
    });
  });

  it("migration trava no banco e documenta DOWN", () => {
    expect(migration).toContain("process_proof_blocker");
    expect(migration).toContain("process_stage_exceptions");
    expect(migration).toContain("record_process_publication");
    expect(migration).toContain("record_process_result");
    expect(migration).toContain("register_process_stage_exception");
    expect(migration).toContain("DOWN");
    expect(migration).toContain("FORCE ROW LEVEL SECURITY");
  });
});
