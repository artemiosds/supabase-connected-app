import type { ComponentProps } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PublicCommercialPlans } from "./public-commercial-plans";
import { loadPublicPlans } from "@/lib/commercial-trial";

type PlanLinkProps = ComponentProps<"a"> & { to: string; search: { plano: string } };

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, search, ...props }: PlanLinkProps) => (
    <a href={`${to}?plano=${encodeURIComponent(search.plano)}`} {...props} />
  ),
}));
vi.mock("@/lib/commercial-trial", () => ({ loadPublicPlans: vi.fn() }));

const plan = {
  id: "basic",
  name: "Básico",
  description: "Plano básico",
  monthly_fee: 100,
  max_users: 5,
  modules: {},
};

describe("PublicCommercialPlans", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("provides a retry when the catalogue request fails", async () => {
    vi.mocked(loadPublicPlans)
      .mockRejectedValueOnce(new Error("Indisponível"))
      .mockResolvedValueOnce([plan]);
    render(<PublicCommercialPlans />);
    expect(await screen.findByText("Catálogo temporariamente indisponível.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(await screen.findByRole("link", { name: "Solicitar demonstração" })).toHaveAttribute(
      "href",
      "/cadastro?plano=basic",
    );
    expect(loadPublicPlans).toHaveBeenCalledTimes(2);
  });

  it("describes each demonstration link with the specific plan", async () => {
    vi.mocked(loadPublicPlans).mockResolvedValue([
      plan,
      { ...plan, id: "professional", name: "Profissional" },
    ]);
    render(<PublicCommercialPlans />);
    const links = await screen.findAllByRole("link", { name: "Solicitar demonstração" });
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAccessibleDescription("Básico");
    expect(links[1]).toHaveAccessibleDescription("Profissional");
  });
});
