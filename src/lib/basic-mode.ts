// Modo Básico (Fase 1): camada de uso simples por tarefa sobre o sistema
// completo. Este módulo é puro e testável: decide perfil de navegação, menu
// curto e ações da tela inicial a partir dos papéis e das capacidades reais
// já resolvidas pelo banco (RPCs de capacidades). Esconder item aqui é só
// UX — a autorização final continua no backend (RLS/RPC), e nenhuma rota ou
// função é removida: gestor/administrador seguem com o sistema completo.

import type { ContractCapabilities } from "@/lib/contract-permissions";
import type { ProcessCapabilities } from "@/lib/process-permissions";

export type BasicProfile = "basico" | "gestor" | "completo";

const PAPEIS_GESTOR = new Set(["manager", "pregoeiro", "fiscal"]);

/**
 * Classifica a navegação pelos slugs de papel do vínculo ativo.
 * - `admin` (ou administrador de plataforma): sistema completo.
 * - gestor/pregoeiro/fiscal: entrada simples ampliada (relatórios e
 *   fornecedores a mais que o operador).
 * - operador, consulta, operador-contratos, papel personalizado ou
 *   desconhecido: modo básico. Na dúvida, o caminho simples — quem tem
 *   permissão específica continua alcançando a tela pela busca/URL, e o
 *   backend decide a ação.
 */
export function classifyBasicProfile(
  roleSlugs: readonly string[] | null,
  opts: { isPlatformAdmin?: boolean } = {},
): BasicProfile | null {
  if (opts.isPlatformAdmin) return "completo";
  if (roleSlugs === null) return null; // ainda carregando: não esconder nada
  if (roleSlugs.includes("admin")) return "completo";
  if (roleSlugs.some((slug) => PAPEIS_GESTOR.has(slug))) return "gestor";
  return "basico";
}

export type BasicMenuItem = {
  para: string;
  rotulo: string;
  hash?: string;
};

/** Menu curto do operador (máx. 5) e do gestor (operador + relatórios/fornecedores). */
export function basicMenuItems(profile: BasicProfile): BasicMenuItem[] {
  if (profile === "completo") return [];
  const itens: BasicMenuItem[] = [
    { para: "/painel", rotulo: "Início" },
    { para: "/oficios", rotulo: "Ofícios" },
    { para: "/contratos", rotulo: "Contratos" },
    { para: "/documentos", rotulo: "Documentos" },
    { para: "/pendencias", rotulo: "Minhas pendências" },
  ];
  if (profile === "gestor") {
    itens.push(
      { para: "/processos", rotulo: "Processos" },
      { para: "/fornecedores", rotulo: "Fornecedores" },
      { para: "/relatorios", rotulo: "Relatórios" },
    );
  }
  return itens;
}

/** Rotas alcançáveis pela busca orientada à ação em cada perfil. */
export function basicAllowedRoutes(profile: BasicProfile): string[] | null {
  if (profile === "completo") return null; // sem restrição visual
  // Fluxos guiados por tarefa não entram no menu curto, mas são alcançáveis
  // pela ação da entrada e pela busca (Fase 2: aditivo guiado).
  // Funcionário comum não vê Processos no menu, mas alcança a própria fila
  // ("Minhas demandas") e a nova demanda pela entrada e pela busca.
  return [
    ...new Set([
      ...basicMenuItems(profile).map((item) => item.para),
      "/aditivo-guiado",
      "/processos",
    ]),
  ];
}

export type BasicActionId =
  | "emitir-oficio"
  | "fazer-aditivo"
  | "gerar-documento"
  | "consultar-contrato"
  | "ver-vencimentos"
  | "resolver-pendencias"
  | "cadastrar-fornecedor"
  | "registrar-empenho"
  | "minhas-demandas"
  | "nova-demanda";

export type BasicAction = {
  id: BasicActionId;
  rotulo: string;
  descricao: string;
  para: string;
  search?: Record<string, string | number>;
  hash?: string;
};

