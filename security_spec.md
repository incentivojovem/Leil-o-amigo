# Especificação de Segurança — LanceAmigo

## 1. Invariantes de Dados

1. **Isolamento de PII**: E-mail e data de nascimento ficam somente em `/users/{userId}`, legível apenas pelo próprio dono (`uid == userId`) ou por um administrador verificado. Dados exibidos nos lances vêm de `/publicProfiles/{userId}` (nome, matrícula e sequência).
2. **Matrícula Sequencial Única**: Todo cadastro consome atomicamente `/counters/matricula` dentro de uma transação (`runTransaction`), garantindo que nenhum usuário receba matrícula repetida.
3. **Integridade de Saldo**: Nenhum usuário comum pode alterar o próprio saldo (`balance`) livremente. As únicas formas válidas de alteração são:
   - Cadastro inicial: exatamente `1000` moedas com lançamento atômico `transactions/bonus_{uid}`.
   - Pagamento de item arrematado: `status` deve ser `'payment_open'`, comprador deve ser `currentWinnerUid`, saldo suficiente (`balance >= currentBid`), item transita para `'paid'` e recibo imutável `transactions/pay_{itemId}` é criado no mesmo batch.
   - Crédito/débito administrativo: apenas administrador verificado (`isAdmin()`), com lançamento obrigatório imutável em `/transactions/{txId}`, motivo preenchido (>= 5 caracteres) e bloqueio de saldo negativo (`balanceAfter >= 0`).
4. **Livro-Razão Imutável**: Documentos em `/transactions/{txId}` e `/auctionItems/{itemId}/bids/{bidId}` jamais podem ser editados ou apagados (`allow update, delete: if false`).
5. **Prevenção de Pagamento Duplo (Idempotência)**: O ID da transação de pagamento é fixo (`pay_{itemId}`) e somente criação é permitida. Além disso, o item trava em `status == 'paid'`.
6. **Escalada de Privilégios Bloqueada**: Usuários nunca podem gravar `role: 'admin'` ao criar perfil nem escrever em `/admins/{uid}`.

## 2. Payloads Adversariais ("Dirty Dozen")

1. **Auto-promoção para ADM no cadastro**: `POST /users/u1` com `role: "admin"` por usuário não autorizado -> `PERMISSION_DENIED`.
2. **Saldo inicial adulterado**: `POST /users/u1` com `balance: 999999` -> `PERMISSION_DENIED`.
3. **Adulteração direta de saldo**: `PATCH /users/u1` alterando apenas `balance: 5000` sem transação -> `PERMISSION_DENIED`.
4. **Pagamento duplo de item**: `POST /transactions/pay_item1` quando item já está `'paid'` ou recibo já existe -> `PERMISSION_DENIED`.
5. **Pagamento por não-vencedor**: `u2` tentando pagar item cujo `currentWinnerUid == 'u1'` -> `PERMISSION_DENIED`.
6. **Pagamento de item não liberado**: `u1` tentando pagar item ainda `'active'` (antes de o ADM liberar) -> `PERMISSION_DENIED`.
7. **Lance abaixo do mínimo ou sem saldo**: `PATCH /auctionItems/item1` com `currentBid < existing.currentBid + minIncrement` -> `PERMISSION_DENIED`.
8. **Lance com status bloqueado**: Usuário `status: "blocked"` tentando dar lance -> `PERMISSION_DENIED`.
9. **Spoof de e-mail de ADM não verificado**: Token com `email: "juniorfran777@gmail.com"` e `email_verified: false` -> `PERMISSION_DENIED`.
10. **Leitura de PII de outro amigo**: `u2` executando `GET /users/u1` -> `PERMISSION_DENIED`.
11. **Alteração/exclusão de histórico financeiro**: `DELETE /transactions/tx1` mesmo por ADM -> `PERMISSION_DENIED`.
12. **Shadow field / ID poisoning**: Campo extra `isVerified: true` em `users/u1` ou `itemId` com 1.5KB -> `PERMISSION_DENIED`.
