import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import {
  applySavedMapping,
  buildImportReport,
  conferenceImport,
  decodeCsvBytes,
  extractRowValues,
  importTemplate,
  parseCsvSheet,
  parseImportDate,
  parseImportMoney,
  parseXlsxSheet,
  suggestColumnMapping,
  toSavedMapping,
  unmappedRequiredFields,
  type ExistingCommitmentRef,
  type ExistingContractRef,
  type ExistingSupplierRef,
  type ImportField,
  type ImportMode,
  type ImportRowValues,
} from "./contract-import";
import { gerarXlsx } from "./xlsx-export";

const CNPJ_A = "11.222.333/0001-81";
const CNPJ_B = "04.252.011/0001-10";

const suppliers: ExistingSupplierRef[] = [
  { id: "sup-a", legal_name: "Alfa Medicamentos LTDA", trade_name: "Alfa", cnpj: "11222333000181" },
  { id: "sup-b", legal_name: "Beta Serviços LTDA", trade_name: null, cnpj: "04252011000110" },
  { id: "sup-c", legal_name: "Beta Serviços LTDA", trade_name: null, cnpj: null },
];

const existingContract: ExistingContractRef = {
  id: "ct-1",
  number: "010/2026",
  object: "Aquisição de medicamentos",
  supplier_id: "sup-a",
  total_value: 100_000,
  start_date: "2026-01-01",
  end_date: "2026-12-31",
  status: "vigente",
  modality: "pregao",
  instrument_type: "contrato",
};

const existingCommitments: ExistingCommitmentRef[] = [
  {
    id: "em-1",
    contract_id: "ct-1",
    number: "2026NE000001",
    amount: 40_000,
    issued_on: "2026-01-15",
    status: "active",
  },
];

function row(line: number, values: Partial<Record<ImportField, string>>): ImportRowValues {
  const all = {} as Record<ImportField, string>;
  for (const field of [
    "contract_number",
    "object",
    "supplier_cnpj",
    "supplier_name",
    "total_value",
    "start_date",
    "end_date",
    "modality",
    "instrument_type",
    "status",
    "manager_name",
    "inspector_name",
    "ordinance",
    "notes",
    "commitment_number",
    "commitment_amount",
    "commitment_date",
    "commitment_notes",
  ] as ImportField[]) {
    all[field] = values[field] ?? "";
  }
  return { line, values: all };
}

function validContractRow(line: number, overrides: Partial<Record<ImportField, string>> = {}) {
  return row(line, {
    contract_number: "020/2026",
    object: "Prestação de serviços de limpeza",
    supplier_cnpj: CNPJ_B,
    total_value: "80.000,00",
    start_date: "01/02/2026",
    end_date: "31/01/2027",
    modality: "Pregão",
    ...overrides,
  });
}

function conference(
  mode: ImportMode,
  rows: ImportRowValues[],
  extra: Partial<Parameters<typeof conferenceImport>[0]> = {},
) {
  return conferenceImport({
    mode,
    rows,
    contracts: [existingContract],
    suppliers,
    commitments: existingCommitments,
    today: "2026-06-01",
    canUpdateContracts: true,
    ...extra,
  });
}

describe("parse CSV", () => {
  it("lê ponto e vírgula, aspas e BOM sem assumir ordem", () => {
    const sheet = parseCsvSheet(
      '\uFEFF"Valor total";Contrato;Objeto\r\n"150.000,00";001/2026;"Medicamentos; material"\r\n',
    );
    expect(sheet.headers).toEqual(["Valor total", "Contrato", "Objeto"]);
    expect(sheet.rows).toHaveLength(1);
    expect(sheet.rows[0]).toMatchObject({
      line: 2,
      cells: ["150.000,00", "001/2026", "Medicamentos; material"],
    });
  });

  it("detecta vírgula e tabulação como separador", () => {
    expect(parseCsvSheet("Contrato,Objeto\n001/2026,Teste de objeto").rows[0]?.cells).toEqual([
      "001/2026",
      "Teste de objeto",
    ]);
    expect(parseCsvSheet("Contrato\tObjeto\n001/2026\tTeste de objeto").headers).toHaveLength(2);
  });

  it("decodifica Windows-1252 do Excel em português", () => {
    const bytes = new Uint8Array([0x4f, 0x62, 0x6a, 0x65, 0x74, 0x6f, 0x3b, 0xc7]); // Objeto;Ç
    expect(decodeCsvBytes(bytes)).toBe("Objeto;Ç");
  });

  it("marca linha com mais colunas que o cabeçalho", () => {
    const sheet = parseCsvSheet("Contrato;Objeto\n001/2026;Objeto válido;sobra");
    expect(sheet.rows[0]?.parseError).toContain("mais colunas");
  });
});

