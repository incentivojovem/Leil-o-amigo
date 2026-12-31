import { useEffect, useMemo, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { Gavel, Search, Shield, Wallet } from 'lucide-react';
import { AdminDebitRequestModal } from './components/AdminDebitRequestModal';
import { AdminPanel } from './components/AdminPanel';
import { AuthGate } from './components/AuthGate';
import { DebitPaymentCardModal } from './components/DebitPaymentCardModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { ItemDetailModal } from './components/ItemDetailModal';
import { ItemImage } from './components/ItemImage';
import { LoadingOverlay } from './components/LoadingOverlay';
import { PaymentConfirmModal } from './components/PaymentConfirmModal';
import { WalletView } from './components/WalletView';
import { ensureOwnAccountLookup } from './lib/auctionService';
import {
  applyAuthPersistence,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { formatCoins } from './lib/format';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  isUserAdmin,
  ITEM_STATUS_LABELS,
  type AuctionItem,
  type DebitRequest,
  type ItemStatus,
  type TransactionLedger,
  type TreasuryWallet,
  type UserAccount,
} from './types/auction';

type ViewMode = 'auction' | 'wallet' | 'admin';

function AuctionApp() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');

  const [userAccount, setUserAccount] = useState<UserAccount | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [isAdminFlag, setIsAdminFlag] = useState(false);

  const [view, setView] = useState<ViewMode>('auction');
  const [items, setItems] = useState<AuctionItem[]>([]);
  const [itemsLoading, setItemsLoading] = useState(true);
  const [myTransactions, setMyTransactions] = useState<TransactionLedger[]>([]);
  const [myDebitRequests, setMyDebitRequests] = useState<DebitRequest[]>([]);
  const [adminUsers, setAdminUsers] = useState<UserAccount[]>([]);
  const [adminTransactions, setAdminTransactions] = useState<TransactionLedger[]>([]);
  const [adminDebitRequests, setAdminDebitRequests] = useState<DebitRequest[]>([]);
  const [treasury, setTreasury] = useState<TreasuryWallet | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | ItemStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [paymentItem, setPaymentItem] = useState<AuctionItem | null>(null);
  const [debitModalOpen, setDebitModalOpen] = useState(false);
  const [debitModalTarget, setDebitModalTarget] = useState<UserAccount | null>(null);
  const [manualDebitRequest, setManualDebitRequest] = useState<DebitRequest | null>(null);
  const [dismissedDebitIds, setDismissedDebitIds] = useState<string[]>([]);
  const [signingOut, setSigningOut] = useState(false);
  const [toast, setToast] = useState<{ text: string; isError?: boolean } | null>(null);

  const notify = (text: string, isError = false) => {
    setToast({ text, isError });
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 1. Auth state listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (fbUser) => {
      setFirebaseUser(fbUser);
      setAuthReady(true);
      if (!fbUser) {
        setUserAccount(null);
        setProfileLoading(false);
        setIsAdminFlag(false);
        setItems([]);
        setMyTransactions([]);
        setMyDebitRequests([]);
        setAdminUsers([]);
        setAdminTransactions([]);
        setAdminDebitRequests([]);
        setTreasury(null);
        setDismissedDebitIds([]);
        setManualDebitRequest(null);
        setDebitModalOpen(false);
        setView('auction');
      } else {
        setProfileLoading(true);
      }
    });
    return unsub;
  }, []);

  // 2. User account & admin check listener
  const uid = firebaseUser?.uid ?? null;
  const email = firebaseUser?.email ?? '';
  const emailVerified = firebaseUser?.emailVerified ?? false;

  useEffect(() => {
    if (!authReady || !uid) return;

    const userPath = `users/${uid}`;
    const unsubUser = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setUserAccount(snap.data() as UserAccount);
        } else {
          setUserAccount(null);
        }
        setProfileLoading(false);
      },
      (err) => {
        setProfileLoading(false);
        handleFirestoreError(err, OperationType.GET, userPath);
      }
    );

    const bootstrapped = emailVerified && email === BOOTSTRAPPED_ADMIN_EMAIL;
    if (bootstrapped) {
      setIsAdminFlag(true);
      return () => unsubUser();
    }

    const adminRef = doc(db, 'admins', uid);
    const unsubAdmin = onSnapshot(
      adminRef,
      (snap) => setIsAdminFlag(snap.exists()),
      () => setIsAdminFlag(false)
    );

    return () => {
      unsubUser();
      unsubAdmin();
    };
  }, [authReady, uid, email, emailVerified]);

  // Recognizes status == "adm" set directly in Firestore Console as well as role/admin doc/bootstrapped email
  const effectiveIsAdmin =
    isAdminFlag ||
    (emailVerified && email === BOOTSTRAPPED_ADMIN_EMAIL) ||
    isUserAdmin(userAccount);

  // Backfill accountLookups & loginAliases hashes silently for existing accounts
  const userAccountUid = userAccount?.uid ?? null;
  const authMethod: 'direct' | 'password' | 'google' = firebaseUser?.isAnonymous
    ? 'direct'
    : firebaseUser?.providerData.some((p) => p.providerId === 'google.com')
    ? 'google'
    : 'password';
  const isGoogleAuthUser = authMethod === 'google';
  useEffect(() => {
    if (!authReady || !uid || !userAccount) return;
    void ensureOwnAccountLookup(userAccount, authMethod, email);
  }, [authReady, uid, userAccountUid, authMethod, email]);

  // 3. Auction items listener
  useEffect(() => {
    if (!authReady || !uid || !userAccount) return;
    setItemsLoading(true);

    const q = effectiveIsAdmin
      ? query(
          collection(db, 'auctionItems'),
          orderBy('createdAt', 'desc'),
          limit(60)
        )
      : query(
          collection(db, 'auctionItems'),
          where('status', 'in', ['active', 'payment_open', 'paid']),
          limit(60)
        );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as AuctionItem);
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return tb - ta;
        });
        setItems(list);
        setItemsLoading(false);
      },
      (err) => {
        setItemsLoading(false);
        handleFirestoreError(err, OperationType.LIST, 'auctionItems');
      }
    );
    return unsub;
  }, [authReady, uid, userAccount?.uid, effectiveIsAdmin]);

  // 4. Personal transactions listener
  useEffect(() => {
    if (!authReady || !uid || !userAccount) return;

    const q = query(
      collection(db, 'transactions'),
      where('targetUid', '==', uid),
      limit(50)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as TransactionLedger);
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return tb - ta;
        });
        setMyTransactions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );
    return unsub;
  }, [authReady, uid, userAccount?.uid]);

  // 4b. Personal real-time ADM debit notifications listener
  useEffect(() => {
    if (!authReady || !uid || !userAccount) return;

    const q = query(
      collection(db, 'debitRequests'),
      where('targetUid', '==', uid),
      limit(30)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs.map((d) => d.data() as DebitRequest);
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return tb - ta;
        });
        setMyDebitRequests(list);
      },
      () => setMyDebitRequests([])
    );
    return unsub;
  }, [authReady, uid, userAccount?.uid]);

  // 5. Admin-only listeners (Users, full ledger, debit notifications, and Carteira ADM treasury wallet)
  useEffect(() => {
    if (!authReady || !uid || !userAccount || !effectiveIsAdmin) return;

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as UserAccount);
        list.sort((a, b) => a.registrationSeq - b.registrationSeq);
        setAdminUsers(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'users')
    );

    const unsubAllTx = onSnapshot(
      query(collection(db, 'transactions'), limit(150)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as TransactionLedger);
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return tb - ta;
        });
        setAdminTransactions(list);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );

    const unsubAdminDebits = onSnapshot(
      query(collection(db, 'debitRequests'), limit(60)),
      (snap) => {
        const list = snap.docs.map((d) => d.data() as DebitRequest);
        list.sort((a, b) => {
          const ta = a.createdAt?.toMillis() ?? 0;
          const tb = b.createdAt?.toMillis() ?? 0;
          return tb - ta;
        });
        setAdminDebitRequests(list);
      },
      () => setAdminDebitRequests([])
    );

    const unsubTreasury = onSnapshot(
      doc(db, 'treasury', 'main'),
      (snap) => {
        setTreasury(snap.exists() ? (snap.data() as TreasuryWallet) : null);
      },
      () => setTreasury(null)
    );

    return () => {
      unsubUsers();
      unsubAllTx();
      unsubAdminDebits();
      unsubTreasury();
    };
  }, [authReady, uid, userAccount?.uid, effectiveIsAdmin]);

  const handleGoogleSignIn = async (keepSignedIn = true) => {
    setAuthError('');
    try {
      await applyAuthPersistence(keepSignedIn);
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      if (err instanceof Error && err.message.includes('popup-closed')) {
        return;
      }
      setAuthError('Não foi possível entrar com o Google. Tente novamente.');
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut(auth);
    } finally {
      setSigningOut(false);
    }
  };

  const openDebitModal = (target?: UserAccount | null) => {
    setDebitModalTarget(target ?? null);
    setDebitModalOpen(true);
  };

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? null,
    [items, selectedItemId]
  );

  const myPendingDebitRequests = useMemo(
    () => myDebitRequests.filter((r) => r.status === 'pending'),
    [myDebitRequests]
  );

  // Instant popup for any newly received pending debit notification not yet snoozed
  const autoPopupDebitRequest = useMemo(
    () =>
      myPendingDebitRequests.find((r) => !dismissedDebitIds.includes(r.id)) ??
      null,
    [myPendingDebitRequests, dismissedDebitIds]
  );

  const activeDebitPaymentCard = manualDebitRequest
    ? myPendingDebitRequests.find((r) => r.id === manualDebitRequest.id) ?? null
    : autoPopupDebitRequest;

  const myPendingPaymentsCount = useMemo(
    () =>
      items.filter(
        (i) => i.status === 'payment_open' && i.currentWinnerUid === userAccount?.uid
      ).length + myPendingDebitRequests.length,
    [items, userAccount?.uid, myPendingDebitRequests.length]
  );

  const visibleItems = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      // Paid items are automatically archived and removed from the Leilão feed
      if (item.status === 'archived' || item.status === 'paid') return false;
      if (!effectiveIsAdmin && item.status === 'cancelled') return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!term) return true;
      return (
        item.title.toLowerCase().includes(term) ||
        item.description.toLowerCase().includes(term) ||
        item.category.toLowerCase().includes(term)
      );
    });
  }, [items, statusFilter, searchQuery, effectiveIsAdmin]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F4F6FB]">
        <LoadingOverlay
          visible={true}
          message="Carregando LanceAmigo..."
          subtitle="Sincronizando sua sessão e o catálogo em tempo real."
        />
      </div>
    );
  }

  if (!firebaseUser || !userAccount) {
    return (
      <AuthGate
        firebaseUser={firebaseUser}
        authLoading={Boolean(firebaseUser && isGoogleAuthUser && profileLoading)}
        onGoogleSignIn={handleGoogleSignIn}
        onSignOut={handleSignOut}
        onRegistered={(account) => {
          setUserAccount(account);
          notify(
            `Bem-vindo! Sua matrícula é ${account.matricula} e você recebeu 1.000 moedas.`
          );
        }}
        authError={authError}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6FB] flex flex-col pb-16 md:pb-0">
      <LoadingOverlay visible={signingOut} message="Saindo da conta..." />
      {/* Clean 3-zone top bar */}
      <header className="sticky top-0 z-30 bg-[#F4F6FB]/95 backdrop-blur-xs border-b border-[#E2E8F0]">
        <div className="w-full max-w-[1200px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setView('auction')}
            className="font-display text-lg font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Lance<span className="text-[#2563EB]">Amigo</span>
          </button>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            <button
              type="button"
              onClick={() => setView('auction')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                view === 'auction'
                  ? 'text-[#0F172A] border-b-2 border-[#2563EB]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Leilão
            </button>
            <button
              type="button"
              onClick={() => setView('wallet')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                view === 'wallet'
                  ? 'text-[#0F172A] border-b-2 border-[#2563EB]'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Carteira
              {myPendingPaymentsCount > 0 ? ` (${myPendingPaymentsCount})` : ''}
            </button>
            {effectiveIsAdmin && (
              <button
                type="button"
                onClick={() => setView('admin')}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  view === 'admin'
                    ? 'text-[#0F172A] border-b-2 border-[#2563EB]'
                    : 'text-[#64748B] hover:text-[#0F172A]'
                }`}
              >
                Admin
              </button>
            )}
          </nav>

          <button
            type="button"
            onClick={() => setView('wallet')}
            className="px-3.5 py-2 text-xs sm:text-sm font-mono font-semibold text-[#059669] bg-white border border-[#E2E8F0] hover:border-[#2563EB]/40 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
          >
            {formatCoins(userAccount.balance)} moedas
          </button>
        </div>
      </header>

      {/* Inline feedback banner */}
      {toast && (
        <div className="w-full max-w-[1200px] mx-auto px-4 sm:px-8 pt-4">
          <div
            role="status"
            className={`px-4 py-3 text-sm rounded-xl border flex items-center justify-between gap-4 ${
              toast.isError
                ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                : 'bg-[#ECFDF5] border-[#A7F3D0] text-[#047857]'
            }`}
          >
            <span>{toast.text}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-xs font-semibold underline cursor-pointer shrink-0"
            >
              Fechar
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-8 py-6 sm:py-8">
        {view === 'auction' && (
          <div className="space-y-6">
            <section className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <p className="text-xs text-[#64748B] font-mono tabular-nums">
                  {userAccount.displayName} · {userAccount.matricula}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight mt-1">
                  Itens em leilão
                </h1>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5 sm:items-center">
                <div className="relative">
                  <Search className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Buscar item..."
                    className="w-full sm:w-56 min-h-[42px] pl-9 pr-3.5 py-2 text-sm bg-white border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2563EB]"
                  />
                </div>

                <div className="flex items-center gap-1 p-1 bg-[#E8EDF7] rounded-xl overflow-x-auto">
                  {(
                    [
                      ['all', 'Todos'],
                      ['active', 'Abertos'],
                      ['payment_open', 'Pagamento'],
                    ] as ['all' | ItemStatus, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setStatusFilter(val)}
                      className={`min-h-[34px] px-3 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                        statusFilter === val
                          ? 'bg-white text-[#0F172A] shadow-xs'
                          : 'text-[#475569] hover:text-[#0F172A]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {myPendingDebitRequests.length > 0 && (
              <div className="bg-[#EFF6FF] border border-[#BFDBFE] rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-sm text-[#1E3A8A]">
                  Você recebeu{' '}
                  <strong className="font-semibold">
                    {myPendingDebitRequests.length}{' '}
                    {myPendingDebitRequests.length === 1
                      ? 'cobrança do ADM'
                      : 'cobranças do ADM'}
                  </strong>{' '}
                  aguardando confirmação.
                </p>
                <button
                  type="button"
                  onClick={() => setManualDebitRequest(myPendingDebitRequests[0])}
                  className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#059669] hover:bg-[#047857] rounded-xl cursor-pointer whitespace-nowrap shrink-0"
                >
                  Abrir card de pagamento
                </button>
              </div>
            )}

            {myPendingPaymentsCount > myPendingDebitRequests.length && (
              <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-2xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-sm text-[#92400E]">
                  Você tem{' '}
                  <strong className="font-semibold">
                    {myPendingPaymentsCount - myPendingDebitRequests.length}{' '}
                    {myPendingPaymentsCount - myPendingDebitRequests.length === 1
                      ? 'item liberado para pagamento'
                      : 'itens liberados para pagamento'}
                  </strong>
                  .
                </p>
                <button
                  type="button"
                  onClick={() => setView('wallet')}
                  className="min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl cursor-pointer whitespace-nowrap shrink-0"
                >
                  Ir para pagamento
                </button>
              </div>
            )}

            {itemsLoading ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {[1, 2, 3].map((k) => (
                  <div
                    key={k}
                    className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden animate-pulse"
                  >
                    <div className="aspect-[4/3] bg-[#E8EDF7]" />
                    <div className="p-5 space-y-3">
                      <div className="h-3 w-24 bg-[#E8EDF7] rounded" />
                      <div className="h-5 w-3/4 bg-[#E8EDF7] rounded" />
                      <div className="h-4 w-1/2 bg-[#E8EDF7] rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : visibleItems.length === 0 ? (
              <div className="bg-white border border-[#E2E8F0] rounded-2xl p-10 text-center space-y-3">
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Nenhum item disponível neste filtro
                </h2>
                <p className="text-sm text-[#475569] max-w-md mx-auto">
                  {effectiveIsAdmin
                    ? 'Acesse o painel Admin para cadastrar novos itens ou carregar exemplos prontos.'
                    : 'Aguarde o administrador publicar novos itens para começar a dar lances.'}
                </p>
                {effectiveIsAdmin && (
                  <button
                    type="button"
                    onClick={() => setView('admin')}
                    className="mt-1 inline-flex items-center justify-center min-h-[42px] px-5 py-2 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl cursor-pointer"
                  >
                    Abrir painel Admin
                  </button>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                {visibleItems.map((item) => {
                  const displayPrice =
                    item.bidCount === 0 ? item.startingPrice : item.currentBid;
                  const isMineToPay =
                    item.status === 'payment_open' &&
                    item.currentWinnerUid === userAccount.uid;
                  const isLeading =
                    item.status === 'active' &&
                    item.currentWinnerUid === userAccount.uid;

                  return (
                    <article
                      key={item.id}
                      onClick={() => setSelectedItemId(item.id)}
                      className="group bg-white border border-[#E2E8F0] hover:border-[#93C5FD] rounded-2xl overflow-hidden flex flex-col transition-all duration-150 hover:-translate-y-0.5 hover:shadow-sm cursor-pointer"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden bg-[#E8EDF7]">
                        <ItemImage
                          itemId={item.id}
                          imageUrl={item.imageUrl}
                          hasUploadedImage={item.hasUploadedImage}
                          alt={item.title}
                          className="w-full h-full transition-transform duration-200 group-hover:scale-[1.02]"
                        />
                      </div>

                      <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-1.5">
                          <p className="text-xs text-[#64748B] flex items-center gap-1.5">
                            <span className="font-medium">{item.category}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                item.status === 'active'
                                  ? 'text-[#2563EB] font-semibold'
                                  : item.status === 'payment_open'
                                  ? 'text-[#D97706] font-semibold'
                                  : item.status === 'paid'
                                  ? 'text-[#059669] font-semibold'
                                  : ''
                              }
                            >
                              {ITEM_STATUS_LABELS[item.status]}
                            </span>
                          </p>
                          <h2 className="font-display text-base font-bold text-[#0F172A] line-clamp-1">
                            {item.title}
                          </h2>
                          <p className="text-sm text-[#475569] line-clamp-2 leading-relaxed">
                            {item.description}
                          </p>
                        </div>

                        <div className="pt-3.5 border-t border-[#E2E8F0] flex items-end justify-between gap-3">
                          <div>
                            <p className="text-xs text-[#64748B]">
                              {item.bidCount === 0
                                ? 'Lance inicial'
                                : `${item.bidCount} ${item.bidCount === 1 ? 'lance' : 'lances'}`}
                            </p>
                            <p className="font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                              {formatCoins(displayPrice)}{' '}
                              <span className="text-xs font-sans font-normal text-[#64748B]">
                                moedas
                              </span>
                            </p>
                          </div>

                          <span
                            className={`text-xs font-semibold whitespace-nowrap shrink-0 ${
                              isMineToPay
                                ? 'text-[#D97706]'
                                : isLeading
                                ? 'text-[#059669]'
                                : 'text-[#2563EB]'
                            }`}
                          >
                            {isMineToPay
                              ? 'Pagar agora →'
                              : isLeading
                              ? 'Você lidera'
                              : item.status === 'active'
                              ? 'Dar lance →'
                              : 'Ver detalhes →'}
                          </span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {view === 'wallet' && (
          <WalletView
            user={userAccount}
            isAdmin={effectiveIsAdmin}
            isAnonymous={firebaseUser.isAnonymous}
            authMethod={authMethod}
            authEmail={firebaseUser.email || ''}
            items={items}
            transactions={myTransactions}
            treasury={treasury}
            myDebitRequests={myDebitRequests}
            adminDebitRequests={adminDebitRequests}
            onOpenPayment={(item) => setPaymentItem(item)}
            onOpenDebitPayment={(req) => setManualDebitRequest(req)}
            onOpenDebitModal={openDebitModal}
            onSignOut={handleSignOut}
            onProfileSaved={(msg, isError) => notify(msg, isError)}
          />
        )}

        {view === 'admin' && effectiveIsAdmin && (
          <AdminPanel
            adminUser={userAccount}
            items={items}
            users={adminUsers}
            transactions={adminTransactions}
            treasury={treasury}
            onOpenDebitModal={openDebitModal}
            onNotify={notify}
          />
        )}
      </main>

      {/* Compact mobile bottom navigation (56px height) */}
      <nav
        aria-label="Navegação principal"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 h-14 bg-white border-t border-[#E2E8F0] flex items-center justify-around px-2"
      >
        <button
          type="button"
          onClick={() => setView('auction')}
          className={`flex-1 h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
            view === 'auction' ? 'text-[#2563EB]' : 'text-[#64748B]'
          }`}
        >
          <Gavel className="w-4 h-4" />
          Leilão
        </button>
        <button
          type="button"
          onClick={() => setView('wallet')}
          className={`flex-1 h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
            view === 'wallet' ? 'text-[#2563EB]' : 'text-[#64748B]'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>
            Carteira{myPendingPaymentsCount > 0 ? ` (${myPendingPaymentsCount})` : ''}
          </span>
        </button>
        {effectiveIsAdmin && (
          <button
            type="button"
            onClick={() => setView('admin')}
            className={`flex-1 h-full flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold cursor-pointer ${
              view === 'admin' ? 'text-[#2563EB]' : 'text-[#64748B]'
            }`}
          >
            <Shield className="w-4 h-4" />
            Admin
          </button>
        )}
      </nav>

      {/* Item Detail Modal */}
      {selectedItem && (
        <ItemDetailModal
          item={selectedItem}
          user={userAccount}
          onClose={() => setSelectedItemId(null)}
          onOpenPayment={(item) => {
            setSelectedItemId(null);
            setPaymentItem(item);
          }}
          onBidSuccess={(msg) => notify(msg)}
        />
      )}

      {/* Payment Confirmation Modal */}
      {paymentItem && (
        <PaymentConfirmModal
          item={paymentItem}
          user={userAccount}
          onClose={() => setPaymentItem(null)}
          onSuccess={() => {
            const title = paymentItem.title;
            setPaymentItem(null);
            notify(
              `Pagamento de "${title}" concluído! O item foi arquivado e o valor creditado na Carteira ADM.`
            );
          }}
        />
      )}

      {/* ADM Create Debit Notification Modal */}
      {debitModalOpen && effectiveIsAdmin && (
        <AdminDebitRequestModal
          users={adminUsers}
          initialTargetUser={debitModalTarget}
          adminUser={userAccount}
          onClose={() => {
            setDebitModalOpen(false);
            setDebitModalTarget(null);
          }}
          onSuccess={(msg) => {
            setDebitModalOpen(false);
            setDebitModalTarget(null);
            notify(msg);
          }}
        />
      )}

      {/* Instant Real-Time Debit Payment Card Modal for Target User */}
      {activeDebitPaymentCard && !paymentItem && (
        <DebitPaymentCardModal
          request={activeDebitPaymentCard}
          user={userAccount}
          onLater={() => {
            const id = activeDebitPaymentCard.id;
            setManualDebitRequest(null);
            setDismissedDebitIds((prev) =>
              prev.includes(id) ? prev : [...prev, id]
            );
          }}
          onSuccess={(msg) => {
            const id = activeDebitPaymentCard.id;
            setManualDebitRequest(null);
            setDismissedDebitIds((prev) => prev.filter((x) => x !== id));
            notify(msg);
          }}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuctionApp />
    </ErrorBoundary>
  );
}
