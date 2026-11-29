# 005 — Toda atividade do workflow é de uma pessoa

| Campo | Valor |
|---|---|
| Situação | Aceita |
| Data | 2026-11-07 (PR #108) |
| Quem decidiu | PO |

## Contexto

O editor de workflow oferecia a "Ação automática" (`serviceTask` do BPMN), que executava um conector — por exemplo, ativar um parceiro — sem ninguém olhar. Na prática ela confundia quem desenhava o fluxo, gerava instâncias paradas em erro sem um responsável claro e duplicava o que a tela do contrato já faz. Na mesma rodada o PO decidiu que todo workflow tem tipo (Contrato, Aditivo ou Encerramento) e que workflow não trata de parceiro.

## Decisão

- Toda atividade do workflow é feita por uma **pessoa**. A "Ação automática" saiu da paleta e da gaveta do editor (`CATALOGO_FORA_DA_PALETA`); não se criam conectores novos.
- Aditivo e encerramento se registram pela **Tela do contrato** no modo Editar, dentro da atividade.
- **O motor continua executando** as ações automáticas de workflows antigos já ativos: o recurso sai da vitrine, não do motor, para não quebrar processo em andamento.

## Consequências

- Cada etapa parada tem um responsável visível ("com quem está"), e o atraso conta para uma pessoa.
- O painel de instâncias com erro continua necessário só para o legado.
- Pedido de automação (enviar e-mail, gerar documento) entra como funcionalidade do sistema, fora do desenho do fluxo, ou volta a esta decisão com o PO.

## Alternativas consideradas

- **Manter a ação automática só para administradores**: o problema de instância parada sem dono continuaria. Recusada.
- **Remover do motor também**: quebraria workflows ativos. Recusada; a retirada segue o padrão "sai da vitrine, continua no motor".
