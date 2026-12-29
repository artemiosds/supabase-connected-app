import { createContext, createElement, useContext, useState, type ReactNode } from "react";

/**
 * Estado compartilhado "Mostrar dados de teste".
 *
 * Desligado por padrão: registros com marcador explícito de teste ficam fora
 * de contadores, listas e alertas. Ligar mostra tudo de volta para
 * demonstração — nenhum registro é apagado ou arquivado por esta camada.
 * O estado é compartilhado entre as telas (Painel, Contratos, Documentos,
 * Fornecedores) e o sino de alertas, para a demonstração ser consistente.
 * Fora do provedor (testes isolados), cada tela usa estado local equivalente.
 */
export type TestDataVisibilityState = {
  showTestData: boolean;
  setShowTestData: (show: boolean) => void;
};

const TestDataVisibilityContext = createContext<TestDataVisibilityState | null>(null);

export function TestDataVisibilityProvider({ children }: { children: ReactNode }) {
  const [showTestData, setShowTestData] = useState(false);
  return createElement(
    TestDataVisibilityContext.Provider,
    { value: { showTestData, setShowTestData } },
    children,
  );
}

export function useTestDataVisibility(): TestDataVisibilityState {
  const shared = useContext(TestDataVisibilityContext);
  const [localShow, setLocalShow] = useState(false);
  return shared ?? { showTestData: localShow, setShowTestData: setLocalShow };
}
