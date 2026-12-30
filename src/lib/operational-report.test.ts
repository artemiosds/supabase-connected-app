import { describe, expect, it } from "vitest";
import {
  buildExpiryList,
  buildSupplierBalances,
  descreverFiltrosOperacionais,
  executadoOfPorContrato,
  expiryExportRows,
  faixaVencimento,
  filterOperationalContracts,
  supplierExportRows,
  type OperationalCommitment,
  type OperationalContract,
  type OperationalFilters,
  type OperationalMovement,
} from "./operational-report";
import { gerarHtmlRelatorio } from "./csv-export";
import { isTestContract, testSupplierIdSet, visibleTestData } from "./test-data-visibility";

const HOJE = "2026-12-30";

function contrato(parcial: Partial<OperationalContract> & { id: string }): OperationalContract {
  return {
    number: `CT-${parcial.id}`,
    object: "Objeto",
    instrument_type: "contrato",
    total_value: 100_000,
    status: "active",
    start_date: "2026-01-01",
    end_date: "2027-06-30",
    supplier_id: `sup-${parcial.id}`,
    supplier_name: `Fornecedor ${parcial.id}`,
    manager_name: null,
    inspector_name: null,
    ...parcial,
  };
}

const filtrosBase: OperationalFilters = {
  busca: "",
  periodo: "todos",
  status: "todos",
  instrumento: "todos",
  fornecedor: "todos",
  faixaVencimento: "todos",
  hoje: HOJE,
};

describe("relatório operacional — fornecedores e saldo", () => {
  it("lista completa sem truncar: mais de 5 fornecedores e contratos", () => {
    const contratos = Array.from({ length: 8 }, (_, i) =>
      contrato({ id: String(i + 1), total_value: (i + 1) * 10_000 }),
    );
    const { rows, totals } = buildSupplierBalances(contratos, [], [], HOJE);
    expect(rows).toHaveLength(8);
    expect(totals.fornecedores).toBe(8);
    expect(totals.contratosVigentes).toBe(8);
    // Ordenação padrão por saldo restante (maior primeiro).
    expect(rows[0]?.saldoRestanteOf).toBe(80_000);
    expect(buildExpiryList(contratos, [], HOJE).rows).toHaveLength(8);
  });

  it("saldo OF desconta estorno e mostra excedido sem esconder em zero", () => {
    const contratos = [
      contrato({ id: "1", supplier_id: "s1", supplier_name: "Alfa", total_value: 100_000 }),
      contrato({ id: "2", supplier_id: "s1", supplier_name: "Alfa", total_value: 50_000 }),
    ];
    const movimentos: OperationalMovement[] = [
      { contract_id: "1", quantity: 10, unit_price: 5_000, movement_type: "consumption" },
      { contract_id: "1", quantity: 2, unit_price: 5_000, movement_type: "reversal" },
      { contract_id: "2", total_value: 60_000, movement_type: "consumption" },
    ];
    expect(executadoOfPorContrato(movimentos).get("1")).toBe(40_000);
    const { rows, totals } = buildSupplierBalances(contratos, movimentos, [], HOJE);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.valorVigente).toBe(150_000);
    expect(rows[0]?.executadoOf).toBe(100_000);
    expect(rows[0]?.saldoRestanteOf).toBe(50_000);
    expect(rows[0]?.percentualExecutado).toBe(66.7);

    const excedido = buildSupplierBalances([contratos[1]!], movimentos, [], HOJE);
    expect(excedido.rows[0]?.saldoRestanteOf).toBe(-10_000);
    expect(excedido.rows[0]?.excedidoOf).toBe(10_000);
    expect(excedido.rows[0]?.percentualExecutado).toBe(120);
    expect(totals.saldoRestanteOf).toBe(50_000);
  });

  it("saldo financeiro só com base completa; parcial e indisponível sinalizados", () => {
    const contratos = [
      contrato({ id: "1", supplier_id: "s1", supplier_name: "Alfa", total_value: 100_000 }),
      contrato({ id: "2", supplier_id: "s1", supplier_name: "Alfa", total_value: 50_000 }),
      contrato({ id: "3", supplier_id: "s2", supplier_name: "Beta", total_value: 80_000 }),
    ];
    const empenhos: OperationalCommitment[] = [
      { contract_id: "1", amount: 70_000, status: "active" },
      { contract_id: "1", amount: 10_000, status: "cancelled" },
      { contract_id: "3", amount: 30_000, status: "active" },
    ];
    const { rows, totals } = buildSupplierBalances(contratos, [], empenhos, HOJE, "nome");
    const alfa = rows.find((r) => r.fornecedor === "Alfa")!;
    const beta = rows.find((r) => r.fornecedor === "Beta")!;
    // Alfa: 1 de 2 contratos com empenho → sem saldo financeiro inventado.
    expect(alfa.baseEmpenhosCompleta).toBe(false);
    expect(alfa.contratosComBase).toBe(1);
    expect(alfa.empenhadoAtivo).toBeNull();
    expect(alfa.saldoFinanceiro).toBeNull();
    // Beta: base completa, cancelado fora do empenhado ativo.
    expect(beta.baseEmpenhosCompleta).toBe(true);
    expect(beta.empenhadoAtivo).toBe(30_000);
    expect(beta.saldoFinanceiro).toBe(50_000);
    expect(totals.baseEmpenhosCompleta).toBe(false);
    expect(totals.saldoFinanceiro).toBeNull();
    expect(totals.contratosComBase).toBe(2);

    // Fonte indisponível (schema ausente/erro): OF continua, financeiro null.
    const semFonte = buildSupplierBalances(contratos, [], null, HOJE);
    expect(semFonte.rows.every((r) => r.saldoFinanceiro === null)).toBe(true);
    expect(semFonte.totals.saldoRestanteOf).toBe(230_000);

    const exportado = supplierExportRows(rows);
    expect(exportado.find((r) => r.fornecedor === "Alfa")?.saldoFinanceiro).toContain(
      "Base de empenhos incompleta (1/2 contratos)",
    );
  });

  it("próximo vencimento, vencidos e vencem em até 90 dias por fornecedor", () => {
    const contratos = [
      contrato({ id: "1", supplier_id: "s1", supplier_name: "Alfa", end_date: "2026-12-01" }),
      contrato({ id: "2", supplier_id: "s1", supplier_name: "Alfa", end_date: "2027-02-15" }),
      contrato({ id: "3", supplier_id: "s1", supplier_name: "Alfa", end_date: null }),
      contrato({ id: "4", supplier_id: "s1", supplier_name: "Alfa", status: "encerrado" }),
    ];
    const { rows } = buildSupplierBalances(contratos, [], [], HOJE);
    expect(rows[0]?.contratosVigentes).toBe(3);
    expect(rows[0]?.proximoVencimento).toBe("2026-12-01");
    expect(rows[0]?.vencidos).toBe(1);
    expect(rows[0]?.vencemAte90).toBe(1);
    expect(rows[0]?.semData).toBe(1);
  });
});

