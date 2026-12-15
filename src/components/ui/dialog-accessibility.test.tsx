import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "./dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "./alert-dialog";

afterEach(cleanup);

describe("diálogos acessíveis", () => {
  it("abre o diálogo com nome acessível e permite fechar em português", () => {
    render(
      <Dialog>
        <DialogTrigger>Abrir formulário</DialogTrigger>
        <DialogContent>
          <DialogTitle>Formulário</DialogTitle>
          <DialogDescription>Confira os dados.</DialogDescription>
        </DialogContent>
      </Dialog>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Abrir formulário" }));
    const dialog = screen.getByRole("dialog", { name: "Formulário" });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveClass("max-h-[calc(100dvh_-_1rem)]", "overflow-y-auto");
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("permite cancelar a confirmação sem executar uma ação", () => {
    render(
      <AlertDialog>
        <AlertDialogTrigger>Revisar alteração</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>Confirmar alteração</AlertDialogTitle>
          <AlertDialogDescription>Confira antes de continuar.</AlertDialogDescription>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
        </AlertDialogContent>
      </AlertDialog>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Revisar alteração" }));
    const dialog = screen.getByRole("alertdialog", { name: "Confirmar alteração" });
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveClass("max-h-[calc(100dvh_-_1rem)]", "overflow-y-auto");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
