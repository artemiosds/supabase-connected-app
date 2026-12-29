import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TestDataVisibilityToggle } from "./test-data-visibility";
import {
  TestDataVisibilityProvider,
  useTestDataVisibility,
} from "@/hooks/use-test-data-visibility";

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

function Sonda() {
  const { showTestData, setShowTestData } = useTestDataVisibility();
  return (
    <button type="button" onClick={() => setShowTestData(!showTestData)}>
      {showTestData ? "mostrando" : "ocultando"}
    </button>
  );
}

describe("useTestDataVisibility", () => {
  it("começa desligado e compartilha o estado entre telas", () => {
    render(
      <TestDataVisibilityProvider>
        <Sonda />
        <Sonda />
      </TestDataVisibilityProvider>,
    );
    expect(screen.getAllByRole("button", { name: "ocultando" })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "ocultando" })[0]!);
    expect(screen.getAllByRole("button", { name: "mostrando" })).toHaveLength(2);
  });
});
