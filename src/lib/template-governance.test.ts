import { describe, expect, it } from "vitest";
import {
  governancaDisponivel,
  modeloEfetivoParaGeracao,
  pendenciasGovernanca,
  podeAprovarModelo,
  podeGerarComModelo,
  temRascunhoMaisNovoQueAprovada,
  versaoAprovadaParaGeracao,
  TEMPLATE_EDIT_PERMISSION,
  type TemplateGovernanceLike,
} from "./template-governance";

function modelo(overrides: Partial<TemplateGovernanceLike> = {}): TemplateGovernanceLike {
  return {
    is_active: true,
    version: 3,
    legal_basis: "Lei nº 14.133/2021",
    governance_status: "approved",
    governance_legacy: false,
    owner_user_id: "user-1",
    approved_version: 3,
    approved_at: "2026-12-29T12:00:00.000Z",
    approved_by: "user-2",
    ...overrides,
  };
}

describe("governança de modelos (Fase 6)", () => {
  it("reaproveita a permissão existente de gerenciar modelos", () => {
    expect(TEMPLATE_EDIT_PERMISSION).toBe("documents:manage_templates");
  });

  it("sem a migration, modelo ativo gera como antes e sem pendência inventada", () => {
    const legado = modelo({
      governance_status: undefined,
      governance_legacy: undefined,
      owner_user_id: undefined,
      approved_version: undefined,
      approved_at: undefined,
      approved_by: undefined,
    });
    expect(governancaDisponivel(legado)).toBe(false);
    expect(podeGerarComModelo(legado)).toBe(true);
    expect(versaoAprovadaParaGeracao(legado)).toBe(3);
    expect(pendenciasGovernanca(legado)).toEqual([]);
    expect(podeAprovarModelo(legado)).toBe(false);
  });

  it("rascunho sem versão aprovada não gera minuta oficial", () => {
    const rascunho = modelo({
      governance_status: "draft",
      approved_version: null,
      approved_at: null,
      approved_by: null,
    });
    expect(podeGerarComModelo(rascunho)).toBe(false);
    expect(versaoAprovadaParaGeracao(rascunho)).toBeNull();
  });

  it("editar aprovado volta a rascunho, mas a aprovada anterior continua gerando", () => {
    const editado = modelo({ governance_status: "draft", version: 4, approved_version: 3 });
    expect(podeGerarComModelo(editado)).toBe(true);
    expect(versaoAprovadaParaGeracao(editado)).toBe(3);
    expect(temRascunhoMaisNovoQueAprovada(editado)).toBe(true);
  });

  it("arquivado ou inativo não gera, mesmo com versão aprovada", () => {
    expect(podeGerarComModelo(modelo({ governance_status: "archived" }))).toBe(false);
    expect(podeGerarComModelo(modelo({ is_active: false }))).toBe(false);
  });

  it("modelo legado aprovado sinaliza dono/base legal/data pendentes sem inventar", () => {
    const legado = modelo({
      governance_legacy: true,
      owner_user_id: null,
      legal_basis: null,
      approved_at: null,
      approved_by: null,
    });
    expect(podeGerarComModelo(legado)).toBe(true);
    expect(pendenciasGovernanca(legado)).toEqual([
      "dono não definido",
      "base legal não informada",
      "aprovação legada sem data registrada",
    ]);
    // Sem dono/base legal não aprova de novo; completando, pode registrar a aprovação real.
    expect(podeAprovarModelo(legado)).toBe(false);
    expect(podeAprovarModelo({ ...legado, owner_user_id: "user-1", legal_basis: "Lei X" })).toBe(
      true,
    );
  });

  it("aprovado atual com data não precisa nova aprovação; arquivado não aprova", () => {
    expect(podeAprovarModelo(modelo())).toBe(false);
    expect(
      podeAprovarModelo(modelo({ governance_status: "draft", version: 4, approved_version: 3 })),
    ).toBe(true);
    expect(podeAprovarModelo(modelo({ governance_status: "archived" }))).toBe(false);
  });

  it("geração usa o snapshot da versão aprovada, nunca o rascunho mais novo", () => {
    const cabeca = {
      ...modelo({ governance_status: "draft", version: 4, approved_version: 3 }),
      title: "Minuta nova",
      content: "TEXTO RASCUNHO",
      template_type: "custom",
      variables_schema: [],
    };
    const efetivo = modeloEfetivoParaGeracao(cabeca, {
      version: 3,
      title: "Minuta aprovada",
      content: "TEXTO APROVADO",
      template_type: "contrato",
      legal_basis: "Lei nº 14.133/2021, art. 89",
      variables_schema: [{ key: "objeto" }],
    });
    expect(efetivo).toMatchObject({
      title: "Minuta aprovada",
      content: "TEXTO APROVADO",
      template_type: "contrato",
      version: 3,
    });
    // Sem o snapshot da aprovada carregado, não gera a partir do rascunho.
    expect(modeloEfetivoParaGeracao(cabeca, null)).toBeNull();
    expect(
      modeloEfetivoParaGeracao(cabeca, {
        version: 4,
        title: "Outra",
        content: "X",
        template_type: "custom",
        legal_basis: null,
        variables_schema: [],
      }),
    ).toBeNull();
  });
});
