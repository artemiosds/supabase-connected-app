// Qualidade de dado contínua (Fase 5 das prioridades).
//
// Fila calculada sob demanda a partir dos registros existentes — não há
// tabela manual de problemas nem estado gravado: corrigir o dado de origem
// e recalcular remove o item da fila. Coleção `null` significa fonte
// indisponível (ex.: migration anterior ainda não aplicada): o tipo
// correspondente não é avaliado e a fonte é listada em
// `fontesIndisponiveis`, em vez de fingir que está tudo certo.
//
// Regra única de prazo sugerido (sugestão operacional, não prazo legal —
// exceto PNCP, cujo limite é o do art. 94 da Lei nº 14.133/2021, calculado
// pelo helper de conformidade existente): dias úteis contados da data do
// cálculo, conforme PRAZO_SUGERIDO_DIAS_UTEIS. Responsável sugerido segue a
// Fase 1: gestor/fiscal vinculados; sem vínculo, a sugestão sobe para a
// Administração da Secretaria (nunca para um nome em texto livre).

import { adicionarDiasUteis } from "@/lib/business-days";
import { dataHojeLocalISO, formatarData, formatarMoeda, MODALIDADES } from "@/lib/contratacao";
import { pendenciaResponsavel } from "@/lib/contract-responsibility";
import { calculateContractFinancialBalance } from "@/lib/contract-financial-balance";
import { calcularQuantidadeConsumida, calcularSaldoDisponivel } from "@/lib/contract-item-balance";
import { avaliarConformidadeHabilitacaoFornecedores } from "@/lib/document-expiry-cockpit-helper";
import { diagnosticarConformidadeContratoPncp } from "@/lib/pncp-compliance-helper";
import { nomeInstrumento, rotuloInstrumento } from "@/lib/direct-document";

export const TIPOS_QUALIDADE_DADOS = [
  "sem_gestor",
  "sem_fiscal",
  "sem_empenho",
  "aditivo_sem_minuta",
  "certidao_vencida",
  "saldo_divergente",
  "sem_publicacao_pncp",
  "vencido_sem_renovacao",
] as const;

export type TipoQualidadeDados = (typeof TIPOS_QUALIDADE_DADOS)[number];

export const ROTULOS_QUALIDADE_DADOS: Record<
  TipoQualidadeDados,
  { titulo: string; descricao: string }
> = {
  sem_gestor: {
    titulo: "Contrato sem gestor vinculado",
    descricao: "Vincular o gestor do contrato a um usuário da Secretaria.",
  },
  sem_fiscal: {
    titulo: "Contrato sem fiscal vinculado",
    descricao: "Vincular o fiscal do contrato a um usuário da Secretaria (art. 117).",
  },
  sem_empenho: {
    titulo: "Contrato sem empenho registrado",
    descricao: "Sem empenho, a base do saldo financeiro está incompleta.",
  },
  aditivo_sem_minuta: {
    titulo: "Aditivo sem minuta vinculada",
    descricao: "Gerar ou vincular a minuta do termo aditivo.",
  },
  certidao_vencida: {
    titulo: "Certidão vencida de fornecedor contratado",
    descricao: "Regularidade fiscal/trabalhista vencida de fornecedor com contrato vigente.",
  },
  saldo_divergente: {
    titulo: "Saldo de itens divergindo do saldo financeiro",
    descricao: "A base de itens não fecha com o valor contratado ou o consumo supera o empenhado.",
  },
  sem_publicacao_pncp: {
    titulo: "Contrato sem publicação no PNCP registrada",
    descricao: "Registrar a publicação no PNCP dentro do prazo do art. 94 da Lei nº 14.133/2021.",
  },
  vencido_sem_renovacao: {
    titulo: "Contrato vencido sem renovação registrada",
    descricao: "Vigência encerrada sem prorrogação nem providência de renovação registrada.",
  },
};

/**
 * Prazo sugerido por tipo, em dias úteis a partir do cálculo.
 * `sem_publicacao_pncp` usa o limite legal calculado, não esta tabela.
 */
export const PRAZO_SUGERIDO_DIAS_UTEIS: Record<TipoQualidadeDados, number> = {
  sem_gestor: 10,
  sem_fiscal: 10,
  sem_empenho: 15,
  aditivo_sem_minuta: 10,
  certidao_vencida: 5,
  saldo_divergente: 15,
  sem_publicacao_pncp: 0,
  vencido_sem_renovacao: 5,
};

