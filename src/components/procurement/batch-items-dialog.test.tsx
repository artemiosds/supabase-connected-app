import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BatchItemsDialog } from "./batch-items-dialog";

vi.mock("@/hooks/use-tenant", () => ({
  useTenant: () => ({ selecionado: { id: "tenant-a" } }),
}));
vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({ session: { user: { id: "user-a" } } }),
}));
vi.mock("@/lib/db", () => ({ db: { from: vi.fn(), rpc: vi.fn() } }));

afterEach(cleanup);

describe("revisão segura da importação em lote", () => {
  it("filtra erros sem remover linhas do lote nem liberar a gravação", () => {
    render(
      <BatchItemsDialog
        tenantId="tenant-a"
        processId="process-a"
        userId="user-a"
        onSaved={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Importar Planilha" }));
    fireEvent.change(screen.getByLabelText("Itens da planilha"), {
      target: { value: "Material válido;un;10;1,00\nMaterial inválido;un;0;1,00" },
    });
    expect(screen.getByText("2 linhas · 1 inválidas")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar 1 Itens no Processo" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar somente inválidas" }));
    expect(screen.queryByText("Material válido")).not.toBeInTheDocument();
    expect(screen.getByText("Material inválido")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar 1 Itens no Processo" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar todas as linhas" }));
    expect(screen.getByText("Material válido")).toBeInTheDocument();
  });
});
