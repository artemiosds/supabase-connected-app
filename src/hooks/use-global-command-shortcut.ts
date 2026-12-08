import { useEffect, type Dispatch, type SetStateAction } from "react";

export function useGlobalCommandShortcut(
  setAberto: Dispatch<SetStateAction<boolean>>,
  habilitado = true,
) {
  useEffect(() => {
    if (!habilitado) return;

    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;

      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) setAberto((anterior) => !anterior);
    }

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [habilitado, setAberto]);
}
