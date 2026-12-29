// Importação assistida de contratos/empenhos (Fase 4 das prioridades).
//
// Fluxo: upload CSV/XLSX -> mapeamento de colunas (nunca assume ordem) ->
// conferência obrigatória linha a linha -> gravação só das linhas válidas;
// erros/divergências ficam em quarentena visível para correção na tela ou
// reenvio do arquivo. Este módulo é puro (sem banco): parse, sugestão de
// mapeamento, conferência e plano de gravação. A tela executa o plano pelas
// vias já existentes (INSERT em contracts sob RLS contracts:create e RPC
// register_contract_commitment sob commitments:create), então a permissão é
// rejeitada no backend mesmo se a UI for contornada.
//
// Idempotência: contrato é identificado por número (único por Secretaria no
// banco) conferido com o CNPJ do fornecedor; empenho por contrato+número
// (único ativo no banco). Reimportar o mesmo arquivo classifica o que já
// existe como "já existe" e não duplica nem sobrescreve: divergência de
// valor/vigência/fornecedor/objeto só grava com decisão explícita do
// operador (atualizar o existente ou vincular só o empenho sem alterar).

import JSZip from "jszip";
import { normalizarCnpj, validarCnpj } from "./cnpj";
import { numeroDecimal } from "./contratacao";

export type ImportMode = "contratos" | "contratos_empenhos" | "empenhos";

export const IMPORT_MODE_LABELS: Record<ImportMode, string> = {
  contratos: "Contratos",
  contratos_empenhos: "Contratos + empenhos",
  empenhos: "Só empenhos",
};

export type ImportField =
  | "contract_number"
  | "object"
  | "supplier_cnpj"
  | "supplier_name"
  | "total_value"
  | "start_date"
  | "end_date"
  | "modality"
  | "instrument_type"
  | "status"
  | "manager_name"
  | "inspector_name"
  | "ordinance"
  | "notes"
  | "commitment_number"
  | "commitment_amount"
  | "commitment_date"
  | "commitment_notes";

export type ImportFieldDef = {
  key: ImportField;
  label: string;
  /** Modos em que o campo faz parte do mapeamento. */
  modes: ImportMode[];
  /** Obrigatório na conferência quando o modo o inclui. */
  required: boolean;
  aliases: string[];
  example: string;
};

const CONTRACT_MODES: ImportMode[] = ["contratos", "contratos_empenhos"];
const ALL_MODES: ImportMode[] = ["contratos", "contratos_empenhos", "empenhos"];
const COMMITMENT_MODES: ImportMode[] = ["contratos_empenhos", "empenhos"];

export const IMPORT_FIELDS: ImportFieldDef[] = [
  {
    key: "contract_number",
    label: "Número do contrato",
    modes: ALL_MODES,
    required: true,
    aliases: [
      "numero do contrato",
      "numero contrato",
      "contrato",
      "n contrato",
      "no contrato",
      "numero",
      "instrumento",
      "numero do instrumento",
      "ata",
      "numero da ata",
    ],
    example: "001/2026",
  },
  {
    key: "object",
    label: "Objeto",
    modes: CONTRACT_MODES,
    required: true,
    aliases: ["objeto", "descricao", "descricao do objeto", "objeto do contrato"],
    example: "Aquisição de medicamentos",
  },
  {
    key: "supplier_cnpj",
    label: "CNPJ do fornecedor",
    modes: ALL_MODES,
    required: false,
    aliases: ["cnpj", "cnpj do fornecedor", "cnpj fornecedor", "documento do fornecedor"],
    example: "00.000.000/0001-00",
  },
  {
    key: "supplier_name",
    label: "Nome do fornecedor",
    modes: CONTRACT_MODES,
    required: false,
    aliases: [
      "fornecedor",
      "nome do fornecedor",
      "razao social",
      "empresa",
      "contratada",
      "nome da empresa",
    ],
    example: "Empresa Exemplo LTDA",
  },
  {
    key: "total_value",
    label: "Valor total do contrato (R$)",
    modes: CONTRACT_MODES,
    required: true,
    aliases: [
      "valor total",
      "valor global",
      "valor do contrato",
      "valor contrato",
      "valor",
      "total",
      "valor contratado",
    ],
    example: "150000,00",
  },
  {
    key: "start_date",
    label: "Data de início",
    modes: CONTRACT_MODES,
    required: true,
    aliases: [
      "data de inicio",
      "data inicio",
      "inicio",
      "inicio da vigencia",
      "vigencia inicial",
      "data inicial",
      "assinatura",
      "data de assinatura",
    ],
    example: "01/01/2026",
  },
  {
    key: "end_date",
    label: "Data de vencimento",
    modes: CONTRACT_MODES,
    required: true,
    aliases: [
      "data de vencimento",
      "vencimento",
      "data vencimento",
      "fim da vigencia",
      "vigencia final",
      "data final",
      "termino",
      "data de termino",
      "validade",
    ],
    example: "31/12/2026",
  },
  {
    key: "modality",
    label: "Modalidade",
    modes: CONTRACT_MODES,
    required: false,
    aliases: ["modalidade", "modalidade de contratacao", "tipo de licitacao"],
    example: "Pregão",
  },
  {
    key: "instrument_type",
    label: "Tipo de instrumento",
    modes: CONTRACT_MODES,
    required: false,
    aliases: ["tipo de instrumento", "tipo instrumento", "tipo"],
    example: "Contrato",
  },
  {
    key: "status",
    label: "Situação",
    modes: CONTRACT_MODES,
    required: false,
    aliases: ["situacao", "status", "situacao do contrato"],
    example: "Vigente",
  },
  {
    key: "manager_name",
    label: "Gestor",
    modes: CONTRACT_MODES,
    required: false,
    aliases: ["gestor", "gestor do contrato", "responsavel"],
    example: "",
  },
  {
    key: "inspector_name",
    label: "Fiscal",
    modes: CONTRACT_MODES,
    required: false,
    aliases: ["fiscal", "fiscal do contrato"],
    example: "",
  },
  {
    key: "ordinance",
    label: "Portaria",
    modes: CONTRACT_MODES,
    required: false,
    aliases: ["portaria", "portaria de designacao"],
    example: "",
  },
  {
    key: "notes",
    label: "Observações do contrato",
    modes: CONTRACT_MODES,
    required: false,
    aliases: ["observacoes", "observacao", "obs"],
    example: "",
  },
  {
    key: "commitment_number",
    label: "Número do empenho",
    modes: COMMITMENT_MODES,
    required: true,
    aliases: [
      "numero do empenho",
      "numero empenho",
      "empenho",
      "ne",
      "nota de empenho",
      "numero da nota de empenho",
    ],
    example: "2026NE000123",
  },
  {
    key: "commitment_amount",
    label: "Valor do empenho (R$)",
    modes: COMMITMENT_MODES,
    required: true,
    aliases: ["valor do empenho", "valor empenho", "valor empenhado"],
    example: "50000,00",
  },
  {
    key: "commitment_date",
    label: "Data do empenho",
    modes: COMMITMENT_MODES,
    required: true,
    aliases: ["data do empenho", "data empenho", "emissao do empenho", "data de emissao"],
    example: "15/01/2026",
  },
  {
    key: "commitment_notes",
    label: "Observações do empenho",
    modes: COMMITMENT_MODES,
    required: false,
    aliases: ["observacoes do empenho", "obs empenho", "observacao do empenho"],
    example: "",
  },
];

