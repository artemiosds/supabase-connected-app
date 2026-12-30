import { readFileSync } from "node:fs";
import path from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Route } from "@/routes/_authenticated/painel";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: Record<string, unknown>) => ({ options }),
  Link: ({
    to,
    children,
    ...props
  }: {
    to: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useRouterState: () => "",
}));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ session: { user: { id: "user-1", email: "a@b.c" } } }),
}));
vi.mock("@/hooks/use-tenant", () => ({
  useTenant: () => ({
    selecionado: {
      id: "tenant-1",
      nome: "Secretaria",
      enabled_modules: { fornecedores: true, documentos: true, processos: true, contratos: true },
    },
    loading: false,
    bancoPendente: false,
    erro: null,
  }),
}));
vi.mock("@/hooks/use-basic-mode", () => ({
  useBasicMode: () => ({
    profile: "completo",
    baseProfile: "completo",
    canToggle: true,
    toggle: vi.fn(),
    canCreateDocuments: true,
    canCreateSuppliers: true,
    contractCapabilities: null,
  }),
}));
vi.mock("@/components/dashboard/my-tasks", () => ({
  MyTasks: ({ showTestData }: { showTestData?: boolean }) => (
    <section aria-label="Minhas tarefas">
      Tarefas acionáveis · dados de teste {showTestData ? "visíveis" : "ocultos"}
    </section>
  ),
}));

const ontem = new Date(Date.now() - 86_400_000).toLocaleDateString("sv-SE");
const futuro = new Date(Date.now() + 90 * 86_400_000).toLocaleDateString("sv-SE");
const agora = new Date().toISOString();

const tabelas: Record<string, unknown[]> = {
  suppliers: [
    { id: "s1", legal_name: "Alfa Medicamentos LTDA", trade_name: null },
    { id: "s2", legal_name: "TESTE FICTÍCIO — Beta LTDA", trade_name: null },
  ],
  supplier_documents: [
    { id: "d1", title: "Certidão federal", supplier_id: "s1", expires_at: ontem },
    { id: "d2", title: "Certidão federal", supplier_id: "s2", expires_at: ontem },
  ],
  contracts: [
    {
      id: "c1",
      number: "001/2026",
      object: "Material hospitalar",
      supplier_id: "s1",
      end_date: futuro,
      status: "vigente",
      total_value: 1000,
    },
    {
      id: "c2",
      number: "TESTE-001",
      object: "Material hospitalar",
      supplier_id: "s1",
      end_date: ontem,
      status: "vigente",
      total_value: 2000,
    },
  ],
  generated_documents: [
    { id: "g1", title: "Minuta real", supplier_id: "s1", contract_id: "c1", process_id: null },
    {
      id: "g2",
      title: "TESTE FICTÍCIO — minuta",
      supplier_id: null,
      contract_id: null,
      process_id: null,
    },
    {
      id: "g3",
      title: "Minuta vinculada a processo de demonstração",
      supplier_id: "s1",
      contract_id: "c1",
      process_id: "p3",
    },
  ],
  procurement_processes: [
    {
      id: "p1",
      number: "001/2026",
      title: "Compra de material",
      stage: "dfd",
      status: "em_andamento",
      responsible_user_id: "user-1",
      responsible_name: null,
      estimated_value: 500,
      due_date: futuro,
      updated_at: agora,
    },
    {
      id: "p2",
      number: "TESTE-002",
      title: "Compra de demonstração",
      stage: "dfd",
      status: "em_andamento",
      responsible_user_id: "user-1",
      responsible_name: null,
      estimated_value: 500,
      due_date: futuro,
      updated_at: agora,
    },
    {
      id: "p3",
      number: "TESTE-003",
      title: "Compra de demonstração concluída",
      stage: "fiscalizacao",
      status: "concluido",
      responsible_user_id: "user-1",
      responsible_name: null,
      estimated_value: 500,
      due_date: futuro,
      updated_at: agora,
    },
  ],
  contract_commitments: [
    { id: "e1", contract_id: "c1", number: "NE-001", amount: 400, status: "active" },
  ],
  process_items: [],
};

