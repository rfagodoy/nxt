import Link from 'next/link'
import type { Metadata } from 'next'

/* Aviso de privacidade (LGPD, P-11). Público: o link fica na tela de login e a página
   abre sem sessão (middleware → lib/rotas-publicas.ts). O texto é o padrão do sistema;
   a empresa que instala o Nxt é a controladora e valida o texto com o encarregado de
   dados (docs/lgpd/decisoes.md, item 15). O que cada dado é e para que serve está em
   docs/lgpd/inventario.md. */

export const metadata: Metadata = { title: 'Aviso de privacidade · Nxt' }

const SECOES: Array<{ titulo: string; paragrafos: string[] }> = [
  {
    titulo: 'Quem trata os seus dados',
    paragrafos: [
      'O Nxt é instalado e operado pela empresa em que você trabalha ou com quem você tem contrato. Essa empresa é a controladora dos dados: é ela quem decide o que é cadastrado e por quanto tempo é guardado. O Nxt é a ferramenta.',
    ],
  },
  {
    titulo: 'Que dados o sistema guarda',
    paragrafos: [
      'De quem usa o sistema: nome, e-mail, papel de acesso, data do último acesso e, por segurança, o endereço de rede (IP) e o navegador das entradas e das sessões.',
      'De parceiros e de contatos: nome ou razão social, documento (CPF ou CNPJ), RG, data de nascimento, contatos, endereços, dados bancários e sócios, além dos contratos, anexos e do histórico de alterações.',
    ],
  },
  {
    titulo: 'Para que os dados são usados',
    paragrafos: [
      'Para cadastrar parceiros, gerir contratos e processos, pagar e receber, cumprir obrigações legais e fiscais, avisar as pessoas sobre prazos e tarefas e manter a segurança do sistema (quem fez o quê e quando).',
    ],
  },
  {
    titulo: 'Quem tem acesso',
    paragrafos: [
      'Só pessoas autorizadas pela empresa. Documento de pessoa física, RG, nascimento, contatos, endereços, dados bancários e sócios só aparecem para quem recebeu a permissão de ver dados pessoais; para os demais, aparecem como "(oculto)" na tela, no histórico e nas exportações.',
    ],
  },
  {
    titulo: 'Com quem os dados são compartilhados',
    paragrafos: [
      'Os dados ficam no servidor da empresa. Ao buscar um CNPJ ou um CEP, o sistema consulta serviços públicos (BrasilAPI, ReceitaWS e ViaCEP) enviando apenas o número consultado — nunca o nome ou o documento de uma pessoa.',
      'O acesso é feito por conexão cifrada (HTTPS) e a ligação com o banco de dados também é cifrada.',
    ],
  },
  {
    titulo: 'Por quanto tempo',
    paragrafos: [
      'Pelo tempo definido pela empresa, conforme a lei e os contratos. O sistema tem uma rotina de retenção que elimina os dados pessoais de parceiros inativos depois do prazo que a empresa definir.',
    ],
  },
  {
    titulo: 'Seus direitos',
    paragrafos: [
      'Você pode pedir para saber quais dados seus estão no sistema, receber uma cópia, corrigir o que estiver errado e pedir a eliminação do que não for mais necessário (Lei 13.709/2018, art. 18). O pedido é atendido pela empresa e fica registrado.',
      'Para fazer um pedido, procure o encarregado de dados (DPO) da empresa. O contato dele é informado pela própria empresa.',
    ],
  },
]

export default function AvisoDePrivacidadePage() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-2xl px-6 py-12 space-y-8">
        <header className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Nxt</p>
          <h1 className="text-2xl font-semibold tracking-tight">Aviso de privacidade</h1>
          <p className="text-sm text-muted-foreground">
            Como o Nxt trata os dados pessoais, em linguagem direta.
          </p>
        </header>
        {SECOES.map((s) => (
          <section key={s.titulo} className="space-y-2">
            <h2 className="text-base font-semibold">{s.titulo}</h2>
            {s.paragrafos.map((p) => (
              <p key={p.slice(0, 40)} className="text-sm leading-relaxed text-foreground/85">
                {p}
              </p>
            ))}
          </section>
        ))}
        <footer className="border-t pt-6">
          <Link href="/sign-in" className="text-sm font-medium text-primary hover:underline">
            Voltar para a entrada
          </Link>
        </footer>
      </div>
    </main>
  )
}
