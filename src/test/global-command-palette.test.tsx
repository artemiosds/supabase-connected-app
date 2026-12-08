import { useState } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { GlobalCommandPalette } from "@/components/global-command-palette";
import { useGlobalCommandShortcut } from "@/hooks/use-global-command-shortcut";

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));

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
  it("renderiza os grupos, as 11 telas, as três ações e o rodapé", () => {
    render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);

    expect(screen.getByText("Navegação rápida")).toBeInTheDocument();
    expect(screen.getByText("Ações Rápidas")).toBeInTheDocument();
    expect(screen.getAllByRole("option")).toHaveLength(14);
    expect(screen.getByText("Painel")).toBeInTheDocument();
    expect(screen.getByText("Plano de Contratações Anual (PCA)")).toBeInTheDocument();
    expect(screen.getByText("Novo Processo de Compra")).toBeInTheDocument();
    expect(screen.getByText("Esc para fechar")).toBeInTheDocument();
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
    const opcao = await screen.findByRole("option", { name: "Plano de Contratações Anual (PCA)" });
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
    const opcao = await screen.findByRole("option", { name: "Plano de Contratações Anual (PCA)" });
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

  it("informa quando a pesquisa não possui resultados", async () => {
    render(<GlobalCommandPalette aberto onOpenChange={vi.fn()} />);
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "zzzzzzzz" } });
    expect(await screen.findByText("Nenhum resultado encontrado.")).toBeInTheDocument();
  });
});
