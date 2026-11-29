'use client';

import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';

type Selection = Record<string, string>;

const CompareContext = createContext<[Selection, Dispatch<SetStateAction<Selection>>] | null>(null);

export function CompareSelection({ children }: { children: ReactNode }) {
  const state = useState<Selection>({});
  return <CompareContext.Provider value={state}>{children}</CompareContext.Provider>;
}

export function useCompareSelection() {
  const state = useContext(CompareContext);
  if (!state) throw new Error('Compare selection provider is missing');
  return state;
}