export type PapelResponsavelSugerido = "gestor" | "fiscal" | "admin";

export type ResponsavelSugerido = {
  papel: PapelResponsavelSugerido;
  /** Usuário vinculado; null quando a sugestão é a Administração. */
  userId: string | null;
  nome: string;
};

export type AcaoQualidadeDados = {
  kind:
    | "editar_contrato"
    | "registrar_empenho"
    | "gerar_minuta"
    | "abrir_documento"
    | "conferir_saldo"
    | "espelho_pncp"
    | "renovacao"
    | "abrir_contrato";
  label: string;
  /** Quando presente, a ação é um link direto para a tela/fluxo existente. */
  href?: string;
};

export type ItemQualidadeDados = {
  id: string;
  tipo: TipoQualidadeDados;
  titulo: string;
  detalhe: string;
  severidade: "alta" | "media" | "baixa";
  contratoId: string | null;
  contratoNumero: string | null;
  fornecedorId: string | null;
  fornecedorNome: string | null;
  responsavel: ResponsavelSugerido;
  /** YYYY-MM-DD; no PNCP é o limite legal (pode já ter passado). */
  prazoSugerido: string;
  prazoRotulo: string;
  link: { href: string; label: string };
  acao: AcaoQualidadeDados;
};

export type ContratoQualidade = {
  id: string;
  number: string;
  supplier_id: string | null;
  status: string;
  start_date: string;
  end_date: string;
  total_value: number;
  modality: string;
  instrument_type: string;
  manager_user_id: string | null;
  inspector_user_id: string | null;
  manager_name: string | null;
  inspector_name: string | null;
  pncp_control_number?: string | null | undefined;
  pncp_published_at?: string | null | undefined;
};

export type EntradaQualidadeDados = {
  contratos: readonly ContratoQualidade[];
  fornecedores: readonly {
    id: string;
    legal_name?: string | null | undefined;
    trade_name?: string | null | undefined;
  }[];
  /** null = fonte indisponível; aditivo sem minuta e vencido não são avaliados. */
  aditivos:
    | readonly {
        id: string;
        contract_id: string;
        number: string;
        kind: string;
        signed_at: string | null;
        new_end_date: string | null;
        /** Fase 7: rascunho/cancelado não são aditivo formal para a fila. */
        status?: string | null;
        effects?: unknown;
      }[]
    | null;
  /** null = fonte indisponível (vínculo aditivo↔minuta aguardando migration). */
  minutasAditivos: readonly { id: string; amendment_id: string; status: string }[] | null;
  /** null = fonte indisponível (empenhos aguardando migration). */
  empenhos: readonly { contract_id: string; amount: number; status: string }[] | null;
  /** null = fonte indisponível. */
  documentosFornecedor:
    | readonly {
        id: string;
        supplier_id: string;
        document_type?: string | null | undefined;
        expires_at?: string | null | undefined;
      }[]
    | null;
  /** null = fonte indisponível; sem itens/movimentações o saldo não é avaliado. */
  itensContrato:
    | readonly {
        id: string;
        contract_id: string;
        quantity_total: number;
        unit_value: number;
        total_value: number | null;
      }[]
    | null;
  movimentacoesItens:
    readonly { contract_item_id: string; movement_type: string; quantity: number }[] | null;
  /** null = fonte indisponível; a renovação é avaliada só pelos aditivos. */
  providenciasRenovacao: readonly { contract_id: string; started_at: string }[] | null;
  hoje?: Date | undefined;
};

export type ResultadoQualidadeDados = {
  itens: ItemQualidadeDados[];
  grupos: Array<{
    tipo: TipoQualidadeDados;
    titulo: string;
    descricao: string;
    total: number;
    itens: ItemQualidadeDados[];
  }>;
  total: number;
  /** Fontes não avaliadas nesta rodada (degradação graciosa). */
  fontesIndisponiveis: string[];
  calculadoEm: string;
};

const STATUS_INATIVOS = new Set(["encerrado", "cancelado", "rescindido", "arquivado"]);
const TOLERANCIA_CENTAVOS = 1;

const centavos = (valor: number) => Math.round((Number(valor) || 0) * 100);