describe("parse XLSX", () => {
  it("lê o XLSX gerado pelo próprio sistema (inlineStr e números)", async () => {
    const bytes = await gerarXlsx(
      [
        { header: "Contrato", value: (r: { c: string; v: number }) => r.c },
        { header: "Valor total", value: (r: { c: string; v: number }) => r.v },
      ],
      [{ c: "001/2026", v: 150000.5 }],
    );
    const sheet = await parseXlsxSheet(bytes);
    expect(sheet.headers).toEqual(["Contrato", "Valor total"]);
    expect(sheet.rows[0]?.cells).toEqual(["001/2026", "150000.5"]);
  });

  it("lê sharedStrings, serial de data e primeira aba pelo workbook", async () => {
    const zip = new JSZip();
    zip.file(
      "xl/workbook.xml",
      `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dados" sheetId="1" r:id="rId7"/></sheets></workbook>`,
    );
    zip.file(
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId7" Type="x" Target="worksheets/aba-dados.xml"/></Relationships>`,
    );
    zip.file(
      "xl/sharedStrings.xml",
      `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Contrato</t></si><si><t>Vencimento</t></si><si><r><t>001/</t></r><r><t>2026</t></r></si></sst>`,
    );
    zip.file(
      "xl/worksheets/aba-dados.xml",
      `<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><v>46387</v></c></row></sheetData></worksheet>`,
    );
    const sheet = await parseXlsxSheet(await zip.generateAsync({ type: "uint8array" }));
    expect(sheet.headers).toEqual(["Contrato", "Vencimento"]);
    expect(sheet.rows[0]?.cells).toEqual(["001/2026", "46387"]);
    expect(parseImportDate(sheet.rows[0]!.cells[1]!)).toBe("2026-12-31");
  });

  it("rejeita arquivo que não é XLSX", async () => {
    await expect(parseXlsxSheet(new TextEncoder().encode("não é zip"))).rejects.toThrow("XLSX");
  });
});

describe("valores", () => {
  it("aceita datas brasileiras, ISO e serial; rejeita data inexistente", () => {
    expect(parseImportDate("01/02/2026")).toBe("2026-02-01");
    expect(parseImportDate("2026-02-01")).toBe("2026-02-01");
    expect(parseImportDate("31/02/2026")).toBeNull();
    expect(parseImportDate("amanhã")).toBeNull();
    expect(parseImportDate("2026")).toBeNull();
  });

  it("aceita moeda brasileira e arredonda ao centavo", () => {
    expect(parseImportMoney("R$ 150.000,00")).toBe(150000);
    expect(parseImportMoney("150000.5")).toBe(150000.5);
    expect(parseImportMoney("abc")).toBeNull();
    expect(parseImportMoney("")).toBeNull();
  });
});

describe("mapeamento de colunas", () => {
  const headers = ["Vencimento", "CNPJ", "Contrato", "Valor global", "Objeto", "Início"];

  it("sugere pelo nome do cabeçalho, em qualquer ordem", () => {
    const mapping = suggestColumnMapping(headers, "contratos");
    expect(mapping).toMatchObject({
      end_date: 0,
      supplier_cnpj: 1,
      contract_number: 2,
      total_value: 3,
      object: 4,
      start_date: 5,
    });
    expect(unmappedRequiredFields("contratos", mapping)).toEqual([]);
  });

  it("mapeamento salvo reaplica por nome mesmo com ordem trocada e aponta ausência", () => {
    const saved = toSavedMapping(
      "Planilha da licitação",
      "contratos",
      headers,
      suggestColumnMapping(headers, "contratos"),
    );
    const reordered = ["Objeto", "Contrato", "Início", "Valor global", "CNPJ"];
    const { mapping, missingFields } = applySavedMapping(reordered, saved);
    expect(mapping.contract_number).toBe(1);
    expect(mapping.object).toBe(0);
    expect(missingFields).toEqual(["end_date"]);
  });

  it("extrai valores pelo mapeamento, não pela posição fixa", () => {
    const sheet = parseCsvSheet("Objeto;Contrato\nLimpeza predial;009/2026");
    const rows = extractRowValues(sheet, { object: 0, contract_number: 1 });
    expect(rows[0]?.values.contract_number).toBe("009/2026");
    expect(rows[0]?.values.object).toBe("Limpeza predial");
  });
});

