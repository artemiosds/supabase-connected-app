import { describe, expect, it } from "vitest";
import { buildComprovanteCadastralQsaText } from "./supplier-cnpj-comprovante-pdf";
import type { CnpjLookupData } from "../../supabase/functions/_shared/cnpj-mapping.ts";

describe("supplier-cnpj-comprovante-pdf: geração padrão oficial RFB e QSA", () => {
  it("formata todos os blocos cadastrais, CNAEs, endereço e QSA completo", () => {
    const sample: CnpjLookupData = {
      cnpj: "08393709000106",
      legal_name: "EMPRESA EXEMPLO COMERCIO LTDA",
      trade_name: "EXEMPLO HOSPITALAR",
      street: "RUA DAS FLORES",
      street_number: "120",
      complement: "SALA 2",
      neighborhood: "CENTRO",
      postal_code: "68270000",
      city: "ORIXIMINA",
      state: "PA",
      contact_phone: "(93) 3544-0000",
      contact_email: "contato@exemplo.com.br",
      website: null,
      registration_status: "ATIVA",
      registration_status_date: "2006-10-18",
      registration_status_reason: null,
      opening_date: "2006-10-18",
      legal_nature: "206-2 - Sociedade Empresária Limitada",
      company_size: "EPP",
      share_capital: 250000,
      main_activity: { code: "4645101", description: "Comércio atacadista de instrumentos" },
      secondary_activities: [{ code: "4771701", description: "Comércio varejista farmacêutico" }],
      partners: [
        { name: "JOAO DA SILVA", qualification: "Sócio-Administrador", age_range: "41 a 50 anos" },
      ],
      simples_optante: true,
      simples_data_opcao: "2018-01-01",
      mei_optante: false,
      source: "minhareceita",
      sources: ["minhareceita", "brasilapi"],
      consulted_at: "2026-12-03T13:00:00Z",
    };

    const text = buildComprovanteCadastralQsaText(sample, "Secretaria Municipal de Saúde");
    expect(text).toContain("COMPROVANTE DE INSCRIÇÃO E DE SITUAÇÃO CADASTRAL");
    expect(text).toContain("08.393.709/0001-06 — ESTABELECIMENTO: MATRIZ");
    expect(text).toContain("EMPRESA EXEMPLO COMERCIO LTDA");
    expect(text).toContain("4645101 - Comércio atacadista de instrumentos");
    expect(text).toContain("JOAO DA SILVA | Qualificação: Sócio-Administrador");
    expect(text).toContain("cnpjreva_solicitacao.asp");
  });
});
