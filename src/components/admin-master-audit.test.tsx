import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminMasterAudit } from "./admin-master-audit";

const exportToXlsx = vi.fn().mockResolvedValue(undefined);

vi.mock("@/lib/xlsx-export", () => ({
  exportToXlsx: (...args: unknown[]) => exportToXlsx(...args),
}));
vi.mock("@/components/admin-master-security-monitor", () => ({
  AdminMasterSecurityMonitor: () => null,
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const tenants = [
  { id: "t-1", name: "Secretaria Alpha", trade_name: null },
  { id: "t-2", name: "Secretaria Beta", trade_name: "Beta Saúde" },
];

const events = [
  {
    id: "e-1",
    created_at: "2026-12-01T10:00:00Z",
    action: "ACCESS_DENIED",
    entity: "processos",
    tenant_id: "t-1",
    entity_id: "p-1",
    actor_id: null,
  },
  {
    id: "e-2",
    created_at: "2026-12-01T11:00:00Z",
    action: "UPDATE",
    entity: "contratos",
    tenant_id: "t-2",
    entity_id: null,
    actor_id: "u-1",
  },
  {
    id: "e-3",
    created_at: "2026-12-01T12:00:00Z",
    action: "UPDATE",
    entity: "documentos",
    tenant_id: null,
    entity_id: "d-1",
    actor_id: "u-1",
  },
];

describe("AdminMasterAudit", () => {
  beforeEach(() => {
    exportToXlsx.mockClear();
  });

  it("lista eventos e resolve nome da Secretaria", () => {
    render(<AdminMasterAudit auditEvents={events} tenants={tenants} />);
    expect(screen.getByText(/3 exibidos/)).toBeInTheDocument();
    expect(screen.getByText("Secretaria Alpha")).toBeInTheDocument();
    expect(screen.getByText("Beta Saúde")).toBeInTheDocument();
    expect(screen.getByText("Global")).toBeInTheDocument();
  });

  it("filtra por termo e exporta apenas o resultado filtrado", async () => {
    render(<AdminMasterAudit auditEvents={events} tenants={tenants} />);
    fireEvent.change(screen.getByPlaceholderText(/Filtrar por ação/), {
      target: { value: "ACCESS_DENIED" },
    });
    expect(screen.getByText(/1 exibidos/)).toBeInTheDocument();
    expect(screen.queryByText("contratos")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Exportar XLSX/i }));
    await waitFor(() => expect(exportToXlsx).toHaveBeenCalledTimes(1));
    const [, , rows] = exportToXlsx.mock.calls[0] ?? [];
    expect(rows).toHaveLength(1);
    expect(rows?.[0]).toMatchObject({ id: "e-1" });
  });
});
