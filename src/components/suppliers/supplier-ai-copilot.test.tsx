import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { SupplierAiCopilot } from "./supplier-ai-copilot";

describe("SupplierAiCopilot", () => {
  it("exibe a ação rápida de Auditoria Fiscal e Trabalhista (Art. 68)", () => {
    render(
      <SupplierAiCopilot
        tenantId="tenant-1"
        supplierId="supplier-1"
        supplierName="Fornecedor Teste LTDA"
        supplierCategory="medicamentos"
      />,
    );

    expect(
      screen.getByRole("button", { name: /Auditoria Fiscal e Trabalhista \(Art\. 68\)/i }),
    ).toBeInTheDocument();
  });

  it("preenche automaticamente o campo de texto quando initialPrompt é fornecido", () => {
    const promptTexto =
      "Audite a regularidade fiscal deste fornecedor com base no art. 68 da Lei 14.133/2021.";

    render(
      <SupplierAiCopilot
        tenantId="tenant-1"
        supplierId="supplier-1"
        supplierName="Fornecedor Teste LTDA"
        supplierCategory="medicamentos"
        initialPrompt={promptTexto}
      />,
    );

    const textarea = screen.getByRole("textbox");
    expect(textarea).toHaveValue(promptTexto);
  });
});
