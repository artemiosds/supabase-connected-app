import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EmailNotificationsCockpit } from "./email-notifications-cockpit";
import { avaliarCanalEmail, simularLoteAlertasVencimento } from "@/lib/operational-email-helper";

describe("EmailNotificationsCockpit", () => {
  it("renderiza o badge verde 'Canal Operacional & Aprovado', exibe o remetente oficial e oculta pendências quando ready", () => {
    const diagnostic = avaliarCanalEmail({
      email_provider: "smtp_gateway",
      email_smtp_host: "smtp.oriximina.pa.gov.br",
      email_smtp_port: 465,
      email_smtp_security: "TLS",
      email_smtp_username: "alertas@oriximina.pa.gov.br",
      email_from_name: "FMS Oriximiná",
      email_from_address: "alertas@oriximina.pa.gov.br",
      has_smtp_secret: true,
      email_last_test_at: "2026-12-03T14:00:00Z",
      email_last_test_status: "success",
    });

    render(<EmailNotificationsCockpit diagnostic={diagnostic} />);

    expect(screen.getByText("Canal Operacional & Aprovado")).toBeInTheDocument();
    expect(screen.getByText("FMS Oriximiná <alertas@oriximina.pa.gov.br>")).toBeInTheDocument();
    expect(screen.getByText("TLS 465")).toBeInTheDocument();
    expect(screen.queryByText("Pendências de configuração")).not.toBeInTheDocument();
  });

  it("exibe o badge de erro e a lista de pendências quando misconfigured", () => {
    const diagnostic = avaliarCanalEmail({
      email_provider: "smtp_gateway",
      email_smtp_host: "",
      email_smtp_port: 587,
      email_smtp_security: "NONE",
      email_smtp_username: "",
      email_from_address: "",
      has_smtp_secret: false,
    });

    render(<EmailNotificationsCockpit diagnostic={diagnostic} />);

    expect(screen.getByText("Configuração Incompleta ou Divergente")).toBeInTheDocument();
    expect(screen.getByText("Pendências de configuração")).toBeInTheDocument();
    expect(screen.getByText("Host SMTP não informado.")).toBeInTheDocument();
    expect(screen.getByText("Senha/segredo SMTP não configurado.")).toBeInTheDocument();
  });

  it("dispara o callback onTestarEmail com o e-mail digitado ao clicar em 'Enviar Disparo de Teste'", async () => {
    const diagnostic = avaliarCanalEmail({
      email_provider: "resend",
      email_from_address: "noreply@oriximina.pa.gov.br",
      has_email_api_secret: true,
    });
    const onTestarEmail = vi.fn().mockResolvedValue(undefined);

    render(<EmailNotificationsCockpit diagnostic={diagnostic} onTestarEmail={onTestarEmail} />);

    const input = screen.getByLabelText("E-mail destinatário para teste");
    fireEvent.change(input, {
      target: { value: "secretario.saude@oriximina.pa.gov.br" },
    });

    fireEvent.click(screen.getByRole("button", { name: /Enviar Disparo de Teste/i }));

    await waitFor(() => {
      expect(onTestarEmail).toHaveBeenCalledTimes(1);
      expect(onTestarEmail).toHaveBeenCalledWith("secretario.saude@oriximina.pa.gov.br");
    });
  });

  it("renderiza o resumo da simulação dry-run com total de elegíveis e faixas de vencimento", () => {
    const diagnostic = avaliarCanalEmail({
      email_provider: "resend",
      email_from_address: "noreply@oriximina.pa.gov.br",
      has_email_api_secret: true,
      email_last_test_at: "2026-12-03T14:00:00Z",
      email_last_test_status: "success",
    });

    const simulacao = simularLoteAlertasVencimento(
      [
        {
          id: "c1",
          entityType: "contract",
          titulo: "Contrato Medicamentos UTI",
          dueOn: "2026-11-28",
          destinatario: "compras@oriximina.pa.gov.br",
        },
        {
          id: "d1",
          entityType: "supplier_document",
          titulo: "CND Federal Fornecedor",
          dueOn: "2026-12-20",
        },
        {
          id: "c2",
          entityType: "contract",
          titulo: "Contrato Longo Prazo",
          dueOn: "2027-06-01",
        },
      ],
      "2026-12-01",
    );

    render(<EmailNotificationsCockpit diagnostic={diagnostic} simulacao={simulacao} />);

    expect(screen.getByText("Simulação Dry-Run da Régua de Alertas")).toBeInTheDocument();
    expect(screen.getByText(/elegíveis para notificação de/i)).toBeInTheDocument();
    expect(screen.getByText("Vencidos")).toBeInTheDocument();
    expect(screen.getByText("Vence Hoje")).toBeInTheDocument();
    expect(screen.getByText("30 dias")).toBeInTheDocument();
    expect(screen.getByText("60 dias")).toBeInTheDocument();
    expect(screen.getByText("90 dias")).toBeInTheDocument();
    expect(screen.getByText("120 dias")).toBeInTheDocument();
    expect(screen.getByText("Contrato Medicamentos UTI")).toBeInTheDocument();
    expect(screen.getByText("CND Federal Fornecedor")).toBeInTheDocument();
    expect(screen.queryByText("Contrato Longo Prazo")).not.toBeInTheDocument();
  });
});
