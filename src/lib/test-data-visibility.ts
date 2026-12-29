/**
 * Segregação visual de dados de teste/demonstração.
 *
 * Registros criados para apresentação (ex.: "TESTE FICTÍCIO — Alfa") não devem
 * poluir contadores, listas e alertas do dia a dia, mas também não podem ser
 * apagados nem arquivados por esta camada: é apenas um filtro de exibição,
 * desligado por padrão, que o usuário liga para demonstrar o sistema.
 *
 * Detecção conservadora — só marcadores explícitos em campos identificadores
 * (nome/razão social, número de contrato/processo, título de documento):
 *  - a frase "TESTE FICTÍCIO" (caixa/acentos normalizados);
 *  - "TESTE" como token isolado ("TESTE 001", "Contrato TESTE") ou prefixo
 *    seguido de separador/dígito ("TESTE-001", "TESTE001").
 *
 * Não esconde por substring fraca dentro de palavra ("atestado",
 * "testemunha", "protesto") nem por menção em texto livre longo: o campo
 * `object` de contrato só é examinado no início (prefixo), porque o objeto é
 * texto descritivo e pode citar "teste" legitimamente no meio da frase
 * (ex.: "aquisição de testes laboratoriais").
 */

function normalizar(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Tokens alfanuméricos do texto normalizado (sem acentos, minúsculo). */
function tokens(value: string): string[] {
  return normalizar(value)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

function tokenEhMarcador(token: string): boolean {
  // "teste" isolado ou "teste" + dígitos ("teste001"). "testes",
  // "testemunha" e "atestado" não são marcadores.
  return token === "teste" || /^teste\d+$/.test(token);
}

/**
 * Marcador explícito em campo identificador curto (nome, número, título):
 * qualquer token "teste"/"testeNNN", o que também cobre "TESTE FICTÍCIO".
 */
export function hasExplicitTestMarker(value: string | null | undefined): boolean {
  if (!value) return false;
  return tokens(value).some(tokenEhMarcador);
}

/**
 * Marcador apenas no início do texto. Usado para campos descritivos longos
 * (objeto do contrato), onde "teste" no meio é linguagem legítima.
 */
export function hasTestMarkerPrefix(value: string | null | undefined): boolean {
  if (!value) return false;
  const [primeiro] = tokens(value);
  return primeiro !== undefined && tokenEhMarcador(primeiro);
}

export type TestSupplierLike = {
  legal_name?: string | null | undefined;
  trade_name?: string | null | undefined;
};

export function isTestSupplier(supplier: TestSupplierLike | null | undefined): boolean {
  if (!supplier) return false;
  return hasExplicitTestMarker(supplier.legal_name) || hasExplicitTestMarker(supplier.trade_name);
}

export type TestContractLike = {
  number?: string | null | undefined;
  object?: string | null | undefined;
  supplier_id?: string | null | undefined;
};

export function isTestContract(
  contract: TestContractLike,
  testSupplierIds?: ReadonlySet<string>,
): boolean {
  if (hasExplicitTestMarker(contract.number)) return true;
  if (hasTestMarkerPrefix(contract.object)) return true;
  return Boolean(contract.supplier_id && testSupplierIds?.has(contract.supplier_id));
}

export type TestProcessLike = {
  number?: string | null | undefined;
  title?: string | null | undefined;
};

export function isTestProcess(process: TestProcessLike): boolean {
  return hasExplicitTestMarker(process.number) || hasTestMarkerPrefix(process.title);
}

export type TestSupplierDocumentLike = {
  title?: string | null | undefined;
  supplier_id?: string | null | undefined;
};

export function isTestSupplierDocument(
  document: TestSupplierDocumentLike,
  testSupplierIds?: ReadonlySet<string>,
): boolean {
  if (hasExplicitTestMarker(document.title)) return true;
  return Boolean(document.supplier_id && testSupplierIds?.has(document.supplier_id));
}

export type TestGeneratedDocumentLike = {
  title?: string | null | undefined;
  supplier_id?: string | null | undefined;
  contract_id?: string | null | undefined;
  process_id?: string | null | undefined;
};

export function isTestGeneratedDocument(
  document: TestGeneratedDocumentLike,
  refs?: {
    testSupplierIds?: ReadonlySet<string>;
    testContractIds?: ReadonlySet<string>;
    testProcessIds?: ReadonlySet<string>;
  },
): boolean {
  if (hasExplicitTestMarker(document.title)) return true;
  if (document.supplier_id && refs?.testSupplierIds?.has(document.supplier_id)) return true;
  if (document.contract_id && refs?.testContractIds?.has(document.contract_id)) return true;
  if (document.process_id && refs?.testProcessIds?.has(document.process_id)) return true;
  return false;
}

/** IDs dos fornecedores de teste de uma coleção carregada. */
export function testSupplierIdSet(
  suppliers: readonly (TestSupplierLike & { id: string })[],
): Set<string> {
  return new Set(suppliers.filter(isTestSupplier).map((supplier) => supplier.id));
}

export type TestDataPartition<T> = {
  /** Registros exibidos com a alternância desligada. */
  visible: T[];
  /** Registros de teste segregados (nunca apagados). */
  testRecords: T[];
  hiddenCount: number;
};

export function partitionTestData<T>(
  items: readonly T[],
  isTest: (item: T) => boolean,
): TestDataPartition<T> {
  const visible: T[] = [];
  const testRecords: T[] = [];
  for (const item of items) {
    if (isTest(item)) testRecords.push(item);
    else visible.push(item);
  }
  return { visible, testRecords, hiddenCount: testRecords.length };
}

/**
 * Coleção que a tela deve usar para contadores, listas e alertas:
 * sem os registros de teste, salvo quando o usuário liga a alternância.
 */
export function visibleTestData<T>(
  items: readonly T[],
  showTestData: boolean,
  isTest: (item: T) => boolean,
): T[] {
  return showTestData ? [...items] : items.filter((item) => !isTest(item));
}
