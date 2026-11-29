'use client'

import { ShieldCheck } from 'lucide-react'
import { logout } from '@/lib/session-context'
import { Button } from '@/components/ui/button'
import { CadastroDoSegundoFator } from '@/components/seguranca/cadastro-do-segundo-fator'

/**
 * Cadastro obrigatório do segundo fator (S-08, decisão do PO de 29/11/2026: obrigatório
 * para administradores). Aparece no lugar do sistema inteiro enquanto o administrador não
 * tiver o aplicativo cadastrado — como a troca obrigatória de senha. Esconder o resto é
 * conforto: quem impõe a regra é o servidor (403 SEGUNDO_FATOR_OBRIGATORIO).
 */
export function CadastroObrigatorioDoSegundoFator({ nome }: { nome?: string }) {
  return (
    <div className="app-mesh flex min-h-screen items-center justify-center p-4">
      <div className="glass w-full max-w-md rounded-2xl">
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <ShieldCheck className="h-4 w-4 text-primary" aria-hidden />
          <h1 className="text-sm font-semibold">Ative o segundo fator para continuar</h1>
        </div>
        <div className="space-y-3 p-4">
          <p className="text-xs text-muted-foreground">
            {nome ? `${nome}, administradores` : 'Administradores'} confirmam a entrada com um
            código do aplicativo autenticador, além da senha. Assim, uma senha vazada não basta para
            entrar na conta que pode tudo no sistema.
          </p>
          <CadastroDoSegundoFator />
          <div className="border-t pt-3">
            <Button type="button" variant="outline" size="sm" onClick={() => void logout()}>
              Sair
            </Button>
          </div>
        </div>
      </div>
    </div>
  )
}
