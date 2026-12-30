import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GlobalCommandPalette } from "@/components/global-command-palette";
import { supplierPrefill } from "@/lib/supplier-prefill";
import { useGlobalCommandShortcut } from "@/hooks/use-global-command-shortcut";

const navigate = vi.fn();
const from = vi.fn();
let tenantId: string | undefined;

vi.mock("@/hooks/use-tenant", () => ({
  useTenant: () => ({ selecionado: tenantId ? { id: tenantId } : null, loading: false }),
}));

vi.mock("@/lib/db", () => ({
  db: { from: (table: string) => from(table) },
}));

type Tabela = "procurement_processes" | "contracts" | "suppliers" | "generated_documents";
const atualizado = "2026-12-01T12:00:00Z";
const fixtures = {
  generated_documents: [
    { id: "d1", title: "Mapa comparativo", document_type: "mapa", updated_at: atualizado },
  ],
  procurement_processes: [
    {
      id: "p1",
      number: "PROC-001",
      title: "Aquisição de insumos",
      status: "em_andamento",
      updated_at: atualizado,
    },
  ],
  contracts: [
    {
      id: "c1",
      number: "CT-002",
      object: "Material hospitalar",
      status: "vigente",
      updated_at: atualizado,
    },
  ],
  suppliers: [
    {
      id: "f1",
      legal_name: "Empresa Exemplo",
      trade_name: "Exemplo",
      cnpj: "12345678000190",
      status: "active",
      updated_at: atualizado,
    },
  ],
};

function mockBanco() {
  const eq = vi.fn();
  const order = vi.fn();
  const limit = vi.fn();
  const or = vi.fn();
  from.mockImplementation((table: Tabela) => {
    const query: {
      select: () => typeof query;
      neq: () => typeof query;
      eq: (field: string, value: string) => typeof query;
      order: (field: string, options?: { ascending: boolean }) => typeof query;
      limit: (value: number) => typeof query;
      or: (value: string) => typeof query;
      abortSignal: () => Promise<{ data: (typeof fixtures)[Tabela]; error: null }>;
    } = {
      select: vi.fn(() => query),
      neq: () => query,
      eq: (field: string, value: string) => {
        eq(table, field, value);
        return query;
      },
      order: (field: string, options?: { ascending: boolean }) => {
        order(table, field, options);
        return query;
      },
      limit: (value: number) => {
        limit(table, value);
        return query;
      },
      or: (value: string) => {
        or(table, value);
        return query;
      },
      abortSignal: () => Promise.resolve({ data: fixtures[table], error: null }),
    };
    return query;
  });
  return { eq, order, limit, or };
}

beforeEach(() => {
  tenantId = undefined;
  from.mockReset();
});

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigate,
}));

const scrollIntoViewOriginal = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "scrollIntoView",
);

beforeAll(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
});

afterEach(() => {
  cleanup();
  navigate.mockReset();
  from.mockReset();
});

afterAll(() => {
  vi.unstubAllGlobals();
  if (scrollIntoViewOriginal) {
    Object.defineProperty(HTMLElement.prototype, "scrollIntoView", scrollIntoViewOriginal);
  } else {
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  }
});

function Harness({ habilitado = true }: { habilitado?: boolean }) {
  const [aberto, setAberto] = useState(false);
  useGlobalCommandShortcut(setAberto, habilitado);

  return (
    <>
      <input aria-label="Campo de formulário" />
      <button onClick={() => setAberto(true)}>Abrir busca</button>
      <GlobalCommandPalette aberto={aberto} onOpenChange={setAberto} />
    </>
  );
}

