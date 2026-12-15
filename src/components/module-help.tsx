import { CircleHelp } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { getModuleGuide } from "@/lib/module-guide";

export function ModuleHelp({ pathname }: { pathname: string }) {
  const guide = getModuleGuide(pathname);
  if (!guide) return null;

  return (
    <div className="flex justify-end">
      <Dialog>
        <DialogTrigger asChild>
          <Button type="button" size="sm" variant="ghost" className="text-muted-foreground">
            <CircleHelp className="size-4" aria-hidden />
            Ajuda desta tela
          </Button>
        </DialogTrigger>
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{guide.title}</DialogTitle>
            <DialogDescription>Orientações para utilizar este módulo do Primus.</DialogDescription>
          </DialogHeader>
          <ol className="list-decimal space-y-3 pl-5 text-sm">
            {guide.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
          <p className="text-xs text-muted-foreground">
            As ações disponíveis dependem das permissões e dos recursos habilitados na Secretaria.
          </p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
