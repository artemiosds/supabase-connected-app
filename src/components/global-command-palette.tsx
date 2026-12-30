import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  BarChart3,
  Building2,
  CalendarClock,
  ClipboardList,
  FilePlus2,
  FileText,
  LayoutDashboard,
  MailPlus,
  ListTree,
  Loader2,
  Plus,
  ScrollText,
  Settings,
  Truck,
  Users,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { useTenant } from "@/hooks/use-tenant";
import { useCommandRecords } from "@/hooks/use-command-records";
import { prepareSupplier } from "@/lib/supplier-prefill";
import { formatarCnpj, normalizarCnpj, validarCnpj } from "@/lib/cnpj";

type RotaComando =
  | "/painel"
  | "/pendencias"
  | "/aditivo-guiado"
  | "/processos"
  | "/contratos"
  | "/fornecedores"
  | "/pca"
  | "/documentos"
  | "/oficios"
  | "/relatorios"
  | "/fluxos"
  | "/organizacoes"
  | "/historico"
  | "/usuarios"
  | "/configuracoes";

interface Comando {
  rotulo: string;
  rota: RotaComando;
  icone: LucideIcon;
  palavras: string[];
}

const centrais = [
  { aba: "aditivos", nome: "Central de aditivos", termo: "apostilamento" },
  { aba: "renovacoes", nome: "Central de renovações", termo: "renovacoes" },
  { aba: "fiscalizacao", nome: "Fiscalização de contratos", termo: "fiscalizacao" },
] as const;

const navegacao: Comando[] = [
  { rotulo: "Painel", rota: "/painel", icone: LayoutDashboard, palavras: ["dashboard", "inicio"] },
  {
    rotulo: "Minhas pendências",
    rota: "/pendencias",
    icone: ClipboardList,
    palavras: ["pendencias", "tarefas", "central de tarefas", "obrigacoes", "prazos"],
  },
  {
    rotulo: "Fazer aditivo",
    rota: "/aditivo-guiado",
    icone: ScrollText,
    palavras: [
      "aditivo guiado",
      "fazer aditivo",
      "aditivo",
      "prorrogacao",
      "acrescimo",
      "supressao",
      "reajuste",
      "termo",
    ],
  },
  {
    rotulo: "Processos de contratação",
    rota: "/processos",
    icone: Workflow,
    palavras: ["compras", "licitacao", "dispensa", "pregao"],
  },
  {
    rotulo: "Contratos e Atas",
    rota: "/contratos",
    icone: ScrollText,
    palavras: ["aditivos", "renovacoes", "fiscalizacao"],
  },
  {
    rotulo: "Fornecedores",
    rota: "/fornecedores",
    icone: Truck,
    palavras: ["empresas", "cnpj", "cadastro"],
  },
  {
    rotulo: "Plano Anual (PCA)",
    rota: "/pca",
    icone: CalendarClock,
    palavras: ["planejamento", "dfd"],
  },
  {
    rotulo: "Documentos",
    rota: "/documentos",
    icone: FileText,
    palavras: ["certidoes", "validade", "alertas"],
  },
  {
    rotulo: "Ofícios",
    rota: "/oficios",
    icone: MailPlus,
    palavras: ["oficio", "expedidos", "numeracao"],
  },
  {
    rotulo: "Relatórios & BI",
    rota: "/relatorios",
    icone: BarChart3,
    palavras: ["bi", "indicadores", "estatisticas"],
  },
  {
    rotulo: "Fluxos personalizados",
    rota: "/fluxos",
    icone: ListTree,
    palavras: ["etapas", "workflow"],
  },
  {
    rotulo: "Organizações",
    rota: "/organizacoes",
    icone: Building2,
    palavras: ["organizacao", "secretaria"],
  },
  {
    rotulo: "Usuários e permissões",
    rota: "/usuarios",
    icone: Users,
    palavras: ["equipe", "acesso", "perfis"],
  },
  {
    rotulo: "Histórico e auditoria",
    rota: "/historico",
    icone: CalendarClock,
    palavras: ["auditoria", "historico"],
  },
  {
    rotulo: "Configurações",
    rota: "/configuracoes",
    icone: Settings,
    palavras: ["preferencias", "ajustes"],
  },
];

