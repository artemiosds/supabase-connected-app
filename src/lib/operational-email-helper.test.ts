import { describe, expect, it } from "vitest";
import {
  avaliarCanalEmail,
  simularLoteAlertasVencimento,
  type AlertaItemParaSimulacao,
} from "./operational-email-helper";

describe("avaliarCanalEmail", () => {
  it("retorna unconfigured quando config é null ou provider none", () => {
    const semConfig = avaliarCanalEmail(null);
    expect(semConfig.status).toBe("unconfigured");
    expect(semConfig.isOperational).toBe(false);
    expect(semConfig.securityLabel).toBe("Não configurado");

    const providerNone = avaliarCanalEmail({ email_provider: "none" });
    expect(providerNone.status).toBe("unconfigured");
    expect(providerNone.isOperational).toBe(false);
  });

  it("retorna misconfigured para smtp_gateway sem segredo ou com porta/segurança inválida", () => {
    const resultado = avaliarCanalEmail({
      email_provider: "smtp_gateway",
      email_smtp_host: "smtp.oriximina.pa.gov.br",
      email_smtp_port: 587,
      email_smtp_security: "NONE",
      email_smtp_username: "alertas@oriximina.pa.gov.br",
      email_from_address: "alertas@oriximina.pa.gov.br",
      has_smtp_secret: false,
    });

    expect(resultado.status).toBe("misconfigured");
    expect(resultado.isOperational).toBe(false);
    expect(resultado.issues).toContain(
      "Porta/segurança SMTP inválida (use TLS 465 ou STARTTLS 2525).",
    );
    expect(resultado.issues).toContain("Senha/segredo SMTP não configurado.");
  });

  it("retorna needs_test para smtp_gateway válido porém sem teste aprovado", () => {
    const semTeste = avaliarCanalEmail({
      email_provider: "smtp_gateway",
      email_smtp_host: "smtp.oriximina.pa.gov.br",
      email_smtp_port: 2525,
      email_smtp_security: "starttls",
      email_smtp_username: "alertas@oriximina.pa.gov.br",
      email_from_name: "FMS Oriximiná",
      email_from_address: "alertas@oriximina.pa.gov.br",
      has_smtp_secret: true,
    });

    expect(semTeste.status).toBe("needs_test");
    expect(semTeste.isOperational).toBe(false);
    expect(semTeste.securityLabel).toBe("STARTTLS 2525");
    expect(semTeste.senderDisplay).toBe("FMS Oriximiná <alertas@oriximina.pa.gov.br>");
    expect(semTeste.issues).toEqual([]);

    const testeFalho = avaliarCanalEmail({
      email_provider: "smtp_gateway",
      email_smtp_host: "smtp.oriximina.pa.gov.br",
      email_smtp_port: 465,
      email_smtp_security: "TLS",
      email_smtp_username: "alertas@oriximina.pa.gov.br",
      email_from_address: "alertas@oriximina.pa.gov.br",
      has_smtp_secret: true,
      email_last_test_at: "2026-12-01T10:00:00Z",
      email_last_test_status: "error",
    });

    expect(testeFalho.status).toBe("needs_test");
    expect(testeFalho.isOperational).toBe(false);
    expect(testeFalho.lastTestDescription).toContain("falhou");
  });

  it("retorna ready para smtp_gateway completo com TLS 465 e teste aprovado", () => {
    const resultado = avaliarCanalEmail({
      email_provider: "smtp_gateway",
      email_smtp_host: "smtp.oriximina.pa.gov.br",
      email_smtp_port: 465,
      email_smtp_security: "TLS",
      email_smtp_username: "alertas@oriximina.pa.gov.br",
      email_from_name: "Primus Saúde",
      email_from_address: "alertas@oriximina.pa.gov.br",
      has_smtp_secret: true,
      email_last_test_at: "2026-12-03T14:00:00Z",
      email_last_test_status: "success",
    });

    expect(resultado.status).toBe("ready");
    expect(resultado.isOperational).toBe(true);
    expect(resultado.providerLabel).toBe("SMTP Gateway");
    expect(resultado.securityLabel).toBe("TLS 465");
    expect(resultado.senderDisplay).toBe("Primus Saúde <alertas@oriximina.pa.gov.br>");
    expect(resultado.lastTestDescription).toContain("aprovado");
    expect(resultado.issues).toEqual([]);
  });

  it("avalia corretamente resend nas variantes misconfigured, needs_test e ready", () => {
    const misconfigured = avaliarCanalEmail({
      email_provider: "resend",
      email_from_address: "",
      has_email_api_secret: false,
    });
    expect(misconfigured.status).toBe("misconfigured");
    expect(misconfigured.securityLabel).toBe("API HTTPS");
    expect(misconfigured.issues).toHaveLength(2);

    const needsTest = avaliarCanalEmail({
      email_provider: "resend",
      email_from_address: "noreply@primus.gov.br",
      has_email_api_secret: true,
    });
    expect(needsTest.status).toBe("needs_test");
    expect(needsTest.isOperational).toBe(false);

    const ready = avaliarCanalEmail({
      email_provider: "resend",
      email_from_address: "noreply@primus.gov.br",
      has_email_api_secret: true,
      email_last_test_at: "2026-12-03T15:30:00Z",
      email_last_test_status: "success",
    });
    expect(ready.status).toBe("ready");
    expect(ready.isOperational).toBe(true);
    expect(ready.providerLabel).toBe("Resend API");
  });
});