describe("conferência de contratos", () => {
  it("linha válida cria contrato e empenho vinculados", () => {
    const { rows, summary } = conference("contratos_empenhos", [
      validContractRow(2, {
        commitment_number: "2026NE000777",
        commitment_amount: "10.000,00",
        commitment_date: "10/02/2026",
      }),
    ]);
    expect(rows[0]?.status).toBe("valida");
    expect(rows[0]?.action).toBe("criar_contrato_e_empenho");
    expect(rows[0]?.contract?.supplierId).toBe("sup-b");
    expect(summary).toMatchObject({ contratosACriar: 1, empenhosACriar: 1, erros: 0 });
  });

  it("aponta obrigatórios vazios, CNPJ inválido e data inválida por linha", () => {
    const { rows } = conference("contratos", [
      validContractRow(2, {
        object: "",
        supplier_cnpj: "11.222.333/0001-00",
        end_date: "31/02/2027",
      }),
    ]);
    const codes = rows[0]!.issues.map((issue) => issue.code);
    expect(codes).toContain("obrigatorio_vazio");
    expect(codes).toContain("cnpj_invalido");
    expect(codes).toContain("data_invalida");
    expect(rows[0]?.action).toBe("quarentena");
  });

  it("fornecedor não encontrado e ambíguo ficam em quarentena com sugestão", () => {
    const notFound = conference("contratos", [
      validContractRow(2, { supplier_cnpj: "", supplier_name: "Empresa Inexistente LTDA" }),
    ]);
    expect(notFound.rows[0]?.issues.map((i) => i.code)).toContain("fornecedor_nao_encontrado");

    const ambiguous = conference("contratos", [
      validContractRow(2, { supplier_cnpj: "", supplier_name: "Beta Serviços LTDA" }),
    ]);
    expect(ambiguous.rows[0]?.issues.map((i) => i.code)).toContain("fornecedor_ambiguo");

    const resolved = conference(
      "contratos",
      [validContractRow(2, { supplier_cnpj: "", supplier_name: "Beta Serviços LTDA" })],
      { overrides: { 2: { supplierId: "sup-b" } } },
    );
    expect(resolved.rows[0]?.action).toBe("criar_contrato");
    expect(resolved.rows[0]?.contract?.supplierId).toBe("sup-b");
  });

  it("vencimento passado exige confirmação explícita", () => {
    const pending = conference("contratos", [
      validContractRow(2, { start_date: "01/01/2024", end_date: "31/12/2024" }),
    ]);
    expect(pending.rows[0]?.status).toBe("decisao");
    expect(pending.rows[0]?.issues.map((i) => i.code)).toContain("vencimento_passado");

    const confirmed = conference(
      "contratos",
      [validContractRow(2, { start_date: "01/01/2024", end_date: "31/12/2024" })],
      { overrides: { 2: { confirmPastEnd: true } } },
    );
    expect(confirmed.rows[0]?.action).toBe("criar_contrato");
    expect(confirmed.rows[0]?.status).toBe("aviso");
  });
});

describe("idempotência e divergência", () => {
  const identicalRow = (line: number, extra: Partial<Record<ImportField, string>> = {}) =>
    row(line, {
      contract_number: "010/2026",
      object: "Aquisição de medicamentos",
      supplier_cnpj: CNPJ_A,
      total_value: "100.000,00",
      start_date: "01/01/2026",
      end_date: "31/12/2026",
      modality: "Pregão",
      ...extra,
    });

  it("reimportar contrato e empenho idênticos não duplica", () => {
    const { rows, summary } = conference("contratos_empenhos", [
      identicalRow(2, {
        commitment_number: "2026NE000001",
        commitment_amount: "40.000,00",
        commitment_date: "15/01/2026",
      }),
    ]);
    expect(rows[0]?.status).toBe("ja_existe");
    expect(rows[0]?.commitment).toBeNull();
    expect(summary).toMatchObject({ jaExistem: 1, contratosACriar: 0, empenhosACriar: 0 });
  });

  it("contrato idêntico com empenho novo só vincula o empenho", () => {
    const { rows } = conference("contratos_empenhos", [
      identicalRow(2, {
        commitment_number: "2026NE000002",
        commitment_amount: "10.000,00",
        commitment_date: "01/03/2026",
      }),
    ]);
    expect(rows[0]?.action).toBe("vincular_empenho");
    expect(rows[0]?.existingContractId).toBe("ct-1");
  });

  it("valor divergente não sobrescreve sem decisão; decisões explícitas gravam", () => {
    const divergent = identicalRow(2, { total_value: "120.000,00" });
    const pending = conference("contratos", [divergent]);
    expect(pending.rows[0]?.status).toBe("decisao");
    expect(pending.rows[0]?.issues[0]?.message).toContain("valor");

    const update = conference("contratos", [divergent], {
      overrides: { 2: { decision: "atualizar_existente" } },
    });
    expect(update.rows[0]?.action).toBe("atualizar_contrato");

    const noPermission = conference("contratos", [divergent], {
      overrides: { 2: { decision: "atualizar_existente" } },
      canUpdateContracts: false,
    });
    expect(noPermission.rows[0]?.status).toBe("erro");
    expect(noPermission.rows[0]?.issues.map((i) => i.code)).toContain("sem_permissao_atualizar");
  });

  it("decisão de vincular só o empenho mantém o contrato divergente intacto", () => {
    const { rows } = conference(
      "contratos_empenhos",
      [
        identicalRow(2, {
          total_value: "120.000,00",
          commitment_number: "2026NE000003",
          commitment_amount: "5.000,00",
          commitment_date: "01/03/2026",
        }),
      ],
      { overrides: { 2: { decision: "vincular_sem_alterar" } } },
    );
    expect(rows[0]?.action).toBe("vincular_empenho");
  });

  it("empenho duplicado com valor diferente é erro, não sobrescrita", () => {
    const { rows } = conference("empenhos", [
      row(2, {
        contract_number: "010/2026",
        commitment_number: "2026NE000001",
        commitment_amount: "41.000,00",
        commitment_date: "15/01/2026",
      }),
    ]);
    expect(rows[0]?.status).toBe("erro");
    expect(rows[0]?.issues.map((i) => i.code)).toContain("empenho_duplicado_divergente");
  });

  it("duplicado no arquivo: segunda linha vincula empenho ao contrato da primeira", () => {
    const { rows } = conference("contratos_empenhos", [
      validContractRow(2, {
        commitment_number: "2026NE000100",
        commitment_amount: "10.000,00",
        commitment_date: "10/02/2026",
      }),
      validContractRow(3, {
        commitment_number: "2026NE000101",
        commitment_amount: "10.000,00",
        commitment_date: "11/02/2026",
      }),
    ]);
    expect(rows[0]?.action).toBe("criar_contrato_e_empenho");
    expect(rows[1]?.action).toBe("vincular_empenho");
    expect(rows[1]?.plannedContractLine).toBe(2);
  });

  it("duplicado no arquivo com dados diferentes é erro", () => {
    const { rows } = conference("contratos", [
      validContractRow(2),
      validContractRow(3, { total_value: "90.000,00" }),
    ]);
    expect(rows[1]?.status).toBe("erro");
    expect(rows[1]?.issues.map((i) => i.code)).toContain("duplicado_no_arquivo");
  });
});