describe("relatório operacional — vencimentos", () => {
  it("faixas vencido/30/90 e ordenação por fim da vigência, sem data no fim", () => {
    expect(faixaVencimento("2026-12-29", HOJE)).toBe("vencido");
    expect(faixaVencimento("2027-01-29", HOJE)).toBe("ate30");
    expect(faixaVencimento("2027-03-30", HOJE)).toBe("61_90");
    expect(faixaVencimento("2027-12-30", HOJE)).toBe("acima180");
    expect(faixaVencimento(null, HOJE)).toBe("sem_data");

    const contratos = [
      contrato({ id: "a", end_date: "2027-06-30" }),
      contrato({ id: "b", end_date: "2026-12-01" }), // vencido ainda vigente
      contrato({ id: "c", end_date: null }),
      contrato({ id: "d", end_date: "2027-01-15" }),
    ];
    const { rows, totals } = buildExpiryList(contratos, [], HOJE);
    expect(rows.map((r) => r.contractId)).toEqual(["b", "d", "a", "c"]);
    expect(rows[0]?.diasRestantes).toBe(-29);
    expect(totals.vencidos).toBe(1);
    expect(totals.vencemAte30).toBe(1);
    expect(totals.semData).toBe(1);

    const exportado = expiryExportRows(rows, { contrato: "Contrato" }, { active: "Vigente" });
    expect(exportado[0]?.dias).toBe("Vencido há 29 dia(s)");
    expect(exportado[0]?.faixa).toBe("Vencido");
  });
});

