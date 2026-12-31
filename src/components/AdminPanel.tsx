import { useMemo, useState } from 'react';
import {
  Archive,
  BellRing,
  Download,
  Globe,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Unlock,
  Wallet,
} from 'lucide-react';
import {
  adminSetUserRole,
  adminToggleUserStatus,
  archiveAuctionItem,
  cancelAuctionItem,
  deleteEmptyAuctionItem,
  extractFriendlyError,
  publishAuctionItem,
  releaseItemForPayment,
  reopenItemForBidding,
  seedSampleItems,
  syncTreasuryFromPaidItems,
} from '../lib/auctionService';
import {
  exportTransactionsToCsv,
  formatBirthDate,
  formatCoins,
  formatTimestamp,
} from '../lib/format';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  getUserStatusLabel,
  isUserAdmin,
  isUserBlocked,
  ITEM_STATUS_LABELS,
  TRANSACTION_TYPE_LABELS,
  type AuctionItem,
  type TransactionLedger,
  type TransactionType,
  type TreasuryWallet,
  type UserAccount,
} from '../types/auction';
import { AdminBalanceModal } from './AdminBalanceModal';
import { AdminItemModal } from './AdminItemModal';
import { ItemImage } from './ItemImage';
import { LoadingOverlay } from './LoadingOverlay';

type AdminTab = 'overview' | 'items' | 'users' | 'transactions';

interface AdminPanelProps {
  adminUser: UserAccount;
  items: AuctionItem[];
  users: UserAccount[];
  transactions: TransactionLedger[];
  treasury: TreasuryWallet | null;
  onOpenDebitModal: (targetUser?: UserAccount | null) => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

export function AdminPanel({
  adminUser,
  items,
  users,
  transactions,
  treasury,
  onOpenDebitModal,
  onNotify,
}: AdminPanelProps) {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AuctionItem | null>(null);
  const [balanceTarget, setBalanceTarget] = useState<{
    user: UserAccount;
    mode: 'admin_credit' | 'admin_debit';
  } | null>(null);
  const [itemFilter, setItemFilter] = useState<'all' | 'public' | 'archived'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [userSearch, setUserSearch] = useState('');
  const [txSearch, setTxSearch] = useState('');
  const [txFilter, setTxFilter] = useState<'all' | TransactionType>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [syncingTreasury, setSyncingTreasury] = useState(false);

  const stats = useMemo(() => {
    const coinsInCirculation = users.reduce((sum, u) => sum + u.balance, 0);
    const activeItems = items.filter((i) => i.status === 'active').length;
    const archivedItems = items.filter(
      (i) => i.status === 'archived' || i.status === 'paid'
    ).length;
    const publicItems = items.filter(
      (i) => i.status !== 'archived' && i.status !== 'paid'
    ).length;
    const awaitingPayment = items.filter((i) => i.status === 'payment_open').length;
    const totalCollected = items
      .filter((i) => i.status === 'paid')
      .reduce((sum, i) => sum + i.currentBid, 0);
    return {
      totalUsers: users.length,
      coinsInCirculation,
      activeItems,
      archivedItems,
      publicItems,
      awaitingPayment,
      totalCollected,
    };
  }, [users, items]);

  const filteredItems = useMemo(() => {
    if (itemFilter === 'archived') {
      return items.filter((i) => i.status === 'archived' || i.status === 'paid');
    }
    if (itemFilter === 'public') {
      return items.filter((i) => i.status !== 'archived' && i.status !== 'paid');
    }
    return items;
  }, [items, itemFilter]);

  const filteredUsers = useMemo(() => {
    const term = userSearch.trim().toLowerCase();
    if (!term) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(term) ||
        u.matricula.toLowerCase().includes(term) ||
        u.email.toLowerCase().includes(term)
    );
  }, [users, userSearch]);