const acoes: Comando[] = [
  {
    rotulo: "Minhas demandas",
    rota: "/processos",
    icone: ClipboardList,
    palavras: ["minhas demandas", "meus processos", "fila", "comigo", "demandas"],
  },
  {
    rotulo: "Nova demanda (DFD)",
    rota: "/processos",
    icone: FilePlus2,
    palavras: ["nova demanda", "dfd", "demanda", "novo processo", "criar processo"],
  },
  {
    rotulo: "Novo Processo de Compra",
    rota: "/processos",
    icone: Plus,
    palavras: ["criar", "contratacao", "novo processo"],
  },
  {
    rotulo: "Novo Contrato / Ata",
    rota: "/contratos",
    icone: Plus,
    palavras: ["criar", "cadastro", "nova ata"],
  },
  {
    rotulo: "Emitir ofício",
    rota: "/oficios",
    icone: MailPlus,
    palavras: [
      "emitir ofício",
      "emitir oficio",
      "novo ofício",
      "pegar número",
      "pegar numero",
      "numeração",
      "numeracao",
      "ofício",
      "oficio",
    ],
  },
  {
    rotulo: "Gerar documento",
    rota: "/documentos",
    icone: FilePlus2,
    palavras: ["gerar documento", "novo documento", "modelo aprovado", "minuta", "documento"],
  },
  {
    rotulo: "Cadastrar Fornecedor",
    rota: "/fornecedores",
    icone: Plus,
    palavras: ["criar", "novo fornecedor", "cnpj"],
  },
];

const statusLabels: Record<string, string> = {
  em_andamento: "Em andamento",
  concluido: "Concluído",
  arquivado: "Arquivado",
  vigente: "Vigente",
  encerrado: "Encerrado",
  rescindido: "Rescindido",
  suspenso: "Suspenso",
  active: "Ativo",
  inactive: "Inativo",
};

interface GlobalCommandPaletteProps {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  rotasPermitidas?: readonly string[];
  acoesPermitidas?: boolean;
  /** Alternância modo básico/sistema completo (gestor/admin), achável na busca. */
  alternanciaModoBasico?: { rotulo: string; onSelect: () => void } | undefined;
}

