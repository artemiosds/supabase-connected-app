// =============================================================================
// redacao-oficial.ts — Padrões do Manual de Redação da Presidência da
// República (3ª edição, 2018) para geração e revisão de documentos oficiais
// =============================================================================

export interface ModeloRedacaoOficial {
  id: string;
  titulo: string;
  descricao: string;
  prompt: string;
}

export const MANUAL_REDACAO_OFICIAL_REGRAS = [
  "Siga o Manual de Redação da Presidência da República (3ª edição, 2018): impessoalidade, clareza, concisão, formalidade e uniformidade.",
  "Evite expressões abolidas ou arcaicas como 'Digníssimo (DD.)', 'Ilustríssimo (Ilmo.)', 'vimos por meio deste', 'tenho a honra/prazer de', 'sem mais para o momento' e 'cordialmente'.",
  "Use 'Excelentíssimo' apenas para Chefes de Poder (Presidente da República, do Congresso e do STF); para demais autoridades, use 'Senhor(a) [Cargo]'.",
  "Aplique exclusivamente os dois fechos oficiais admitidos: 'Respeitosamente,' (para autoridade superior) e 'Atenciosamente,' (para mesma hierarquia ou inferior).",
  "Formate datas por extenso com o dia 1º em ordinal (ex: '1º de dezembro de 2026'), valores por extenso entre parênteses (ex: 'R$ 50.000,00 (cinquenta mil reais)') e siglas por extenso na primeira menção.",
].join(" ");

export const MODELOS_REDACAO_OFICIAL: ModeloRedacaoOficial[] = [
  {
    id: "oficio",
    titulo: "Ofício Padrão (3ª Ed.)",
    descricao: "Comunicação externa/interna oficial seguindo o Padrão Ofício único.",
    prompt:
      "Redija um Ofício oficial seguindo rigorosamente o Padrão Ofício do Manual de Redação da Presidência da República (3ª edição): cabeçalho com identificação do órgão, número do expediente, local e data por extenso, endereçamento sem 'Ilmo./DD.', assunto objetivo, texto direto em voz ativa, e fecho adequado ('Respeitosamente,' ou 'Atenciosamente,').",
  },
  {
    id: "portaria",
    titulo: "Portaria Administrativa",
    descricao: "Designação de fiscal/gestor de contrato, comissão ou ato normativo.",
    prompt:
      "Elabore uma minuta completa de Portaria Administrativa (epígrafe, ementa, preâmbulo com competência legal, corpo articulado com Art. 1º, Art. 2º e cláusula de vigência) para designação de fiscal/gestor ou instauração de procedimento administrativo na Secretaria de Saúde, conforme Lei nº 14.133/2021.",
  },
  {
    id: "despacho",
    titulo: "Despacho Decisório / Encaminhamento",
    descricao: "Tramitação e decisão fundamentada em processo administrativo.",
    prompt:
      "Redija um Despacho Administrativo objetivo (identificação do processo, síntese do expediente, análise sucinta com base legal e determinação clara de encaminhamento ou providência) pronto para revisão e assinatura.",
  },
  {
    id: "nota_tecnica",
    titulo: "Nota Técnica",
    descricao: "Análise técnica fundamentada de preços, habilitação ou execução.",
    prompt:
      "Estruture uma Nota Técnica formal contendo: 1. Assunto/Referência; 2. Contextualização fática; 3. Análise Técnica e Fundamentação Normativa (Lei nº 14.133/2021 / INs aplicáveis); 4. Conclusão e Encaminhamento.",
  },
  {
    id: "parecer",
    titulo: "Manifestação / Parecer Técnico",
    descricao: "Manifestação fundamentada para instrução prévia à decisão superior.",
    prompt:
      "Elabore uma minuta orientativa de Manifestação Técnica (Relatório, Fundamentação Legal com base nos dados do processo/fornecedor e Conclusão objetiva para decisão da autoridade competente), usando [PENDENTE: ...] caso falte algum dado obrigatório.",
  },
  {
    id: "ata",
    titulo: "Ata de Reunião / Sessão",
    descricao: "Registro formal de deliberações, prazos e responsáveis.",
    prompt:
      "Redija uma Ata formal de reunião/sessão administrativa com data por extenso, participantes, pauta tratada, deliberações registradas, responsáveis/prazos e encerramento padrão.",
  },
];
