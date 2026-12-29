import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TestDataVisibilityToggle } from "./test-data-visibility";
import {
  TEST_DATA_VISIBILITY_STORAGE_KEY,
  TestDataVisibilityProvider,
  useTestDataVisibility,
} from "@/hooks/use-test-data-visibility";

beforeEach(() => {
  window.localStorage.clear();
});

describe("TestDataVisibilityToggle", () => {
  it("desligada por padrão, avisa a quantidade oculta e liga ao alternar", () => {
    const onChange = vi.fn();
    render(
      <TestDataVisibilityToggle
        showTestData={false}
        onShowTestDataChange={onChange}
        hiddenCount={3}
      />,
    );
    expect(screen.getByText(/3 registro\(s\) de teste oculto\(s\)/)).toBeInTheDocument();
    const alternancia = screen.getByRole("switch", { name: "Mostrar dados de teste" });
    expect(alternancia).toHaveAttribute("aria-checked", "false");
    fireEvent.click(alternancia);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it("ligada avisa que está mostrando e permite desligar", () => {
    const onChange = vi.fn();
    render(
      <TestDataVisibilityToggle showTestData onShowTestDataChange={onChange} hiddenCount={3} />,
    );
    expect(screen.getByText(/Mostrando 3 registro\(s\) de teste/)).toBeInTheDocument();
    const alternancia = screen.getByRole("switch", { name: "Mostrar dados de teste" });
    expect(alternancia).toHaveAttribute("aria-checked", "true");
    fireEvent.click(alternancia);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it("não ocupa espaço quando não há dado de teste", () => {
    const { container } = render(
      <TestDataVisibilityToggle
        showTestData={false}
        onShowTestDataChange={vi.fn()}
        hiddenCount={0}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

function Sonda({ tela }: { tela: string }) {
  const { showTestData, setShowTestData } = useTestDataVisibility();
  return (
    <button type="button" onClick={() => setShowTestData(!showTestData)}>
      {tela}: {showTestData ? "mostrando" : "ocultando"}
    </button>
  );
}

describe("useTestDataVisibility", () => {
  it("começa desligado por padrão e sincroniza entre duas telas", () => {
    render(
      <>
        <TestDataVisibilityProvider>
          <Sonda tela="Documentos" />
        </TestDataVisibilityProvider>
        <TestDataVisibilityProvider>
          <Sonda tela="Painel" />
        </TestDataVisibilityProvider>
      </>,
    );

    expect(screen.getByRole("button", { name: "Documentos: ocultando" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Painel: ocultando" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Documentos: ocultando" }));

    expect(screen.getByRole("button", { name: "Documentos: mostrando" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Painel: mostrando" })).toBeInTheDocument();
    expect(window.localStorage.getItem(TEST_DATA_VISIBILITY_STORAGE_KEY)).toBe("true");
  });

  it("mantém a preferência após remontar, como ao recarregar a página", () => {
    const primeira = render(
      <TestDataVisibilityProvider>
        <Sonda tela="Documentos" />
      </TestDataVisibilityProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Documentos: ocultando" }));
    primeira.unmount();

    render(
      <TestDataVisibilityProvider>
        <Sonda tela="Painel" />
      </TestDataVisibilityProvider>,
    );
    expect(screen.getByRole("button", { name: "Painel: mostrando" })).toBeInTheDocument();
  });

  it("valor inválido armazenado volta ao padrão desligado", () => {
    window.localStorage.setItem(TEST_DATA_VISIBILITY_STORAGE_KEY, "sim");
    render(
      <TestDataVisibilityProvider>
        <Sonda tela="Painel" />
      </TestDataVisibilityProvider>,
    );
    expect(screen.getByRole("button", { name: "Painel: ocultando" })).toBeInTheDocument();
  });
});
