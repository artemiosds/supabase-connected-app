import { describe, expect, it } from "vitest";
import {
  contarDossiesPorTipo,
  filtrarDossiesOficiais,
  getMetadadosTipoDossie,
  type OfficialDossierItem,
  type OfficialDossierType,
} from "./unified-dossier-helper";

const MOCK_DOSSIES: OfficialDossierItem[] = [
  {
    id: "proc-1",
    type: "processo",
    title: "Aquisição de Medicamentos Básicos",
    referenceNumber: "PE-012/2026",
    category: "Processos",
    date: "2026-03-10",
    responsibleName: "Ana Paula Souza",
    badgeLabel: "TCE",
    badgeVariant: "default",
    summary: "Autos completos com pesquisa de preços BPS e mapa comparativo.",
  },
  {
    id: "cont-1",
    type: "contrato",
    title: "Contrato Hospitalar Regional",
    referenceNumber: "CT-045/2026",
    category: "Contratos",
    date: "2026-04-18",
    responsibleName: "Carlos Eduardo",
    badgeLabel: "Vigente",
    badgeVariant: "secondary",
    summary: "Fornecimento contínuo de oxigênio medicinal e aditivo de 25%.",
  },
  {
    id: "of-1",
    type: "ordem_fornecimento",
    title: "Ordem de Fornecimento UPA",
    referenceNumber: "OF-109/2026",
    category: "Contratos",
    date: "2026-05-02",
    responsibleName: "Mariana Lima",
    badgeLabel: "OF",
    badgeVariant: "outline",
    summary: "Requisição de insumos laboratoriais para atendimento de urgência.",
  },
  {
    id: "hab-1",
    type: "habilitacao_fiscal",
    title: "Habilitação Distribuidora Norte Ltda",
    referenceNumber: "CNPJ 08.393.709/0001-06",
    category: "Fornecedores",
    date: "2026-02-20",
    badgeLabel: "Regular",
    badgeVariant: "default",
    summary: "Certidões CND Federal, CNDT, FGTS e comprovante QSA auditado.",
  },
  {
    id: "saude-1",
    type: "parecer_saude",
    title: "Parecer Orçamentário FMS Oriximiná",
    referenceNumber: "SIOPS-2026",
    category: "Saúde & FMS",
    date: "2026-06-01",
    responsibleName: "Gestor FMS",
    badgeLabel: "EC 29",
    badgeVariant: "secondary",
    summary: "Conformidade constitucional de 19,5% ASPS e blocos do FNS.",
  },
  {
    id: "exec-1",
    type: "relatorio_executivo",
    title: "Relatório Executivo Trimestral",
    referenceNumber: "REL-Q2/2026",
    category: "Executivo",
    date: "2026-06-15",
    responsibleName: "Secretário de Saúde",
    badgeLabel: "Executivo",
    badgeVariant: "outline",
    summary: "Consolidado de atas, contratos vigentes e economia apurada.",
  },
];

