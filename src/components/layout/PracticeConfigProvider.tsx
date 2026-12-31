'use client'

import { createContext, useContext } from 'react'
import type { PracticeConfig } from '@/lib/practiceConfig'

const PracticeConfigContext = createContext<PracticeConfig | null>(null)

export function PracticeConfigProvider({ config, children }: { config: PracticeConfig; children: React.ReactNode }) {
  return <PracticeConfigContext.Provider value={config}>{children}</PracticeConfigContext.Provider>
}

export function usePracticeConfig(): PracticeConfig {
  const config = useContext(PracticeConfigContext)
  if (!config) throw new Error('usePracticeConfig must be used within PracticeConfigProvider')
  return config
}
