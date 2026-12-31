import { useState, type FormEvent } from 'react';
import { LogOut, ShieldCheck } from 'lucide-react';
import { extractFriendlyError, updateOwnProfile } from '../lib/auctionService';
import { formatBirthDate, formatCoins, formatTimestamp } from '../lib/format';
import {
  getUserStatusLabel,
  isUserBlocked,
  TRANSACTION_TYPE_LABELS,
  type AuctionItem,
  type TransactionLedger,
  type UserAccount,
} from '../types/auction';
import { ItemImage } from './ItemImage';

interface WalletViewProps {
  user: UserAccount;
  items: AuctionItem[];
  transactions: TransactionLedger[];
  onOpenPayment: (item: AuctionItem) => void;
  onSignOut: () => Promise<void>;
  onProfileSaved: (msg: string) => void;
}

export function WalletView({
  user,
  items,
  transactions,
  onOpenPayment,
  onSignOut,
  onProfileSaved,
}: WalletViewProps) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(user.displayName);
  const [birthDate, setBirthDate] = useState(user.birthDate);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const pendingPayments = items.filter(
    (it) => it.status === 'payment_open' && it.currentWinnerUid === user.uid
  );
  const wonPaid = items.filter(
    (it) => it.status === 'paid' && it.currentWinnerUid === user.uid
  );

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSaving(true);
    try {
      await updateOwnProfile({
        uid: user.uid,
        displayName: name,
        birthDate,
      });
      setEditing(false);
      onProfileSaved('Perfil atualizado com sucesso.');
    } catch (err) {
      setError(extractFriendlyError(err, 'Não foi possível salvar os dados.'));
    } finally {
      setSaving(false);
    }
  };

  const blocked = isUserBlocked(user);

  return (
    <div className="space-y-8">
      {/* Top Wallet Summary */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E2E8F0] rounded-2xl p-6 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs font-medium text-[#64748B]">Saldo disponível</p>
            <p className="font-mono text-4xl font-bold text-[#059669] tabular-nums mt-1">
              {formatCoins(user.balance)}{' '}
              <span className="text-base font-sans font-normal text-[#64748B]">
                moedas
              </span>
            </p>
          </div>

          <div className="pt-4 border-t border-[#E2E8F0] grid grid-cols-2 sm:grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-xs text-[#64748B]">Matrícula</p>
              <p className="font-mono font-semibold text-[#0F172A] tabular-nums mt-0.5">
                {user.matricula}
              </p>
            </div>
            <div>
              <p className="text-xs text-[#64748B]">Status da conta</p>
              <p
                className={`font-semibold mt-0.5 ${
                  blocked
                    ? 'text-[#E11D48]'
                    : user.status === 'adm'
                    ? 'text-[#2563EB]'
                    : 'text-[#059669]'
                }`}
              >
                {getUserStatusLabel(user.status)}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <p className="text-xs text-[#64748B]">Pagamentos pendentes</p>
              <p className="font-mono font-semibold text-[#0F172A] tabular-nums mt-0.5">
                {pendingPayments.length}
              </p>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 bg-white border border-[#E2E8F0] rounded-2xl p-6">
          {!editing ? (
            <div className="h-full flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-lg font-bold text-[#0F172A]">
                    Seus dados
                  </h2>
                  <button
                    type="button"
                    onClick={() => {
                      setName(user.displayName);
                      setBirthDate(user.birthDate);
                      setEditing(true);
                    }}
                    className="text-xs font-semibold text-[#2563EB] hover:underline cursor-pointer"
                  >
                    Editar
                  </button>
                </div>
                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#64748B]">Nome</dt>
                    <dd className="text-[#0F172A] font-medium text-right truncate">
                      {user.displayName}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#64748B]">Nascimento</dt>
                    <dd className="text-[#0F172A] font-mono tabular-nums">
                      {formatBirthDate(user.birthDate)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-3">
                    <dt className="text-[#64748B]">Acesso</dt>
                    <dd className="text-[#0F172A] truncate max-w-[200px]">
                      {user.email || 'Nome e data (sem Google)'}
                    </dd>
                  </div>
                </dl>
                {!user.email && (
                  <p className="text-xs text-[#475569] bg-[#F4F6FB] border border-[#E2E8F0] rounded-xl px-3 py-2 leading-relaxed">
                    Cadastro salvo neste navegador. Anote sua matrícula{' '}
                    <span className="font-mono font-medium text-[#0F172A]">
                      {user.matricula}
                    </span>
                    .
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={() => void onSignOut()}
                className="w-full min-h-[42px] px-4 py-2 text-sm font-medium text-[#475569] hover:text-[#0F172A] border border-[#CBD5E1] hover:bg-[#F8FAFC] rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Sair da conta
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveProfile} className="space-y-3.5">
              <h2 className="font-display text-lg font-bold text-[#0F172A]">
                Editar perfil
              </h2>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">
                  Nome completo
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
                />
              </div>
              <div>
                <label className="block text-xs text-[#64748B] mb-1">
                  Data de nascimento
                </label>
                <input
                  type="date"
                  required
                  value={birthDate}
                  onChange={(e) => setBirthDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB] tabular-nums"
                />
              </div>
              {error && <p className="text-xs text-[#BE123C]">{error}</p>}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="flex-1 min-h-[40px] text-sm border border-[#CBD5E1] rounded-xl cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 min-h-[40px] text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </form>
          )}
        </div>
      </section>

      {/* Pending Payments */}
      {pendingPayments.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#D97706]" />
            <h2 className="font-display text-lg font-bold text-[#0F172A]">
              Itens liberados para pagamento
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {pendingPayments.map((item) => (
              <div
                key={item.id}
                className="bg-white border border-[#FDE68A] rounded-2xl p-4 flex items-center gap-4"
              >
                <ItemImage
                  itemId={item.id}
                  imageUrl={item.imageUrl}
                  hasUploadedImage={item.hasUploadedImage}
                  alt={item.title}
                  className="w-20 h-20 rounded-xl shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-[#0F172A] truncate">
                    {item.title}
                  </p>
                  <p className="text-sm font-mono font-bold text-[#D97706] tabular-nums mt-0.5">
                    {formatCoins(item.currentBid)} moedas
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenPayment(item)}
                    className="mt-2.5 min-h-[38px] px-4 py-1.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Pagar agora
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Paid items */}
      {wonPaid.length > 0 && (
        <section className="space-y-4">
          <h2 className="font-display text-lg font-bold text-[#0F172A]">
            Itens conquistados ({wonPaid.length})
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {wonPaid.map((item) => (
              <div
                key={item.id}
                className="bg-white border border-[#E2E8F0] rounded-2xl p-4 flex items-center gap-3.5"
              >
                <ItemImage
                  itemId={item.id}
                  imageUrl={item.imageUrl}
                  hasUploadedImage={item.hasUploadedImage}
                  alt={item.title}
                  className="w-16 h-16 rounded-xl shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#0F172A] truncate">
                    {item.title}
                  </p>
                  <p className="text-xs font-mono font-medium text-[#059669] tabular-nums mt-0.5">
                    Pago · {formatCoins(item.currentBid)} moedas
                  </p>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Personal transaction ledger */}
      <section className="space-y-4">
        <h2 className="font-display text-lg font-bold text-[#0F172A]">
          Extrato de moedas
        </h2>
        <div className="bg-white border border-[#E2E8F0] rounded-2xl overflow-hidden">
          {transactions.length === 0 ? (
            <p className="p-6 text-sm text-[#64748B]">
              Nenhuma movimentação encontrada até o momento.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="border-b border-[#E2E8F0] text-xs text-[#64748B] bg-[#F8FAFC]">
                  <tr>
                    <th className="py-3 px-4 font-medium">Data</th>
                    <th className="py-3 px-4 font-medium">Tipo</th>
                    <th className="py-3 px-4 font-medium">Descrição</th>
                    <th className="py-3 px-4 font-medium text-right">Valor</th>
                    <th className="py-3 px-4 font-medium text-right">
                      Saldo após
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {transactions.map((tx) => (
                    <tr key={tx.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-3 px-4 font-mono text-xs text-[#64748B] whitespace-nowrap tabular-nums">
                        {formatTimestamp(tx.createdAt)}
                      </td>
                      <td className="py-3 px-4 text-[#0F172A] whitespace-nowrap">
                        {TRANSACTION_TYPE_LABELS[tx.type]}
                      </td>
                      <td className="py-3 px-4 text-[#475569] min-w-[200px]">
                        {tx.reason}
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
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
