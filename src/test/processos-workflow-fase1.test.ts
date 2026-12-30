import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const fonte = readFileSync("src/routes/_authenticated/processos.tsx", "utf8");

describe("Processos — Fase 1 do workflow (estrutura da tela)", () => {
  it("abre em lista de gestão e mantém o quadro acessível", () => {
    expect(fonte).toContain('useState<ProcessView>(visaoParam ?? "lista")');
    expect(fonte).toContain("Ver em quadro");
    expect(fonte).toContain("Ver em lista de gestão");
  });

  it("cartão mostra workflow sem percentual de documentos e sem IA", () => {
    const inicio = fonte.indexOf("const CartaoProcesso");
    const fim = fonte.indexOf('return (\n    <div className="space-y-6">', inicio);
    const cartao = fonte.slice(inicio, fim);
    expect(cartao).toContain("Etapa {p.etapaNumero} de {p.totalEtapas}");
    expect(cartao).toContain("Próxima providência:");
    expect(cartao).toContain("responsavelAtualNome");
    expect(cartao).not.toContain("% dos documentos");
    expect(cartao).not.toContain("RecordAiAction");
  });

  it("IA continua disponível dentro do detalhe do processo", () => {
    const detalhe = fonte.slice(fonte.indexOf("Análises de IA do processo"));
    expect(detalhe).toContain('<RecordAiAction feature="documents" id={aberto.id}');
    expect(detalhe).toContain('<RecordAiAction feature="price_research" id={aberto.id}');
  });

  it("filtros rápidos, profissional, ordenação e gargalo estão na tela", () => {
    for (const rotulo of [
      "Comigo",
      "Sem responsável",
      "Atrasados",
      "Parados há +8 dias",
      "Vencendo esta semana",
      "Todos os profissionais",
      "Ordenar: parado há mais tempo",
      "Onde está o trabalho:",
    ]) {
      expect(fonte).toContain(rotulo);
    }
  });

  it("filtros quebram em linhas sem transbordar a página", () => {
    const inicio = fonte.indexOf('aria-label="Buscar processos de contratação"');
    const fim = fonte.indexOf('aria-label="Filtros rápidos de workflow"', inicio);
    const filtros = fonte.slice(fonte.lastIndexOf("flex min-w-0 flex-wrap", inicio), fim);
    expect(filtros).toContain("flex min-w-0 flex-wrap gap-3");
    expect(filtros).not.toContain("xl:grid-cols-");
    expect(filtros.match(/min-w-0 max-w-full flex-\[1_1_10rem\]/g)).toHaveLength(5);
    expect(filtros).toContain('className="shrink-0 whitespace-nowrap"');
    expect(fonte).toContain("max-w-full rounded-full border px-3 py-1.5");
  });
});
