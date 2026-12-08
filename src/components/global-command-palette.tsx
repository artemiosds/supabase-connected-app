import { useNavigate } from "@tanstack/react-router";
import {
  BarChart3,
  Building2,
  CalendarClock,
  FileText,
  LayoutDashboard,
  ListTree,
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

type RotaComando =
  | "/painel"
  | "/processos"
  | "/contratos"
  | "/fornecedores"
  | "/pca"
  | "/documentos"
  | "/relatorios"
  | "/fluxos"
  | "/organizacoes"
  | "/usuarios"
  | "/configuracoes";

interface Comando {
  rotulo: string;
  rota: RotaComando;
  icone: LucideIcon;
  palavras: string[];
}

const navegacao: Comando[] = [
  { rotulo: "Painel", rota: "/painel", icone: LayoutDashboard, palavras: ["dashboard", "inicio"] },
  {
    rotulo: "Processos de Contratação",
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
    rotulo: "Plano de Contratações Anual (PCA)",
    rota: "/pca",
    icone: CalendarClock,
    palavras: ["planejamento", "dfd"],
  },
  {
    rotulo: "Documentos & Vencimentos",
    rota: "/documentos",
    icone: FileText,
    palavras: ["certidoes", "validade", "alertas"],
  },
  {
    rotulo: "Relatórios & Inteligência Executiva",
    rota: "/relatorios",
    icone: BarChart3,
    palavras: ["bi", "indicadores", "estatisticas"],
  },
  {
    rotulo: "Fluxos Personalizados",
    rota: "/fluxos",
    icone: ListTree,
    palavras: ["etapas", "workflow"],
  },
  {
    rotulo: "Organizações & Secretarias",
    rota: "/organizacoes",
    icone: Building2,
    palavras: ["organizacao", "secretaria"],
  },
  {
    rotulo: "Usuários & Permissões",
    rota: "/usuarios",
    icone: Users,
    palavras: ["equipe", "acesso", "perfis"],
  },
  {
    rotulo: "Configurações Gerais",
    rota: "/configuracoes",
    icone: Settings,
    palavras: ["preferencias", "ajustes"],
  },
];

const acoes: Comando[] = [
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
    rotulo: "Cadastrar Fornecedor",
    rota: "/fornecedores",
    icone: Plus,
    palavras: ["criar", "novo fornecedor", "cnpj"],
  },
];

interface GlobalCommandPaletteProps {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  rotasPermitidas?: readonly string[];
  acoesPermitidas?: boolean;
}

export function GlobalCommandPalette({
  aberto,
  onOpenChange,
  rotasPermitidas,
  acoesPermitidas = true,
}: GlobalCommandPaletteProps) {
  const navigate = useNavigate();
  const permitido = (comando: Comando) =>
    rotasPermitidas === undefined || rotasPermitidas.includes(comando.rota);

  function selecionar(rota: RotaComando) {
    onOpenChange(false);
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
        onSelect={() => selecionar(comando.rota)}
      >
        <Icone aria-hidden />
        <span className="min-w-0 flex-1">{comando.rotulo}</span>
        {acao && <span className="text-xs text-muted-foreground">Abrir módulo</span>}
      </CommandItem>
    );
  }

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
        placeholder="Digite um comando ou busque uma tela... (ex: Contratos, Processos, PCA)"
        className="pr-8"
      />
      <CommandList className="max-h-[min(50vh,360px)]">
        <CommandEmpty>Nenhum resultado encontrado.</CommandEmpty>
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
      </CommandList>
      <div className="flex flex-wrap items-center gap-2 border-t px-3 py-2 text-xs text-muted-foreground">
        {["↑↓ para navegar", "Enter para selecionar", "Esc para fechar"].map((atalho) => (
          <kbd key={atalho} className="rounded border bg-muted/40 px-1.5 py-1 font-sans">
            {atalho}
          </kbd>
        ))}
      </div>
    </CommandDialog>
  );
}