  const filteredTx = useMemo(() => {
    const term = txSearch.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (txFilter !== 'all' && tx.type !== txFilter) return false;
      if (!term) return true;
      return (
        tx.targetName.toLowerCase().includes(term) ||
        tx.targetMatricula.toLowerCase().includes(term) ||
        tx.reason.toLowerCase().includes(term) ||
        tx.actorName.toLowerCase().includes(term)
      );
    });
  }, [transactions, txFilter, txSearch]);

  const handleRelease = async (item: AuctionItem) => {
    setBusyId(item.id);
    try {
      await releaseItemForPayment(item.id, adminUser.uid);
      onNotify(
        `Pagamento liberado para ${item.currentWinnerName} (${formatCoins(item.currentBid)} moedas).`
      );
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao liberar pagamento.'), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleReopen = async (item: AuctionItem) => {
    setBusyId(item.id);
    try {
      await reopenItemForBidding(item.id);
      onNotify('Item reaberto para lances.');
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao reabrir item.'), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (item: AuctionItem) => {
    setBusyId(item.id);
    try {
      await cancelAuctionItem(item.id);
      onNotify('Item cancelado.');
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao cancelar item.'), true);
    } finally {
      setBusyId(null);
    }
  };

  const handlePublish = async (item: AuctionItem) => {
    setBusyId(item.id);
    setConfirmDeleteId(null);
    try {
      await publishAuctionItem(item.id);
      onNotify(`"${item.title}" publicado e visível na tela Leilão.`);
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao publicar item.'), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (item: AuctionItem) => {
    setBusyId(item.id);
    setConfirmDeleteId(null);
    try {
      await archiveAuctionItem(item.id);
      onNotify(`"${item.title}" movido para Arquivados e ocultado do leilão.`);
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao arquivar item.'), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (item: AuctionItem) => {
    setBusyId(item.id);
    try {
      await deleteEmptyAuctionItem(item.id, item.hasUploadedImage);
      setConfirmDeleteId(null);
      onNotify('Item removido do catálogo.');
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao excluir item.'), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleUserStatus = async (u: UserAccount) => {
    setBusyId(u.uid);
    const next = isUserBlocked(u) ? (u.role === 'admin' ? 'adm' : 'ativo') : 'blocked';
    try {
      await adminToggleUserStatus(u, next);
      onNotify(
        next === 'blocked'
          ? `${u.displayName} foi bloqueado para lances e pagamentos.`
          : `${u.displayName} foi reativado.`
      );
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao alterar status.'), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleRole = async (u: UserAccount) => {
    setBusyId(u.uid);
    const next = isUserAdmin(u) ? 'user' : 'admin';
    try {
      await adminSetUserRole(u, next, adminUser.uid);
      onNotify(
        next === 'admin'
          ? `${u.displayName} agora tem status ADM.`
          : `${u.displayName} voltou ao status ativo.`
      );
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao alterar permissão.'), true);
    } finally {
      setBusyId(null);
    }
  };

  const handleSeedSamples = async () => {
    setSeeding(true);
    try {
      const count = await seedSampleItems(adminUser.uid);
      onNotify(`${count} itens de exemplo adicionados ao leilão.`);
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao criar exemplos.'), true);
    } finally {
      setSeeding(false);
    }
  };

  const handleSyncTreasury = async () => {
    setSyncingTreasury(true);
    try {
      await syncTreasuryFromPaidItems(adminUser, stats.totalCollected);
      onNotify('Carteira ADM sincronizada com as vendas anteriores.');
    } catch (err) {
      onNotify(extractFriendlyError(err, 'Erro ao sincronizar carteira.'), true);
    } finally {
      setSyncingTreasury(false);
    }
  };

  const adminBusy = Boolean(busyId) || seeding || syncingTreasury;
  const adminBusyMessage = seeding
    ? 'Carregando itens de exemplo...'
    : syncingTreasury
    ? 'Sincronizando Carteira ADM...'
    : 'Atualizando registro...';

  return (
    <div className="space-y-6">
      <LoadingOverlay visible={adminBusy} message={adminBusyMessage} />
      {/* Header + Action */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-extrabold text-[#0F172A] tracking-tight">
            Painel administrativo
          </h1>
          <p className="text-sm text-[#475569] mt-1">
            Gerencie itens, participantes, Carteira ADM e auditoria financeira.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onOpenDebitModal(null)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-[#2563EB] bg-white border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <BellRing className="w-4 h-4" />
            Notificar débito
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingItem(null);
              setItemModalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Novo item
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#E8EDF7] rounded-xl overflow-x-auto">
        {(
          [
            ['overview', 'Visão geral'],
            ['items', `Itens (${items.length})`],
            ['users', `Usuários (${users.length})`],
            ['transactions', `Transações (${transactions.length})`],
          ] as [AdminTab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`min-h-[38px] px-4 py-1.5 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              tab === id
                ? 'bg-white text-[#0F172A] shadow-xs'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* OVERVIEW TAB */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {/* Carteira ADM Card */}
          <div className="bg-gradient-to-br from-[#2563EB] to-[#1D4ED8] text-white rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-sm">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-blue-100 text-xs font-medium">
                <Wallet className="w-4 h-4" />
                Carteira ADM (saldo dos itens pagos)
              </div>
              <p className="font-mono text-4xl font-bold tabular-nums tracking-tight">
                {formatCoins(treasury?.balance ?? 0)}{' '}
                <span className="text-base font-sans font-normal text-blue-100">
                  moedas
                </span>
              </p>
              <p className="text-xs text-blue-100/90 leading-relaxed max-w-lg">
                Todo pagamento realizado pelos vencedores entra automaticamente aqui em transação segura e pode ser repassado aos amigos na aba Usuários.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0 lg:text-right">
              <div className="grid grid-cols-2 gap-4 bg-white/10 rounded-xl px-4 py-3 text-left">
                <div>
                  <p className="text-[11px] text-blue-100">Recebido em vendas</p>
                  <p className="font-mono text-sm font-bold tabular-nums mt-0.5">
                    {formatCoins(treasury?.totalReceived ?? 0)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-blue-100">Repassado a usuários</p>
                  <p className="font-mono text-sm font-bold tabular-nums mt-0.5">
                    {formatCoins(treasury?.totalDistributed ?? 0)}
                  </p>
                </div>
              </div>

              {!treasury && stats.totalCollected > 0 && (
                <button
                  type="button"
                  disabled={syncingTreasury}
                  onClick={() => void handleSyncTreasury()}
                  className="inline-flex items-center justify-center gap-2 min-h-[40px] px-4 py-2 text-xs font-semibold bg-white text-[#1D4ED8] hover:bg-blue-50 rounded-xl cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  {syncingTreasury
                    ? 'Sincronizando...'
                    : `Sincronizar vendas anteriores (${formatCoins(stats.totalCollected)})`}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5">
              <p className="text-xs text-[#64748B]">Participantes</p>
              <p className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums mt-1">
                {formatCoins(stats.totalUsers)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5">
              <p className="text-xs text-[#64748B]">Moedas em circulação</p>
              <p className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums mt-1">
                {formatCoins(stats.coinsInCirculation)}
              </p>
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5">
              <p className="text-xs text-[#64748B]">Abertos / Arquivados</p>
              <p className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums mt-1">
                {stats.activeItems} / {stats.archivedItems}
              </p>
              {stats.awaitingPayment > 0 && (
                <p className="text-[11px] font-medium text-[#D97706] mt-1 tabular-nums">
                  {stats.awaitingPayment} aguardando pagamento
                </p>
              )}
            </div>
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-5">
              <p className="text-xs text-[#64748B]">Total arrecadado</p>
              <p className="font-mono text-2xl font-bold text-[#059669] tabular-nums mt-1">
                {formatCoins(stats.totalCollected)}
              </p>
            </div>
          </div>

          {items.length === 0 && (
            <div className="bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0F172A]">
                  Catálogo vazio
                </h2>
                <p className="text-sm text-[#475569] mt-1">
                  Cadastre seu primeiro item ou carregue 4 itens prontos para testar o leilão com seus amigos.
                </p>
              </div>
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeedSamples()}
                className="min-h-[42px] px-4 py-2 text-sm font-semibold text-[#2563EB] border border-[#2563EB] hover:bg-[#EFF6FF] rounded-xl cursor-pointer whitespace-nowrap shrink-0"
              >
                {seeding ? 'Adicionando...' : 'Carregar 4 itens de exemplo'}
              </button>
            </div>
          )}

          <div className="space-y-3">
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              Últimas transações
            </h2>
            <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
              {transactions.length === 0 ? (
                <p className="p-6 text-sm text-[#64748B]">
                  Nenhuma movimentação registrada ainda.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-[#E2E8F0] text-xs text-[#64748B] bg-[#F8FAFC]">
                      <tr>
                        <th className="py-3 px-4 font-medium">Data</th>
                        <th className="py-3 px-4 font-medium">Participante</th>
                        <th className="py-3 px-4 font-medium">Tipo</th>
                        <th className="py-3 px-4 font-medium text-right">Valor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {transactions.slice(0, 6).map((tx) => (
                        <tr key={tx.id}>
                          <td className="py-3 px-4 font-mono text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                            {formatTimestamp(tx.createdAt)}
                          </td>
                          <td className="py-3 px-4 text-[#0F172A]">
                            {tx.targetName}{' '}
                            <span className="text-xs font-mono text-[#64748B] tabular-nums">
                              · {tx.targetMatricula}
                            </span>
                          </td>
                          <td className="py-3 px-4 text-[#475569] whitespace-nowrap">
                            {TRANSACTION_TYPE_LABELS[tx.type]}
                          </td>
                          <td
                            className={`py-3 px-4 font-mono font-semibold text-right whitespace-nowrap tabular-nums ${
                              tx.amount >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                            }`}
                          >
                            {tx.amount >= 0 ? '+' : ''}
                            {formatCoins(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ITEMS TAB */}
      {tab === 'items' && (
        <div className="space-y-4">
          {items.length > 0 && (
            <div className="flex items-center gap-1 p-1 bg-[#E8EDF7] rounded-xl w-fit max-w-full overflow-x-auto">
              {(
                [
                  ['all', `Todos (${items.length})`],
                  ['public', `Públicos (${stats.publicItems})`],
                  ['archived', `Arquivados (${stats.archivedItems})`],
                ] as ['all' | 'public' | 'archived', string][]
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setItemFilter(id);
                    setConfirmDeleteId(null);
                  }}
                  className={`min-h-[34px] px-3.5 py-1 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    itemFilter === id
                      ? 'bg-white text-[#0F172A] shadow-xs'
                      : 'text-[#475569] hover:text-[#0F172A]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
            {items.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <p className="text-sm text-[#64748B]">
                  Nenhum item cadastrado ainda.
                </p>
                <button
                  type="button"
                  disabled={seeding}
                  onClick={() => void handleSeedSamples()}
                  className="min-h-[40px] px-4 py-2 text-sm font-semibold text-[#2563EB] border border-[#2563EB] rounded-xl cursor-pointer"
                >
                  {seeding ? 'Carregando...' : 'Carregar 4 itens de exemplo'}
                </button>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="p-8 text-center space-y-2">
                <p className="text-sm font-medium text-[#0F172A]">
                  {itemFilter === 'archived'
                    ? 'Nenhum item arquivado no momento.'
                    : 'Nenhum item público no momento.'}
                </p>
                <p className="text-xs text-[#64748B]">
                  {itemFilter === 'archived'
                    ? 'Itens salvos como arquivados ou já pagos ficam guardados aqui fora da tela Leilão.'
                    : 'Publique um item arquivado ou cadastre um novo item público.'}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E2E8F0]">
                {filteredItems.map((item) => {
                  const confirmingDelete = confirmDeleteId === item.id;
                  const isArchived = item.status === 'archived';
                  return (
                    <div
                      key={item.id}
                      className={`p-4 flex flex-col lg:flex-row lg:items-center gap-4 justify-between ${
                        isArchived ? 'bg-[#FFFDF5]' : ''
                      }`}
                    >
                      <div className="flex items-start gap-4 min-w-0">
                        <ItemImage
                          itemId={item.id}
                          imageUrl={item.imageUrl}
                          hasUploadedImage={item.hasUploadedImage}
                          alt={item.title}
                          className={`w-20 h-16 rounded-xl shrink-0 ${
                            isArchived ? 'opacity-80' : ''
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="font-semibold text-[#0F172A] truncate">
                            {item.title}
                          </p>
                          <p className="text-xs text-[#64748B] mt-0.5">
                            {item.category} ·{' '}
                            <span
                              className={
                                isArchived
                                  ? 'text-[#B45309] font-semibold'
                                  : item.status === 'active'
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
                          <p className="text-xs font-mono text-[#0F172A] tabular-nums mt-1">
                            {isArchived
                              ? `Inicial: ${formatCoins(item.startingPrice)} moedas · Visível apenas no Admin`
                              : item.status === 'paid'
                              ? `Pago: ${formatCoins(item.currentBid)} moedas · Vencedor: ${item.currentWinnerName} (${item.currentWinnerMatricula}) · Arquivado automaticamente`
                              : item.bidCount === 0
                              ? `Inicial: ${formatCoins(item.startingPrice)} moedas · Sem lances`
                              : `Lance: ${formatCoins(item.currentBid)} moedas (${item.bidCount} lances) · Líder: ${item.currentWinnerName} (${item.currentWinnerMatricula})`}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {isArchived && !confirmingDelete && (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handlePublish(item)}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-[#059669] hover:bg-[#047857] disabled:opacity-50 rounded-xl cursor-pointer whitespace-nowrap"
                          >
                            <Globe className="w-3.5 h-3.5" />
                            Publicar no leilão
                          </button>
                        )}

                        {item.status === 'active' && item.bidCount > 0 && (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleRelease(item)}
                            className="min-h-[38px] px-3.5 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl cursor-pointer whitespace-nowrap"
                          >
                            Liberar pagamento
                          </button>
                        )}

                        {item.status === 'active' &&
                          item.bidCount === 0 &&
                          !confirmingDelete && (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleArchive(item)}
                              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#B45309] border border-[#FDE68A] bg-[#FFFBEB] hover:bg-[#FEF3C7] disabled:opacity-50 rounded-xl cursor-pointer whitespace-nowrap"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              Arquivar
                            </button>
                          )}

                        {item.status === 'payment_open' && (
                          <button
                            type="button"
                            disabled={busyId === item.id}
                            onClick={() => void handleReopen(item)}
                            className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-[#0F172A] border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl cursor-pointer whitespace-nowrap"
                          >
                            Reabrir lances
                          </button>
                        )}

                        {item.status !== 'paid' && !confirmingDelete && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingItem(item);
                              setItemModalOpen(true);
                            }}
                            className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-[#0F172A] border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl cursor-pointer whitespace-nowrap"
                          >
                            Editar
                          </button>
                        )}

                        {(item.status === 'active' || item.status === 'payment_open') &&
                          !confirmingDelete && (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => void handleCancel(item)}
                              className="min-h-[38px] px-3.5 py-1.5 text-xs font-medium text-[#E11D48] border border-[#FECDD3] hover:bg-[#FFF1F2] rounded-xl cursor-pointer whitespace-nowrap"
                            >
                              Cancelar
                            </button>
                          )}

                        {item.status !== 'paid' && item.bidCount === 0 && (
                          confirmingDelete ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => void handleDelete(item)}
                                className="min-h-[38px] px-3 py-1.5 text-xs font-semibold text-white bg-[#E11D48] hover:bg-[#BE123C] disabled:opacity-50 rounded-xl cursor-pointer whitespace-nowrap"
                              >
                                {busyId === item.id ? 'Excluindo...' : 'Confirmar exclusão'}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === item.id}
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[38px] px-3 py-1.5 text-xs font-medium text-[#475569] border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl cursor-pointer whitespace-nowrap"
                              >
                                Voltar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busyId === item.id}
                              onClick={() => setConfirmDeleteId(item.id)}
                              aria-label="Excluir item"
                              className={`inline-flex items-center gap-1.5 min-h-[38px] py-1.5 text-xs font-medium text-[#E11D48] hover:bg-[#FFF1F2] rounded-xl cursor-pointer whitespace-nowrap ${
                                isArchived
                                  ? 'px-3 border border-[#FECDD3]'
                                  : 'px-2.5'
                              }`}
                            >
                              <Trash2 className="w-4 h-4" />
                              {isArchived && <span>Excluir</span>}
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* USERS TAB */}
      {tab === 'users' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Buscar por nome, matrícula ou e-mail..."
              className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm bg-white border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2563EB]"
            />
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[#E2E8F0] text-xs text-[#64748B] bg-[#F8FAFC]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Participante</th>
                    <th className="py-3 px-4 font-medium">Matrícula</th>
                    <th className="py-3 px-4 font-medium">Nascimento</th>
                    <th className="py-3 px-4 font-medium">Status</th>
                    <th className="py-3 px-4 font-medium text-right">Saldo</th>
                    <th className="py-3 px-4 font-medium text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredUsers.map((u) => {
                    const isOwnerAdmin = u.email === BOOTSTRAPPED_ADMIN_EMAIL;
                    const userIsAdm = isUserAdmin(u);
                    const blocked = isUserBlocked(u);
                    return (
                      <tr key={u.uid} className="hover:bg-[#F8FAFC]">
                        <td className="py-3 px-4">
                          <p className="font-semibold text-[#0F172A]">
                            {u.displayName}
                          </p>
                          <p className="text-xs text-[#64748B]">
                            {u.email || 'Cadastro direto (sem Google)'}
                          </p>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-[#0F172A] whitespace-nowrap tabular-nums">
                          {u.matricula}
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                          {formatBirthDate(u.birthDate)}
                        </td>
                        <td
                          className={`py-3 px-4 text-xs font-semibold whitespace-nowrap ${
                            blocked
                              ? 'text-[#E11D48]'
                              : userIsAdm
                              ? 'text-[#2563EB]'
                              : 'text-[#059669]'
                          }`}
                        >
                          {userIsAdm && !blocked ? 'ADM' : getUserStatusLabel(u.status)}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-[#0F172A] text-right whitespace-nowrap tabular-nums">
                          {formatCoins(u.balance)}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setBalanceTarget({
                                  user: u,
                                  mode: 'admin_credit',
                                })
                              }
                              className="min-h-[34px] px-2.5 text-xs font-semibold text-[#059669] border border-[#A7F3D0] hover:bg-[#ECFDF5] rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              Creditar
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setBalanceTarget({
                                  user: u,
                                  mode: 'admin_debit',
                                })
                              }
                              className="min-h-[34px] px-2.5 text-xs font-semibold text-[#E11D48] border border-[#FECDD3] hover:bg-[#FFF1F2] rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              Debitar
                            </button>
                            <button
                              type="button"
                              onClick={() => onOpenDebitModal(u)}
                              title="Enviar notificação de débito para pagamento instantâneo"
                              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 text-xs font-semibold text-[#2563EB] border border-[#BFDBFE] hover:bg-[#EFF6FF] rounded-lg cursor-pointer whitespace-nowrap"
                            >
                              <BellRing className="w-3 h-3" />
                              Cobrar
                            </button>
                            {!isOwnerAdmin && (
                              <>
                                <button
                                  type="button"
                                  disabled={busyId === u.uid}
                                  onClick={() => void handleToggleUserStatus(u)}
                                  title={
                                    blocked ? 'Reativar usuário' : 'Bloquear usuário'
                                  }
                                  className="min-h-[34px] px-2 text-[#64748B] hover:text-[#0F172A] border border-[#E2E8F0] rounded-lg cursor-pointer"
                                >
                                  {blocked ? (
                                    <Unlock className="w-3.5 h-3.5" />
                                  ) : (
                                    <Lock className="w-3.5 h-3.5" />
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === u.uid}
                                  onClick={() => void handleToggleRole(u)}
                                  title={
                                    userIsAdm ? 'Remover ADM' : 'Definir como ADM'
                                  }
                                  className={`min-h-[34px] px-2 border rounded-lg cursor-pointer ${
                                    userIsAdm
                                      ? 'text-[#2563EB] border-[#BFDBFE] bg-[#EFF6FF]'
                                      : 'text-[#64748B] border-[#E2E8F0] hover:text-[#0F172A]'
                                  }`}
                                >
                                  <Shield className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredUsers.length === 0 && (
                    <tr>
                      <td
                        colSpan={6}
                        className="py-8 text-center text-sm text-[#64748B]"
                      >
                        Nenhum participante encontrado.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TRANSACTIONS AUDIT TAB */}
      {tab === 'transactions' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 sm:items-center justify-between">
            <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
              <div className="relative flex-1 max-w-sm">
                <Search className="w-4 h-4 text-[#64748B] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={txSearch}
                  onChange={(e) => setTxSearch(e.target.value)}
                  placeholder="Filtrar por nome, matrícula ou motivo..."
                  className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm bg-white border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2563EB]"
                />
              </div>

              <select
                value={txFilter}
                onChange={(e) =>
                  setTxFilter(e.target.value as 'all' | TransactionType)
                }
                aria-label="Filtrar por tipo de transação"
                className="min-h-[42px] px-3 py-2 text-sm bg-white border border-[#CBD5E1] rounded-xl focus:outline-none focus:border-[#2563EB]"
              >
                <option value="all">Todos os tipos</option>
                <option value="initial_bonus">Bônus de cadastro</option>
                <option value="auction_payment">Pagamentos (Carteira ADM)</option>
                <option value="debit_payment">Cobranças ADM pagas</option>
                <option value="admin_credit">Créditos ADM</option>
                <option value="admin_debit">Débitos ADM</option>
                <option value="treasury_sync">Conciliação Carteira ADM</option>
              </select>
            </div>

            <button
              type="button"
              disabled={filteredTx.length === 0}
              onClick={() => exportTransactionsToCsv(filteredTx)}
              className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] disabled:opacity-50 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-4 h-4" />
              Exportar CSV
            </button>
          </div>

          <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[#E2E8F0] text-xs text-[#64748B] bg-[#F8FAFC]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Data</th>
                    <th className="py-3 px-4 font-medium">Participante</th>
                    <th className="py-3 px-4 font-medium">Tipo</th>
                    <th className="py-3 px-4 font-medium">Motivo</th>
                    <th className="py-3 px-4 font-medium text-right">Antes</th>
                    <th className="py-3 px-4 font-medium text-right">Valor</th>
                    <th className="py-3 px-4 font-medium text-right">Depois</th>
                    <th className="py-3 px-4 font-medium">Responsável</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {filteredTx.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4 font-mono text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                        {formatTimestamp(tx.createdAt)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <p className="text-[#0F172A] font-medium">
                          {tx.targetName}
                        </p>
                        <p className="text-xs font-mono text-[#64748B] tabular-nums">
                          {tx.targetMatricula}
                        </p>
                      </td>
                      <td className="py-3 px-4 text-[#0F172A] whitespace-nowrap">
                        {TRANSACTION_TYPE_LABELS[tx.type]}
                      </td>
                      <td className="py-3 px-4 text-[#475569] min-w-[220px]">
                        {tx.reason}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#64748B] text-right whitespace-nowrap tabular-nums">
                        {formatCoins(tx.balanceBefore)}
                      </td>
                      <td
                        className={`py-3 px-4 font-mono font-semibold text-right whitespace-nowrap tabular-nums ${
                          tx.amount >= 0 ? 'text-[#059669]' : 'text-[#E11D48]'
                        }`}
                      >
                        {tx.amount >= 0 ? '+' : ''}
                        {formatCoins(tx.amount)}
                      </td>
                      <td className="py-3 px-4 font-mono text-[#0F172A] text-right whitespace-nowrap tabular-nums">
                        {formatCoins(tx.balanceAfter)}
                      </td>
                      <td className="py-3 px-4 text-xs text-[#64748B] whitespace-nowrap">
                        {tx.actorName}
                      </td>
                    </tr>
                  ))}
                  {filteredTx.length === 0 && (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-8 text-center text-sm text-[#64748B]"
                      >
                        Nenhuma transação encontrada.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {itemModalOpen && (
        <AdminItemModal
          existingItem={editingItem}
          adminUid={adminUser.uid}
          onClose={() => {
            setItemModalOpen(false);
            setEditingItem(null);
          }}
          onSuccess={(msg) => {
            setItemModalOpen(false);
            setEditingItem(null);
            onNotify(msg);
          }}
        />
      )}

      {balanceTarget && (
        <AdminBalanceModal
          targetUser={balanceTarget.user}
          initialMode={balanceTarget.mode}
          adminUser={adminUser}
          treasury={treasury}
          onClose={() => setBalanceTarget(null)}
          onSuccess={(msg) => {
            setBalanceTarget(null);
            onNotify(msg);
          }}
        />
      )}
    </div>
  );
}
