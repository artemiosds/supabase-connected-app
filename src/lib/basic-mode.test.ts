import { describe, expect, it } from "vitest";
import {
  basicAllowedRoutes,
  basicHomeActions,
  basicMenuItems,
  classifyBasicProfile,
  destinoAoEntrarModoBasico,
  type BasicActionCapabilities,
} from "@/lib/basic-mode";
import { NO_CONTRACT_CAPABILITIES } from "@/lib/contract-permissions";

const MODULOS = { documentos: true, contratos: true, fornecedores: true };

function caps(parcial: Partial<BasicActionCapabilities> = {}): BasicActionCapabilities {
  return {
    canCreateDocuments: true,
    canCreateSuppliers: true,
    contracts: {
      ...NO_CONTRACT_CAPABILITIES,
      contractsView: true,
      amendmentsCreate: true,
      commitmentsCreate: true,
      documentsGenerate: true,
    },
    modules: MODULOS,
    ...parcial,
  };
}

describe("classifyBasicProfile", () => {
  it("administrador e plataforma veem o sistema completo", () => {
    expect(classifyBasicProfile(["admin"])).toBe("completo");
    expect(classifyBasicProfile(["operator"], { isPlatformAdmin: true })).toBe("completo");
  });

  it("gestor, pregoeiro e fiscal usam a entrada simples ampliada", () => {
    expect(classifyBasicProfile(["manager"])).toBe("gestor");
    expect(classifyBasicProfile(["pregoeiro"])).toBe("gestor");
    expect(classifyBasicProfile(["fiscal"])).toBe("gestor");
  });

  it("operador, consulta, operador-contratos e papel personalizado são básicos", () => {
    expect(classifyBasicProfile(["operator"])).toBe("basico");
    expect(classifyBasicProfile(["viewer"])).toBe("basico");
    expect(classifyBasicProfile(["operador-contratos"])).toBe("basico");
    expect(classifyBasicProfile(["papel-da-equipe"])).toBe("basico");
    expect(classifyBasicProfile([])).toBe("basico");
  });

  it("papel mais alto vence quando há vários vínculos de papel", () => {
    expect(classifyBasicProfile(["operator", "manager"])).toBe("gestor");
    expect(classifyBasicProfile(["manager", "admin"])).toBe("completo");
  });

  it("carregando (null) não classifica nem esconde menu", () => {
    expect(classifyBasicProfile(null)).toBeNull();
  });
});

describe("basicMenuItems", () => {
  it("operador tem no máximo 5 itens, sem módulo avançado", () => {
    const itens = basicMenuItems("basico");
    expect(itens.map((i) => i.rotulo)).toEqual([
      "Início",
      "Ofícios",
      "Contratos",
      "Documentos",
      "Minhas pendências",
    ]);
    const rotas = itens.map((i) => i.para);
    for (const avancada of [
      "/pca",
      "/fluxos",
      "/usuarios",
      "/organizacoes",
      "/configuracoes",
      "/historico",
      "/relatorios",
      "/processos",
    ]) {
      expect(rotas).not.toContain(avancada);
    }
  });

  it("gestor ganha fornecedores, relatórios e processos, sem administração", () => {
    const rotas = basicMenuItems("gestor").map((i) => i.para);
    expect(rotas).toContain("/fornecedores");
    expect(rotas).toContain("/relatorios");
    expect(rotas).toContain("/processos");
    expect(rotas).not.toContain("/usuarios");
    expect(rotas).not.toContain("/configuracoes");
  });

  it("completo não usa menu curto e busca sem restrição visual", () => {
    expect(basicMenuItems("completo")).toEqual([]);
    expect(basicAllowedRoutes("completo")).toBeNull();
    expect(basicAllowedRoutes("basico")).toEqual([
      "/painel",
      "/oficios",
      "/contratos",
      "/documentos",
      "/pendencias",
      "/aditivo-guiado",
      "/processos",
    ]);
  });
});

