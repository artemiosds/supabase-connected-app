import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";

/**
 * Preferência global "Mostrar dados de teste".
 *
 * Desligada por padrão: registros com marcador explícito de teste ficam fora
 * de contadores, listas e alertas. Ligar mostra tudo de volta para
 * demonstração — nenhum registro é apagado ou arquivado por esta camada.
 *
 * A preferência é única para toda a área autenticada (Painel, Contratos,
 * Documentos, Fornecedores e sino de alertas), sincroniza na mesma sessão
 * entre telas/componentes e persiste após recarregar a página. Valor ausente
 * ou inválido no armazenamento mantém o padrão desligado.
 */
export type TestDataVisibilityState = {
  showTestData: boolean;
  setShowTestData: (show: boolean) => void;
};

export const TEST_DATA_VISIBILITY_STORAGE_KEY = "primus:show-test-data";

const listeners = new Set<() => void>();
let storageListenerInstalled = false;
let memoryFallback: boolean | null = null;

function readStoredPreference(): boolean {
  if (typeof window === "undefined") return memoryFallback ?? false;
  try {
    const stored = window.localStorage.getItem(TEST_DATA_VISIBILITY_STORAGE_KEY);
    if (stored === "true") return true;
    if (stored === "false") return false;
    return memoryFallback ?? false;
  } catch {
    return memoryFallback ?? false;
  }
}

function notifyListeners() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (typeof window !== "undefined" && !storageListenerInstalled) {
    storageListenerInstalled = true;
    window.addEventListener("storage", (event) => {
      if (event.key === TEST_DATA_VISIBILITY_STORAGE_KEY || event.key === null) {
        memoryFallback = null;
        notifyListeners();
      }
    });
  }
  return () => {
    listeners.delete(listener);
  };
}

function setStoredPreference(show: boolean) {
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(TEST_DATA_VISIBILITY_STORAGE_KEY, String(show));
      memoryFallback = null;
    } catch {
      // Armazenamento indisponível: ainda sincroniza a sessão atual.
      memoryFallback = show;
    }
  }
  notifyListeners();
}

function useGlobalTestDataVisibility(): TestDataVisibilityState {
  const showTestData = useSyncExternalStore(subscribe, readStoredPreference, () => false);
  const setShowTestData = useCallback((show: boolean) => {
    setStoredPreference(show);
  }, []);
  return { showTestData, setShowTestData };
}

const TestDataVisibilityContext = createContext<TestDataVisibilityState | null>(null);

export function TestDataVisibilityProvider({ children }: { children: ReactNode }) {
  const value = useGlobalTestDataVisibility();
  return createElement(TestDataVisibilityContext.Provider, { value }, children);
}

export function useTestDataVisibility(): TestDataVisibilityState {
  const shared = useContext(TestDataVisibilityContext);
  const global = useGlobalTestDataVisibility();
  return shared ?? global;
}
