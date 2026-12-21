import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CommercialTrialForm } from "./commercial-trial-form";
import {
  loadMyTrialRequest,
  loadPublicPlans,
  submitTrialRequest,
  type TrialRequest,
} from "@/lib/commercial-trial";

vi.mock("@tanstack/react-router", () => ({ Link: "a" }));
vi.mock("@/lib/commercial-trial", () => ({
  loadMyTrialRequest: vi.fn(),
  loadPublicPlans: vi.fn(),
  submitTrialRequest: vi.fn(),
}));

const request: TrialRequest = {
  id: "request",
  requester_id: "user",
  organization_name: "Organização de teste",
  contact_email: "teste@example.invalid",
  plan_id: "basic",
  status: "pending",
  tenant_id: null,
  created_at: "2026-12-20T00:00:00Z",
  reviewed_at: null,
  reviewed_by: null,
};

const plan = {
  id: "basic",
  name: "Básico",
  description: "Plano básico",
  monthly_fee: 100,
  max_users: 5,
  modules: {},
};

describe("CommercialTrialForm", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(loadMyTrialRequest).mockResolvedValue(null);
    vi.mocked(loadPublicPlans).mockResolvedValue([plan]);
  });

  it("shows an existing request without depending on the catalogue", async () => {
    vi.mocked(loadMyTrialRequest).mockResolvedValue(request);
    vi.mocked(loadPublicPlans).mockRejectedValue(new Error("Catálogo indisponível"));
    render(<CommercialTrialForm userId="user" initialPlan="basic" emailConfirmed />);
    expect(await screen.findByText("Solicitação recebida")).toBeInTheDocument();
    expect(loadPublicPlans).not.toHaveBeenCalled();
  });

  it("requires an explicit choice if the requested plan is unavailable", async () => {
    render(<CommercialTrialForm userId="user" initialPlan="removed" emailConfirmed />);
    expect(await screen.findByLabelText("Plano de interesse")).toHaveValue("");
    const submit = screen.getByRole("button", { name: "Solicitar demonstração" });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Plano de interesse"), { target: { value: "basic" } });
    expect(submit).toBeEnabled();
    expect(submitTrialRequest).not.toHaveBeenCalled();
  });

  it("refreshes a pending request without reloading the page or the catalogue", async () => {
    vi.mocked(loadMyTrialRequest)
      .mockResolvedValueOnce(request)
      .mockResolvedValueOnce({ ...request, status: "approved", tenant_id: "tenant" });
    render(<CommercialTrialForm userId="user" initialPlan="basic" emailConfirmed />);
    await screen.findByText("Solicitação recebida");
    fireEvent.click(screen.getByRole("button", { name: "Consultar situação" }));
    expect(await screen.findByText("Demonstração aprovada")).toBeInTheDocument();
    await waitFor(() => expect(loadMyTrialRequest).toHaveBeenCalledTimes(2));
    expect(loadPublicPlans).not.toHaveBeenCalled();
  });
});
