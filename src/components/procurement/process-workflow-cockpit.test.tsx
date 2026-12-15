import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ProcessWorkflowCockpit } from "./process-workflow-cockpit";

const base = {
  stage: "planejamento" as const,
  status: "em_andamento",
  responsibleName: "Responsável",
  responsibleUserId: "user-1",
  currentUserId: "user-1",
  canUpdate: true,
};

afterEach(cleanup);

describe("orientação da próxima providência", () => {
  it("localiza a primeira pendência da etapa atual sem alterar o checklist", () => {
    const onReviewPending = vi.fn();
    render(
      <ProcessWorkflowCockpit
        {...base}
        itensChecklist={[
          { id: "1", stage: "estudos", title: "ETP", is_done: false },
          { id: "2", stage: "planejamento", title: "DFD", is_done: false },
        ]}
        onReviewPending={onReviewPending}
      />,
    );
    expect(screen.getByText("DFD")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Localizar pendência" }));
    expect(onReviewPending).toHaveBeenCalledWith("2");
  });

  it("encaminha à revisão de requisitos sem avançar automaticamente", () => {
    const onReviewTransition = vi.fn();
    render(
      <ProcessWorkflowCockpit
        {...base}
        itensChecklist={[]}
        onReviewTransition={onReviewTransition}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Revisar requisitos de avanço" }));
    expect(onReviewTransition).toHaveBeenCalledOnce();
  });

  it("não oferece revisão de avanço para perfil somente leitura", () => {
    render(
      <ProcessWorkflowCockpit
        {...base}
        canUpdate={false}
        itensChecklist={[]}
        onReviewTransition={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Revisar requisitos de avanço" })).toBeNull();
  });
});
