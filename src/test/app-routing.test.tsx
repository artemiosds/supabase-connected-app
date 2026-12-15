import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { Route as ProcessRoute } from "@/routes/_authenticated/processos";
import { Route as SupplierRoute } from "@/routes/_authenticated/fornecedores";
import { Route as ContractRoute } from "@/routes/_authenticated/contratos";
import { Route as DocumentRoute } from "@/routes/_authenticated/documentos";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
function validateSearch(validator: unknown, input: Record<string, unknown>): unknown {
  if (typeof validator !== "function") throw new Error("Validador de rota indisponível");
  return validator(input);
}

describe("App routing", () => {
  it("preserva atalhos operacionais válidos na navegação entre módulos", () => {
    expect(validateSearch(ProcessRoute.options.validateSearch, { novo: "dfd" })).toEqual({
      novo: "dfd",
    });
    expect(validateSearch(SupplierRoute.options.validateSearch, { consulta: "cnpj" })).toEqual({
      consulta: "cnpj",
    });
    expect(
      validateSearch(ContractRoute.options.validateSearch, { contrato: "c1", renovacao: 1 }),
    ).toEqual({
      contrato: "c1",
      renovacao: 1,
    });
    expect(
      validateSearch(DocumentRoute.options.validateSearch, { processo: "p1", tipo: "dfd" }),
    ).toEqual({
      processo: "p1",
      tipo: "dfd",
    });
  });

  it("ignora parâmetros operacionais malformados", () => {
    expect(validateSearch(ProcessRoute.options.validateSearch, { novo: true })).toEqual({});
    expect(validateSearch(SupplierRoute.options.validateSearch, { consulta: "outro" })).toEqual({});
    expect(
      validateSearch(ContractRoute.options.validateSearch, { saldo: 2, renovacao: false }),
    ).toEqual({});
    expect(
      validateSearch(DocumentRoute.options.validateSearch, { processo: 123, modelo: [] }),
    ).toEqual({});
  });

  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const matches = router.matchRoutes("/");
    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("has the public auth routes", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    for (const path of ["/entrar", "/cadastro", "/recuperar-senha", "/redefinir-senha"]) {
      const matches = router.matchRoutes(path);
      expect(matches.at(-1)?.routeId, `rota ${path}`).not.toBe(rootRouteId);
    }
  });

  it("has every authenticated business module under the authenticated layout", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    for (const path of [
      "/painel",
      "/organizacoes",
      "/fornecedores",
      "/documentos",
      "/usuarios",
      "/historico",
      "/configuracoes",
    ]) {
      const matches = router.matchRoutes(path);
      const ids = matches.map((match) => match.routeId);
      expect(ids, `rota ${path}`).toContain("/_authenticated");
      expect(ids, `rota ${path}`).toContain(`/_authenticated${path}`);
    }
  });
});
