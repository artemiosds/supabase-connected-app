import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ManagerRadarCard } from "./manager-radar-card";
import { consolidarRadarGestor } from "@/lib/manager-radar-helper";

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...props }: { to: string; children: ReactNode; className?: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));

describe("ManagerRadarCard", () => {
  it("renderiza no estado estável com badge verde 'Governança Regular' e percentual SIOPS", () => {
    const radar = consolidarRadarGestor({
      tenant: { ibge_code: "1505304", trade_name: "Oriximiná" },
      contratos: [{ id: "c1", status: "vigente", end_date: "2027-03-01", total_value: 150000 }],
      processosParadosTotal: 0,
      dataBaseISO: "2026-06-01",
    });

    render(<ManagerRadarCard radar={radar} />);

    expect(screen.getByText("Radar do Gestor Executivo")).toBeInTheDocument();
    expect(screen.getByText("Governança Regular")).toBeInTheDocument();
    expect(screen.getByText("19,5%")).toBeInTheDocument();
    expect(screen.getByText("Meta Cumprida")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Gerenciar Aditivos e Prazos/i })).toHaveAttribute(
      "href",
      "/contratos",
    );
  });

  it("renderiza no estado crítico com badge vermelha e destaque de contratos vencidos", () => {
    const radar = consolidarRadarGestor({
      tenant: { ibge_code: "1505304", trade_name: "Oriximiná" },
      contratos: [{ id: "c1", status: "vigente", end_date: "2026-05-10", total_value: 200000 }],
      processosParadosTotal: 2,
      dataBaseISO: "2026-06-01",
    });

    render(<ManagerRadarCard radar={radar} />);

    expect(screen.getByText("Risco Crítico Imediato")).toBeInTheDocument();
    expect(screen.getByText("Vencidos (1)")).toBeInTheDocument();
    expect(screen.getByText("Requer despacho")).toBeInTheDocument();
  });

  it("renderiza no estado de alerta quando há contratos a vencer em até 30 dias", () => {
    const radar = consolidarRadarGestor({
      tenant: { ibge_code: "1505304", trade_name: "Oriximiná" },
      contratos: [{ id: "c1", status: "vigente", end_date: "2026-06-20", total_value: 95000 }],
      processosParadosTotal: 0,
      dataBaseISO: "2026-06-01",
    });

    render(<ManagerRadarCard radar={radar} />);

    expect(screen.getByText("Atenção de Gestão")).toBeInTheDocument();
    expect(screen.getByText("Até 30 dias (1)")).toBeInTheDocument();
  });

  it("dispara onAbrirParecerSaude ao clicar no botão Ver Parecer Técnico", () => {
    const radar = consolidarRadarGestor({
      tenant: { ibge_code: "1505304", trade_name: "Oriximiná" },
      contratos: [],
      dataBaseISO: "2026-06-01",
    });
    const onAbrir = vi.fn();

    render(<ManagerRadarCard radar={radar} onAbrirParecerSaude={onAbrir} />);

    fireEvent.click(screen.getByRole("button", { name: /Ver Parecer Técnico/i }));
    expect(onAbrir).toHaveBeenCalledTimes(1);
  });

  it("renderiza skeletons harmoniosos quando loading={true}", () => {
    const radar = consolidarRadarGestor({
      tenant: { ibge_code: "1505304", trade_name: "Oriximiná" },
      contratos: [],
      dataBaseISO: "2026-06-01",
    });

    render(<ManagerRadarCard radar={radar} loading />);

    expect(screen.getByTestId("manager-radar-loading")).toBeInTheDocument();
    expect(screen.queryByText("Radar do Gestor Executivo")).not.toBeInTheDocument();
  });
});