describe("simularLoteAlertasVencimento", () => {
  it("classifica níveis, ignora itens acima de 180 dias e ordena elegíveis por urgência", () => {
    const hoje = "2026-12-01";
    const itens: AlertaItemParaSimulacao[] = [
      {
        id: "futuro-200",
        entityType: "contract",
        titulo: "Contrato 200 dias",
        dueOn: "2027-06-19",
        destinatario: "gestor@oriximina.pa.gov.br",
      },
      {
        id: "alerta-90",
        entityType: "supplier_document",
        titulo: "CND Federal (80 dias)",
        dueOn: "2027-02-19",
      },
      {
        id: "vencido",
        entityType: "contract",
        titulo: "Contrato Medicamentos (-5 dias)",
        dueOn: "2026-11-26",
      },
      {
        id: "vence-hoje",
        entityType: "supplier_document",
        titulo: "FGTS (0 dias)",
        dueOn: "2026-12-01",
      },
      {
        id: "alerta-30",
        entityType: "contract",
        titulo: "Contrato Oxigênio (15 dias)",
        dueOn: "2026-12-16",
      },
      {
        id: "alerta-60",
        entityType: "contract",
        titulo: "Contrato Laboratório (45 dias)",
        dueOn: "2027-01-15",
      },
      {
        id: "alerta-120",
        entityType: "supplier_document",
        titulo: "Alvará Sanitário (110 dias)",
        dueOn: "2027-03-21",
      },
    ];

    const resumo = simularLoteAlertasVencimento(itens, hoje);

    expect(resumo.totalAnalisados).toBe(7);
    expect(resumo.totalElegiveis).toBe(6);
    expect(resumo.totalIgnorados).toBe(1);
    expect(resumo.porNivel).toEqual({
      overdue: 1,
      due: 1,
      "30": 1,
      "60": 1,
      "90": 1,
      "120": 1,
      "180": 0,
    });

    expect(resumo.itens.map((item) => item.id)).toEqual([
      "vencido",
      "vence-hoje",
      "alerta-30",
      "alerta-60",
      "alerta-90",
      "alerta-120",
      "futuro-200",
    ]);

    const ignorado = resumo.itens.find((item) => item.id === "futuro-200");
    expect(ignorado?.elegivelParaEnvio).toBe(false);
    expect(ignorado?.nivel).toBeNull();
  });
});
