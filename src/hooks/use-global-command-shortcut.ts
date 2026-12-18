import { useEffect, type Dispatch, type SetStateAction } from "react";

export function useGlobalCommandShortcut(
  setAberto: Dispatch<SetStateAction<boolean>>,
  habilitado = true,
) {
  useEffect(() => {
    if (!habilitado) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing || event.altKey || !(event.ctrlKey || event.metaKey)) return;
      if (event.key === "/") {
        if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
        const field = document.querySelector<HTMLInputElement>(
          "main [data-page-search]:not(:disabled)",
        );
        if (!field || !field.getClientRects().length) return;
        event.preventDefault();
        field.focus();
        field.select();
        return;
      }
      if (event.key.toLowerCase() !== "k") return;

      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) setAberto((anterior) => !anterior);
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [habilitado, setAberto]);
}