export type BasicActionCapabilities = {
  /** documents:create — emitir ofício. null = desconhecido (não esconder). */
  canCreateDocuments: boolean | null;
  /** suppliers:create via get_supplier_capabilities. null = desconhecido. */
  canCreateSuppliers: boolean | null;
  contracts: ContractCapabilities | null;
  /** Permissões próprias de processo (Fase 5). null/ausente = desconhecido. */
  processes?: ProcessCapabilities | null;
  modules: { documentos: boolean; contratos: boolean; fornecedores: boolean; processos?: boolean };
};

const permitido = (valor: boolean | null | undefined) => valor !== false;

/**
 * Ações grandes da tela inicial, somente conforme permissão/módulo.
 * Capacidade desconhecida (carregando/erro) não esconde a ação: quem
 * rejeita de fato é o backend, como no restante do sistema.
 */
export function basicHomeActions(caps: BasicActionCapabilities): BasicAction[] {
  const acoes: BasicAction[] = [];
  const c = caps.contracts;
  if (caps.modules.documentos && permitido(caps.canCreateDocuments)) {
    acoes.push({
      id: "emitir-oficio",
      rotulo: "Emitir ofício",
      descricao: "Pegar número e registrar destinatário e assunto",
      para: "/oficios",
      search: { novo: 1 },
    });
  }
  if (caps.modules.contratos && permitido(c?.amendmentsCreate)) {
    acoes.push({
      id: "fazer-aditivo",
      rotulo: "Fazer aditivo",
      descricao: "Escolher o contrato e informar só o que mudou",
      para: "/aditivo-guiado",
    });
  }
  if (caps.modules.documentos && permitido(c?.documentsGenerate)) {
    acoes.push({
      id: "gerar-documento",
      rotulo: "Gerar documento",
      descricao: "Usar um modelo aprovado com os dados já preenchidos",
      para: "/documentos",
      search: { novo: 1 },
    });
  }
  if (caps.modules.contratos && permitido(c?.contractsView)) {
    acoes.push(
      {
        id: "consultar-contrato",
        rotulo: "Consultar contrato ou saldo",
        descricao: "Buscar por número, fornecedor ou objeto",
        para: "/contratos",
      },
      {
        id: "ver-vencimentos",
        rotulo: "Ver vencimentos",
        descricao: "Contratos vencendo e responsáveis",
        para: "/contratos",
        search: { aba: "renovacoes" },
      },
    );
  }
  if (caps.modules.processos !== false) {
    acoes.push({
      id: "minhas-demandas",
      rotulo: "Minhas demandas",
      descricao: "Processos com você, na etapa atual",
      para: "/processos",
      search: { fila: "comigo" },
    });
    if (permitido(caps.processes?.create)) {
      acoes.push({
        id: "nova-demanda",
        rotulo: "Nova demanda (DFD)",
        descricao: "Começar um processo de contratação pela demanda",
        para: "/processos",
        search: { novo: "dfd" },
      });
    }
  }
  acoes.push({
    id: "resolver-pendencias",
    rotulo: "Resolver pendências",
    descricao: "Tarefas atribuídas a você, uma por vez",
    para: "/pendencias",
  });
  if (caps.modules.fornecedores && permitido(caps.canCreateSuppliers)) {
    acoes.push({
      id: "cadastrar-fornecedor",
      rotulo: "Cadastrar fornecedor",
      descricao: "Consultar o CNPJ e completar o cadastro",
      para: "/fornecedores",
      search: { consulta: "cnpj" },
    });
  }
  if (caps.modules.contratos && permitido(c?.commitmentsCreate)) {
    acoes.push({
      id: "registrar-empenho",
      rotulo: "Registrar empenho",
      descricao: "Lançar o empenho no contrato para o saldo ficar certo",
      para: "/contratos",
    });
  }
  return acoes;
}

/**
 * Ao entrar no modo básico a partir de uma tela fora do menu curto
 * (ex.: Configurações), a pessoa cai no Início básico em vez de ficar
 * numa tela que o menu curto não mostra. Dentro do menu curto, fica
 * onde está. Retorna o destino do redirecionamento, ou null.
 */
export function destinoAoEntrarModoBasico(
  pathname: string,
  profile: BasicProfile = "gestor",
): string | null {
  const rotas = basicAllowedRoutes(profile);
  if (!rotas) return null;
  const dentro = rotas.some((rota) => pathname === rota || pathname.startsWith(`${rota}/`));
  return dentro ? null : "/painel";
}
