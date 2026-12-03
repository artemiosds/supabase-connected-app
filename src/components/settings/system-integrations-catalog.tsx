import { Link } from "@tanstack/react-router";
import { ArrowRight, CheckCircle2, Globe, KeyRound } from "lucide-react";
import { Badge } from "@/components/ui/badge";

interface IntegrationCatalogEntry {
  nome: string;
  tipo: "gratuita" | "credencial";
  ondeUsar: string;
  rota: "/fornecedores" | "/processos" | "/contratos" | "/documentos" | "/painel" | "/relatorios";
  resumo: string;
}

const CATALOGO_INTEGRACOES: IntegrationCatalogEntry[] = [
  {
    nome: "Receita Federal (CNPJ + QSA + Simples/MEI)",
    tipo: "gratuita",
    ondeUsar: "Fornecedores → Ficha 360º / Raio-X",
    rota: "/fornecedores",
    resumo: "4 APIs em cascata (MinhaReceita, OpenCNPJ, BrasilAPI, ReceitaWS) sem custo.",
  },
  {
    nome: "Compras.gov.br (Preços, Atas ARP, SICAF & Lei 14.133)",
    tipo: "gratuita",
    ondeUsar: "Processos → Preços / Atas ARP · Fornecedores → Raio-X & SICAF",
    rota: "/processos",
    resumo: "Cotações CATMAT/PDM/CATSER, Atas de Registro de Preços (Carona) e Espelho SICAF.",
  },
  {
    nome: "TCU (Acórdãos, CADIRREG & Calculadora SELIC) + CNJ CNIA",
    tipo: "gratuita",
    ondeUsar: "Painel / Contratos / Processos → Inteligência Pública",
    rota: "/contratos",
    resumo: "Jurisprudência recente, atualização de débito pela SELIC, CADIRREG e CNJ Improbidade.",
  },
  {
    nome: "Tesouro Nacional SICONFI (RREO / RGF) & Transferegov",
    tipo: "gratuita",
    ondeUsar: "Inteligência Pública → SICONFI & Transferegov",
    rota: "/relatorios",
    resumo:
      "Execução orçamentária da Prefeitura, limites LRF de pessoal e Transferências Especiais.",
  },
  {
    nome: "Banco Central (IPCA/INPC/IGP-M/IPC-FIPE & Dólar PTAX)",
    tipo: "gratuita",
    ondeUsar: "Contratos → Calculadora de Reajuste · Inteligência Pública",
    rota: "/contratos",
    resumo: "Apuração automática de reajuste contratual e cotação PTAX oficial do BCB.",
  },
  {
    nome: "BrasilAPI (NCM, CEP/ViaCEP, Feriados & Bancos) + IBGE CNAE",
    tipo: "gratuita",
    ondeUsar: "Fornecedores / Processos / Fiscalização de Contratos",
    rota: "/fornecedores",
    resumo:
      "NCM oficial, endereço por CEP, prazos em dias úteis c/ feriados, bancos e subclasse CNAE.",
  },
  {
    nome: "BPS Saúde (MS), ANVISA Bulário & Querido Diário",
    tipo: "gratuita",
    ondeUsar: "Processos → Pesquisa de Preços · Diários Oficiais",
    rota: "/processos",
    resumo: "Preços hospitalares BPS/MS, referência ANVISA e diários municipais.",
  },
  {
    nome: "Leitor PDF + SHA-256, IE 27 UFs & Parser XML NF-e Local",
    tipo: "gratuita",
    ondeUsar: "Fornecedores → Regularidade · Contratos → Conferir NF-e",
    rota: "/contratos",
    resumo:
      "Extração local de certidões com hash SHA-256 na Capa e conferência de NF-e vs Contrato.",
  },
];

export function SystemIntegrationsCatalog({
  hasFiscalApiKey,
  pncpEnabled,
  govbrEnabled,
  driveEnabled,
}: {
  hasFiscalApiKey: boolean;
  pncpEnabled: boolean;
  govbrEnabled: boolean;
  driveEnabled: boolean;
}) {
  return (
    <div className="space-y-3 rounded-lg border bg-muted/15 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            <Globe className="h-4 w-4 text-primary" aria-hidden />
            Mapa Completo de APIs &amp; Integrações do Primus Gestão
          </h3>
          <p className="text-xs text-muted-foreground">
            As 8 fontes oficiais abaixo já funcionam gratuitamente no sistema. Abaixo desta lista
            ficam apenas os cofres para chaves/credenciais opcionais da Secretaria.
          </p>
        </div>
        <div className="flex flex-wrap gap-1.5 text-[11px]">
          <Badge variant="default" className="gap-1">
            <CheckCircle2 className="h-3 w-3" /> 8 módulos gratuitos ativos
          </Badge>
          <Badge variant="outline" className="gap-1">
            <KeyRound className="h-3 w-3" />{" "}
            {[hasFiscalApiKey, pncpEnabled, govbrEnabled, driveEnabled].filter(Boolean).length}/4
            opcionais ativos
          </Badge>
        </div>
      </div>

      <div className="grid gap-2 sm:grid-cols-2">
        {CATALOGO_INTEGRACOES.map((item) => (
          <div key={item.nome} className="rounded-md border bg-background p-2.5 text-xs">
            <div className="flex items-start justify-between gap-2">
              <span className="font-medium leading-tight">{item.nome}</span>
              <Badge variant="secondary" className="shrink-0 text-[10px]">
                Ativa · Gratuita
              </Badge>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">{item.resumo}</p>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-[10px] font-medium text-muted-foreground">{item.ondeUsar}</span>
              <Link
                to={item.rota}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-primary hover:underline"
              >
                Abrir <ArrowRight className="h-3 w-3" />
              </Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