describe("basicHomeActions", () => {
  it("operador com permissões vê as tarefas do dia a dia", () => {
    expect(basicHomeActions(caps()).map((a) => a.id)).toEqual([
      "emitir-oficio",
      "fazer-aditivo",
      "gerar-documento",
      "consultar-contrato",
      "ver-vencimentos",
      "minhas-demandas",
      "nova-demanda",
      "resolver-pendencias",
      "cadastrar-fornecedor",
      "registrar-empenho",
    ]);
  });

  it("ofício e documento abrem direto no formulário, sem tela intermediária", () => {
    const acoes = basicHomeActions(caps());
    expect(acoes.find((a) => a.id === "emitir-oficio")).toMatchObject({
      para: "/oficios",
      search: { novo: 1 },
    });
    expect(acoes.find((a) => a.id === "gerar-documento")).toMatchObject({
      para: "/documentos",
      search: { novo: 1 },
    });
  });

  it("consulta sem escrita só consulta e resolve pendências", () => {
    const ids = basicHomeActions(
      caps({
        canCreateDocuments: false,
        canCreateSuppliers: false,
        contracts: { ...NO_CONTRACT_CAPABILITIES, contractsView: true },
      }),
    ).map((a) => a.id);
    // Sem processes:create conhecido, nova demanda some; minhas demandas fica.
    const semCriar = basicHomeActions(
      caps({
        canCreateDocuments: false,
        canCreateSuppliers: false,
        contracts: { ...NO_CONTRACT_CAPABILITIES, contractsView: true },
        processes: { create: false, transition: false, opinion: false, authorize: false },
      }),
    ).map((a) => a.id);
    expect(semCriar).toEqual([
      "consultar-contrato",
      "ver-vencimentos",
      "minhas-demandas",
      "resolver-pendencias",
    ]);
    expect(ids).toContain("minhas-demandas");
  });

  it("módulo desligado remove a ação correspondente", () => {
    const ids = basicHomeActions(
      caps({ modules: { documentos: false, contratos: true, fornecedores: false } }),
    ).map((a) => a.id);
    expect(ids).not.toContain("emitir-oficio");
    expect(ids).not.toContain("gerar-documento");
    expect(ids).not.toContain("cadastrar-fornecedor");
    expect(ids).toContain("fazer-aditivo");
  });

  it("capacidade desconhecida não esconde ação (backend decide)", () => {
    const ids = basicHomeActions(
      caps({ canCreateDocuments: null, canCreateSuppliers: null, contracts: null }),
    ).map((a) => a.id);
    expect(ids).toContain("emitir-oficio");
    expect(ids).toContain("fazer-aditivo");
    expect(ids).toContain("cadastrar-fornecedor");
  });
});

describe("pendências fora da entrada e destino ao alternar", () => {
  it("menu e ação de pendências apontam para a rota própria, sem hash no painel", () => {
    const item = basicMenuItems("basico").find((i) => i.rotulo === "Minhas pendências");
    expect(item).toEqual({ para: "/pendencias", rotulo: "Minhas pendências" });
    const acao = basicHomeActions(caps()).find((a) => a.id === "resolver-pendencias");
    expect(acao?.para).toBe("/pendencias");
    expect(acao?.hash).toBeUndefined();
  });

  it("entrar no básico fora do menu curto cai no Início; dentro, fica", () => {
    expect(destinoAoEntrarModoBasico("/configuracoes")).toBe("/painel");
    expect(destinoAoEntrarModoBasico("/processos")).toBeNull();
    expect(destinoAoEntrarModoBasico("/usuarios")).toBe("/painel");
    expect(destinoAoEntrarModoBasico("/painel")).toBeNull();
    expect(destinoAoEntrarModoBasico("/pendencias")).toBeNull();
    expect(destinoAoEntrarModoBasico("/aditivo-guiado")).toBeNull();
    const aditivo = basicHomeActions(caps()).find((a) => a.id === "fazer-aditivo");
    expect(aditivo?.para).toBe("/aditivo-guiado");
    expect(destinoAoEntrarModoBasico("/contratos")).toBeNull();
    expect(destinoAoEntrarModoBasico("/relatorios", "gestor")).toBeNull();
    expect(destinoAoEntrarModoBasico("/relatorios", "basico")).toBe("/painel");
    expect(destinoAoEntrarModoBasico("/configuracoes", "completo")).toBeNull();
  });
});
