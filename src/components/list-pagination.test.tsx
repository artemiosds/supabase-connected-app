import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ListPagination, useListPagination } from "./list-pagination";

afterEach(cleanup);

function Example({ scope }: { scope: string }) {
  const rows = Array.from({ length: 53 }, (_, index) => index + 1);
  const pagination = useListPagination(rows, scope);
  return (
    <>
      <p>{pagination.rows.join(",")}</p>
      <ListPagination pagination={pagination} label="Registros" />
    </>
  );
}

describe("paginação operacional", () => {
  it("navega pelas páginas e reinicia ao mudar o filtro ou a Secretaria", () => {
    const { rerender } = render(<Example scope="secretaria-a" />);
    expect(screen.getByRole("button", { name: "Anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    expect(screen.getByText(/Página 2 de 3/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Próxima" }));
    expect(screen.getByText("51,52,53")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Próxima" })).toBeDisabled();
    rerender(<Example scope="secretaria-b" />);
    expect(screen.getByText(/Página 1 de 3/)).toBeInTheDocument();
    rerender(<Example scope="secretaria-a" />);
    expect(screen.getByText(/Página 1 de 3/)).toBeInTheDocument();
  });
});