vi.mock("@/lib/db", () => ({
  db: {
    from: (table: string) => {
      let rows = tabelas[table] ?? [];
      const filtrar = (campo: string, valor: unknown, igual: boolean) => {
        rows = rows.filter((row) => {
          if (!row || typeof row !== "object" || !(campo in row)) return true;
          const atual = (row as Record<string, unknown>)[campo];
          return igual ? atual === valor : atual !== valor;
        });
        return query;
      };
      const resultado = () => ({ data: rows, error: null, count: rows.length });
      const query: Record<string, unknown> = {
        select: () => query,
        eq: (campo: string, valor: unknown) => filtrar(campo, valor, true),
        neq: (campo: string, valor: unknown) => filtrar(campo, valor, false),
        not: () => query,
        in: () => query,
        gt: () => query,
        order: () => query,
        range: () => Promise.resolve(resultado()),
        maybeSingle: () =>
          Promise.resolve({
            data:
              table === "tenants"
                ? { trade_name: "Secretaria", manager_name: "Gestora", ibge_code: "1505304" }
                : { tenant_id: "tenant-1" },
            error: null,
          }),
        then: (resolve: (value: ReturnType<typeof resultado>) => void) => resolve(resultado()),
      };
      return query;
    },
  },
  carregarTodasAsPaginas: async (
    consultar: (inicio: number, fim: number) => Promise<{ data: unknown[] }>,
  ) => (await consultar(0, 499)).data,
}));

function fonte(relativo: string): string {
  return readFileSync(path.resolve(process.cwd(), relativo), "utf8");
}

describe("limpeza visual — busca única e favoritos", () => {
  const layout = fonte("src/routes/_authenticated.tsx");

  it("mantém só a busca global do topo, sem a entrada do menu", () => {
    expect(layout).not.toContain("Buscar funcionalidades");
    expect(layout).not.toContain("Buscar no menu");
    expect(layout).toContain('aria-label="Buscar telas ou ações"');
    expect(layout).toContain('aria-keyshortcuts="Control+K Meta+K"');
  });

  it("estrela só no favoritado/hover/foco, botão focável com aria-pressed", () => {
    expect(layout).toContain("group/menu-item");
    expect(layout).toContain("opacity-0");
    expect(layout).toContain("group-hover/menu-item:opacity-100");
    expect(layout).toContain("group-focus-within/menu-item:opacity-100");
    expect(layout).toContain("focus-visible:opacity-100");
    expect(layout).toContain("aria-pressed={favorite}");
    expect(layout).toContain('favorite && "text-sidebar-primary opacity-100"');
  });
});

describe("limpeza visual — Documentos com resumo único", () => {
  const documentos = fonte("src/routes/_authenticated/documentos.tsx");

  it("sem os cartões superiores duplicados; cockpit é o resumo único", () => {
    expect(documentos).not.toContain("Documentos ativos");
    expect(documentos).not.toContain("Cadastrados no acervo da Secretaria");
    expect(documentos.match(/<DocumentExpiryCockpit/g)).toHaveLength(1);
    // Abas, filtros e exportações preservados.
    expect(documentos).toContain('value="vencimentos"');
    expect(documentos).toContain('value="gerados"');
    expect(documentos).toContain("ReportExportActions");
    expect(documentos).toContain("TestDataVisibilityToggle");
  });

  it("contadores derivam das coleções visíveis; modelos são catálogo", () => {
    // Vencimentos, Gerados e Dossiês seguem a alternância de teste.
    expect(documentos).toContain("value={documentosFornecedorVisiveis.length}");
    expect(documentos).toContain("value={geradosVisiveis.length}");
    expect(documentos).toContain("value={itensDossies.length}");
    expect(documentos).toContain("documentosFornecedor={documentosFornecedorVisiveis}");
    expect(documentos).toContain("contratos={contratosVisiveis}");
    // Catálogo de modelos/biblioteca permanece, sem filtro de teste.
    expect(documentos).toContain("value={modelosAtivosCount}");
    expect(documentos).toContain("value={catalogo.length}");
    expect(documentos).not.toContain("value={gerados.length}");
  });
});

