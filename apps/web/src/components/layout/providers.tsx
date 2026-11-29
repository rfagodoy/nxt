'use client'

import { SessionProvider } from '@/lib/session-context'
import { ThemeProvider } from '@/components/layout/theme-provider'
import { DensidadeProvider } from '@/lib/densidade'
import { TemaProvider } from '@/lib/temas-provider'

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  return (
    <SessionProvider>
      <DensidadeProvider>
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} nonce={nonce}>
          <TemaProvider>{children}</TemaProvider>
        </ThemeProvider>
      </DensidadeProvider>
    </SessionProvider>
  )
}
