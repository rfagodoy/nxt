'use client'

import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { SidebarProvider } from '@/contexts/sidebar-context'
import { WorkspaceProvider, useWorkspace } from '@/contexts/workspace-context'
import { Sidebar } from './sidebar'
import { WorkspaceBar } from './workspace-bar'
import { WorkspaceHost } from './workspace-host'
import { TrocaObrigatoriaDeSenha } from './troca-obrigatoria-de-senha'
import { CadastroObrigatorioDoSegundoFator } from './cadastro-obrigatorio-do-segundo-fator'
import { useSession } from '@/lib/session-context'

/* Ao navegar entre módulos pelo menu, volta a mostrar a lista roteada
   (as abas de documento permanecem abertas na barra global). */
function DeactivateOnNav() {
  const pathname = usePathname()
  const { setActive } = useWorkspace()
  useEffect(() => {
    setActive(null)
  }, [pathname]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function ShellInner({ children }: { children: React.ReactNode }) {
  const { activeId } = useWorkspace()
  return (
    /* NENHUMA camada opaca entre o degradê (app-mesh) e as ilhas de vidro: sem isso o
       vidro não tem o que refratar. Sem cabeçalho — o conteúdo começa na altura da
       borda de cima da ilha do menu (pt-2 = o p-2 da ilha). */
    <div className="app-mesh flex h-screen overflow-hidden">
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden pt-2">
        <WorkspaceBar />
        <main className="min-h-0 flex-1 overflow-y-auto pb-2.5 pl-0.5 pr-2.5">
          <div className="mx-auto h-full w-full max-w-[1400px]">
            {/* lista roteada: sempre montada (preserva estado), escondida quando um documento está ativo.
                `h-full` passa a altura adiante para telas que querem preencher (ex.: dashboard);
                telas de altura natural ignoram (renderizam no topo e rolam via <main>). */}
            <div className={activeId != null ? 'hidden' : 'h-full'}>{children}</div>
            {/* documentos da área de trabalho (mostra só o ativo) */}
            <WorkspaceHost />
          </div>
        </main>
      </div>
      <DeactivateOnNav />
    </div>
  )
}

export function AppShell({ children }: { children: React.ReactNode }) {
  /* Senha provisória: só a troca aparece. O servidor já recusa todo o resto (403); sem
     isto a tela abriria e cada chamada falharia, sem dizer o que fazer. */
  const { data: sessao } = useSession()
  if (sessao?.user.trocarSenha) return <TrocaObrigatoriaDeSenha nome={sessao.user.name} />
  /* Admin sem segundo fator (S-08): depois da senha, só o cadastro do aplicativo. */
  if (sessao?.user.segundoFatorPendente)
    return <CadastroObrigatorioDoSegundoFator nome={sessao.user.name} />

  return (
    <SidebarProvider>
      <WorkspaceProvider>
        <ShellInner>{children}</ShellInner>
      </WorkspaceProvider>
    </SidebarProvider>
  )
}
