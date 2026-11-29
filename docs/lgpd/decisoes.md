# LGPD — o que precisa da validação do encarregado de dados (P-07)

> Registro aberto em 29/11/2026 (Etapa 6 da aderência). Cada item tem o que o sistema faz **hoje** e a pergunta
> para o encarregado (DPO) e o jurídico. Quando um item for decidido, preencha "Decisão", a data e quem decidiu,
> e abra o ajuste no sistema se for preciso.

| # | Tema | O que o sistema faz hoje | Pergunta | Decisão | Data / quem |
|---|---|---|---|---|---|
| 1 | Bases legais | O [inventário](inventario.md) traz uma base **sugerida** por dado | As bases estão certas? Algum dado precisa de consentimento? | | |
| 2 | Prazo para anonimizar parceiro inativo | Mecanismo pronto, **prazo em branco** (desligado) | Depois de quantos dias sem alteração um parceiro inativo deve ser anonimizado? Precisa considerar o prazo fiscal (5 anos) e o prescricional (até 10 anos)? | | |
| 3 | Prazo das trilhas de alteração | A rotina só **conta** o que passou do prazo; eliminar é procedimento do DBA | Por quanto tempo guardar a trilha? Eliminar a linha inteira ou só os valores pessoais? | | |
| 4 | Prazo dos anexos de contratos encerrados | A rotina só **conta**; eliminar é procedimento do DBA | Por quanto tempo guardar o contrato assinado e seus anexos depois do encerramento? | | |
| 5 | Campos personalizados das Telas | Não são mascarados (o sistema não sabe o que guardam) | Proibir dado pessoal em campo personalizado ou criar uma marca "dado pessoal" por campo? | | |
| 6 | Partes do contrato | O contrato mostra nome e documento da parte (inclusive CPF de PF) a todo usuário que abre o contrato | Mascarar o CPF da parte no contrato também? (exige mexer na tela e na API de contratos) | | |
| 7 | Endereço de PJ | Mascarado como dado pessoal (decisão do PO, conservadora) | Endereço da empresa pode ficar visível a todos? | | |
| 8 | Contatos e sócios de PJ | Mascarados | Confirmar | | |
| 9 | Consulta de CNPJ externa (BrasilAPI e ReceitaWS) | Envia só o CNPJ; recebe dados públicos e sócios | O uso desses serviços está coberto? Prefere desligar a ReceitaWS? | | |
| 10 | Armazenamento externo de anexos (`STORAGE_DRIVER=r2`) | Desligado por padrão (disco local) | Pode ser ligado? Com que contrato de operador? | | |
| 11 | Registros de entrada e sessões (`login_events`, `refresh_tokens`) | Guardados para sempre | Qual o prazo? (sugestão técnica: 1 ano para entradas, 90 dias para sessões vencidas) | | |
| 12 | Quem recebe a permissão "ver dados pessoais" | Usuários existentes começam **sem**; o admin concede | Qual o critério para conceder? Revisão periódica? | | |
| 13 | Atendimento ao titular | Exportar (JSON), registrar correção e anonimizar, só pelo admin, com registro do pedido | Prazo de resposta, canal de recebimento do pedido e quem atende | | |
| 14 | Anonimização com contrato em andamento | Recusada enquanto houver contrato não encerrado com o parceiro | Correto? E os snapshots de nome/documento nos contratos encerrados? | | |
| 15 | Aviso de privacidade | Página pública `/privacidade` com texto padrão; contato do encarregado "informado pela empresa" | Texto aprovado? Nome e contato do encarregado a publicar | | |
| 16 | Dados pessoais em logs e na tabela de erros | O log de acesso não grava corpo nem dado pessoal; a mensagem de erro gravada não tem filtro (Etapa 5) | Precisa de filtro de dado pessoal na mensagem de erro? | | |