export function GlobalCommandPalette({
  aberto,
  onOpenChange,
  rotasPermitidas,
  acoesPermitidas = true,
  alternanciaModoBasico,
}: GlobalCommandPaletteProps) {
  const navigate = useNavigate();
  const { selecionado, loading } = useTenant();
  const [busca, setBusca] = useState("");
  const rotaPermitida = (rota: RotaComando) =>
    rotasPermitidas === undefined || rotasPermitidas.includes(rota);
  const permitido = (comando: Comando) => rotaPermitida(comando.rota);

  useEffect(() => {
    if (!aberto) setBusca("");
  }, [aberto]);

  const buscaCurta =
    busca.trim().length === 1 &&
    !loading &&
    Boolean(selecionado) &&
    (rotaPermitida("/processos") ||
      rotaPermitida("/contratos") ||
      rotaPermitida("/documentos") ||
      rotaPermitida("/fornecedores"));
  const { registros, carregando, erro } = useCommandRecords({
    aberto: aberto && !buscaCurta,
    tenantId: loading ? undefined : selecionado?.id,
    busca,
    documentos: rotaPermitida("/documentos"),
    processos: rotaPermitida("/processos"),
    contratos: rotaPermitida("/contratos"),
    fornecedores: rotaPermitida("/fornecedores"),
  });

  function selecionarRegistro(
    tipo: "processo" | "contrato" | "fornecedor" | "documento",
    id: string,
  ) {
    onOpenChange(false);
    if (tipo === "documento") {
      void navigate({ to: "/documentos", search: { documento: id } });
    } else if (tipo === "processo") {
      void navigate({ to: "/processos", search: { processo: id } });
    } else if (tipo === "contrato") {
      void navigate({ to: "/contratos", search: { contrato: id } });
    } else {
      void navigate({ to: "/fornecedores", search: { fornecedor: id } });
    }
  }

  function selecionar(rota: RotaComando, acao: boolean, rotulo?: string) {
    if (!rotaPermitida(rota) || (acao && !acoesPermitidas)) return;
    onOpenChange(false);
    if (acao && selecionado && !loading) {
      if (rota === "/processos") {
        void navigate({
          to: "/processos",
          search: rotulo === "Minhas demandas" ? { fila: "comigo" } : { novo: "dfd" },
        });
        return;
      }
      if (rota === "/contratos") {
        void navigate({ to: "/contratos", search: { novo: 1 } });
        return;
      }
      if (rota === "/oficios") {
        void navigate({ to: "/oficios", search: { novo: "1" } });
        return;
      }
      if (rota === "/documentos") {
        void navigate({ to: "/documentos", search: { novo: "1" } });
        return;
      }
      if (rota === "/fornecedores") {
        void navigate({ to: "/fornecedores", search: { consulta: "cnpj" } });
        return;
      }
    }
    void navigate({ to: rota });
  }

  function renderizarComando(comando: Comando, acao = false) {
    const Icone = comando.icone;
    return (
      <CommandItem
        key={comando.rotulo}
        value={comando.rotulo}
        keywords={[
          comando.rotulo.normalize("NFD").replace(/\p{Diacritic}/gu, ""),
          ...comando.palavras,
        ]}
        onSelect={() => selecionar(comando.rota, acao, comando.rotulo)}
      >
        <Icone aria-hidden />
        <span className="min-w-0 flex-1">{comando.rotulo}</span>
        {acao && (
          <span className="text-xs text-muted-foreground">
            {selecionado && !loading ? "Abrir formulário" : "Abrir módulo"}
          </span>
        )}
      </CommandItem>
    );
  }

  const cnpj = normalizarCnpj(busca);
  const oferecerCadastro =
    acoesPermitidas &&
    rotaPermitida("/fornecedores") &&
    selecionado &&
    !loading &&
    !carregando &&
    !erro &&
    validarCnpj(cnpj) &&
    !registros.fornecedores.some((row) => normalizarCnpj(row.cnpj) === cnpj);
  const telasVisiveis = navegacao.filter(permitido);
  const acoesVisiveis = acoesPermitidas ? acoes.filter(permitido) : [];

  return (
    <CommandDialog open={aberto} onOpenChange={onOpenChange} label="Buscar telas ou ações">
      <DialogTitle className="sr-only">Paleta de comandos</DialogTitle>
      <DialogDescription className="sr-only">
        Busque uma tela ou ação rápida disponível na organização selecionada.
      </DialogDescription>
      <CommandInput
        aria-label="Buscar telas ou ações"
        placeholder="Buscar telas, ações, documentos ou registros"
        className="pr-8 text-base sm:text-sm"
        maxLength={160}
        value={busca}
        onValueChange={setBusca}
      />
      <CommandList className="max-h-[min(55dvh,420px)] overscroll-contain">
        {!carregando && !erro && !buscaCurta && (
          <CommandEmpty>Nenhum resultado encontrado.</CommandEmpty>
        )}
        {oferecerCadastro && selecionado && (
          <CommandGroup heading="Cadastro rápido">
            <CommandItem
              value={"Cadastrar " + busca.trim()}
              onSelect={() => {
                const preenchimento = prepareSupplier(selecionado.id, cnpj);
                if (!preenchimento) return;
                onOpenChange(false);
                void navigate({
                  to: "/fornecedores",
                  search: { consulta: "cnpj", preenchimento },
                });
              }}
            >
              <Plus aria-hidden />
              Cadastrar fornecedor com {formatarCnpj(cnpj)}
            </CommandItem>
          </CommandGroup>
        )}
        {telasVisiveis.length > 0 && (
          <CommandGroup heading="Navegação rápida">
            {telasVisiveis.map((comando) => renderizarComando(comando))}
          </CommandGroup>
        )}
        {acoesVisiveis.length > 0 && (
          <CommandGroup heading="Ações Rápidas">
            {acoesVisiveis.map((comando) => renderizarComando(comando, true))}
          </CommandGroup>
        )}
        {alternanciaModoBasico && (
          <CommandGroup heading="Modo de uso">
            <CommandItem
              value={alternanciaModoBasico.rotulo}
              keywords={[
                "modo basico",
                "modo básico",
                "sistema completo",
                "entrada simples",
                "menu curto",
              ]}
              onSelect={() => {
                onOpenChange(false);
                alternanciaModoBasico.onSelect();
              }}
            >
              <LayoutDashboard aria-hidden />
              {alternanciaModoBasico.rotulo}
            </CommandItem>
          </CommandGroup>
        )}
        {selecionado && !loading && rotaPermitida("/contratos") && (
          <CommandGroup heading="Centrais de contratos">
            {centrais.map(({ aba, nome, termo }) => (
              <CommandItem
                key={aba}
                value={nome}
                keywords={[termo]}
                onSelect={() => {
                  onOpenChange(false);
                  void navigate({ to: "/contratos", search: { aba } });
                }}
              >
                <ScrollText aria-hidden />
                {nome}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {registros.documentos.length > 0 && (
          <CommandGroup heading="Documentos gerados">
            {registros.documentos.map((doc) => (
              <CommandItem
                key={doc.id}
                value={"documento-" + doc.id}
                keywords={[doc.title, doc.document_type, busca.trim()]}
                onSelect={() => selecionarRegistro("documento", doc.id)}
              >
                <FileText aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{doc.title}</p>
                  <p className="text-xs text-muted-foreground">{doc.document_type}</p>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {registros.processos.length > 0 && (
          <CommandGroup heading="Processos">
            {registros.processos.map((processo) => (
              <CommandItem
                key={processo.id}
                value={"processo-" + processo.id}
                keywords={[processo.number, processo.title, busca.trim()]}
                onSelect={() => selecionarRegistro("processo", processo.id)}
              >
                <Workflow aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{processo.number}</span>
                    <Badge variant="secondary">
                      {statusLabels[processo.status] ?? processo.status}
                    </Badge>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{processo.title}</p>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {registros.contratos.length > 0 && (
          <CommandGroup heading="Contratos e Atas">
            {registros.contratos.map((contrato) => (
              <CommandItem
                key={contrato.id}
                value={"contrato-" + contrato.id}
                keywords={[contrato.number, contrato.object, busca.trim()]}
                onSelect={() => selecionarRegistro("contrato", contrato.id)}
              >
                <ScrollText aria-hidden />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{contrato.number}</span>
                    <Badge variant="secondary">
                      {statusLabels[contrato.status] ?? contrato.status}
                    </Badge>
                  </div>
                  <p className="truncate text-xs text-muted-foreground">{contrato.object}</p>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {registros.fornecedores.length > 0 && (
          <CommandGroup heading="Fornecedores">
            {registros.fornecedores.map((fornecedor) => (
              <CommandItem
                key={fornecedor.id}
                value={"fornecedor-" + fornecedor.id}
                keywords={[
                  fornecedor.legal_name,
                  fornecedor.trade_name ?? "",
                  fornecedor.cnpj,
                  formatarCnpj(fornecedor.cnpj),
                  busca.trim(),
                ]}
                onSelect={() => selecionarRegistro("fornecedor", fornecedor.id)}
              >
                <Truck aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{fornecedor.legal_name}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {formatarCnpj(fornecedor.cnpj)}
                    {fornecedor.trade_name ? " · " + fornecedor.trade_name : ""}
                  </p>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
      {buscaCurta && (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          Digite mais um caractere para buscar registros da Secretaria.
        </p>
      )}
      {carregando && (
        <div
          role="status"
          className="flex items-center gap-2 px-3 py-2 text-xs text-muted-foreground"
        >
          <Loader2 className="size-4 animate-spin" aria-hidden />
          Buscando registros da Secretaria...
        </div>
      )}
      {erro && (
        <p role="status" className="px-3 py-2 text-xs text-muted-foreground">
          Não foi possível consultar todos os registros. A navegação continua disponível.
        </p>
      )}
      <div className="hidden flex-wrap items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground sm:flex">
        {["↑↓ Navegar", "Enter Abrir", "Esc para fechar", "Ctrl+/ Busca na tela"].map((atalho) => (
          <kbd key={atalho} className="rounded border bg-muted/40 px-1.5 py-1 font-sans">
            {atalho}
          </kbd>
        ))}
      </div>
    </CommandDialog>
  );
}