function responsavelDe(
  contrato: ContratoQualidade,
  preferencia: readonly PapelResponsavelSugerido[],
): ResponsavelSugerido {
  for (const papel of preferencia) {
    if (papel === "gestor" && contrato.manager_user_id) {
      return {
        papel,
        userId: contrato.manager_user_id,
        nome: contrato.manager_name?.trim() || "Gestor vinculado",
      };
    }
    if (papel === "fiscal" && contrato.inspector_user_id) {
      return {
        papel,
        userId: contrato.inspector_user_id,
        nome: contrato.inspector_name?.trim() || "Fiscal vinculado",
      };
    }
  }
  return { papel: "admin", userId: null, nome: "Administração da Secretaria" };
}

function prazoSugerido(
  tipo: TipoQualidadeDados,
  hojeISO: string,
): { data: string; rotulo: string } {
  const dias = PRAZO_SUGERIDO_DIAS_UTEIS[tipo];
  const data = adicionarDiasUteis(hojeISO, dias) ?? hojeISO;
  return {
    data,
    rotulo: `Prazo sugerido: ${formatarData(data)} (${dias} dias úteis)`,
  };
}

const hrefContrato = (id: string) => `/contratos?contrato=${encodeURIComponent(id)}`;

export function calcularQualidadeDados(entrada: EntradaQualidadeDados): ResultadoQualidadeDados {
  const hoje = entrada.hoje ?? new Date();
  const hojeISO = dataHojeLocalISO(hoje);
  const fontesIndisponiveis: string[] = [];
  const itens: ItemQualidadeDados[] = [];

  const nomeFornecedor = new Map(
    entrada.fornecedores.map((fornecedor) => [
      fornecedor.id,
      fornecedor.trade_name?.trim() || fornecedor.legal_name?.trim() || null,
    ]),
  );
  const vigentes = entrada.contratos.filter((contrato) => contrato.status === "vigente");
  const contratoPorId = new Map(entrada.contratos.map((contrato) => [contrato.id, contrato]));

  const base = (contrato: ContratoQualidade) => ({
    contratoId: contrato.id,
    contratoNumero: contrato.number,
    fornecedorId: contrato.supplier_id,
    fornecedorNome: contrato.supplier_id
      ? (nomeFornecedor.get(contrato.supplier_id) ?? null)
      : null,
    link: {
      href: hrefContrato(contrato.id),
      label: rotuloInstrumento(contrato.instrument_type, contrato.number, true),
    },
  });

  // --- Responsável (Fase 1) -------------------------------------------------
  for (const contrato of vigentes) {
    const pendencia = pendenciaResponsavel(contrato);
    if (pendencia.semGestorVinculado) {
      const prazo = prazoSugerido("sem_gestor", hojeISO);
      itens.push({
        id: `sem_gestor:${contrato.id}`,
        tipo: "sem_gestor",
        titulo: `${rotuloInstrumento(contrato.instrument_type, contrato.number, true)} sem gestor vinculado`,
        detalhe: contrato.manager_name?.trim()
          ? "Há um nome de gestor em texto livre, ainda sem vínculo com um usuário."
          : "Nenhum gestor foi vinculado a este contrato.",
        severidade: pendencia.orfao ? "alta" : "media",
        ...base(contrato),
        responsavel: responsavelDe(contrato, ["admin"]),
        prazoSugerido: prazo.data,
        prazoRotulo: prazo.rotulo,
        acao: {
          kind: "editar_contrato",
          label: "Vincular gestor",
          href: `${hrefContrato(contrato.id)}&corrigir=gestor`,
        },
      });
    }
    if (pendencia.semFiscalVinculado) {
      const prazo = prazoSugerido("sem_fiscal", hojeISO);
      itens.push({
        id: `sem_fiscal:${contrato.id}`,
        tipo: "sem_fiscal",
        titulo: `${rotuloInstrumento(contrato.instrument_type, contrato.number, true)} sem fiscal vinculado`,
        detalhe: contrato.inspector_name?.trim()
          ? "Há um nome de fiscal em texto livre, ainda sem vínculo com um usuário."
          : "Nenhum fiscal foi vinculado a este contrato.",
        severidade: pendencia.orfao ? "alta" : "media",
        ...base(contrato),
        responsavel: responsavelDe(contrato, ["gestor", "admin"]),
        prazoSugerido: prazo.data,
        prazoRotulo: prazo.rotulo,
        acao: {
          kind: "editar_contrato",
          label: "Vincular fiscal",
          href: `${hrefContrato(contrato.id)}&corrigir=fiscal`,
        },
      });
    }
  }

  // --- Empenhos (base do saldo financeiro) ----------------------------------
  const empenhosPorContrato = new Map<string, Array<{ amount: number; status: string }>>();
  if (entrada.empenhos === null) {
    fontesIndisponiveis.push("empenhos (contrato sem empenho e saldo não avaliados)");
  } else {
    for (const empenho of entrada.empenhos) {
      const lista = empenhosPorContrato.get(empenho.contract_id) ?? [];
      lista.push(empenho);
      empenhosPorContrato.set(empenho.contract_id, lista);
    }
    for (const contrato of vigentes) {
      if (contrato.start_date > hojeISO) continue;
      if ((empenhosPorContrato.get(contrato.id) ?? []).length > 0) continue;
      const prazo = prazoSugerido("sem_empenho", hojeISO);
      itens.push({
        id: `sem_empenho:${contrato.id}`,
        tipo: "sem_empenho",
        titulo: `${rotuloInstrumento(contrato.instrument_type, contrato.number, true)} sem empenho registrado`,
        detalhe: `Valor contratado de ${formatarMoeda(Number(contrato.total_value))} sem empenho na base: o saldo financeiro fica incompleto.`,
        severidade: "media",
        ...base(contrato),
        responsavel: responsavelDe(contrato, ["gestor", "fiscal", "admin"]),
        prazoSugerido: prazo.data,
        prazoRotulo: prazo.rotulo,
        acao: {
          kind: "registrar_empenho",
          label: "Registrar empenho",
          href: `${hrefContrato(contrato.id)}&corrigir=empenho`,
        },
      });
    }
  }

  // --- Aditivo sem minuta ----------------------------------------------------
  if (entrada.aditivos === null) {
    fontesIndisponiveis.push("aditivos/minutas (aditivo sem minuta e renovação não avaliados)");
  } else if (entrada.minutasAditivos === null) {
    fontesIndisponiveis.push("minutas de aditivos (vínculo aditivo↔minuta indisponível)");
  } else {
    const aditivosComMinuta = new Set(
      entrada.minutasAditivos
        .filter((minuta) => minuta.status !== "cancelled")
        .map((minuta) => minuta.amendment_id),
    );
    for (const aditivo of entrada.aditivos) {
      if (aditivo.status && aditivo.status !== "formalizado") continue;
      const contrato = contratoPorId.get(aditivo.contract_id);
      if (!contrato || STATUS_INATIVOS.has(contrato.status)) continue;
      if (aditivosComMinuta.has(aditivo.id)) continue;
      const prazo = prazoSugerido("aditivo_sem_minuta", hojeISO);
      itens.push({
        id: `aditivo_sem_minuta:${aditivo.id}`,
        tipo: "aditivo_sem_minuta",
        titulo: `Aditivo ${aditivo.number} sem minuta vinculada`,
        detalhe: `Termo do contrato nº ${contrato.number}, assinado em ${aditivo.signed_at ? formatarData(aditivo.signed_at) : "data não registrada"}, ainda sem minuta gerada ou vinculada.`,
        severidade: "media",
        ...base(contrato),
        responsavel: responsavelDe(contrato, ["gestor", "fiscal", "admin"]),
        prazoSugerido: prazo.data,
        prazoRotulo: prazo.rotulo,
        acao: {
          kind: "gerar_minuta",
          label: "Gerar minuta deste aditivo",
          href: `/documentos?aditivo=${encodeURIComponent(aditivo.id)}&contrato=${encodeURIComponent(contrato.id)}`,
        },
      });
    }
  }

  // --- Certidão vencida (fornecedor com contrato vigente) -------------------
  if (entrada.documentosFornecedor === null) {
    fontesIndisponiveis.push("certidões de fornecedores");
  } else {
    const contratosPorFornecedor = new Map<string, ContratoQualidade[]>();
    for (const contrato of vigentes) {
      if (!contrato.supplier_id) continue;
      const lista = contratosPorFornecedor.get(contrato.supplier_id) ?? [];
      lista.push(contrato);
      contratosPorFornecedor.set(contrato.supplier_id, lista);
    }
    const fornecedoresContratados = entrada.fornecedores.filter((fornecedor) =>
      contratosPorFornecedor.has(fornecedor.id),
    );
    const fichas = avaliarConformidadeHabilitacaoFornecedores({
      fornecedores: fornecedoresContratados,
      documentosFornecedor: [...entrada.documentosFornecedor],
      hoje,
    });
    for (const ficha of fichas) {
      const contratos = [...(contratosPorFornecedor.get(ficha.fornecedorId) ?? [])].sort((a, b) =>
        a.end_date.localeCompare(b.end_date),
      );
      const contrato = contratos[0];
      if (!contrato) continue;
      for (const certidao of ficha.certidoes) {
        if (certidao.status !== "vencida") continue;
        const prazo = prazoSugerido("certidao_vencida", hojeISO);
        itens.push({
          id: `certidao_vencida:${ficha.fornecedorId}:${certidao.tipo}`,
          tipo: "certidao_vencida",
          titulo: `${certidao.rotulo} vencida — ${ficha.fornecedorNome}`,
          detalhe: `Validade encerrada em ${formatarData(certidao.expiresAt)}; fornecedor com ${contratos.length} contrato(s) vigente(s), entre eles o nº ${contrato.number}.`,
          severidade: "alta",
          ...base(contrato),
          fornecedorId: ficha.fornecedorId,
          fornecedorNome: ficha.fornecedorNome,
          responsavel: responsavelDe(contrato, ["fiscal", "gestor", "admin"]),
          prazoSugerido: prazo.data,
          prazoRotulo: prazo.rotulo,
          acao: {
            kind: "abrir_documento",
            label: "Abrir ficha do fornecedor",
            href: `/fornecedores?fornecedor=${encodeURIComponent(ficha.fornecedorId)}&ficha=1`,
          },
        });
      }
    }
  }

  // --- Saldo de itens × saldo financeiro ------------------------------------
  // Empenho antecede o consumo, então saldo financeiro e saldo restante de
  // itens não precisam ser iguais no dia a dia. A divergência sinalizada é a
  // que não se explica pelo fluxo: a base itemizada não fecha com o valor
  // contratado, ou o valor já consumido supera o valor empenhado ativo.
  if (entrada.itensContrato === null || entrada.movimentacoesItens === null) {
    fontesIndisponiveis.push("itens/movimentações de contrato (saldo de itens não avaliado)");
  } else if (entrada.empenhos !== null) {
    const itensPorContrato = new Map<string, Array<(typeof entrada.itensContrato)[number]>>();
    for (const item of entrada.itensContrato) {
      const lista = itensPorContrato.get(item.contract_id) ?? [];
      lista.push(item);
      itensPorContrato.set(item.contract_id, lista);
    }
    const movimentacoesPorItem = new Map<
      string,
      Array<{ movement_type: string; quantity: number }>
    >();
    for (const movimentacao of entrada.movimentacoesItens) {
      const lista = movimentacoesPorItem.get(movimentacao.contract_item_id) ?? [];
      lista.push(movimentacao);
      movimentacoesPorItem.set(movimentacao.contract_item_id, lista);
    }
    for (const contrato of vigentes) {
      const itensContrato = itensPorContrato.get(contrato.id) ?? [];
      if (itensContrato.length === 0) continue;
      const empenhos = empenhosPorContrato.get(contrato.id) ?? [];
      const saldo = calculateContractFinancialBalance({
        currentContractValue: Number(contrato.total_value),
        commitments: empenhos,
        items: itensContrato.map((item) => ({
          total_value: item.total_value ?? item.quantity_total * item.unit_value,
        })),
      });
      let saldoItensCentavos = 0;
      let consumidoCentavos = 0;
      for (const item of itensContrato) {
        const movimentacoes = movimentacoesPorItem.get(item.id) ?? [];
        saldoItensCentavos += centavos(
          calcularSaldoDisponivel(Number(item.quantity_total), movimentacoes) *
            Number(item.unit_value),
        );
        consumidoCentavos += centavos(
          Math.max(0, calcularQuantidadeConsumida(movimentacoes)) * Number(item.unit_value),
        );
      }
      const diferencaBaseCentavos = centavos(saldo.itemBalanceDifference);
      const baseDivergente = Math.abs(diferencaBaseCentavos) > TOLERANCIA_CENTAVOS;
      const consumoAcimaDoEmpenho =
        saldo.hasCommitmentBase &&
        consumidoCentavos - centavos(saldo.committedValue) > TOLERANCIA_CENTAVOS;
      if (!baseDivergente && !consumoAcimaDoEmpenho) continue;
      const motivos: string[] = [];
      if (baseDivergente) {
        motivos.push(
          `itens somam ${formatarMoeda(saldo.itemizedValue)} para um valor contratado de ${formatarMoeda(saldo.contractedValue)} (diferença de ${formatarMoeda(Math.abs(saldo.itemBalanceDifference))})`,
        );
      }
      if (consumoAcimaDoEmpenho) {
        motivos.push(
          `consumo registrado de ${formatarMoeda(consumidoCentavos / 100)} acima do empenhado ativo de ${formatarMoeda(saldo.committedValue)}`,
        );
      }
      const prazo = prazoSugerido("saldo_divergente", hojeISO);
      itens.push({
        id: `saldo_divergente:${contrato.id}`,
        tipo: "saldo_divergente",
        titulo: `Saldo divergente na ${nomeInstrumento(contrato.instrument_type)} nº ${contrato.number}`,
        detalhe: `Saldo restante de itens de ${formatarMoeda(saldoItensCentavos / 100)}${
          saldo.availableValue === null
            ? "; saldo financeiro sem base de empenhos"
            : ` e saldo financeiro de ${formatarMoeda(saldo.availableValue)}`
        }: ${motivos.join("; ")}.`,
        severidade: consumoAcimaDoEmpenho ? "alta" : "media",
        ...base(contrato),
        responsavel: responsavelDe(contrato, ["fiscal", "gestor", "admin"]),
        prazoSugerido: prazo.data,
        prazoRotulo: prazo.rotulo,
        acao: {
          kind: "conferir_saldo",
          label: "Conferir saldo e itens",
          href: `${hrefContrato(contrato.id)}&corrigir=saldo`,
        },
      });
    }
  }

  // --- Publicação no PNCP -----------------------------------------------------
  for (const contrato of vigentes) {
    if (contrato.start_date > hojeISO) continue;
    const diagnostico = diagnosticarConformidadeContratoPncp({
      contratoId: contrato.id,
      contratoNumero: contrato.number,
      modalidade: MODALIDADES[contrato.modality] ?? contrato.modality,
      instrumentoTipo: contrato.instrument_type,
      dataAssinatura: contrato.start_date,
      numeroControlePncp: contrato.pncp_control_number,
      dataPublicacaoPncp: contrato.pncp_published_at,
      dataReferenciaISO: hojeISO,
    });
    if (diagnostico.status === "publicado" || diagnostico.status === "nao_iniciado") continue;
    const limite = diagnostico.dataLimitePublicacao ?? hojeISO;
    itens.push({
      id: `sem_publicacao_pncp:${contrato.id}`,
      tipo: "sem_publicacao_pncp",
      titulo: `${rotuloInstrumento(contrato.instrument_type, contrato.number, true)} sem publicação no PNCP registrada`,
      detalhe: diagnostico.mensagem,
      severidade:
        diagnostico.status === "atrasado_critico"
          ? "alta"
          : diagnostico.status === "atencao_prazo"
            ? "media"
            : "baixa",
      ...base(contrato),
      responsavel: responsavelDe(contrato, ["gestor", "fiscal", "admin"]),
      prazoSugerido: limite,
      prazoRotulo: `Limite legal (art. 94): ${formatarData(limite)}`,
      acao: {
        kind: "espelho_pncp",
        label: "Registrar publicação no PNCP",
        href: `${hrefContrato(contrato.id)}&corrigir=pncp`,
      },
    });
  }

  // --- Vencido sem renovação registrada ---------------------------------------
  if (entrada.providenciasRenovacao === null) {
    fontesIndisponiveis.push(
      "providências de renovação (vencidos avaliados só pelos aditivos de prorrogação)",
    );
  }
  const prorrogacoesPorContrato = new Map<string, string[]>();
  for (const aditivo of entrada.aditivos ?? []) {
    if (aditivo.status && aditivo.status !== "formalizado") continue;
    const novaVigencia =
      aditivo.new_end_date ??
      (Array.isArray(aditivo.effects)
        ? ((
            aditivo.effects.find(
              (efeito) =>
                efeito &&
                typeof efeito === "object" &&
                (efeito as Record<string, unknown>)["kind"] === "prorrogacao",
            ) as Record<string, unknown> | undefined
          )?.["new_end_date"] as string | undefined)
        : undefined);
    if (!novaVigencia || (aditivo.kind !== "prorrogacao" && aditivo.kind !== "composto")) continue;
    const lista = prorrogacoesPorContrato.get(aditivo.contract_id) ?? [];
    lista.push(novaVigencia);
    prorrogacoesPorContrato.set(aditivo.contract_id, lista);
  }
  const providenciasPorContrato = new Map<string, string[]>();
  for (const providencia of entrada.providenciasRenovacao ?? []) {
    const lista = providenciasPorContrato.get(providencia.contract_id) ?? [];
    lista.push(providencia.started_at.slice(0, 10));
    providenciasPorContrato.set(providencia.contract_id, lista);
  }
  for (const contrato of entrada.aditivos === null ? [] : vigentes) {
    if (contrato.end_date >= hojeISO) continue;
    const prorrogado = (prorrogacoesPorContrato.get(contrato.id) ?? []).some(
      (novaData) => novaData >= hojeISO,
    );
    if (prorrogado) continue;
    // Providência aberta na janela de planejamento (180 dias antes do fim
    // em diante) conta como renovação registrada em andamento.
    const janelaInicio = new Date(`${contrato.end_date}T00:00:00Z`);
    janelaInicio.setUTCDate(janelaInicio.getUTCDate() - 180);
    const janelaISO = janelaInicio.toISOString().slice(0, 10);
    const emAndamento = (providenciasPorContrato.get(contrato.id) ?? []).some(
      (inicio) => inicio >= janelaISO,
    );
    if (emAndamento) continue;
    const prazo = prazoSugerido("vencido_sem_renovacao", hojeISO);
    itens.push({
      id: `vencido_sem_renovacao:${contrato.id}`,
      tipo: "vencido_sem_renovacao",
      titulo: `${rotuloInstrumento(contrato.instrument_type, contrato.number, true)} vencido sem renovação registrada`,
      detalhe: `Vigência encerrada em ${formatarData(contrato.end_date)}, sem prorrogação nem providência de renovação registrada.`,
      severidade: "alta",
      ...base(contrato),
      responsavel: responsavelDe(contrato, ["gestor", "fiscal", "admin"]),
      prazoSugerido: prazo.data,
      prazoRotulo: prazo.rotulo,
      acao: {
        kind: "renovacao",
        label: "Abrir central de renovações",
        href: `${hrefContrato(contrato.id)}&renovacao=1`,
      },
    });
  }

  const ordemSeveridade = { alta: 0, media: 1, baixa: 2 } as const;
  itens.sort(
    (a, b) =>
      ordemSeveridade[a.severidade] - ordemSeveridade[b.severidade] ||
      a.prazoSugerido.localeCompare(b.prazoSugerido) ||
      a.titulo.localeCompare(b.titulo, "pt-BR"),
  );

  return {
    itens,
    grupos: TIPOS_QUALIDADE_DADOS.map((tipo) => ({
      tipo,
      titulo: ROTULOS_QUALIDADE_DADOS[tipo].titulo,
      descricao: ROTULOS_QUALIDADE_DADOS[tipo].descricao,
      total: itens.filter((item) => item.tipo === tipo).length,
      itens: itens.filter((item) => item.tipo === tipo),
    })).filter((grupo) => grupo.total > 0),
    total: itens.length,
    fontesIndisponiveis,
    calculadoEm: hojeISO,
  };
}

/**
 * Recorte do painel do responsável: só o que está sob a responsabilidade do
 * usuário (gestor/fiscal vinculado); itens da Administração só aparecem para
 * quem administra — sem notificar todos.
 */
export function filtrarQualidadeParaUsuario(
  itens: readonly ItemQualidadeDados[],
  userId: string | null | undefined,
  ehAdmin: boolean,
): ItemQualidadeDados[] {
  return itens.filter(
    (item) =>
      (userId != null && item.responsavel.userId === userId) ||
      (ehAdmin && item.responsavel.papel === "admin"),
  );
}
