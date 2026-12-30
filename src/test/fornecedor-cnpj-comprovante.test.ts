import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// Regressão do print de 30/12/2026: o comprovante CNPJ vivia na coluna
// esquerda do formulário (metade do modal), mas as grades internas usavam
// o breakpoint da janela — o número de inscrição sobrepunha a data de
// abertura e a metade direita do modal ficava vazia.
const fonte = readFileSync(
  path.resolve(process.cwd(), "src/routes/_authenticated/fornecedores.tsx"),
  "utf8",
);
const blocoCnpj = fonte.slice(
  fonte.indexOf('htmlFor="fornecedor-cnpj"'),
  fonte.indexOf("Comparação cadastral"),
);

describe("comprovante CNPJ no cadastro de fornecedor", () => {
  it("ocupa a largura total do formulário quando há consulta", () => {
    expect(blocoCnpj).toContain("sm:col-span-2");
    expect(blocoCnpj).toContain("@container");
  });

  it("grades internas respondem ao espaço do comprovante, não à janela", () => {
    expect(blocoCnpj).toContain("@2xl:grid-cols-3");
    expect(blocoCnpj).toContain("@md:grid-cols-2");
    expect(blocoCnpj).not.toContain("sm:grid-cols-3");
    expect(blocoCnpj).not.toContain("sm:grid-cols-2");
  });

  it("número de inscrição e valores longos quebram em vez de sobrepor", () => {
    expect(blocoCnpj).toContain("font-mono font-semibold [overflow-wrap:anywhere]");
    expect(blocoCnpj).toContain("min-w-0");
  });
});
