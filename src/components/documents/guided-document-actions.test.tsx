import { useRef, useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GuidedDocumentActions } from "./guided-document-actions";

/**
 * Reproduz o caminho da homologação de 30/12/2026: "Outro documento" +
 * modelo demonstrativo genérico, passo 2 sem lacunas. Clicar "Continuar"
 * deve abrir o passo 3 de conferência SEM gerar; gerar é só o botão
 * explícito "Gerar documento" do passo 3.
 */
function GeradorGuiadoHarness({ onGerar }: { onGerar: () => void }) {
  const [passo, setPasso] = useState<1 | 2 | 3>(2);
  const intencaoGerarRef = useRef(false);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!intencaoGerarRef.current) return;
        intencaoGerarRef.current = false;
        onGerar();
      }}
    >
      <p>Outro documento — Modelo demonstrativo — Documento genérico</p>
      {passo === 2 && <p>Nenhuma lacuna pendente neste modelo</p>}
      {passo === 3 && <p>Confira antes de gerar</p>}
      <GuidedDocumentActions
        passo={passo}
        onContinuar={() => setPasso(3)}
        onGerarIntent={() => {
          intencaoGerarRef.current = true;
        }}
      />
    </form>
  );
}

describe("GuidedDocumentActions", () => {
  it("Continuar no passo 2 sem lacunas abre a conferência sem gerar; gerar é só no passo 3", () => {
    const onGerar = vi.fn();
    render(<GeradorGuiadoHarness onGerar={onGerar} />);

    const continuar = screen.getByRole("button", { name: "Continuar" });
    fireEvent.click(continuar);

    expect(screen.getByText("Confira antes de gerar")).toBeInTheDocument();
    expect(onGerar).not.toHaveBeenCalled();

    const gerar = screen.getByRole("button", { name: /Gerar documento/ });
    // O botão de gerar não pode ser o mesmo nó DOM do "Continuar":
    // reaproveitar o nó trocando type button->submit faz o navegador
    // enviar o formulário no clique do "Continuar".
    expect(gerar).not.toBe(continuar);

    fireEvent.click(gerar);
    expect(onGerar).toHaveBeenCalledTimes(1);
  });
});
