import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { CounterValue } from "./counter-value";

describe("CounterValue", () => {
  it("loading não mostra zero", () => {
    render(<CounterValue value={0} loading />);
    expect(screen.getByLabelText("Carregando contador")).toBeTruthy();
    expect(screen.queryByText("0")).toBeNull();
  });
  it("zero real aparece após carregar e erro é distinto", () => {
    const { rerender } = render(<CounterValue value={0} />);
    expect(screen.getByText("0")).toBeTruthy();
    rerender(<CounterValue value={0} error />);
    expect(screen.getByLabelText("Erro ao carregar").textContent).toBe("—");
  });
});
