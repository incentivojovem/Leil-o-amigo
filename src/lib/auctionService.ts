import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  INITIAL_USER_BONUS,
  isUserBlocked,
  type AccountLookup,
  type AuctionItem,
  type DebitRequest,
  type LoginAlias,
  type TreasuryWallet,
  type UserAccount,
  type UserRole,
  type UserStatus,
} from '../types/auction';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  computeAccountLookupId,
  computeLoginAliasId,
  createSafeId,
  generateMatricula,
  isValidImageUrlInput,
  SAMPLE_GALLERY,
} from './format';

const itemImageCache = new Map<string, string>();

export function extractFriendlyError(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const msg = err.message;
  if (msg.startsWith('{') && msg.includes('"operationType"')) {
    try {
      const parsed = JSON.parse(msg) as { error?: string };
      if (
        parsed.error?.includes('permission-denied') ||
        parsed.error?.includes('Missing or insufficient')
      ) {
        return 'Ação bloqueada pelas regras de segurança. Verifique suas permissões ou saldo.';
      }
      if (parsed.error?.includes('Quota exceeded')) {
        return 'Cota diária do banco de dados atingida. Tente novamente após a renovação.';
      }
    } catch {
      // ignore
    }
  }
  if (msg.includes('permission-denied') || msg.includes('Missing or insufficient')) {
    return 'Ação bloqueada pelas regras de segurança.';
  }
  return msg || fallback;
}

export async function loadItemImage(itemId: string): Promise<string | null> {
  if (itemImageCache.has(itemId)) {
    return itemImageCache.get(itemId) ?? null;
  }
  try {
    const snap = await getDoc(doc(db, 'itemImages', itemId));
    if (!snap.exists()) return null;
    const dataUrl = String(snap.data().dataUrl || '');
    if (dataUrl) {
      itemImageCache.set(itemId, dataUrl);
      return dataUrl;
    }
    return null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `itemImages/${itemId}`);
  }
}

export function setItemImageCache(itemId: string, dataUrl: string): void {
  itemImageCache.set(itemId, dataUrl);
}

function assertPositiveSafeInt(value: number, label: string): number {
  const num = Number(value);
  if (!Number.isSafeInteger(num) || num < 1 || num > 10000000) {
    throw new Error(`${label} deve ser um número inteiro positivo válido.`);
  }
  return num;
}

export async function findAccountLookup(
  displayName: string,
  birthDate: string
): Promise<AccountLookup | null> {
  const cleanName = displayName.trim();
  const cleanBirthDate = birthDate.trim();
  if (cleanName.length < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(cleanBirthDate)) {
    throw new Error('Informe seu nome completo e data de nascimento válidos.');
  }
  const lookupId = await computeAccountLookupId(cleanName, cleanBirthDate);
  try {
    const snap = await getDoc(doc(db, 'accountLookups', lookupId));
    return snap.exists() ? (snap.data() as AccountLookup) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `accountLookups/${lookupId}`);
  }
}

export async function findLoginAlias(nameOrUsername: string): Promise<LoginAlias | null> {
  const cleanName = nameOrUsername.trim();
  if (cleanName.length < 2) {
    throw new Error('Informe seu nome de usuário ou e-mail.');
  }
  const aliasId = await computeLoginAliasId(cleanName);
  try {
    const snap = await getDoc(doc(db, 'loginAliases', aliasId));
    return snap.exists() ? (snap.data() as LoginAlias) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `loginAliases/${aliasId}`);
  }
}