export function fieldsForMode(mode: ImportMode): ImportFieldDef[] {
  return IMPORT_FIELDS.filter((field) => field.modes.includes(mode));
}

export const MAX_IMPORT_ROWS = 5_000;
export const MAX_IMPORT_COLUMNS = 64;
export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024;

export type ImportSheetRow = {
  /** Linha na planilha (cabeçalho = primeira linha não vazia). */
  line: number;
  cells: string[];
  parseError?: string;
};

export type ImportSheet = {
  headers: string[];
  rows: ImportSheetRow[];
};

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/gu, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/gu, " ")
    .trim()
    .replace(/\s+/gu, " ");
}

/** Chave de identidade do contrato: número sem caixa/espaços redundantes. */
export function contractNumberKey(number: string): string {
  return number.trim().replace(/\s+/gu, " ").toLocaleUpperCase("pt-BR");
}

export function commitmentNumberKey(number: string): string {
  return number.trim().replace(/\s+/gu, " ").toLocaleLowerCase("pt-BR");
}

// ---------------------------------------------------------------------------
// Parse CSV
// ---------------------------------------------------------------------------

export function decodeCsvBytes(bytes: Uint8Array): string {
  const bom = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bom ? bytes.slice(3) : bytes);
  } catch {
    // Excel em português costuma salvar CSV em Windows-1252.
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function detectDelimiter(text: string): string {
  const firstLine =
    text
      .replace(/^\uFEFF/u, "")
      .split(/\r\n|\r|\n/u)
      .find((line) => line.trim() !== "") ?? "";
  let best = ";";
  let bestCount = -1;
  for (const candidate of [";", "\t", ","]) {
    let count = 0;
    let quoted = false;
    for (const char of firstLine) {
      if (char === '"') quoted = !quoted;
      else if (char === candidate && !quoted) count++;
    }
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function parseDelimited(text: string, delimiter: string): ImportSheetRow[] {
  const normalized = text.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  const rows: ImportSheetRow[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let closedQuote = false;
  let invalid = false;
  let line = 1;
  let startLine = 1;

  const pushRow = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim() !== "")) {
      rows.push({
        line: startLine,
        cells: cells.map((value) => value.trim()),
        ...(invalid || quoted
          ? { parseError: "Aspas inválidas nesta linha; confira os campos da planilha." }
          : {}),
      });
    }
    cells = [];
    cell = "";
    closedQuote = false;
    invalid = false;
  };

  for (let index = 0; index < normalized.length; index++) {
    const char = normalized[index]!;
    if (char === '"') {
      if (quoted && normalized[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (quoted) {
        quoted = false;
        closedQuote = true;
      } else if (!cell.trim() && !closedQuote) {
        quoted = true;
        cell = "";
      } else {
        invalid = true;
        cell += char;
      }
    } else if (char === delimiter && !quoted) {
      cells.push(cell);
      cell = "";
      closedQuote = false;
    } else if (char === "\n" && !quoted) {
      pushRow();
      line++;
      startLine = line;
    } else {
      if (closedQuote && char.trim()) invalid = true;
      cell += char;
      if (char === "\n") line++;
    }
  }
  pushRow();
  return rows;
}

function sheetFromRows(allRows: ImportSheetRow[]): ImportSheet {
  const [headerRow, ...dataRows] = allRows;
  if (!headerRow) throw new Error("A planilha está vazia.");
  const headers = headerRow.cells.map((header, index) => header.trim() || `Coluna ${index + 1}`);
  if (headers.length > MAX_IMPORT_COLUMNS) {
    throw new Error(`A planilha tem mais de ${MAX_IMPORT_COLUMNS} colunas.`);
  }
  if (dataRows.length > MAX_IMPORT_ROWS) {
    throw new Error(
      `A planilha tem mais de ${MAX_IMPORT_ROWS.toLocaleString("pt-BR")} linhas. Divida o arquivo e importe em partes.`,
    );
  }
  return {
    headers,
    rows: dataRows.map((row) => ({
      ...row,
      cells: headers.map((_, index) => row.cells[index] ?? ""),
      ...(row.cells.length > headers.length &&
      row.cells.slice(headers.length).some((value) => value.trim() !== "")
        ? {
            parseError:
              row.parseError ??
              "A linha tem mais colunas que o cabeçalho; confira separadores e aspas.",
          }
        : {}),
    })),
  };
}

export function parseCsvSheet(text: string): ImportSheet {
  if (!text.trim()) throw new Error("O arquivo CSV está vazio.");
  return sheetFromRows(parseDelimited(text, detectDelimiter(text)));
}

// ---------------------------------------------------------------------------
// Parse XLSX (JSZip já presente; sem dependência nova)
// ---------------------------------------------------------------------------

const MAX_XLSX_XML_CHARS = 30_000_000;

function xmlDocument(xml: string, part: string): Document {
  if (xml.length > MAX_XLSX_XML_CHARS) {
    throw new Error("A planilha é grande demais para importar de uma vez. Divida o arquivo.");
  }
  const doc = new DOMParser().parseFromString(xml, "application/xml");
  if (doc.getElementsByTagName("parsererror").length > 0) {
    throw new Error(`Arquivo XLSX inválido (parte ${part} ilegível).`);
  }
  return doc;
}

function elementsByLocalName(root: Document | Element, localName: string): Element[] {
  return Array.from(root.getElementsByTagNameNS("*", localName));
}

function textOfParts(element: Element, localName: string): string {
  return elementsByLocalName(element, localName)
    .map((node) => node.textContent ?? "")
    .join("");
}

function columnIndexFromReference(reference: string): number {
  const letters = /^[A-Z]+/iu.exec(reference)?.[0] ?? "";
  let index = 0;
  for (const letter of letters.toUpperCase()) {
    index = index * 26 + (letter.charCodeAt(0) - 64);
  }
  return index - 1;
}

export async function parseXlsxSheet(bytes: Uint8Array): Promise<ImportSheet> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new Error("Arquivo XLSX inválido ou corrompido.");
  }

  // Primeira aba do workbook (respeita a ordem das abas, não o nome do arquivo).
  let sheetPath = "xl/worksheets/sheet1.xml";
  const workbookFile = zip.file("xl/workbook.xml");
  const relsFile = zip.file("xl/_rels/workbook.xml.rels");
  if (workbookFile && relsFile) {
    const workbook = xmlDocument(await workbookFile.async("string"), "workbook");
    const firstSheet = elementsByLocalName(workbook, "sheet")[0];
    const relId =
      firstSheet?.getAttribute("r:id") ??
      firstSheet?.getAttributeNS(
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        "id",
      );
    if (relId) {
      const rels = xmlDocument(await relsFile.async("string"), "relações");
      const rel = elementsByLocalName(rels, "Relationship").find(
        (node) => node.getAttribute("Id") === relId,
      );
      const target = rel?.getAttribute("Target")?.replace(/^\//u, "");
      if (target) sheetPath = target.startsWith("xl/") ? target : `xl/${target}`;
    }
  }

  const sheetFile = zip.file(sheetPath) ?? zip.file("xl/worksheets/sheet1.xml");
  if (!sheetFile) throw new Error("Arquivo XLSX sem aba de dados legível.");

  const sharedStrings: string[] = [];
  const sharedFile = zip.file("xl/sharedStrings.xml");
  if (sharedFile) {
    const shared = xmlDocument(await sharedFile.async("string"), "textos");
    for (const item of elementsByLocalName(shared, "si")) {
      sharedStrings.push(textOfParts(item, "t"));
    }
  }

  const sheet = xmlDocument(await sheetFile.async("string"), "aba");
  const rows: ImportSheetRow[] = [];
  for (const rowElement of elementsByLocalName(sheet, "row")) {
    const line = Number(rowElement.getAttribute("r")) || rows.length + 1;
    const cells: string[] = [];
    let parseError: string | undefined;
    for (const cellElement of elementsByLocalName(rowElement, "c")) {
      const reference = cellElement.getAttribute("r") ?? "";
      const index = reference ? columnIndexFromReference(reference) : cells.length;
      if (index < 0 || index >= MAX_IMPORT_COLUMNS) continue;
      const type = cellElement.getAttribute("t") ?? "n";
      const rawValue = elementsByLocalName(cellElement, "v")[0]?.textContent ?? "";
      let value = "";
      if (type === "s") {
        value = sharedStrings[Number(rawValue)] ?? "";
        if (rawValue !== "" && sharedStrings[Number(rawValue)] === undefined) {
          parseError = "Texto compartilhado ilegível nesta linha do XLSX.";
        }
      } else if (type === "inlineStr") {
        value = textOfParts(cellElement, "t");
      } else if (type === "b") {
        value = rawValue === "1" ? "VERDADEIRO" : "FALSO";
      } else if (type === "e") {
        value = "";
        parseError = "Célula com erro do Excel nesta linha; corrija e reenvie.";
      } else {
        // Número, data serial ou resultado em cache de fórmula (t="str").
        value = rawValue.trim();
        if (value === "" && elementsByLocalName(cellElement, "f").length > 0) {
          parseError =
            "Fórmula sem resultado salvo no XLSX; abra no Excel, salve e reenvie, ou cole os valores.";
        }
      }
      if (value.length > 10_000) {
        value = value.slice(0, 10_000);
        parseError = "Célula longa demais nesta linha; confira o conteúdo.";
      }
      cells[index] = value.trim();
    }
    if (cells.some((value) => (value ?? "").trim() !== "")) {
      rows.push({
        line,
        cells: Array.from({ length: cells.length }, (_, index) => cells[index] ?? ""),
        ...(parseError ? { parseError } : {}),
      });
    }
  }
  return sheetFromRows(rows);
}

export async function parseImportSheet(fileName: string, bytes: Uint8Array): Promise<ImportSheet> {
  if (bytes.length > MAX_IMPORT_FILE_BYTES) {
    throw new Error("Arquivo maior que 10 MB. Divida a planilha e importe em partes.");
  }
  const lower = fileName.toLocaleLowerCase("pt-BR");
  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    return parseCsvSheet(decodeCsvBytes(bytes));
  }
  if (lower.endsWith(".xlsx")) return parseXlsxSheet(bytes);
  throw new Error("Formato não suportado. Envie um arquivo .csv ou .xlsx.");
}

// ---------------------------------------------------------------------------
// Mapeamento de colunas (reutilizável por origem)
// ---------------------------------------------------------------------------

/** Campo -> índice da coluna no arquivo atual. Ausente = não mapeado. */
export type ColumnMapping = Partial<Record<ImportField, number>>;

/** Mapeamento salvo: campo -> nome do cabeçalho na origem (ordem pode mudar). */
export type SavedColumnMapping = {
  name: string;
  mode: ImportMode;
  fields: Partial<Record<ImportField, string>>;
};

export function suggestColumnMapping(headers: string[], mode: ImportMode): ColumnMapping {
  const normalizedHeaders = headers.map(normalizeText);
  const mapping: ColumnMapping = {};
  const used = new Set<number>();
  for (const field of fieldsForMode(mode)) {
    const aliases = new Set([normalizeText(field.label), ...field.aliases.map(normalizeText)]);
    const index = normalizedHeaders.findIndex(
      (header, headerIndex) => !used.has(headerIndex) && aliases.has(header),
    );
    if (index >= 0) {
      mapping[field.key] = index;
      used.add(index);
    }
  }
  return mapping;
}

export function applySavedMapping(
  headers: string[],
  saved: SavedColumnMapping,
): { mapping: ColumnMapping; missingFields: ImportField[] } {
  const normalizedHeaders = headers.map(normalizeText);
  const mapping: ColumnMapping = {};
  const missingFields: ImportField[] = [];
  const used = new Set<number>();
  for (const [field, headerName] of Object.entries(saved.fields) as [ImportField, string][]) {
    const index = normalizedHeaders.findIndex(
      (header, headerIndex) => !used.has(headerIndex) && header === normalizeText(headerName),
    );
    if (index >= 0) {
      mapping[field] = index;
      used.add(index);
    } else {
      missingFields.push(field);
    }
  }
  return { mapping, missingFields };
}

export function toSavedMapping(
  name: string,
  mode: ImportMode,
  headers: string[],
  mapping: ColumnMapping,
): SavedColumnMapping {
  const fields: Partial<Record<ImportField, string>> = {};
  for (const [field, index] of Object.entries(mapping) as [ImportField, number][]) {
    const header = headers[index];
    if (header) fields[field] = header;
  }
  return { name: name.trim(), mode, fields };
}

/** Campos obrigatórios do modo ainda sem coluna mapeada. */
export function unmappedRequiredFields(mode: ImportMode, mapping: ColumnMapping): ImportField[] {
  return fieldsForMode(mode)
    .filter((field) => field.required && mapping[field.key] === undefined)
    .map((field) => field.key);
}

export type ImportRowValues = {
  line: number;
  values: Record<ImportField, string>;
  parseError?: string;
};

export function extractRowValues(sheet: ImportSheet, mapping: ColumnMapping): ImportRowValues[] {
  return sheet.rows.map((row) => {
    const values = {} as Record<ImportField, string>;
    for (const field of IMPORT_FIELDS) {
      const index = mapping[field.key];
      values[field.key] = index === undefined ? "" : (row.cells[index] ?? "").trim();
    }
    return { line: row.line, values, ...(row.parseError ? { parseError: row.parseError } : {}) };
  });
}

// ---------------------------------------------------------------------------
// Valores da planilha
// ---------------------------------------------------------------------------

function isRealDate(year: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function isoDate(year: number, month: number, day: number): string | null {
  if (!isRealDate(year, month, day)) return null;
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * Aceita dd/mm/aaaa, dd-mm-aaaa, aaaa-mm-dd (com hora opcional) e serial de
 * data do Excel (célula numérica de data no XLSX). Retorna ISO ou null.
 */
export function parseImportDate(value: string): string | null {
  const text = value.trim();
  if (!text) return null;

  const br = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[ T].*)?$/u.exec(text);
  if (br) return isoDate(Number(br[3]), Number(br[2]), Number(br[1]));

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/u.exec(text);
  if (iso) return isoDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

  if (/^\d+(?:\.\d+)?$/u.test(text)) {
    const serial = Math.floor(Number(text));
    // Serial do Excel: 25569 = 01/01/1970. Faixa cobre 1968–2118.
    if (serial >= 25_000 && serial <= 80_000) {
      const date = new Date((serial - 25_569) * 86_400_000);
      return isoDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());
    }
  }
  return null;
}

/** Valor monetário da planilha em reais, arredondado ao centavo; null se inválido. */
export function parseImportMoney(value: string): number | null {
  const text = value.trim();
  if (!text) return null;
  const parsed = numeroDecimal(text);
  if (!Number.isFinite(parsed)) return null;
  return Math.round(parsed * 100) / 100;
}

const MODALITY_CODES: Record<string, string> = {
  pregao: "pregao",
  "pregao eletronico": "pregao",
  concorrencia: "concorrencia",
  dispensa: "dispensa",
  "dispensa de licitacao": "dispensa",
  inexigibilidade: "inexigibilidade",
  "adesao a ata": "adesao_ata",
  adesao: "adesao_ata",
  carona: "adesao_ata",
  outro: "outro",
  outra: "outro",
};

const INSTRUMENT_CODES: Record<string, string> = {
  contrato: "contrato",
  ata: "ata_registro_precos",
  "ata de registro de precos": "ata_registro_precos",
  arp: "ata_registro_precos",
};

const STATUS_CODES: Record<string, string> = {
  vigente: "vigente",
  ativo: "vigente",
  encerrado: "encerrado",
  rescindido: "rescindido",
  arquivado: "arquivado",
};

export function parseModality(value: string): string | null {
  return MODALITY_CODES[normalizeText(value)] ?? null;
}
export function parseInstrumentType(value: string): string | null {
  return INSTRUMENT_CODES[normalizeText(value)] ?? null;
}
export function parseContractStatus(value: string): string | null {
  return STATUS_CODES[normalizeText(value)] ?? null;
}

// ---------------------------------------------------------------------------
// Conferência
// ---------------------------------------------------------------------------

export type ExistingContractRef = {
  id: string;
  number: string;
  object: string;
  supplier_id: string | null;
  total_value: number;
  start_date: string;
  end_date: string;
  status: string;
  modality: string;
  instrument_type: string;
  /** Registro de teste oculto pela alternância global (não expor detalhes). */
  isTest?: boolean;
};

export type ExistingSupplierRef = {
  id: string;
  legal_name: string;
  trade_name: string | null;
  cnpj: string | null;
  isTest?: boolean;
};

export type ExistingCommitmentRef = {
  id: string;
  contract_id: string;
  number: string;
  amount: number;
  issued_on: string;
  status: string;
};

export type RowDecision = "quarentena" | "atualizar_existente" | "vincular_sem_alterar";

export type RowOverrides = {
  /** Fornecedor escolhido na tela quando a planilha não resolveu. */
  supplierId?: string;
  /** Confirmação explícita para importar contrato já vencido. */
  confirmPastEnd?: boolean;
  /** Decisão explícita diante de divergência com contrato existente. */
  decision?: RowDecision;
};

export type ImportIssueSeverity = "erro" | "decisao" | "aviso";

export type ImportIssue = {
  code: string;
  severity: ImportIssueSeverity;
  field?: ImportField;
  message: string;
  suggestion?: string;
};

export type ParsedContract = {
  number: string;
  object: string;
  supplierId: string | null;
  totalValue: number;
  startDate: string;
  endDate: string;
  modality: string;
  instrumentType: string;
  status: string;
  managerName: string | null;
  inspectorName: string | null;
  ordinance: string | null;
  notes: string | null;
};

export type ParsedCommitment = {
  number: string;
  amount: number;
  issuedOn: string;
  notes: string | null;
};

export type RowAction =
  | "criar_contrato"
  | "criar_contrato_e_empenho"
  | "vincular_empenho"
  | "atualizar_contrato"
  | "atualizar_e_vincular"
  | "ja_existe"
  | "quarentena";

export type ConferencedRow = {
  line: number;
  values: Record<ImportField, string>;
  contract: ParsedContract | null;
  commitment: ParsedCommitment | null;
  /** Contrato já existente alvo do vínculo/atualização, quando houver. */
  existingContractId: string | null;
  /** Linha anterior do mesmo arquivo que cria o contrato alvo do empenho. */
  plannedContractLine: number | null;
  action: RowAction;
  status: "valida" | "aviso" | "erro" | "decisao" | "ja_existe";
  issues: ImportIssue[];
};

export type ConferenceSummary = {
  total: number;
  validas: number;
  avisos: number;
  erros: number;
  decisoes: number;
  jaExistem: number;
  contratosACriar: number;
  contratosAAtualizar: number;
  empenhosACriar: number;
};

const cents = (value: number) => Math.round(value * 100);

function formatMoney(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function formatDate(iso: string): string {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

type PlannedContract = {
  line: number;
  contract: ParsedContract;
  committedCents: number;
};

export function conferenceImport(input: {
  mode: ImportMode;
  rows: ImportRowValues[];
  contracts: ExistingContractRef[];
  suppliers: ExistingSupplierRef[];
  commitments: ExistingCommitmentRef[];
  /** Hoje em ISO (data local), para vencimento passado. */
  today: string;
  overrides?: Record<number, RowOverrides>;
  /** contracts:update — sem ela, divergência não oferece atualizar. */
  canUpdateContracts?: boolean;
}): { rows: ConferencedRow[]; summary: ConferenceSummary } {
  const { mode, today } = input;
  const overrides = input.overrides ?? {};
  const canUpdate = input.canUpdateContracts ?? false;

  const contractByKey = new Map<string, ExistingContractRef>();
  for (const contract of input.contracts) {
    contractByKey.set(contractNumberKey(contract.number), contract);
  }
  const supplierById = new Map(input.suppliers.map((supplier) => [supplier.id, supplier]));
  const supplierByCnpj = new Map<string, ExistingSupplierRef>();
  for (const supplier of input.suppliers) {
    if (supplier.cnpj) supplierByCnpj.set(normalizarCnpj(supplier.cnpj), supplier);
  }
  const activeCommitmentsByContract = new Map<string, ExistingCommitmentRef[]>();
  const cancelledCommitmentKeys = new Set<string>();
  const committedCentsByContract = new Map<string, number>();
  for (const commitment of input.commitments) {
    const key = `${commitment.contract_id}|${commitmentNumberKey(commitment.number)}`;
    if (commitment.status === "active") {
      const list = activeCommitmentsByContract.get(commitment.contract_id) ?? [];
      list.push(commitment);
      activeCommitmentsByContract.set(commitment.contract_id, list);
      committedCentsByContract.set(
        commitment.contract_id,
        (committedCentsByContract.get(commitment.contract_id) ?? 0) +
          cents(Number(commitment.amount)),
      );
    } else {
      cancelledCommitmentKeys.add(key);
    }
  }

  const plannedContracts = new Map<string, PlannedContract>();
  const plannedCommitmentKeys = new Map<
    string,
    { amount: number; issuedOn: string; line: number }
  >();
  const plannedCommittedByExisting = new Map<string, number>();

  const result: ConferencedRow[] = input.rows.map((row) => {
    const issues: ImportIssue[] = [];
    const values = row.values;
    const override = overrides[row.line] ?? {};
    const addIssue = (
      severity: ImportIssueSeverity,
      code: string,
      message: string,
      field?: ImportField,
      suggestion?: string,
    ) =>
      issues.push({
        code,
        severity,
        message,
        ...(field ? { field } : {}),
        ...(suggestion ? { suggestion } : {}),
      });
    const erro = (code: string, message: string, field?: ImportField, suggestion?: string) =>
      addIssue("erro", code, message, field, suggestion);
    const aviso = (code: string, message: string, field?: ImportField, suggestion?: string) =>
      addIssue("aviso", code, message, field, suggestion);
    const decisao = (code: string, message: string, field?: ImportField, suggestion?: string) =>
      addIssue("decisao", code, message, field, suggestion);

    if (row.parseError) erro("linha_invalida", row.parseError);

    const contractNumber = values.contract_number.trim();
    if (!contractNumber) {
      erro("obrigatorio_vazio", "Número do contrato vazio.", "contract_number");
    } else if (contractNumber.length > 60) {
      erro("numero_longo", "Número do contrato com mais de 60 caracteres.", "contract_number");
    }
    const contractKey = contractNumber ? contractNumberKey(contractNumber) : "";
    const existing = contractKey ? contractByKey.get(contractKey) : undefined;
    const planned = contractKey ? plannedContracts.get(contractKey) : undefined;

    // --- Fornecedor ---------------------------------------------------------
    let supplierId: string | null = null;
    const cnpjText = values.supplier_cnpj.trim();
    const supplierName = values.supplier_name.trim();
    if (override.supplierId) {
      if (supplierById.has(override.supplierId)) supplierId = override.supplierId;
      else erro("fornecedor_nao_encontrado", "Fornecedor escolhido não está mais disponível.");
    } else if (cnpjText) {
      if (!validarCnpj(cnpjText)) {
        erro(
          "cnpj_invalido",
          `CNPJ inválido: ${cnpjText}.`,
          "supplier_cnpj",
          "Confira os dígitos; no Excel, formate a coluna como texto para não perder zeros à esquerda.",
        );
      } else {
        const found = supplierByCnpj.get(normalizarCnpj(cnpjText));
        if (found) supplierId = found.id;
        else {
          erro(
            "fornecedor_nao_encontrado",
            "Nenhum fornecedor cadastrado com este CNPJ.",
            "supplier_cnpj",
            "Cadastre o fornecedor antes de importar ou escolha um fornecedor existente nesta linha. A importação não cria fornecedor.",
          );
        }
      }
    } else if (supplierName && mode !== "empenhos") {
      const wanted = normalizeText(supplierName);
      const matches = input.suppliers.filter(
        (supplier) =>
          normalizeText(supplier.legal_name) === wanted ||
          (supplier.trade_name !== null && normalizeText(supplier.trade_name) === wanted),
      );
      if (matches.length === 1) supplierId = matches[0]!.id;
      else if (matches.length > 1) {
        erro(
          "fornecedor_ambiguo",
          `Mais de um fornecedor com o nome "${supplierName}".`,
          "supplier_name",
          "Informe o CNPJ na planilha ou escolha o fornecedor correto nesta linha.",
        );
      } else {
        erro(
          "fornecedor_nao_encontrado",
          `Fornecedor "${supplierName}" não encontrado pelo nome.`,
          "supplier_name",
          "Confira a grafia, informe o CNPJ ou escolha um fornecedor existente nesta linha.",
        );
      }
    } else if (mode !== "empenhos") {
      erro(
        "obrigatorio_vazio",
        "Fornecedor não informado (CNPJ ou nome).",
        "supplier_cnpj",
        "Informe o CNPJ do fornecedor ou escolha um fornecedor existente nesta linha.",
      );
    }

    // --- Contrato ------------------------------------------------------------
    let contract: ParsedContract | null = null;
    if (mode !== "empenhos") {
      const object = values.object.trim();
      if (!object) erro("obrigatorio_vazio", "Objeto vazio.", "object");
      else if (object.length < 3 || object.length > 500) {
        erro("objeto_invalido", "Objeto deve ter de 3 a 500 caracteres.", "object");
      }

      let totalValue: number | null = null;
      if (!values.total_value.trim()) {
        erro("obrigatorio_vazio", "Valor total vazio.", "total_value");
      } else {
        totalValue = parseImportMoney(values.total_value);
        if (totalValue === null) {
          erro(
            "valor_invalido",
            `Valor total ilegível: ${values.total_value.trim()}.`,
            "total_value",
            "Use formato 150000,00 ou 150.000,00, sem texto.",
          );
        } else if (totalValue < 0) {
          erro("valor_invalido", "Valor total negativo.", "total_value");
        } else if (totalValue === 0) {
          aviso("valor_zero", "Valor total zerado; confira se é intencional.", "total_value");
        }
      }

      let startDate: string | null = null;
      let endDate: string | null = null;
      if (!values.start_date.trim()) {
        erro("obrigatorio_vazio", "Data de início vazia.", "start_date");
      } else {
        startDate = parseImportDate(values.start_date);
        if (!startDate) {
          erro(
            "data_invalida",
            `Data de início inválida: ${values.start_date.trim()}.`,
            "start_date",
            "Use dd/mm/aaaa (ex.: 01/01/2026).",
          );
        }
      }
      if (!values.end_date.trim()) {
        erro("obrigatorio_vazio", "Data de vencimento vazia.", "end_date");
      } else {
        endDate = parseImportDate(values.end_date);
        if (!endDate) {
          erro(
            "data_invalida",
            `Data de vencimento inválida: ${values.end_date.trim()}.`,
            "end_date",
            "Use dd/mm/aaaa (ex.: 31/12/2026).",
          );
        }
      }
      if (startDate && endDate && endDate < startDate) {
        erro(
          "vigencia_invertida",
          `Vencimento (${formatDate(endDate)}) anterior ao início (${formatDate(startDate)}).`,
          "end_date",
        );
      }

      let modality = "pregao";
      if (values.modality.trim()) {
        const parsed = parseModality(values.modality);
        if (parsed) modality = parsed;
        else {
          erro(
            "modalidade_invalida",
            `Modalidade não reconhecida: ${values.modality.trim()}.`,
            "modality",
            "Use Pregão, Concorrência, Dispensa, Inexigibilidade, Adesão a ata ou Outro.",
          );
        }
      } else {
        aviso("padrao_aplicado", "Modalidade vazia: será gravada como Pregão.", "modality");
      }

      let instrumentType = "contrato";
      if (values.instrument_type.trim()) {
        const parsed = parseInstrumentType(values.instrument_type);
        if (parsed) instrumentType = parsed;
        else {
          erro(
            "instrumento_invalido",
            `Tipo de instrumento não reconhecido: ${values.instrument_type.trim()}.`,
            "instrument_type",
            "Use Contrato ou Ata de registro de preços.",
          );
        }
      }

      let status = "vigente";
      if (values.status.trim()) {
        const parsed = parseContractStatus(values.status);
        if (parsed) status = parsed;
        else {
          erro(
            "situacao_invalida",
            `Situação não reconhecida: ${values.status.trim()}.`,
            "status",
            "Use Vigente, Encerrado, Rescindido ou Arquivado.",
          );
        }
      }

      if (contractNumber && object && totalValue !== null && startDate && endDate) {
        contract = {
          number: contractNumber,
          object,
          supplierId,
          totalValue,
          startDate,
          endDate,
          modality,
          instrumentType,
          status,
          managerName: values.manager_name.trim() || null,
          inspectorName: values.inspector_name.trim() || null,
          ordinance: values.ordinance.trim() || null,
          notes: values.notes.trim() || null,
        };
      }
    }

    // --- Empenho -------------------------------------------------------------
    let commitment: ParsedCommitment | null = null;
    const commitmentTouched =
      values.commitment_number.trim() !== "" ||
      values.commitment_amount.trim() !== "" ||
      values.commitment_date.trim() !== "";
    if (mode === "contratos" && commitmentTouched) {
      aviso(
        "empenho_ignorado",
        "Colunas de empenho preenchidas no modo Contratos serão ignoradas; use o modo Contratos + empenhos para gravá-las.",
      );
    }
    if (mode !== "contratos" && (mode === "empenhos" || commitmentTouched)) {
      const number = values.commitment_number.trim();
      if (!number) erro("obrigatorio_vazio", "Número do empenho vazio.", "commitment_number");
      else if (number.length > 80) {
        erro("numero_longo", "Número do empenho com mais de 80 caracteres.", "commitment_number");
      }
      let amount: number | null = null;
      if (!values.commitment_amount.trim()) {
        erro("obrigatorio_vazio", "Valor do empenho vazio.", "commitment_amount");
      } else {
        amount = parseImportMoney(values.commitment_amount);
        if (amount === null) {
          erro(
            "valor_invalido",
            `Valor do empenho ilegível: ${values.commitment_amount.trim()}.`,
            "commitment_amount",
            "Use formato 50000,00 ou 50.000,00, sem texto.",
          );
        } else if (amount <= 0) {
          erro("valor_invalido", "Valor do empenho deve ser positivo.", "commitment_amount");
        }
      }
      let issuedOn: string | null = null;
      if (!values.commitment_date.trim()) {
        erro("obrigatorio_vazio", "Data do empenho vazia.", "commitment_date");
      } else {
        issuedOn = parseImportDate(values.commitment_date);
        if (!issuedOn) {
          erro(
            "data_invalida",
            `Data do empenho inválida: ${values.commitment_date.trim()}.`,
            "commitment_date",
            "Use dd/mm/aaaa (ex.: 15/01/2026).",
          );
        } else if (issuedOn > today) {
          aviso(
            "empenho_futuro",
            `Empenho com data futura (${formatDate(issuedOn)}); confira.`,
            "commitment_date",
          );
        }
      }
      if (number && amount !== null && amount > 0 && issuedOn) {
        commitment = {
          number,
          amount,
          issuedOn,
          notes: values.commitment_notes.trim() || null,
        };
      }
    }

    const hasError = () => issues.some((issue) => issue.severity === "erro");

    // --- Relação com contrato existente / planejado --------------------------
    let action: RowAction = "quarentena";
    let existingContractId: string | null = null;
    let plannedContractLine: number | null = null;
    let targetTotalCents: number | null = null;
    let targetCommittedCents = 0;
    let commitmentAlreadyExists = false;

    const checkCommitmentAgainst = (
      targetKey: string,
      existingCommitments: ExistingCommitmentRef[],
    ) => {
      if (!commitment) return;
      const key = `${targetKey}|${commitmentNumberKey(commitment.number)}`;
      const plannedCommitment = plannedCommitmentKeys.get(key);
      const existingCommitment = existingCommitments.find(
        (item) => commitmentNumberKey(item.number) === commitmentNumberKey(commitment!.number),
      );
      const duplicate = existingCommitment
        ? { amount: Number(existingCommitment.amount), issuedOn: existingCommitment.issued_on }
        : plannedCommitment;
      if (duplicate) {
        if (
          cents(duplicate.amount) === cents(commitment.amount) &&
          duplicate.issuedOn === commitment.issuedOn
        ) {
          commitmentAlreadyExists = true;
          aviso(
            "empenho_ja_existe",
            `Empenho ${commitment.number} já existe neste contrato com mesmo valor e data; não será duplicado.`,
            "commitment_number",
          );
        } else {
          erro(
            "empenho_duplicado_divergente",
            `Empenho ${commitment.number} já existe neste contrato com valor/data diferentes (${formatMoney(duplicate.amount)} em ${formatDate(duplicate.issuedOn)}).`,
            "commitment_number",
            "A importação não altera empenho existente. Corrija a planilha ou cancele o empenho atual na tela do contrato antes de reimportar.",
          );
        }
        return;
      }
      if (
        existingContractId &&
        cancelledCommitmentKeys.has(
          `${existingContractId}|${commitmentNumberKey(commitment.number)}`,
        )
      ) {
        aviso(
          "empenho_cancelado_mesmo_numero",
          `Já houve empenho ${commitment.number} cancelado neste contrato; um novo será registrado.`,
          "commitment_number",
        );
      }
      plannedCommitmentKeys.set(key, {
        amount: commitment.amount,
        issuedOn: commitment.issuedOn,
        line: row.line,
      });
    };

    if (mode === "empenhos") {
      if (contractNumber && !existing) {
        erro(
          "empenho_sem_contrato",
          `Contrato ${contractNumber} não encontrado nesta Secretaria.`,
          "contract_number",
          "Confira o número ou importe o contrato antes (modo Contratos + empenhos cria e vincula na mesma linha).",
        );
      } else if (existing) {
        existingContractId = existing.id;
        targetTotalCents = cents(Number(existing.total_value));
        targetCommittedCents =
          (committedCentsByContract.get(existing.id) ?? 0) +
          (plannedCommittedByExisting.get(existing.id) ?? 0);
        if (cnpjText && validarCnpj(cnpjText)) {
          const contractSupplier = existing.supplier_id
            ? supplierById.get(existing.supplier_id)
            : undefined;
          if (
            contractSupplier?.cnpj &&
            normalizarCnpj(contractSupplier.cnpj) !== normalizarCnpj(cnpjText)
          ) {
            erro(
              "cnpj_divergente_contrato",
              "O CNPJ da planilha não é o do fornecedor deste contrato.",
              "supplier_cnpj",
              "Confira o número do contrato e o CNPJ; o empenho não foi vinculado a outro fornecedor.",
            );
          }
        }
        if (existing.status === "arquivado" || existing.status === "rescindido") {
          aviso(
            "contrato_encerrado",
            `Contrato ${existing.number} está ${existing.status}; confira antes de empenhar.`,
          );
        }
        checkCommitmentAgainst(existing.id, activeCommitmentsByContract.get(existing.id) ?? []);
        action = commitmentAlreadyExists ? "ja_existe" : "vincular_empenho";
      }
    } else if (contract && !hasError()) {
      if (existing) {
        existingContractId = existing.id;
        const divergences: string[] = [];
        if (cents(Number(existing.total_value)) !== cents(contract.totalValue)) {
          divergences.push(
            `valor (existente ${formatMoney(Number(existing.total_value))} × planilha ${formatMoney(contract.totalValue)})`,
          );
        }
        if (existing.end_date !== contract.endDate) {
          divergences.push(
            `vencimento (existente ${formatDate(existing.end_date)} × planilha ${formatDate(contract.endDate)})`,
          );
        }
        if (existing.start_date !== contract.startDate) {
          divergences.push(
            `início (existente ${formatDate(existing.start_date)} × planilha ${formatDate(contract.startDate)})`,
          );
        }
        if ((existing.supplier_id ?? null) !== (contract.supplierId ?? null)) {
          divergences.push("fornecedor");
        }
        if (normalizeText(existing.object) !== normalizeText(contract.object)) {
          divergences.push("objeto");
        }

        if (divergences.length === 0) {
          aviso(
            "contrato_ja_existe",
            existing.isTest
              ? "Já existe contrato com este número e mesmos dados (registro de teste oculto); não será duplicado."
              : `Contrato ${existing.number} já existe com os mesmos dados; não será duplicado.`,
            "contract_number",
          );
          targetTotalCents = cents(Number(existing.total_value));
          targetCommittedCents =
            (committedCentsByContract.get(existing.id) ?? 0) +
            (plannedCommittedByExisting.get(existing.id) ?? 0);
          checkCommitmentAgainst(existing.id, activeCommitmentsByContract.get(existing.id) ?? []);
          action = commitment && !commitmentAlreadyExists ? "vincular_empenho" : "ja_existe";
        } else {
          const decision = override.decision ?? "quarentena";
          const detail = existing.isTest
            ? "Já existe contrato com este número (registro de teste oculto) com dados diferentes."
            : `Contrato ${existing.number} já existe com dados diferentes: ${divergences.join("; ")}.`;
          if (decision === "atualizar_existente") {
            if (!canUpdate) {
              erro(
                "sem_permissao_atualizar",
                "Seu perfil não tem contracts:update para atualizar o contrato existente.",
                "contract_number",
                "Mantenha em quarentena ou peça a atualização a quem tem a permissão.",
              );
              action = "quarentena";
            } else {
              aviso(
                "atualizacao_explicita",
                `${detail} Por sua decisão, o contrato existente será atualizado com os dados da planilha.`,
                "contract_number",
              );
              targetTotalCents = cents(contract.totalValue);
              targetCommittedCents =
                (committedCentsByContract.get(existing.id) ?? 0) +
                (plannedCommittedByExisting.get(existing.id) ?? 0);
              checkCommitmentAgainst(
                existing.id,
                activeCommitmentsByContract.get(existing.id) ?? [],
              );
              action =
                commitment && !commitmentAlreadyExists
                  ? "atualizar_e_vincular"
                  : "atualizar_contrato";
            }
          } else if (decision === "vincular_sem_alterar" && commitment) {
            aviso(
              "vinculo_sem_alterar",
              `${detail} Por sua decisão, o contrato existente não será alterado; só o empenho será vinculado.`,
              "contract_number",
            );
            targetTotalCents = cents(Number(existing.total_value));
            targetCommittedCents =
              (committedCentsByContract.get(existing.id) ?? 0) +
              (plannedCommittedByExisting.get(existing.id) ?? 0);
            checkCommitmentAgainst(existing.id, activeCommitmentsByContract.get(existing.id) ?? []);
            action = commitmentAlreadyExists ? "ja_existe" : "vincular_empenho";
          } else {
            decisao(
              "duplicado_divergente",
              detail,
              "contract_number",
              commitment
                ? "Escolha nesta linha: manter em quarentena, vincular só o empenho sem alterar o contrato, ou atualizar o contrato existente."
                : "Escolha nesta linha: manter em quarentena ou atualizar o contrato existente com os dados da planilha.",
            );
            action = "quarentena";
          }
        }
      } else if (planned) {
        plannedContractLine = planned.line;
        const sameAsPlanned =
          cents(planned.contract.totalValue) === cents(contract.totalValue) &&
          planned.contract.endDate === contract.endDate &&
          planned.contract.startDate === contract.startDate &&
          (planned.contract.supplierId ?? null) === (contract.supplierId ?? null) &&
          normalizeText(planned.contract.object) === normalizeText(contract.object);
        if (!sameAsPlanned) {
          erro(
            "duplicado_no_arquivo",
            `Contrato ${contract.number} aparece na linha ${planned.line} com dados diferentes.`,
            "contract_number",
            "Deixe uma única versão dos dados do contrato no arquivo; linhas repetidas só para empenhos adicionais devem repetir os mesmos dados.",
          );
          action = "quarentena";
        } else {
          targetTotalCents = cents(planned.contract.totalValue);
          targetCommittedCents = planned.committedCents;
          checkCommitmentAgainst(`planned:${contractKey}`, []);
          if (commitment && !commitmentAlreadyExists) {
            aviso(
              "contrato_mesmo_arquivo",
              `Empenho será vinculado ao contrato ${contract.number} criado na linha ${planned.line} deste arquivo.`,
              "contract_number",
            );
            action = "vincular_empenho";
          } else {
            aviso(
              "duplicado_no_arquivo_identico",
              `Contrato ${contract.number} repetido da linha ${planned.line} sem empenho novo; linha ignorada.`,
              "contract_number",
            );
            action = "ja_existe";
          }
        }
      } else {
        targetTotalCents = cents(contract.totalValue);
        targetCommittedCents = 0;
        checkCommitmentAgainst(`planned:${contractKey}`, []);
        action = commitment ? "criar_contrato_e_empenho" : "criar_contrato";
        if (!hasError()) {
          plannedContracts.set(contractKey, { line: row.line, contract, committedCents: 0 });
          plannedContractLine = null;
        }
      }
    }

    // --- Vencimento passado (criação/atualização) -----------------------------
    if (
      contract &&
      contract.endDate < today &&
      (action === "criar_contrato" ||
        action === "criar_contrato_e_empenho" ||
        action === "atualizar_contrato" ||
        action === "atualizar_e_vincular")
    ) {
      if (override.confirmPastEnd) {
        aviso(
          "vencimento_passado_confirmado",
          `Contrato já vencido em ${formatDate(contract.endDate)}; importação confirmada por você.`,
          "end_date",
        );
      } else {
        decisao(
          "vencimento_passado",
          `Vencimento em ${formatDate(contract.endDate)}, já passado.`,
          "end_date",
          "Confirme nesta linha se é contrato histórico a importar mesmo vencido, ou corrija a data.",
        );
      }
    }

    // --- Saldo para o empenho --------------------------------------------------
    if (
      commitment &&
      !commitmentAlreadyExists &&
      targetTotalCents !== null &&
      action !== "quarentena" &&
      !hasError()
    ) {
      if (targetCommittedCents + cents(commitment.amount) > targetTotalCents) {
        erro(
          "empenho_acima_saldo",
          `Empenho de ${formatMoney(commitment.amount)} acima do saldo do contrato (valor ${formatMoney(targetTotalCents / 100)}, já empenhado ${formatMoney(targetCommittedCents / 100)}).`,
          "commitment_amount",
          "Corrija o valor do empenho ou do contrato; o banco rejeitaria este registro.",
        );
      } else {
        // Reserva o valor para as próximas linhas do mesmo arquivo.
        if (existingContractId) {
          plannedCommittedByExisting.set(
            existingContractId,
            (plannedCommittedByExisting.get(existingContractId) ?? 0) + cents(commitment.amount),
          );
        } else if (contractKey && plannedContracts.has(contractKey)) {
          plannedContracts.get(contractKey)!.committedCents += cents(commitment.amount);
        }
      }
    }

    if (hasError()) action = "quarentena";
    const hasDecision = issues.some((issue) => issue.severity === "decisao");
    if (hasDecision) action = "quarentena";

    const status: ConferencedRow["status"] = hasError()
      ? "erro"
      : hasDecision
        ? "decisao"
        : action === "ja_existe"
          ? "ja_existe"
          : issues.some((issue) => issue.severity === "aviso")
            ? "aviso"
            : "valida";

    return {
      line: row.line,
      values,
      contract,
      commitment: commitmentAlreadyExists ? null : commitment,
      existingContractId,
      plannedContractLine,
      action,
      status,
      issues,
    };
  });

  // Linha que vincula empenho a contrato criado neste arquivo depende da
  // linha criadora: se ela ficou em quarentena, o vínculo também fica.
  const rowByLine = new Map(result.map((row) => [row.line, row]));
  for (const row of result) {
    if (row.plannedContractLine === null || row.action === "quarentena") continue;
    const creator = rowByLine.get(row.plannedContractLine);
    if (creator && creator.action === "quarentena") {
      row.issues.push({
        code: "contrato_origem_quarentena",
        severity: "erro",
        field: "contract_number",
        message: `O contrato seria criado na linha ${row.plannedContractLine}, que está em quarentena.`,
        suggestion: "Resolva a linha do contrato e confira novamente.",
      });
      row.action = "quarentena";
      row.status = "erro";
    }
  }

  const summary: ConferenceSummary = {
    total: result.length,
    validas: result.filter((row) => row.status === "valida").length,
    avisos: result.filter((row) => row.status === "aviso").length,
    erros: result.filter((row) => row.status === "erro").length,
    decisoes: result.filter((row) => row.status === "decisao").length,
    jaExistem: result.filter((row) => row.status === "ja_existe").length,
    contratosACriar: result.filter(
      (row) => row.action === "criar_contrato" || row.action === "criar_contrato_e_empenho",
    ).length,
    contratosAAtualizar: result.filter(
      (row) => row.action === "atualizar_contrato" || row.action === "atualizar_e_vincular",
    ).length,
    empenhosACriar: result.filter((row) => row.commitment !== null && row.action !== "quarentena")
      .length,
  };

  return { rows: result, summary };
}

// ---------------------------------------------------------------------------
// Modelo de planilha e relatório de conferência
// ---------------------------------------------------------------------------

export function importTemplate(mode: ImportMode): { headers: string[]; example: string[] } {
  const fields = fieldsForMode(mode);
  return {
    headers: fields.map((field) => field.label),
    example: fields.map((field) =>
      field.key === "contract_number"
        ? "EXEMPLO-001/2026"
        : field.key === "object"
          ? "EXEMPLO — apague esta linha antes de importar"
          : field.example,
    ),
  };
}

export type ImportReportRow = {
  line: number;
  contractNumber: string;
  commitmentNumber: string;
  result: string;
  detail: string;
};

/**
 * Relatório do lote: só linha, números e resultado — sem objeto, nome de
 * fornecedor ou outros dados da planilha além do necessário para conferir.
 */
export function buildImportReport(
  rows: ConferencedRow[],
  outcomes?: Record<number, { result: string; detail: string }>,
): ImportReportRow[] {
  return rows.map((row) => {
    const outcome = outcomes?.[row.line];
    return {
      line: row.line,
      contractNumber: row.values.contract_number.trim(),
      commitmentNumber: row.values.commitment_number.trim(),
      result:
        outcome?.result ??
        (row.status === "erro"
          ? "quarentena_erro"
          : row.status === "decisao"
            ? "quarentena_decisao"
            : row.status === "ja_existe"
              ? "ja_existia"
              : "pronta_para_gravar"),
      detail:
        outcome?.detail ?? row.issues.map((issue) => `[${issue.code}] ${issue.message}`).join(" "),
    };
  });
}