describe("relatório operacional — filtros e dados de teste", () => {
  const contratos = [
    contrato({ id: "1", supplier_id: "s1", supplier_name: "Alfa", end_date: "2027-01-15" }),
    contrato({
      id: "2",
      supplier_id: "s2",
      supplier_name: "Beta",
      instrument_type: "ata_registro_precos",
      end_date: "2027-09-30",
    }),
    contrato({ id: "3", supplier_id: "s2", supplier_name: "Beta", status: "encerrado" }),
  ];

  it("fornecedor, faixa de vencimento, instrumento e situação filtram o recorte", () => {
    expect(
      filterOperationalContracts(contratos, { ...filtrosBase, fornecedor: "s2" }).map((c) => c.id),
    ).toEqual(["2", "3"]);
    expect(
      filterOperationalContracts(contratos, { ...filtrosBase, faixaVencimento: "ate30" }).map(
        (c) => c.id,
      ),
    ).toEqual(["1"]);
    expect(
      filterOperationalContracts(contratos, {
        ...filtrosBase,
        instrumento: "ata_registro_precos",
        status: "vigentes",
      }).map((c) => c.id),
    ).toEqual(["2"]);
    expect(
      filterOperationalContracts(contratos, { ...filtrosBase, busca: "beta" }).map((c) => c.id),
    ).toEqual(["2", "3"]);
  });

  it("dados de teste ocultos fora do cálculo e visíveis com a alternância ligada", () => {
    const fornecedores = [
      { id: "s1", legal_name: "Alfa Ltda", trade_name: null },
      { id: "st", legal_name: "TESTE FICTÍCIO — Gama", trade_name: null },
    ];
    const todos = [
      contrato({ id: "1", supplier_id: "s1", supplier_name: "Alfa Ltda" }),
      contrato({ id: "t", supplier_id: "st", supplier_name: "TESTE FICTÍCIO — Gama" }),
    ];
    const testIds = testSupplierIdSet(fornecedores);
    const oculto = visibleTestData(todos, false, (c) => isTestContract(c, testIds));
    const visivel = visibleTestData(todos, true, (c) => isTestContract(c, testIds));
    expect(buildSupplierBalances(oculto, [], [], HOJE).rows.map((r) => r.fornecedor)).toEqual([
      "Alfa Ltda",
    ]);
    expect(buildSupplierBalances(visivel, [], [], HOJE).rows).toHaveLength(2);
    expect(buildExpiryList(oculto, [], HOJE).rows).toHaveLength(1);
  });
});

describe("relatório operacional — impressão", () => {
  it("HTML traz filtros, contagem, totais, fórmula e cabeçalho repetido", () => {
    const contratos = [contrato({ id: "1", supplier_name: "Alfa" })];
    const { rows, totals } = buildSupplierBalances(contratos, [], [], HOJE);
    const filtros = descreverFiltrosOperacionais(
      { ...filtrosBase, faixaVencimento: "ate30", busca: "alfa" },
      {
        fornecedorNome: null,
        instrumentoRotulos: { contrato: "Contrato" },
        statusRotulos: {},
        ordenacaoRotulo: "Saldo restante (maior primeiro)",
        mostrandoTeste: false,
      },
    );
    const html = gerarHtmlRelatorio(
      "Saldo por fornecedor",
      [
        { header: "Fornecedor", value: (r) => r.fornecedor },
        {
          header: "Saldo restante (OF)",
          value: (r) => r.saldoRestanteOf,
          align: "right",
        },
      ],
      supplierExportRows(rows),
      {
        subtitle: "Secretaria Municipal de Saúde — Primus Gestão",
        filters: filtros,
        totals: [
          { label: "Fornecedores", value: String(totals.fornecedores) },
          { label: "Saldo restante (OF)", value: "R$ 100.000,00" },
        ],
        notes: ["Saldo restante (OF) = valor vigente − executado líquido em OF."],
      },
    );
    expect(html).toContain("Secretaria Municipal de Saúde — Primus Gestão");
    expect(html).toContain("Busca: “alfa”");
    expect(html).toContain("Vencimento: Vence em até 30 dias");
    expect(html).toContain("Dados de teste: ocultos");
    expect(html).toContain("1 registro(s)");
    expect(html).toContain("Totais do recorte");
    expect(html).toContain("Saldo restante (OF) = valor vigente");
    expect(html).toContain("table-header-group");
    expect(html).toContain("@page { size: A4 landscape");
    expect(html).toContain('class="num"');
  });
});
