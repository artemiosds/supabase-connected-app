import { FilePlus2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type GuidedDocumentActionsProps = {
  passo: 1 | 2 | 3;
  continuarDesabilitado?: boolean;
  continuarTitulo?: string | undefined;
  gerando?: boolean;
  gerarDesabilitado?: boolean;
  onContinuar: () => void;
  onGerarIntent?: () => void;
};

/**
 * Ação principal do gerador guiado.
 *
 * "Continuar" e "Gerar documento" são botões distintos (keys diferentes):
 * se o React reaproveitar o mesmo nó DOM e só trocar type="button" por
 * type="submit" durante o clique do passo 2, o navegador envia o
 * formulário nesse mesmo clique e gera o rascunho sem conferência.
 */
export function GuidedDocumentActions({
  passo,
  continuarDesabilitado = false,
  continuarTitulo,
  gerando = false,
  gerarDesabilitado = false,
  onContinuar,
  onGerarIntent,
}: GuidedDocumentActionsProps) {
  if (passo < 3) {
    return (
      <Button
        key="continuar"
        type="button"
        disabled={continuarDesabilitado}
        title={continuarTitulo}
        onClick={(event) => {
          event.preventDefault();
          onContinuar();
        }}
      >
        Continuar
      </Button>
    );
  }
  return (
    <Button
      key="gerar"
      type="submit"
      disabled={gerando || gerarDesabilitado}
      onClick={onGerarIntent}
    >
      {gerando ? <Loader2 className="h-4 w-4 animate-spin" /> : <FilePlus2 className="h-4 w-4" />}{" "}
      Gerar documento
    </Button>
  );
}