describe("limpeza visual — Painel", () => {
  it("primeira tela acionável, complementos recolhidos e teste segregado", async () => {
    const Page = (Route as unknown as { options: { component: React.ComponentType } }).options
      .component;
    render(<Page />);

    // Vencimentos críticos sem o contrato/documento de teste.
    expect(await screen.findByText(/1 cert\. · 0 contr\./)).toBeInTheDocument();
    expect(screen.getByText(/Tarefas acionáveis · dados de teste ocultos/)).toBeInTheDocument();
    expect(screen.getByText("Saldo e empenhos")).toBeInTheDocument();
    expect(screen.getByText(/1 empenho\(s\) ativo\(s\)/)).toBeInTheDocument();

    // Aviso com quantidade: fornecedor, documento, contrato, gerados e processos.
    expect(screen.getByText(/7 registro\(s\) de teste oculto\(s\)/)).toBeInTheDocument();
    const alternancia = screen.getByRole("switch", { name: "Mostrar dados de teste" });
    expect(alternancia).toHaveAttribute("aria-checked", "false");

    // Radar do Gestor/indicadores fora da primeira tela, em seção recolhida.
    const resumo = screen.getByText(/Visão complementar/);
    const detalhes = resumo.closest("details");
    expect(detalhes).not.toBeNull();
    expect(detalhes).not.toHaveAttribute("open");
    expect(detalhes?.textContent).toContain("Radar do Gestor Executivo");
    expect(detalhes?.textContent).toContain("Indicadores de gestão");
    // Só a minuta real conta: a vinculada ao processo de teste concluído
    // também é segregada, igual à aba Gerados de Documentos.
    expect(detalhes?.textContent).toMatch(/Documentos gerados\s*1/);

    // Ligar mostra os dados de teste nos contadores e nas tarefas.
    fireEvent.click(alternancia);
    expect(await screen.findByText(/2 cert\. · 1 contr\./)).toBeInTheDocument();
    expect(screen.getByText(/Tarefas acionáveis · dados de teste visíveis/)).toBeInTheDocument();
    expect(screen.getByText(/Mostrando 7 registro\(s\) de teste/)).toBeInTheDocument();
    expect(detalhes?.textContent).toMatch(/Documentos gerados\s*3/);
  });
});

describe("limpeza visual — entrada do modo básico", () => {
  it("entrada usa só o resumo; detalhe vive na rota própria /pendencias", () => {
    const painel = fonte("src/routes/_authenticated/painel.tsx");
    const tarefas = fonte("src/components/dashboard/my-tasks.tsx");
    const pendencias = fonte("src/routes/_authenticated/pendencias.tsx");
    // Básico: resumo clicável. Completo: mesa detalhada preservada.
    expect(painel.match(/variant="resumo"/g)).toHaveLength(1);
    expect(painel.match(/<MyTasks/g)).toHaveLength(2);
    // Resumo retorna antes de filtros/lista/administração/qualidade.
    const resumo = tarefas.indexOf('if (variant === "resumo")');
    expect(resumo).toBeGreaterThan(-1);
    expect(tarefas.slice(resumo)).toContain('href="/pendencias"');
    expect(resumo).toBeLessThan(tarefas.indexOf("Filtrar tarefas por categoria"));
    expect(resumo).toBeLessThan(tarefas.indexOf("Administração: contratos sem responsável"));
    expect(resumo).toBeLessThan(tarefas.indexOf("Qualidade de dados sob sua responsabilidade"));
    // Rota própria renderiza o detalhe completo.
    expect(pendencias).toContain('createFileRoute("/_authenticated/pendencias")');
    expect(pendencias).toContain("<MyTasks");
    expect(pendencias).not.toContain('variant="resumo"');
  });

  it("alternância no topo do menu e destino ao entrar no básico", () => {
    const layout = fonte("src/routes/_authenticated.tsx");
    const botao = layout.indexOf("{botaoAlternanciaModo}");
    expect(botao).toBeGreaterThan(-1);
    expect(botao).toBeLessThan(layout.indexOf("Central de tarefas"));
    expect(botao).toBeLessThan(layout.indexOf('aria-label="Favoritos"'));
    expect(layout).toContain("destinoAoEntrarModoBasico(pathname)");
    expect(layout).toContain("alternanciaModoBasico={");
  });
});