describe("unified-dossier-helper", () => {
  describe("filtrarDossiesOficiais", () => {
    it("retorna todos ordenados de forma decrescente por data quando filtro está vazio", () => {
      const resultado = filtrarDossiesOficiais(MOCK_DOSSIES, {});
      expect(resultado).toHaveLength(6);
      expect(resultado.map((item) => item.id)).toEqual([
        "exec-1",
        "saude-1",
        "of-1",
        "cont-1",
        "proc-1",
        "hab-1",
      ]);
    });

    it("filtra corretamente por tipo de dossiê e ignora quando type='all'", () => {
      const apenasContratos = filtrarDossiesOficiais(MOCK_DOSSIES, { type: "contrato" });
      expect(apenasContratos).toHaveLength(1);
      expect(apenasContratos[0]?.referenceNumber).toBe("CT-045/2026");

      const todos = filtrarDossiesOficiais(MOCK_DOSSIES, { type: "all" });
      expect(todos).toHaveLength(6);
    });

    it("filtra por palavra-chave em title, referenceNumber, summary e responsibleName", () => {
      expect(filtrarDossiesOficiais(MOCK_DOSSIES, { query: "medicamentos" })).toHaveLength(1);
      expect(filtrarDossiesOficiais(MOCK_DOSSIES, { query: "OF-109" })).toHaveLength(1);
      expect(filtrarDossiesOficiais(MOCK_DOSSIES, { query: "oxigênio" })).toHaveLength(1);
      expect(filtrarDossiesOficiais(MOCK_DOSSIES, { query: "ana paula" })).toHaveLength(1);
    });

    it("filtra por intervalo de datas (dateFrom e dateTo)", () => {
      const noIntervalo = filtrarDossiesOficiais(MOCK_DOSSIES, {
        dateFrom: "2026-04-01",
        dateTo: "2026-06-05",
      });
      expect(noIntervalo.map((item) => item.id)).toEqual(["saude-1", "of-1", "cont-1"]);
    });
  });

  describe("contarDossiesPorTipo", () => {
    it("conta com precisão os itens distribuídos nos 11 tipos oficiais", () => {
      const contagem = contarDossiesPorTipo([
        ...MOCK_DOSSIES,
        MOCK_DOSSIES[0]!,
        {
          id: "preco-1",
          type: "pesquisa_precos",
          title: "Pesquisa & Saneamento de Preços — PE-012/2026",
          referenceNumber: "PE-012/2026",
          category: "Processos",
          date: "2026-06-17",
          badgeLabel: "Art. 23 / IN 65",
          badgeVariant: "secondary",
          summary: "Cesta saneada IQR com mediana balizadora.",
        },
        {
          id: "pncp-1",
          type: "conformidade_pncp",
          title: "Conformidade PNCP — CT-045/2026",
          referenceNumber: "1505304-2-000012/2026",
          category: "Contratos",
          date: "2026-06-17",
          badgeLabel: "Publicado no PNCP",
          badgeVariant: "default",
          summary: "Eficácia Art. 94 garantida.",
        },
        {
          id: "trd-1",
          type: "termo_recebimento",
          title: "Termo de Recebimento Definitivo TRD-2026/001",
          referenceNumber: "TRD-2026/001",
          category: "Saúde & FMS",
          date: "2026-06-18",
          badgeLabel: "Art. 140",
          badgeVariant: "secondary",
          summary: "Conferência de insulina e cadeia de frio +2°C a +8°C.",
        },
        {
          id: "sancao-1",
          type: "sancao_administrativa",
          title: "Despacho de Sanção — Distribuidora Norte",
          referenceNumber: "DEC-004/2026",
          category: "Fornecedores",
          date: "2026-06-20",
          badgeLabel: "Sanção Vigente",
          badgeVariant: "destructive",
          summary: "Multa Administrativa de 10,00% (Art. 156, II).",
        },
        {
          id: "fisc-1",
          type: "fiscalizacao_contrato",
          title: "Notificação Formal — NOTIF-001/2026",
          referenceNumber: "NOTIF-001/2026",
          category: "Contratos",
          date: "2026-06-21",
          badgeLabel: "Ocorrência Crítica",
          badgeVariant: "destructive",
          summary: "CT 045/2026 · Atraso na entrega de lote hospitalar.",
        },
      ]);
      expect(contagem).toEqual({
        processo: 2,
        pesquisa_precos: 1,
        contrato: 1,
        conformidade_pncp: 1,
        ordem_fornecimento: 1,
        termo_recebimento: 1,
        habilitacao_fiscal: 1,
        sancao_administrativa: 1,
        fiscalizacao_contrato: 1,
        parecer_saude: 1,
        relatorio_executivo: 1,
      });

      const filtradasSancao = filtrarDossiesOficiais(
        [
          ...MOCK_DOSSIES,
          {
            id: "sancao-1",
            type: "sancao_administrativa",
            title: "Despacho de Sanção — Distribuidora Norte",
            referenceNumber: "DEC-004/2026",
            category: "Fornecedores",
            date: "2026-06-20",
            badgeLabel: "Sanção Vigente",
            badgeVariant: "destructive",
            summary: "Multa Administrativa de 10,00% (Art. 156, II).",
          },
        ],
        { type: "sancao_administrativa" },
      );
      expect(filtradasSancao).toHaveLength(1);
      expect(filtradasSancao[0]?.id).toBe("sancao-1");
    });
  });

  describe("getMetadadosTipoDossie", () => {
    it("retorna metadados válidos e formato retrato/paisagem correto para cada tipo", () => {
      const tiposRetrato: OfficialDossierType[] = [
        "processo",
        "pesquisa_precos",
        "contrato",
        "conformidade_pncp",
        "ordem_fornecimento",
        "termo_recebimento",
        "habilitacao_fiscal",
        "sancao_administrativa",
        "fiscalizacao_contrato",
      ];
      const tiposPaisagem: OfficialDossierType[] = ["parecer_saude", "relatorio_executivo"];

      for (const tipo of tiposRetrato) {
        const meta = getMetadadosTipoDossie(tipo);
        expect(meta.label.length).toBeGreaterThan(3);
        expect(meta.descricao.length).toBeGreaterThan(10);
        expect(meta.formatoPadrao).toBe("A4 Retrato");
      }

      for (const tipo of tiposPaisagem) {
        const meta = getMetadadosTipoDossie(tipo);
        expect(meta.label.length).toBeGreaterThan(3);
        expect(meta.descricao.length).toBeGreaterThan(10);
        expect(meta.formatoPadrao).toBe("A4 Paisagem");
      }
    });
  });
});
