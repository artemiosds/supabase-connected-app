// Permissões próprias de contratos (Fase 2 das prioridades).
//
// Antes, contratos/aditivos/empenhos eram autorizados pelas permissões
// genéricas de documentos (documents:view/create/update). Cada ação passa a
// ter permissão distinta, no mesmo padrão "modulo:acao" já usado
// (suppliers:*, documents:*). A equivalência abaixo é a regra de migração:
// quem tinha a permissão antiga recebe a nova correspondente, sem excesso e
// sem perda — inclusive papéis personalizados. A migration
// 20261229140000_contract_permissions.sql aplica exatamente esta tabela no
// banco (catálogo, backfill, RLS e RPCs); este arquivo é a fonte no front
// para matriz, fallback pré-migration e testes.

export const CONTRACT_PERMISSION_CODES = [
  "contracts:view",
  "contracts:create",
  "contracts:update",
  "contracts:delete",
  "amendments:create",
  "amendments:update",
  "commitments:create",
  "documents:generate",
  "documents:update",
  "reports:export",
] as const;

export type ContractPermissionCode = (typeof CONTRACT_PERMISSION_CODES)[number];

/**
 * Equivalência com a permissão que autorizava a ação antes da Fase 2.
 * `null` = ação sem permissão anterior: excluir contrato não tinha policy
 * DELETE (negado a todos os papéis municipais); passa a existir só para o
 * administrador. `documents:update` já existia e é mantida, sem renomear.
 */
export const CONTRACT_PERMISSION_LEGACY_EQUIVALENT: Record<ContractPermissionCode, string | null> =
  {
    "contracts:view": "documents:view",
    "contracts:create": "documents:create",
    "contracts:update": "documents:update",
    "contracts:delete": null,
    "amendments:create": "documents:update",
    "amendments:update": "documents:update",
    "commitments:create": "documents:update",
    "documents:generate": "documents:create",
    "documents:update": "documents:update",
    // Exportação era ação de cliente sobre dados já visíveis: quem via, exportava.
    "reports:export": "documents:view",
  };

const SEM_EXCLUIR: ContractPermissionCode[] = CONTRACT_PERMISSION_CODES.filter(
  (code) => code !== "contracts:delete",
);
const SOMENTE_LEITURA: ContractPermissionCode[] = ["contracts:view", "reports:export"];

/**
 * Matriz papéis × permissões de contratos. Papéis atuais preservam o acesso
 * efetivo anterior (ver equivalência); nenhum papel ganha ação nova, exceto
 * o administrador, que recebe tudo — incluindo contracts:delete.
 * Observação registrada: hoje Gestor, Operador, Pregoeiro e Fiscal têm o
 * mesmo alcance em contratos porque todos têm documents:view/create/update;
 * restringir algum deles agora é decisão do administrador na tela de
 * perfis, sem migration. `operador-contratos` é o papel novo, escopado só
 * a contratos/aditivos/empenhos/minutas/exportação (sem fornecedores,
 * usuários, assinatura, aprovação ou modelos).
 */
export const CONTRACT_ROLE_PERMISSIONS: Record<string, ContractPermissionCode[]> = {
  admin: [...CONTRACT_PERMISSION_CODES],
  manager: SEM_EXCLUIR,
  operator: SEM_EXCLUIR,
  viewer: SOMENTE_LEITURA,
  pregoeiro: SEM_EXCLUIR,
  fiscal: SEM_EXCLUIR,
  controle_interno: SOMENTE_LEITURA,
  "controle-interno": SOMENTE_LEITURA,
  "operador-contratos": SEM_EXCLUIR,
};

export type ContractCapabilities = {
  contractsView: boolean;
  contractsCreate: boolean;
  contractsUpdate: boolean;
  contractsDelete: boolean;
  amendmentsCreate: boolean;
  amendmentsUpdate: boolean;
  commitmentsCreate: boolean;
  documentsGenerate: boolean;
  documentsUpdate: boolean;
  reportsExport: boolean;
};

export const NO_CONTRACT_CAPABILITIES: ContractCapabilities = {
  contractsView: false,
  contractsCreate: false,
  contractsUpdate: false,
  contractsDelete: false,
  amendmentsCreate: false,
  amendmentsUpdate: false,
  commitmentsCreate: false,
  documentsGenerate: false,
  documentsUpdate: false,
  reportsExport: false,
};

export function capabilitiesFromPermissionCodes(codes: Iterable<string>): ContractCapabilities {
  const granted = new Set(codes);
  return {
    contractsView: granted.has("contracts:view"),
    contractsCreate: granted.has("contracts:create"),
    contractsUpdate: granted.has("contracts:update"),
    contractsDelete: granted.has("contracts:delete"),
    amendmentsCreate: granted.has("amendments:create"),
    amendmentsUpdate: granted.has("amendments:update"),
    commitmentsCreate: granted.has("commitments:create"),
    documentsGenerate: granted.has("documents:generate"),
    documentsUpdate: granted.has("documents:update"),
    reportsExport: granted.has("reports:export"),
  };
}

export type DocumentCapabilitiesLike = {
  can_view: boolean;
  can_create: boolean;
  can_update: boolean;
};

/**
 * Degradação graciosa sem a migration da Fase 2: enquanto
 * get_contract_capabilities não existe no banco, as capacidades são
 * derivadas das de documentos pela tabela de equivalência — exatamente o
 * comportamento anterior, sem esconder ação que o backend ainda aceita.
 */
export function capabilitiesFromDocumentCapabilities(
  documents: DocumentCapabilitiesLike,
): ContractCapabilities {
  const legacy = new Set<string>();
  if (documents.can_view) legacy.add("documents:view");
  if (documents.can_create) legacy.add("documents:create");
  if (documents.can_update) legacy.add("documents:update");
  const granted = CONTRACT_PERMISSION_CODES.filter((code) => {
    const equivalent = CONTRACT_PERMISSION_LEGACY_EQUIVALENT[code];
    return equivalent !== null && legacy.has(equivalent);
  });
  return capabilitiesFromPermissionCodes(granted);
}