export async function ensureOwnAccountLookup(
  user: UserAccount,
  authMethod: 'direct' | 'password' | 'google',
  authEmail?: string
): Promise<void> {
  const lookupId = await computeAccountLookupId(user.displayName, user.birthDate);
  const lookupRef = doc(db, 'accountLookups', lookupId);

  try {
    const snap = await getDoc(lookupRef);
    if (!snap.exists()) {
      await setDoc(lookupRef, {
        lookupId,
        uid: user.uid,
        matricula: user.matricula,
        displayName: user.displayName,
        authMethod,
        createdAt: serverTimestamp(),
      });
    } else {
      const data = snap.data() as AccountLookup;
      const shouldUpgradeMethod =
        (authMethod === 'google' && data.authMethod !== 'google') ||
        (authMethod === 'password' && data.authMethod === 'direct');
      if (
        data.uid === user.uid &&
        (data.displayName !== user.displayName || shouldUpgradeMethod)
      ) {
        await updateDoc(lookupRef, {
          displayName: user.displayName,
          authMethod: shouldUpgradeMethod ? authMethod : data.authMethod,
        });
      }
    }
  } catch {
    // Non-blocking backfill for pre-existing accounts
  }

  // Also backfill nome -> email alias for password & Google accounts
  const effectiveEmail = (user.email || authEmail || '').trim();
  if ((authMethod === 'password' || authMethod === 'google') && effectiveEmail.includes('@')) {
    try {
      const aliasId = await computeLoginAliasId(user.displayName);
      const aliasRef = doc(db, 'loginAliases', aliasId);
      const aliasSnap = await getDoc(aliasRef);
      if (!aliasSnap.exists()) {
        await setDoc(aliasRef, {
          aliasId,
          uid: user.uid,
          email: effectiveEmail,
          displayName: user.displayName,
          matricula: user.matricula,
          authMethod,
          createdAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-blocking alias backfill
    }
  }
}

export async function bindEmailToUserAccount(
  user: UserAccount,
  email: string,
  authMethod: 'password' | 'google'
): Promise<void> {
  const cleanEmail = email.trim().slice(0, 200);
  if (!cleanEmail.includes('@')) return;

  // 1. One-time email binding on users/{uid} when previously empty
  if (!user.email) {
    try {
      await updateDoc(doc(db, 'users', user.uid), {
        email: cleanEmail,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if already set or rule mismatch
    }
  }

  // 2. Update accountLookup authMethod
  const lookupId = await computeAccountLookupId(user.displayName, user.birthDate);
  const lookupRef = doc(db, 'accountLookups', lookupId);
  try {
    const snap = await getDoc(lookupRef);
    if (snap.exists()) {
      const data = snap.data() as AccountLookup;
      if (data.uid === user.uid) {
        await updateDoc(lookupRef, {
          displayName: user.displayName,
          authMethod,
        });
      }
    } else {
      await setDoc(lookupRef, {
        lookupId,
        uid: user.uid,
        matricula: user.matricula,
        displayName: user.displayName,
        authMethod,
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal
  }

  // 3. Create loginAlias for username/name + password/reset lookup
  try {
    const aliasId = await computeLoginAliasId(user.displayName);
    const aliasRef = doc(db, 'loginAliases', aliasId);
    const aliasSnap = await getDoc(aliasRef);
    if (!aliasSnap.exists()) {
      await setDoc(aliasRef, {
        aliasId,
        uid: user.uid,
        email: cleanEmail,
        displayName: user.displayName,
        matricula: user.matricula,
        authMethod,
        createdAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal if another user already uses this exact displayName
  }
}

export async function upgradeLookupToGoogle(user: UserAccount, email?: string): Promise<void> {
  await bindEmailToUserAccount(user, email || user.email || '', 'google');
}

export async function registerUserProfile(params: {
  uid: string;
  email: string;
  displayName: string;
  birthDate: string;
  emailVerified: boolean;
  isAnonymous?: boolean;
  authMethod?: 'direct' | 'password' | 'google';
}): Promise<UserAccount> {
  const cleanName = params.displayName.trim().slice(0, 80);
  const cleanEmail = params.isAnonymous ? '' : params.email.trim().slice(0, 200);
  const cleanBirthDate = params.birthDate.trim();

  if (cleanName.length < 2) {
    throw new Error('Informe seu nome completo (mínimo 2 caracteres).');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanBirthDate)) {
    throw new Error('Informe uma data de nascimento válida.');
  }

  const birthYear = Number(cleanBirthDate.slice(0, 4));
  const currentYear = new Date().getFullYear();
  if (birthYear < 1900 || birthYear > currentYear) {
    throw new Error('Ano de nascimento inválido.');
  }

  const isBootstrapped =
    !params.isAnonymous &&
    params.emailVerified &&
    cleanEmail === BOOTSTRAPPED_ADMIN_EMAIL;
  const role: UserRole = isBootstrapped ? 'admin' : 'user';
  const authMethod: 'direct' | 'password' | 'google' =
    params.authMethod ||
    (params.isAnonymous ? 'direct' : params.emailVerified ? 'google' : 'password');
  const bonusTxId = `bonus_${params.uid}`;
  const lookupId = await computeAccountLookupId(cleanName, cleanBirthDate);
  const aliasId =
    authMethod !== 'direct' && cleanEmail.includes('@')
      ? await computeLoginAliasId(cleanName)
      : null;

  try {
    return await runTransaction(db, async (tx) => {
      const userRef = doc(db, 'users', params.uid);
      const counterRef = doc(db, 'counters', 'matricula');
      const lookupRef = doc(db, 'accountLookups', lookupId);
      const aliasRef = aliasId ? doc(db, 'loginAliases', aliasId) : null;

      // Always execute ALL reads before ANY writes in Firestore transactions
      const [userSnap, counterSnap, lookupSnap, aliasSnap] = await Promise.all([
        tx.get(userRef),
        tx.get(counterRef),
        tx.get(lookupRef),
        aliasRef ? tx.get(aliasRef) : Promise.resolve(null),
      ]);

      if (userSnap.exists()) {
        return userSnap.data() as UserAccount;
      }

      if (lookupSnap.exists()) {
        const existing = lookupSnap.data() as AccountLookup;
        if (existing.uid !== params.uid) {
          throw new Error(
            existing.authMethod === 'google'
              ? `Já existe uma conta cadastrada com esse nome e data (${existing.matricula}) vinculada ao Google. Use "Entrar com Google".`
              : existing.authMethod === 'password'
              ? `Já existe uma conta cadastrada com esse nome e data (${existing.matricula}). Use a aba "Entrar" com seu nome/e-mail e senha.`
              : `Já existe uma conta cadastrada com esse nome e data (${existing.matricula}). Mude para a aba "Entrar" para verificar seu acesso.`
          );
        }
      }

      let assignedSeq = 1001;
      if (counterSnap.exists()) {
        const currentNext = Number(counterSnap.data().nextSeq);
        assignedSeq =
          Number.isSafeInteger(currentNext) && currentNext >= 1001
            ? currentNext
            : 1001;
      }

      const nextSeq = assignedSeq + 1;
      const matricula = generateMatricula(assignedSeq);

      tx.set(counterRef, {
        nextSeq,
        lastUid: params.uid,
        updatedAt: serverTimestamp(),
      });

      const userData = {
        uid: params.uid,
        email: cleanEmail,
        displayName: cleanName,
        birthDate: cleanBirthDate,
        matricula,
        registrationSeq: assignedSeq,
        balance: INITIAL_USER_BONUS,
        role,
        // New accounts always start with status "ativo" (creator can change to "adm" directly in Firestore)
        status: 'ativo' as UserStatus,
        lastTransactionId: bonusTxId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      tx.set(userRef, userData);

      tx.set(doc(db, 'publicProfiles', params.uid), {
        uid: params.uid,
        displayName: cleanName,
        matricula,
        registrationSeq: assignedSeq,
        createdAt: serverTimestamp(),
      });

      tx.set(doc(db, 'transactions', bonusTxId), {
        id: bonusTxId,
        type: 'initial_bonus',
        amount: INITIAL_USER_BONUS,
        balanceBefore: 0,
        balanceAfter: INITIAL_USER_BONUS,
        targetUid: params.uid,
        targetName: cleanName,
        targetMatricula: matricula,
        actorUid: params.uid,
        actorName: cleanName,
        itemId: '',
        itemTitle: '',
        reason: 'Saldo inicial de boas-vindas ao criar cadastro.',
        idempotencyKey: bonusTxId,
        createdAt: serverTimestamp(),
      });

      if (!lookupSnap.exists()) {
        tx.set(lookupRef, {
          lookupId,
          uid: params.uid,
          matricula,
          displayName: cleanName,
          authMethod,
          createdAt: serverTimestamp(),
        });
      }

      if (aliasRef && aliasId && authMethod !== 'direct' && (!aliasSnap || !aliasSnap.exists())) {
        tx.set(aliasRef, {
          aliasId,
          uid: params.uid,
          email: cleanEmail,
          displayName: cleanName,
          matricula,
          authMethod,
          createdAt: serverTimestamp(),
        });
      }

      return {
        ...userData,
        createdAt: null,
        updatedAt: null,
      };
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('permission-denied') &&
      !err.message.includes('Missing or insufficient')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `users/${params.uid}`);
  }
}

export async function updateOwnProfile(params: {
  uid: string;
  displayName: string;
  birthDate: string;
  previousDisplayName?: string;
  previousBirthDate?: string;
  matricula?: string;
  email?: string;
  authMethod?: 'direct' | 'password' | 'google';
  isAnonymous?: boolean;
}): Promise<void> {
  const cleanName = params.displayName.trim().slice(0, 80);
  const cleanBirthDate = params.birthDate.trim();
  if (cleanName.length < 2) {
    throw new Error('O nome precisa ter pelo menos 2 caracteres.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanBirthDate)) {
    throw new Error('Data de nascimento inválida.');
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', params.uid), {
      displayName: cleanName,
      birthDate: cleanBirthDate,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, 'publicProfiles', params.uid), {
      displayName: cleanName,
    });
    await batch.commit();

    // Keep accountLookup & loginAlias hashes synchronized when user edits name or birth date
    if (params.matricula) {
      const authMethod: 'direct' | 'password' | 'google' =
        params.authMethod || (params.isAnonymous ? 'direct' : 'password');
      try {
        const newLookupId = await computeAccountLookupId(cleanName, cleanBirthDate);
        const oldLookupId =
          params.previousDisplayName && params.previousBirthDate
            ? await computeAccountLookupId(
                params.previousDisplayName,
                params.previousBirthDate
              )
            : null;
        const newRef = doc(db, 'accountLookups', newLookupId);
        const newSnap = await getDoc(newRef);

        if (!newSnap.exists()) {
          await setDoc(newRef, {
            lookupId: newLookupId,
            uid: params.uid,
            matricula: params.matricula,
            displayName: cleanName,
            authMethod,
            createdAt: serverTimestamp(),
          });
          if (oldLookupId && oldLookupId !== newLookupId) {
            await deleteDoc(doc(db, 'accountLookups', oldLookupId)).catch(() => {});
          }
        } else if ((newSnap.data() as AccountLookup).uid === params.uid) {
          await updateDoc(newRef, { displayName: cleanName });
        }
      } catch {
        // Non-blocking lookup sync
      }

      if (authMethod !== 'direct' && params.email && params.email.includes('@')) {
        try {
          const newAliasId = await computeLoginAliasId(cleanName);
          const oldAliasId = params.previousDisplayName
            ? await computeLoginAliasId(params.previousDisplayName)
            : null;
          const newAliasRef = doc(db, 'loginAliases', newAliasId);
          const newAliasSnap = await getDoc(newAliasRef);
          if (!newAliasSnap.exists()) {
            await setDoc(newAliasRef, {
              aliasId: newAliasId,
              uid: params.uid,
              email: params.email,
              displayName: cleanName,
              matricula: params.matricula,
              authMethod,
              createdAt: serverTimestamp(),
            });
            if (oldAliasId && oldAliasId !== newAliasId) {
              await deleteDoc(doc(db, 'loginAliases', oldAliasId)).catch(() => {});
            }
          } else if ((newAliasSnap.data() as LoginAlias).uid === params.uid) {
            await updateDoc(newAliasRef, { displayName: cleanName });
          }
        } catch {
          // Non-blocking alias sync
        }
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${params.uid}`);
  }
}

export async function placeBid(params: {
  itemId: string;
  amount: number;
  user: UserAccount;
}): Promise<void> {
  const cleanAmount = assertPositiveSafeInt(params.amount, 'O valor do lance');
  if (isUserBlocked(params.user)) {
    throw new Error('Sua conta está bloqueada para novos lances. Fale com um administrador.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const itemRef = doc(db, 'auctionItems', params.itemId);
      const userRef = doc(db, 'users', params.user.uid);
      const [itemSnap, userSnap] = await Promise.all([
        tx.get(itemRef),
        tx.get(userRef),
      ]);

      if (!itemSnap.exists()) {
        throw new Error('Este item não está mais disponível.');
      }
      if (!userSnap.exists()) {
        throw new Error('Cadastro de usuário não encontrado.');
      }

      const item = itemSnap.data() as AuctionItem;
      const freshUser = userSnap.data() as UserAccount;

      if (isUserBlocked(freshUser)) {
        throw new Error('Sua conta está bloqueada para realizar lances.');
      }
      if (item.status !== 'active') {
        throw new Error('Este leilão não está mais aberto para lances.');
      }
      if (item.currentWinnerUid === freshUser.uid) {
        throw new Error('Você já está com o maior lance neste item.');
      }

      const minAllowed =
        item.bidCount === 0
          ? item.startingPrice
          : item.currentBid + item.minIncrement;

      if (cleanAmount < minAllowed) {
        throw new Error(`O lance mínimo atual é ${minAllowed} moedas.`);
      }
      if (freshUser.balance < cleanAmount) {
        throw new Error(
          `Saldo insuficiente. Você tem ${freshUser.balance} moedas disponíveis.`
        );
      }

      const nextBidCount = item.bidCount + 1;
      const bidId = `bid_${nextBidCount}`;
      const bidRef = doc(db, 'auctionItems', params.itemId, 'bids', bidId);

      tx.update(itemRef, {
        currentBid: cleanAmount,
        bidCount: nextBidCount,
        currentWinnerUid: freshUser.uid,
        currentWinnerName: freshUser.displayName,
        currentWinnerMatricula: freshUser.matricula,
        updatedAt: serverTimestamp(),
      });

      tx.set(bidRef, {
        bidNumber: nextBidCount,
        itemId: params.itemId,
        bidderUid: freshUser.uid,
        bidderName: freshUser.displayName,
        bidderMatricula: freshUser.matricula,
        amount: cleanAmount,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('permission-denied') &&
      !err.message.includes('Missing or insufficient')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `auctionItems/${params.itemId}`);
  }
}

/**
 * Atomic payment transaction:
 * 1. Reads item, buyer account, idempotency receipt, and ADM treasury BEFORE any writes.
 * 2. Debits exact winning bid from fresh buyer balance (never stale client state).
 * 3. Credits exact same amount to ADM treasury (/treasury/main).
 * 4. Marks item as 'paid' and writes immutable ledger receipt 'pay_{itemId}'.
 */
export async function payAuctionItem(params: {
  itemId: string;
  user: UserAccount;
  idempotencyKey: string;
}): Promise<void> {
  const txId = `pay_${params.itemId}`;
  const cleanKey = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleanKey.length < 8) {
    throw new Error('Chave de segurança inválida. Tente novamente.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const itemRef = doc(db, 'auctionItems', params.itemId);
      const userRef = doc(db, 'users', params.user.uid);
      const ledgerRef = doc(db, 'transactions', txId);
      const treasuryRef = doc(db, 'treasury', 'main');

      const [itemSnap, userSnap, ledgerSnap, treasurySnap] = await Promise.all([
        tx.get(itemRef),
        tx.get(userRef),
        tx.get(ledgerRef),
        tx.get(treasuryRef),
      ]);

      if (!itemSnap.exists()) {
        throw new Error('Item não encontrado.');
      }
      if (!userSnap.exists()) {
        throw new Error('Conta de usuário não encontrada.');
      }
      if (ledgerSnap.exists()) {
        throw new Error('Este pagamento já foi processado anteriormente.');
      }

      const item = itemSnap.data() as AuctionItem;
      const freshUser = userSnap.data() as UserAccount;

      if (isUserBlocked(freshUser)) {
        throw new Error('Sua conta está bloqueada para pagamentos.');
      }
      if (item.status === 'paid') {
        throw new Error('Este item já foi pago.');
      }
      if (item.status !== 'payment_open') {
        throw new Error('Este item ainda não foi liberado para pagamento pelo administrador.');
      }
      if (item.currentWinnerUid !== freshUser.uid) {
        throw new Error('Apenas o vencedor do leilão pode efetuar este pagamento.');
      }

      const price = assertPositiveSafeInt(item.currentBid, 'Valor do pagamento');
      if (freshUser.balance < price) {
        throw new Error(
          `Saldo insuficiente (${freshUser.balance} moedas). Você precisa de ${price} moedas.`
        );
      }

      const balanceBefore = freshUser.balance;
      const balanceAfter = balanceBefore - price;

      const currentTreasury = treasurySnap.exists()
        ? (treasurySnap.data() as TreasuryWallet)
        : { balance: 0, totalReceived: 0, totalDistributed: 0 };

      tx.update(userRef, {
        balance: balanceAfter,
        lastTransactionId: txId,
        updatedAt: serverTimestamp(),
      });

      tx.update(itemRef, {
        status: 'paid',
        paymentTransactionId: txId,
        updatedAt: serverTimestamp(),
      });

      const nextTreasury = {
        balance: currentTreasury.balance + price,
        totalReceived: currentTreasury.totalReceived + price,
        totalDistributed: currentTreasury.totalDistributed,
        lastTransactionId: txId,
        updatedAt: serverTimestamp(),
      };
      if (treasurySnap.exists()) {
        tx.update(treasuryRef, nextTreasury);
      } else {
        tx.set(treasuryRef, nextTreasury);
      }

      tx.set(ledgerRef, {
        id: txId,
        type: 'auction_payment',
        amount: -price,
        balanceBefore,
        balanceAfter,
        targetUid: freshUser.uid,
        targetName: freshUser.displayName,
        targetMatricula: freshUser.matricula,
        actorUid: freshUser.uid,
        actorName: freshUser.displayName,
        itemId: item.id,
        itemTitle: item.title.slice(0, 120),
        reason: `Pagamento do item arrematado: ${item.title} (creditado na Carteira ADM)`.slice(
          0,
          300
        ),
        idempotencyKey: cleanKey,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('permission-denied') &&
      !err.message.includes('Missing or insufficient')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
  }
}

export async function createAuctionItem(params: {
  title: string;
  description: string;
  category: string;
  imageUrl: string;
  uploadedDataUrl: string | null;
  startingPrice: number;
  minIncrement: number;
  initialStatus?: 'archived' | 'active';
  adminUid: string;
}): Promise<string> {
  const title = params.title.trim().slice(0, 100);
  const description = params.description.trim().slice(0, 1500);
  const category = params.category.trim().slice(0, 40);
  const startingPrice = assertPositiveSafeInt(params.startingPrice, 'Valor inicial');
  const minIncrement = assertPositiveSafeInt(params.minIncrement, 'Incremento mínimo');
  const hasUploadedImage = Boolean(params.uploadedDataUrl);
  const imageUrl = hasUploadedImage ? '' : params.imageUrl.trim();
  const initialStatus = params.initialStatus === 'archived' ? 'archived' : 'active';

  if (title.length < 2) throw new Error('Informe o título do item.');
  if (description.length < 5) {
    throw new Error('Informe uma descrição com pelo menos 5 caracteres.');
  }
  if (!isValidImageUrlInput(imageUrl)) {
    throw new Error('URL da imagem inválida. Use https:// ou envie uma foto do aparelho.');
  }

  const itemId = createSafeId('item');

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'auctionItems', itemId), {
      id: itemId,
      title,
      description,
      category,
      imageUrl,
      hasUploadedImage,
      startingPrice,
      minIncrement,
      currentBid: 0,
      bidCount: 0,
      currentWinnerUid: '',
      currentWinnerName: '',
      currentWinnerMatricula: '',
      status: initialStatus,
      createdByUid: params.adminUid,
      paymentReleasedByUid: '',
      paymentTransactionId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (params.uploadedDataUrl) {
      batch.set(doc(db, 'itemImages', itemId), {
        itemId,
        dataUrl: params.uploadedDataUrl,
        uploadedByUid: params.adminUid,
        createdAt: serverTimestamp(),
      });
      setItemImageCache(itemId, params.uploadedDataUrl);
    }

    await batch.commit();
    return itemId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `auctionItems/${itemId}`);
  }
}

export async function updateAuctionItem(params: {
  item: AuctionItem;
  title: string;
  description: string;
  category: string;
  imageUrl: string;
  uploadedDataUrl: string | null;
  startingPrice: number;
  minIncrement: number;
  nextStatus?: 'archived' | 'active';
  adminUid: string;
}): Promise<void> {
  const title = params.title.trim().slice(0, 100);
  const description = params.description.trim().slice(0, 1500);
  const category = params.category.trim().slice(0, 40);
  const minIncrement = assertPositiveSafeInt(params.minIncrement, 'Incremento mínimo');
  const startingPrice = assertPositiveSafeInt(params.startingPrice, 'Valor inicial');

  if (title.length < 2) throw new Error('Informe o título do item.');
  if (description.length < 5) {
    throw new Error('Informe uma descrição com pelo menos 5 caracteres.');
  }

  const useUploaded = Boolean(params.uploadedDataUrl);
  const keepExistingUpload =
    !useUploaded && params.item.hasUploadedImage && !params.imageUrl.trim();
  const hasUploadedImage = useUploaded || keepExistingUpload;
  const imageUrl = hasUploadedImage ? '' : params.imageUrl.trim();

  if (!isValidImageUrlInput(imageUrl)) {
    throw new Error('URL da imagem inválida.');
  }

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      title,
      description,
      category,
      imageUrl,
      hasUploadedImage,
      minIncrement,
      updatedAt: serverTimestamp(),
    };
    if (params.item.bidCount === 0) {
      updatePayload.startingPrice = startingPrice;
      if (
        params.nextStatus &&
        (params.item.status === 'archived' || params.item.status === 'active') &&
        params.nextStatus !== params.item.status
      ) {
        updatePayload.status = params.nextStatus;
      }
    }

    batch.update(doc(db, 'auctionItems', params.item.id), updatePayload);

    if (params.uploadedDataUrl) {
      batch.set(doc(db, 'itemImages', params.item.id), {
        itemId: params.item.id,
        dataUrl: params.uploadedDataUrl,
        uploadedByUid: params.adminUid,
        createdAt: serverTimestamp(),
      });
      setItemImageCache(params.item.id, params.uploadedDataUrl);
    }

    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `auctionItems/${params.item.id}`);
  }
}

export async function releaseItemForPayment(
  itemId: string,
  adminUid: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'auctionItems', itemId), {
      status: 'payment_open',
      paymentReleasedByUid: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `auctionItems/${itemId}`);
  }
}

export async function reopenItemForBidding(itemId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'auctionItems', itemId), {
      status: 'active',
      paymentReleasedByUid: '',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `auctionItems/${itemId}`);
  }
}

export async function publishAuctionItem(itemId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'auctionItems', itemId), {
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `auctionItems/${itemId}`);
  }
}

export async function archiveAuctionItem(itemId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'auctionItems', itemId), {
      status: 'archived',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `auctionItems/${itemId}`);
  }
}

export async function cancelAuctionItem(itemId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'auctionItems', itemId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `auctionItems/${itemId}`);
  }
}

export async function deleteEmptyAuctionItem(
  itemId: string,
  hasUploadedImage: boolean
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'auctionItems', itemId));
    if (hasUploadedImage) {
      await deleteDoc(doc(db, 'itemImages', itemId)).catch(() => {});
      itemImageCache.delete(itemId);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `auctionItems/${itemId}`);
  }
}

/**
 * Atomic & idempotent credit/debit adjustment.
 * Uses the caller's idempotencyKey directly as the Firestore transaction doc ID,
 * reads target user + ledger + treasury BEFORE any writes, and never relies on stale client balance.
 */
export async function adminAdjustUserBalance(params: {
  targetUid: string;
  type: 'admin_credit' | 'admin_debit';
  amount: number;
  reason: string;
  idempotencyKey: string;
  adminUser: UserAccount;
  useTreasury?: boolean;
}): Promise<void> {
  const cleanAmount = assertPositiveSafeInt(params.amount, 'Quantidade de moedas');
  const cleanReason = params.reason.trim().slice(0, 300);
  const cleanKey = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '');

  if (cleanReason.length < 5) {
    throw new Error('Descreva o motivo do ajuste (mínimo 5 caracteres).');
  }
  if (cleanKey.length < 8 || cleanKey.length > 128) {
    throw new Error('Chave de segurança inválida.');
  }

  // Deterministic doc ID guarantees true network-retry & race-condition idempotency
  const txId = cleanKey;
  const signedDelta = params.type === 'admin_credit' ? cleanAmount : -cleanAmount;
  const syncTreasury = Boolean(params.useTreasury);

  try {
    await runTransaction(db, async (tx) => {
      const targetRef = doc(db, 'users', params.targetUid);
      const ledgerRef = doc(db, 'transactions', txId);
      const treasuryRef = doc(db, 'treasury', 'main');

      const [targetSnap, ledgerSnap, treasurySnap] = await Promise.all([
        tx.get(targetRef),
        tx.get(ledgerRef),
        syncTreasury ? tx.get(treasuryRef) : Promise.resolve(null),
      ]);

      if (ledgerSnap.exists()) {
        throw new Error('Esta transação já foi processada anteriormente (duplicidade bloqueada).');
      }
      if (!targetSnap.exists()) {
        throw new Error('Usuário não encontrado.');
      }

      const target = targetSnap.data() as UserAccount;
      const balanceBefore = target.balance;
      const balanceAfter = balanceBefore + signedDelta;

      if (!Number.isSafeInteger(balanceAfter) || balanceAfter < 0) {
        throw new Error(
          `Débito negado: o saldo atual (${balanceBefore} moedas) ficaria negativo.`
        );
      }

      if (syncTreasury && treasurySnap) {
        const currentTreasury = treasurySnap.exists()
          ? (treasurySnap.data() as TreasuryWallet)
          : { balance: 0, totalReceived: 0, totalDistributed: 0 };

        if (params.type === 'admin_credit') {
          if (currentTreasury.balance < cleanAmount) {
            throw new Error(
              `Saldo insuficiente na Carteira ADM (${currentTreasury.balance} moedas disponíveis).`
            );
          }
          const updatedTreasury = {
            balance: currentTreasury.balance - cleanAmount,
            totalReceived: currentTreasury.totalReceived,
            totalDistributed: currentTreasury.totalDistributed + cleanAmount,
            lastTransactionId: txId,
            updatedAt: serverTimestamp(),
          };
          if (treasurySnap.exists()) {
            tx.update(treasuryRef, updatedTreasury);
          } else {
            tx.set(treasuryRef, updatedTreasury);
          }
        } else {
          const updatedTreasury = {
            balance: currentTreasury.balance + cleanAmount,
            totalReceived: currentTreasury.totalReceived + cleanAmount,
            totalDistributed: currentTreasury.totalDistributed,
            lastTransactionId: txId,
            updatedAt: serverTimestamp(),
          };
          if (treasurySnap.exists()) {
            tx.update(treasuryRef, updatedTreasury);
          } else {
            tx.set(treasuryRef, updatedTreasury);
          }
        }
      }

      tx.update(targetRef, {
        balance: balanceAfter,
        lastTransactionId: txId,
        updatedAt: serverTimestamp(),
      });

      const suffix =
        syncTreasury && params.type === 'admin_credit'
          ? ' [Origem: Carteira ADM]'
          : syncTreasury && params.type === 'admin_debit'
          ? ' [Destino: Carteira ADM]'
          : '';

      tx.set(ledgerRef, {
        id: txId,
        type: params.type,
        amount: signedDelta,
        balanceBefore,
        balanceAfter,
        targetUid: target.uid,
        targetName: target.displayName,
        targetMatricula: target.matricula,
        actorUid: params.adminUser.uid,
        actorName: params.adminUser.displayName,
        itemId: '',
        itemTitle: '',
        reason: `${cleanReason}${suffix}`.slice(0, 300),
        idempotencyKey: cleanKey,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('permission-denied') &&
      !err.message.includes('Missing or insufficient')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
  }
}

export async function syncTreasuryFromPaidItems(
  adminUser: UserAccount,
  paidItemsTotal: number
): Promise<void> {
  const safeTotal = Math.max(0, Math.floor(paidItemsTotal));
  if (safeTotal === 0) {
    throw new Error('Ainda não há itens pagos para sincronizar.');
  }

  const txId = createSafeId('tsync');

  try {
    await runTransaction(db, async (tx) => {
      const treasuryRef = doc(db, 'treasury', 'main');
      const ledgerRef = doc(db, 'transactions', txId);

      const treasurySnap = await tx.get(treasuryRef);
      if (treasurySnap.exists()) {
        throw new Error('A Carteira ADM já está inicializada e sincronizada.');
      }

      tx.set(treasuryRef, {
        balance: safeTotal,
        totalReceived: safeTotal,
        totalDistributed: 0,
        lastTransactionId: txId,
        updatedAt: serverTimestamp(),
      });

      tx.set(ledgerRef, {
        id: txId,
        type: 'treasury_sync',
        amount: safeTotal,
        balanceBefore: 0,
        balanceAfter: safeTotal,
        targetUid: adminUser.uid,
        targetName: adminUser.displayName,
        targetMatricula: adminUser.matricula,
        actorUid: adminUser.uid,
        actorName: adminUser.displayName,
        itemId: '',
        itemTitle: '',
        reason: 'Conciliação inicial da Carteira ADM com vendas anteriores.',
        idempotencyKey: txId,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('permission-denied') &&
      !err.message.includes('Missing or insufficient')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, 'treasury/main');
  }
}

export async function adminToggleUserStatus(
  targetUser: UserAccount,
  newStatus: UserStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', targetUser.uid), {
      status: newStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function adminSetUserRole(
  targetUser: UserAccount,
  newRole: UserRole,
  adminUid: string
): Promise<void> {
  if (targetUser.email === BOOTSTRAPPED_ADMIN_EMAIL && newRole === 'user') {
    throw new Error('O administrador principal não pode ter a permissão removida.');
  }

  try {
    if (newRole === 'admin' || newRole === 'adm') {
      if (targetUser.email) {
        await setDoc(doc(db, 'admins', targetUser.uid), {
          uid: targetUser.uid,
          email: targetUser.email,
          grantedByUid: adminUid,
          createdAt: serverTimestamp(),
        });
      }
      await updateDoc(doc(db, 'users', targetUser.uid), {
        role: 'admin',
        status: 'adm',
        updatedAt: serverTimestamp(),
      });
    } else {
      if (targetUser.email) {
        await deleteDoc(doc(db, 'admins', targetUser.uid)).catch(() => {});
      }
      await updateDoc(doc(db, 'users', targetUser.uid), {
        role: 'user',
        status: 'ativo',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${targetUser.uid}`);
  }
}

export async function seedSampleItems(adminUid: string): Promise<number> {
  const existingSnap = await getDocs(
    query(collection(db, 'auctionItems'), limit(1))
  );
  if (!existingSnap.empty) {
    throw new Error('O catálogo já possui itens cadastrados.');
  }

  const samples = [
    {
      title: 'Câmera Analógica 35mm Clássica',
      description:
        'Corpo metálico escovado com revestimento texturizado preto, lente 50mm e visor claro. Revisada e ideal para quem curte fotografia em filme.',
      category: 'Colecionáveis',
      imageUrl: SAMPLE_GALLERY[0].url,
      startingPrice: 280,
      minIncrement: 20,
    },
    {
      title: 'Fone Wireless Studio Alumínio',
      description:
        'Headphone over-ear com acabamento fosco, almofadas macias para longas sessões e áudio balanceado. Acompanha estojo de viagem.',
      category: 'Eletrônicos',
      imageUrl: SAMPLE_GALLERY[1].url,
      startingPrice: 220,
      minIncrement: 15,
    },
    {
      title: 'Kit Café Pour-Over Cerâmica',
      description:
        'Chaleira bico de ganso preto fosco com cabo de madeira, coador em cerâmica artesanal e jarra de vidro borossilicato.',
      category: 'Casa & Café',
      imageUrl: SAMPLE_GALLERY[2].url,
      startingPrice: 150,
      minIncrement: 10,
    },
    {
      title: 'Jogo de Xadrez em Nogueira',
      description:
        'Tabuleiro maciço em madeira nogueira e bordo com peças torneadas e base em feltro. Ótimo para noites de jogos com a turma.',
      category: 'Jogos',
      imageUrl: SAMPLE_GALLERY[3].url,
      startingPrice: 190,
      minIncrement: 15,
    },
  ];

  try {
    const batch = writeBatch(db);
    samples.forEach((s) => {
      const id = createSafeId('item');
      batch.set(doc(db, 'auctionItems', id), {
        id,
        title: s.title,
        description: s.description,
        category: s.category,
        imageUrl: s.imageUrl,
        hasUploadedImage: false,
        startingPrice: s.startingPrice,
        minIncrement: s.minIncrement,
        currentBid: 0,
        bidCount: 0,
        currentWinnerUid: '',
        currentWinnerName: '',
        currentWinnerMatricula: '',
        status: 'active',
        createdByUid: adminUid,
        paymentReleasedByUid: '',
        paymentTransactionId: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    await batch.commit();
    return samples.length;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'auctionItems');
  }
}

export async function fetchUserTransactions(
  uid: string
): Promise<ReturnType<typeof getDocs>> {
  const q = query(
    collection(db, 'transactions'),
    where('targetUid', '==', uid),
    limit(50)
  );
  return getDocs(q);
}

/**
 * ADM creates a real-time debit notification (cobrança) for a specific user.
 * The user sees an instant payment card on their screen and pays atomically.
 */
export async function createDebitRequest(params: {
  targetUser: UserAccount;
  amount: number;
  title: string;
  reason: string;
  adminUser: UserAccount;
}): Promise<string> {
  const cleanAmount = assertPositiveSafeInt(params.amount, 'Valor da cobrança');
  const cleanTitle = params.title.trim().slice(0, 80);
  const cleanReason = params.reason.trim().slice(0, 300);

  if (cleanTitle.length < 2) {
    throw new Error('Informe um título curto para a cobrança (mín. 2 caracteres).');
  }
  if (cleanReason.length < 3) {
    throw new Error('Informe o motivo ou descrição da cobrança (mín. 3 caracteres).');
  }

  const requestId = createSafeId('deb');
  try {
    await setDoc(doc(db, 'debitRequests', requestId), {
      id: requestId,
      targetUid: params.targetUser.uid,
      targetName: params.targetUser.displayName,
      targetMatricula: params.targetUser.matricula,
      amount: cleanAmount,
      title: cleanTitle,
      reason: cleanReason,
      status: 'pending',
      createdByUid: params.adminUser.uid,
      createdByName: params.adminUser.displayName,
      paymentTransactionId: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return requestId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `debitRequests/${requestId}`);
  }
}

export async function cancelDebitRequest(requestId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'debitRequests', requestId), {
      status: 'cancelled',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `debitRequests/${requestId}`);
  }
}

/**
 * Atomic instant payment for an ADM debit notification:
 * 1. Reads debitRequest, user, idempotency receipt, and ADM treasury BEFORE any writes.
 * 2. Debits exact amount from fresh user balance.
 * 3. Credits exact amount to Carteira ADM (/treasury/main).
 * 4. Marks debitRequest as 'paid' and writes immutable ledger receipt 'debpay_{requestId}'.
 */
export async function payDebitRequest(params: {
  requestId: string;
  user: UserAccount;
  idempotencyKey: string;
}): Promise<void> {
  const txId = `debpay_${params.requestId}`;
  const cleanKey = params.idempotencyKey.replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleanKey.length < 8) {
    throw new Error('Chave de segurança inválida. Tente novamente.');
  }

  try {
    await runTransaction(db, async (tx) => {
      const debitRef = doc(db, 'debitRequests', params.requestId);
      const userRef = doc(db, 'users', params.user.uid);
      const ledgerRef = doc(db, 'transactions', txId);
      const treasuryRef = doc(db, 'treasury', 'main');

      const [debitSnap, userSnap, ledgerSnap, treasurySnap] = await Promise.all([
        tx.get(debitRef),
        tx.get(userRef),
        tx.get(ledgerRef),
        tx.get(treasuryRef),
      ]);

      if (!debitSnap.exists()) {
        throw new Error('Notificação de débito não encontrada.');
      }
      if (!userSnap.exists()) {
        throw new Error('Conta de usuário não encontrada.');
      }
      if (ledgerSnap.exists()) {
        throw new Error('Esta cobrança já foi paga anteriormente.');
      }

      const debitReq = debitSnap.data() as DebitRequest;
      const freshUser = userSnap.data() as UserAccount;

      if (isUserBlocked(freshUser)) {
        throw new Error('Sua conta está bloqueada para pagamentos.');
      }
      if (debitReq.status === 'paid') {
        throw new Error('Esta cobrança já foi paga.');
      }
      if (debitReq.status === 'cancelled') {
        throw new Error('Esta cobrança foi cancelada pelo administrador.');
      }
      if (debitReq.targetUid !== freshUser.uid) {
        throw new Error('Apenas o usuário cobrado pode confirmar este pagamento.');
      }

      const price = assertPositiveSafeInt(debitReq.amount, 'Valor da cobrança');
      if (freshUser.balance < price) {
        throw new Error(
          `Saldo insuficiente (${freshUser.balance} moedas). Você precisa de ${price} moedas.`
        );
      }

      const balanceBefore = freshUser.balance;
      const balanceAfter = balanceBefore - price;
      const currentTreasury = treasurySnap.exists()
        ? (treasurySnap.data() as TreasuryWallet)
        : { balance: 0, totalReceived: 0, totalDistributed: 0 };

      tx.update(userRef, {
        balance: balanceAfter,
        lastTransactionId: txId,
        updatedAt: serverTimestamp(),
      });

      tx.update(debitRef, {
        status: 'paid',
        paymentTransactionId: txId,
        updatedAt: serverTimestamp(),
      });

      const nextTreasury = {
        balance: currentTreasury.balance + price,
        totalReceived: currentTreasury.totalReceived + price,
        totalDistributed: currentTreasury.totalDistributed,
        lastTransactionId: txId,
        updatedAt: serverTimestamp(),
      };
      if (treasurySnap.exists()) {
        tx.update(treasuryRef, nextTreasury);
      } else {
        tx.set(treasuryRef, nextTreasury);
      }

      tx.set(ledgerRef, {
        id: txId,
        type: 'debit_payment',
        amount: -price,
        balanceBefore,
        balanceAfter,
        targetUid: freshUser.uid,
        targetName: freshUser.displayName,
        targetMatricula: freshUser.matricula,
        actorUid: freshUser.uid,
        actorName: freshUser.displayName,
        itemId: debitReq.id,
        itemTitle: debitReq.title.slice(0, 120),
        reason: `Cobrança ADM: ${debitReq.title} — ${debitReq.reason} (creditado na Carteira ADM)`.slice(
          0,
          300
        ),
        idempotencyKey: cleanKey,
        createdAt: serverTimestamp(),
      });
    });
  } catch (err) {
    if (
      err instanceof Error &&
      !err.message.includes('permission-denied') &&
      !err.message.includes('Missing or insufficient')
    ) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `transactions/${txId}`);
  }
}
