import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { X } from 'lucide-react';
import { extractFriendlyError, placeBid } from '../lib/auctionService';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { formatCoins, formatTimestamp } from '../lib/format';
import {
  ITEM_STATUS_LABELS,
  isUserBlocked,
  type AuctionItem,
  type BidRecord,
  type UserAccount,
} from '../types/auction';
import { ItemImage } from './ItemImage';
import { LoadingOverlay } from './LoadingOverlay';

interface ItemDetailModalProps {
  item: AuctionItem;
  user: UserAccount;
  onClose: () => void;
  onOpenPayment: (item: AuctionItem) => void;
  onBidSuccess: (message: string) => void;
}

export function ItemDetailModal({
  item,
  user,
  onClose,
  onOpenPayment,
  onBidSuccess,
}: ItemDetailModalProps) {
  const minAllowed =
    item.bidCount === 0
      ? item.startingPrice
      : item.currentBid + item.minIncrement;

  const [bidAmount, setBidAmount] = useState<string>(String(minAllowed));
  const [bids, setBids] = useState<BidRecord[]>([]);
  const [loadingBids, setLoadingBids] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);

  useEffect(() => {
    setBidAmount(String(minAllowed));
  }, [minAllowed]);

  useEffect(() => {
    const bidsPath = `auctionItems/${item.id}/bids`;
    const q = query(
      collection(db, bidsPath),
      where('itemId', '==', item.id),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as BidRecord)
          .sort((a, b) => b.bidNumber - a.bidNumber);
        setBids(list);
        setLoadingBids(false);
      },
      (err) => {
        setLoadingBids(false);
        handleFirestoreError(err, OperationType.LIST, bidsPath);
      }
    );
    return unsub;
  }, [item.id]);

  const numericBid = Number(bidAmount);
  const isWinner = item.currentWinnerUid === user.uid;
  const canPay = item.status === 'payment_open' && isWinner;
  const blocked = isUserBlocked(user);

  const handlePlaceBid = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting) return;
    inFlightRef.current = true;
    setError('');
    setSubmitting(true);
    try {
      await placeBid({
        itemId: item.id,
        amount: numericBid,
        user,
      });
      onBidSuccess(`Lance de ${formatCoins(numericBid)} moedas enviado.`);
    } catch (err) {
      setError(extractFriendlyError(err, 'Não foi possível registrar o lance.'));
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const quickAmounts = [
    minAllowed,
    minAllowed + item.minIncrement,
    minAllowed + 50,
  ].filter((v, i, arr) => arr.indexOf(v) === i);

  return (
    <>
      <LoadingOverlay
        visible={submitting}
        message="Registrando lance..."
        subtitle="Aguarde a confirmação do valor em tempo real."
      />
      <div
        className="fixed inset-0 z-40 bg-[#0F172A]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="item-detail-title"
      >
      <div className="w-full sm:max-w-3xl max-h-[92vh] bg-white sm:rounded-2xl rounded-t-2xl border border-[#E2E8F0] flex flex-col overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-5 sm:px-6 py-4 border-b border-[#E2E8F0] shrink-0">
          <div className="text-xs text-[#64748B] flex items-center gap-2 min-w-0">
            <span className="truncate font-medium">{item.category}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-semibold whitespace-nowrap ${
                item.status === 'active'
                  ? 'text-[#2563EB]'
                  : item.status === 'payment_open'
                  ? 'text-[#D97706]'
                  : item.status === 'paid'
                  ? 'text-[#059669]'
                  : 'text-[#64748B]'
              }`}
            >
              {ITEM_STATUS_LABELS[item.status]}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar detalhes"
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="overflow-y-auto p-5 sm:p-6">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-6">
            {/* Image & Description */}
            <div className="md:col-span-6 space-y-4">
              <div className="aspect-[4/3] w-full rounded-xl overflow-hidden bg-[#E8EDF7] border border-[#E2E8F0]">
                <ItemImage
                  itemId={item.id}
                  imageUrl={item.imageUrl}
                  hasUploadedImage={item.hasUploadedImage}
                  alt={item.title}
                  className="w-full h-full"
                />
              </div>
              <div>
                <h2
                  id="item-detail-title"
                  className="font-display text-xl sm:text-2xl font-bold text-[#0F172A] tracking-tight"
                >
                  {item.title}
                </h2>
                <p className="text-sm text-[#475569] leading-relaxed mt-2 whitespace-pre-line">
                  {item.description}
                </p>
              </div>
            </div>

            {/* Bidding / Payment / History */}
            <div className="md:col-span-6 flex flex-col gap-5">
              <div className="bg-[#F4F6FB] border border-[#E2E8F0] rounded-xl p-4 space-y-3">
                <div className="flex items-baseline justify-between gap-4">
                  <span className="text-xs text-[#64748B]">
                    {item.bidCount === 0 ? 'Valor inicial' : 'Maior lance atual'}
                  </span>
                  <span className="font-mono text-2xl font-bold text-[#0F172A] tabular-nums">
                    {formatCoins(
                      item.bidCount === 0 ? item.startingPrice : item.currentBid
                    )}{' '}
                    <span className="text-xs font-sans font-normal text-[#64748B]">
                      moedas
                    </span>
                  </span>
                </div>

                <div className="pt-2.5 border-t border-[#E2E8F0] flex items-center justify-between text-xs text-[#64748B]">
                  <span>Líder atual</span>
                  {item.currentWinnerUid ? (
                    <span className="text-[#0F172A] font-medium truncate max-w-[200px]">
                      {item.currentWinnerName} ·{' '}
                      <span className="font-mono tabular-nums">
                        {item.currentWinnerMatricula}
                      </span>
                    </span>
                  ) : (
                    <span>Nenhum lance ainda</span>
                  )}
                </div>

                <div className="flex items-center justify-between text-xs text-[#64748B]">
                  <span>Incremento mínimo</span>
                  <span className="font-mono text-[#0F172A] tabular-nums">
                    +{formatCoins(item.minIncrement)} moedas
                  </span>
                </div>
              </div>

              {item.status === 'active' && (
                <form onSubmit={handlePlaceBid} className="space-y-3">
                  {blocked ? (
                    <div className="text-sm text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-4 py-3">
                      Sua conta está bloqueada para novos lances.
                    </div>
                  ) : isWinner ? (
                    <div className="text-sm text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-3">
                      Você está vencendo este leilão. Aguarde outro lance ou a liberação para pagamento.
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between text-xs text-[#64748B]">
                        <span>Seu saldo disponível</span>
                        <span className="font-mono font-semibold text-[#059669] tabular-nums">
                          {formatCoins(user.balance)} moedas
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {quickAmounts.map((val) => (
                          <button
                            key={val}
                            type="button"
                            onClick={() => setBidAmount(String(val))}
                            className={`min-h-[40px] px-2 py-1.5 text-xs font-mono font-semibold rounded-xl border transition-colors cursor-pointer tabular-nums ${
                              numericBid === val
                                ? 'bg-[#EFF6FF] border-[#2563EB] text-[#1D4ED8]'
                                : 'bg-white border-[#CBD5E1] text-[#0F172A] hover:bg-[#F8FAFC]'
                            }`}
                          >
                            {formatCoins(val)}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min={minAllowed}
                          step={1}
                          required
                          value={bidAmount}
                          onChange={(e) => setBidAmount(e.target.value)}
                          aria-label="Valor do lance em moedas"
                          className="flex-1 min-h-[44px] px-3.5 py-2 text-sm font-mono tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB]"
                        />
                        <button
                          type="submit"
                          disabled={submitting}
                          className="min-h-[44px] px-5 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {submitting ? 'Enviando...' : 'Dar lance'}
                        </button>
                      </div>

                      {error && (
                        <div
                          role="alert"
                          className="text-xs text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-3.5 py-2.5"
                        >
                          {error}
                        </div>
                      )}
                    </>
                  )}
                </form>
              )}

              {canPay && (
                <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-4 space-y-3">
                  <p className="text-sm text-[#92400E] leading-relaxed">
                    Parabéns! O administrador liberou este item para pagamento.
                  </p>
                  <button
                    type="button"
                    onClick={() => onOpenPayment(item)}
                    className="w-full min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-xl transition-colors cursor-pointer"
                  >
                    Pagar {formatCoins(item.currentBid)} moedas
                  </button>
                </div>
              )}

              {item.status === 'payment_open' && !isWinner && (
                <div className="text-sm text-[#475569] bg-[#F4F6FB] rounded-xl px-4 py-3">
                  Aguardando pagamento do vencedor ({item.currentWinnerName}).
                </div>
              )}

              {item.status === 'paid' && (
                <div className="text-sm text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-3">
                  Item pago por {item.currentWinnerName} ({item.currentWinnerMatricula}).
                </div>
              )}

              {/* Bid history */}
              <div className="pt-2 border-t border-[#E2E8F0]">
                <h3 className="text-sm font-semibold text-[#0F172A] mb-2.5">
                  Histórico de lances ({item.bidCount})
                </h3>
                {loadingBids ? (
                  <div className="space-y-2">
                    <div className="h-9 bg-[#F1F5F9] rounded-lg animate-pulse" />
                    <div className="h-9 bg-[#F1F5F9] rounded-lg animate-pulse" />
                  </div>
                ) : bids.length === 0 ? (
                  <p className="text-xs text-[#64748B] py-2">
                    Seja o primeiro amigo a dar um lance neste item.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E2E8F0] max-h-48 overflow-y-auto">
                    {bids.map((b) => (
                      <li
                        key={b.bidNumber}
                        className="py-2.5 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <p className="text-[#0F172A] font-medium truncate">
                            {b.bidderName}
                          </p>
                          <p className="text-xs text-[#64748B] font-mono tabular-nums">
                            {b.bidderMatricula} · {formatTimestamp(b.createdAt)}
                          </p>
                        </div>
                        <span className="font-mono font-bold text-[#2563EB] tabular-nums whitespace-nowrap shrink-0">
                          {formatCoins(b.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
      </div>
    </>
  );
}