describe("GlobalCommandPalette", () => {
  it("renderiza os grupos, as 15 telas, as cinco ações e o rodapé", () => {
    render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);

    expect(screen.getByText("Navegação rápida")).toBeInTheDocument();
    expect(screen.getByText("Ações Rápidas")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(20);
    expect(screen.getByText("Painel")).toBeInTheDocument();
    expect(screen.getByText("Plano Anual (PCA)")).toBeInTheDocument();
    expect(screen.getByText("Novo Processo de Compra")).toBeInTheDocument();
    expect(screen.getByText("Esc para fechar")).toBeInTheDocument();
  });

  it("busca encontra Minhas pendências e a alternância de modo básico", async () => {
    const onSelect = vi.fn();
    render(
      <GlobalCommandPalette
        aberto
        onOpenChange={vi.fn()}
        alternanciaModoBasico={{ rotulo: "Usar modo básico", onSelect }}
      />,
    );
    const busca = screen.getByRole("combobox", { name: "Buscar telas ou ações" });
    fireEvent.change(busca, { target: { value: "modo básico" } });
    const opcao = await screen.findByRole("option", { name: /Usar modo básico/ });
    fireEvent.click(opcao);
    expect(onSelect).toHaveBeenCalledTimes(1);

    fireEvent.change(busca, { target: { value: "pendências" } });
    const pendencias = await screen.findByRole("option", { name: /Minhas pendências/ });
    fireEvent.click(pendencias);
    expect(navigate).toHaveBeenCalledWith({ to: "/pendencias" });
  });

  it("busca encontra o aditivo guiado pelas frases da entrada", async () => {
    render(
      <GlobalCommandPalette
        aberto
        onOpenChange={vi.fn()}
        rotasPermitidas={["/painel", "/contratos", "/pendencias", "/aditivo-guiado"]}
      />,
    );
    const busca = screen.getByRole("combobox", { name: "Buscar telas ou ações" });
    for (const termo of ["aditivo guiado", "fazer aditivo"]) {
      fireEvent.change(busca, { target: { value: termo } });
      expect(await screen.findByRole("option", { name: /Fazer aditivo/ })).toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("option", { name: /Fazer aditivo/ }));
    expect(navigate).toHaveBeenCalledWith({ to: "/aditivo-guiado" });
  });

  it("busca encontra emitir ofício e gerar documento e abre direto no formulário", async () => {
    tenantId = "tenant-1";
    render(
      <GlobalCommandPalette
        aberto
        onOpenChange={vi.fn()}
        rotasPermitidas={["/painel", "/oficios", "/documentos", "/pendencias"]}
      />,
    );
    const busca = screen.getByRole("combobox", { name: "Buscar telas ou ações" });
    // Com acento, como a pessoa digita: precisa encontrar igual.
    fireEvent.change(busca, { target: { value: "pegar número" } });
    fireEvent.click(await screen.findByRole("option", { name: /Emitir ofício/ }));
    expect(navigate).toHaveBeenCalledWith({ to: "/oficios", search: { novo: "1" } });

    fireEvent.change(busca, { target: { value: "modelo aprovado" } });
    fireEvent.click(await screen.findByRole("option", { name: /Gerar documento/ }));
    expect(navigate).toHaveBeenCalledWith({ to: "/documentos", search: { novo: "1" } });
  });

  it("abre com Ctrl+K em um input e fecha com o mesmo atalho", async () => {
    render(<Harness />);
    const campo = screen.getByRole("textbox", { name: "Campo de formulário" });
    campo.focus();

    expect(fireEvent.keyDown(campo, { ctrlKey: true, key: "k" })).toBe(false);
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    const busca = screen.getByRole("combobox", { name: "Buscar telas ou ações" });
    expect(fireEvent.keyDown(busca, { ctrlKey: true, key: "K" })).toBe(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("aceita Cmd+K e fecha ao pressionar Escape", async () => {
    render(<Harness />);
    fireEvent.keyDown(window, { metaKey: true, key: "k" });
    const busca = screen.getByRole("combobox", { name: "Buscar telas ou ações" });
    fireEvent.keyDown(busca, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("não intercepta o atalho fora da sessão habilitada", () => {
    render(<Harness habilitado={false} />);
    expect(fireEvent.keyDown(window, { ctrlKey: true, key: "k" })).toBe(true);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("filtra a busca e navega ao selecionar uma tela", async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir busca" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "pca" } });
    const opcao = await screen.findByRole("option", { name: "Plano Anual (PCA)" });
    expect(screen.queryByRole("option", { name: "Painel" })).not.toBeInTheDocument();
    fireEvent.click(opcao);

    expect(navigate).toHaveBeenCalledWith({ to: "/pca" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("permite selecionar uma tela por teclado", async () => {
    render(<Harness />);
    fireEvent.keyDown(window, { ctrlKey: true, key: "k" });
    const busca = screen.getByRole("combobox", { name: "Buscar telas ou ações" });
    fireEvent.change(busca, { target: { value: "pca" } });
    const opcao = await screen.findByRole("option", { name: "Plano Anual (PCA)" });
    await waitFor(() => expect(opcao).toHaveAttribute("aria-selected", "true"));
    fireEvent.keyDown(busca, { key: "Enter" });
    expect(navigate).toHaveBeenCalledWith({ to: "/pca" });
  });

  it("abre o módulo correspondente ao selecionar uma ação rápida", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir busca" }));
    fireEvent.click(screen.getByRole("option", { name: /Cadastrar Fornecedor/ }));
    expect(navigate).toHaveBeenCalledWith({ to: "/fornecedores" });
  });

  it("encaminha ações rápidas aos formulários da Secretaria ativa", () => {
    tenantId = "tenant-a";
    mockBanco();
    render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);

    fireEvent.click(screen.getByRole("option", { name: /Novo Processo de Compra/ }));
    expect(navigate).toHaveBeenCalledWith({ to: "/processos", search: { novo: "dfd" } });
    fireEvent.click(screen.getByRole("option", { name: /Novo Contrato/ }));
    expect(navigate).toHaveBeenCalledWith({ to: "/contratos", search: { novo: 1 } });
    fireEvent.click(screen.getByRole("option", { name: /Cadastrar Fornecedor/ }));
    expect(navigate).toHaveBeenCalledWith({ to: "/fornecedores", search: { consulta: "cnpj" } });
  });

  it("não exibe rotas bloqueadas nem ações desabilitadas", () => {
    render(
      <GlobalCommandPalette
        aberto
        onOpenChange={vi.fn()}
        rotasPermitidas={["/fornecedores"]}
        acoesPermitidas={false}
      />,
    );

    expect(screen.getByRole("option", { name: "Fornecedores" })).toBeInTheDocument();
    expect(screen.queryByText("Contratos e Atas")).not.toBeInTheDocument();
    expect(screen.queryByText("Ações Rápidas")).not.toBeInTheDocument();
  });

  it("renderiza as três categorias de registros recentes", async () => {
    tenantId = "tenant-a";
    mockBanco();
    render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);

    expect(await screen.findByText("PROC-001")).toBeInTheDocument();
    expect(screen.getByText("CT-002")).toBeInTheDocument();
    expect(screen.getByText("Empresa Exemplo")).toBeInTheDocument();
    expect(screen.getByText(/12\.345\.678\/0001-90/)).toBeInTheDocument();
    expect(screen.getByText("Em andamento")).toBeInTheDocument();
    expect(screen.getByText("Vigente")).toBeInTheDocument();
  });

  it("filtra cada consulta pela Secretaria ativa e limita os resultados", async () => {
    tenantId = "tenant-a";
    const { eq, order, limit, or } = mockBanco();
    const { rerender } = render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);

    await screen.findByText("PROC-001");
    for (const table of ["procurement_processes", "contracts", "suppliers"]) {
      expect(eq).toHaveBeenCalledWith(table, "tenant_id", "tenant-a");
      expect(order).toHaveBeenCalledWith(table, "updated_at", { ascending: false });
      expect(limit).toHaveBeenCalledWith(table, 5);
    }

    tenantId = "tenant-b";
    rerender(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);
    expect(screen.queryByText("PROC-001")).not.toBeInTheDocument();
    await waitFor(() => expect(eq).toHaveBeenCalledWith("suppliers", "tenant_id", "tenant-b"));

    fireEvent.change(screen.getByRole("combobox"), { target: { value: "12345678" } });
    await waitFor(() =>
      expect(or).toHaveBeenCalledWith("suppliers", expect.stringContaining("cnpj.ilike.")),
    );
    expect(eq).toHaveBeenCalledWith("procurement_processes", "tenant_id", "tenant-b");
    expect(eq).toHaveBeenCalledWith("contracts", "tenant_id", "tenant-b");
  });

  it("navega diretamente para o processo, contrato e fornecedor selecionados", async () => {
    tenantId = "tenant-a";
    mockBanco();
    const fechar = vi.fn();
    render(<GlobalCommandPalette aberto onOpenChange={fechar} />);

    fireEvent.click(await screen.findByText("PROC-001"));
    expect(navigate).toHaveBeenCalledWith({ to: "/processos", search: { processo: "p1" } });
    fireEvent.click(screen.getByText("CT-002"));
    expect(navigate).toHaveBeenCalledWith({ to: "/contratos", search: { contrato: "c1" } });
    fireEvent.click(screen.getByText("Empresa Exemplo"));
    expect(navigate).toHaveBeenCalledWith({ to: "/fornecedores", search: { fornecedor: "f1" } });
    expect(fechar).toHaveBeenCalledWith(false);
  });

  it("não consulta categorias bloqueadas e não consulta sem Secretaria", async () => {
    mockBanco();
    const props = { aberto: true, onOpenChange: vi.fn(), rotasPermitidas: ["/fornecedores"] };
    const { rerender } = render(<GlobalCommandPalette {...props} />);
    expect(from).not.toHaveBeenCalled();
    tenantId = "tenant-a";
    rerender(<GlobalCommandPalette {...props} />);
    await screen.findByText("Empresa Exemplo");
    expect(from).toHaveBeenCalledTimes(1);
    expect(from).toHaveBeenCalledWith("suppliers");
  });

  it("pesquisa documentos por demanda e abre a prévia do GED", async () => {
    tenantId = "tenant-a";
    const { eq, limit } = mockBanco();
    render(
      <GlobalCommandPalette aberto onOpenChange={vi.fn()} rotasPermitidas={["/documentos"]} />,
    );
    expect(from).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "Mapa" } });
    fireEvent.click(await screen.findByText("Mapa comparativo"));
    expect(eq).toHaveBeenCalledWith("generated_documents", "tenant_id", "tenant-a");
    expect(limit).toHaveBeenCalledWith("generated_documents", 5);
    expect(navigate).toHaveBeenCalledWith({ to: "/documentos", search: { documento: "d1" } });
  });

  it("abre cada central diretamente na aba correspondente", () => {
    tenantId = "tenant-a";
    mockBanco();
    render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);
    fireEvent.click(screen.getByText("Central de aditivos"));
    expect(navigate).toHaveBeenCalledWith({ to: "/contratos", search: { aba: "aditivos" } });
    fireEvent.click(screen.getByText("Central de renovações"));
    expect(navigate).toHaveBeenCalledWith({ to: "/contratos", search: { aba: "renovacoes" } });
    fireEvent.click(screen.getByText("Fiscalização de contratos"));
    expect(navigate).toHaveBeenCalledWith({ to: "/contratos", search: { aba: "fiscalizacao" } });
  });

  it("mantém o CNPJ válido fora da URL e limita o preenchimento à Secretaria", async () => {
    tenantId = "tenant-a";
    mockBanco();
    render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "11222333000181" } });
    fireEvent.click(await screen.findByText(/Cadastrar fornecedor com/));
    const { search } = navigate.mock.calls[0]![0];
    expect(JSON.stringify(search)).not.toContain("11222333000181");
    expect(supplierPrefill("tenant-b", search.preenchimento)).toBe("");
    expect(supplierPrefill("tenant-a", search.preenchimento)).toBe("11.222.333/0001-81");
  });

  it("informa quando a pesquisa não possui resultados", async () => {
    render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzzzzzzz" } });
    expect(await screen.findByText("Nenhum resultado encontrado.")).toBeInTheDocument();
  });
});