describe("conferência de empenhos", () => {
  it("empenho sem contrato é erro com sugestão", () => {
    const { rows } = conference("empenhos", [
      row(2, {
        contract_number: "999/2026",
        commitment_number: "2026NE000009",
        commitment_amount: "1.000,00",
        commitment_date: "01/03/2026",
      }),
    ]);
    expect(rows[0]?.issues.map((i) => i.code)).toContain("empenho_sem_contrato");
    expect(rows[0]?.action).toBe("quarentena");
  });

  it("CNPJ divergente do fornecedor do contrato bloqueia o vínculo", () => {
    const { rows } = conference("empenhos", [
      row(2, {
        contract_number: "010/2026",
        supplier_cnpj: CNPJ_B,
        commitment_number: "2026NE000010",
        commitment_amount: "1.000,00",
        commitment_date: "01/03/2026",
      }),
    ]);
    expect(rows[0]?.issues.map((i) => i.code)).toContain("cnpj_divergente_contrato");
  });

  it("saldo considera empenhos existentes e os do próprio arquivo", () => {
    const { rows } = conference("empenhos", [
      row(2, {
        contract_number: "010/2026",
        commitment_number: "2026NE000020",
        commitment_amount: "50.000,00",
        commitment_date: "01/03/2026",
      }),
      row(3, {
        contract_number: "010/2026",
        commitment_number: "2026NE000021",
        commitment_amount: "20.000,00",
        commitment_date: "02/03/2026",
      }),
    ]);
    // Existente 40 mil + 50 mil = 90 mil (ok); +20 mil passaria de 100 mil.
    expect(rows[0]?.action).toBe("vincular_empenho");
    expect(rows[1]?.issues.map((i) => i.code)).toContain("empenho_acima_saldo");
  });
});

describe("modelo e relatório", () => {
  it("modelo tem cabeçalhos do modo e linha de exemplo que a conferência bloqueia", () => {
    const template = importTemplate("contratos_empenhos");
    expect(template.headers).toContain("Número do contrato");
    expect(template.headers).toContain("Número do empenho");
    const sheet = parseCsvSheet(
      [template.headers.join(";"), template.example.join(";")].join("\n"),
    );
    const mapping = suggestColumnMapping(sheet.headers, "contratos_empenhos");
    const { rows } = conference("contratos_empenhos", extractRowValues(sheet, mapping));
    expect(rows[0]?.action).toBe("quarentena");
  });

  it("relatório traz linha/números/resultado sem objeto nem nome de fornecedor", () => {
    const { rows } = conference("contratos", [validContractRow(2)]);
    const report = buildImportReport(rows);
    expect(report[0]).toMatchObject({ line: 2, contractNumber: "020/2026" });
    const serialized = JSON.stringify(report);
    expect(serialized).not.toContain("limpeza");
    expect(serialized).not.toContain("Beta");
  });
});
