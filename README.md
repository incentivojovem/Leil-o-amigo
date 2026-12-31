# LanceAmigo — Sistema de Leilão entre Amigos

Aplicação web responsiva (mobile e desktop) para realizar leilões privados entre amigos com moedas virtuais, matrícula automática sequencial, lances em tempo real, pagamento seguro, Carteira ADM e painel administrativo completo.

## Principais Recursos

- **Login limpo no celular, senha, recuperação e persistência**: Em telas mobile, o login oculta imagens e texto promocional para manter o foco no acesso. Permite criar conta e entrar usando **nome de usuário ou e-mail + senha** (via Firebase Auth), com **recuperação de senha por e-mail**, persistência automática (`Manter conectado neste dispositivo`) e **Google** como segunda opção. Contas antigas sem senha podem vincular **e-mail e senha** (ou Google) pela aba **Carteira** mantendo o mesmo saldo, matrícula e status `ADM`.
- **Bloqueio de carregamento anti-toque duplo**: Um overlay de carregamento acompanha logins, recarregamentos, lances, pagamentos, uploads e ações administrativas para impedir toques duplicados.
- **Acesso ADM direto pelo banco**: Toda conta criada inicia com `status: "ativo"`. O criador pode alterar o campo `status` de qualquer usuário para `"adm"` diretamente no Firestore Console para conceder acesso completo ao painel administrativo.
- **Carteira ADM e notificação de débito instantânea**: Todos os pagamentos efetuados pelos vencedores dos itens são debitados do comprador, **arquivam o item automaticamente** (ocultando da tela Leilão e agrupando em **Arquivados** no Admin como `Pago · Arquivado`) e são **creditados na Carteira ADM** (`/treasury/main`). O ADM também pode criar uma **notificação de débito** na Carteira ou no painel Admin; o usuário recebe um card instantâneo na tela com confirmação rápida em 2 cliques (**Pagar agora → Confirmar**).
- **Transações assíncronas blindadas**:
  - Todas as leituras (`tx.get`) ocorrem antes das escritas dentro de `runTransaction` do Firestore (sem sobrescrever saldo em concorrência).
  - IDs determinísticos de idempotência (`pay_{itemId}`, `debpay_{requestId}` e `adm_...`) bloqueiam cobranças ou ajustes duplicados mesmo em reenvio de rede.
  - Travas síncronas (`useRef`) impedem duplo clique rápido no celular antes do estado React atualizar.
- **Painel administrativo completo**: Visão geral com Carteira ADM e indicadores, cadastro de itens (upload de foto comprimida, URL ou galeria integrada) com opção **Público** ou **Arquivado** (para publicar na tela Leilão depois ou excluir), liberação de pagamento, notificações de débito (`Cobrar`), créditos/débitos com motivo obrigatório, bloqueio/desbloqueio, promoção ADM e exportação CSV.

## Tecnologias

- React 19 + TypeScript + Vite
- Tailwind CSS v4
- Firebase Authentication (E-mail/senha + Google + Anônimo opcional para busca por nome) e Cloud Firestore
- Lucide Icons

## Executando localmente

```bash
npm install
npm run dev
```

O servidor inicia em `http://localhost:3000`.

## Ativar provedores de login no Firebase Console

1. Acesse **Authentication → Sign-in method** no seu projeto Firebase.
2. Ative **E-mail/senha (Email/Password)** e salve.
3. Mantenha **Google** ativo para a segunda opção de login.
4. Opcional: mantenha **Anônimo (Anonymous)** ativo para permitir login/recuperação digitando apenas o **nome** (além do e-mail completo).

## Como promover um usuário a ADM pelo banco

1. Abra o **Firestore Database** no Firebase Console.
2. Vá até a coleção `users` e abra o documento do usuário desejado.
3. Altere o campo `status` de `"ativo"` para `"adm"` e salve.
4. No próximo carregamento (ou em tempo real), a aba **Admin** aparecerá para esse usuário com acesso à **Carteira ADM**, itens, usuários e transações.

## Subindo para o GitHub

```bash
git init
git add .
git commit -m "feat: LanceAmigo auction system with Carteira ADM and modern theme"
git branch -M main
git remote add origin https://github.com/SEU_USUARIO/SEU_REPOSITORIO.git
git push -u origin main
```

O arquivo `.gitignore` já protege `.env`, `.env.local`, `node_modules/`, `dist/` e logs do Firebase, e o workflow `.github/workflows/ci.yml` executa checagem de tipos (`npm run lint`) e build (`npm run build`) automaticamente a cada push.

## Deploy

### Firebase Hosting + Firestore Rules

```bash
npm install -g firebase-tools
firebase login
firebase use SEU_PROJECT_ID
npm run build
firebase deploy --only firestore:rules,hosting
```

### Vercel / Netlify

- **Build command**: `npm run build`
- **Output directory**: `dist`
- Autorize o domínio publicado em **Firebase Console → Authentication → Settings → Authorized domains**.

## Segurança

- Dados pessoais (e-mail e data de nascimento) ficam isolados em `/users/{userId}` e legíveis apenas pelo dono e administradores.
- O cliente não consegue alterar `status`, `role` ou `balance` arbitrariamente — apenas via transações atômicas acompanhadas de registro imutável em `/transactions/{txId}`.
- Recomenda-se revisar o arquivo `firestore.rules` (incluindo o e-mail inicial `juniorfran777@gmail.com`) antes de compartilhar amplamente.
