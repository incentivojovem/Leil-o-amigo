import { useMemo, useRef, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { extractFriendlyError, payAuctionItem } from '../lib/auctionService';
import { createSafeId, formatCoins } from '../lib/format';
import type { AuctionItem, UserAccount } from '../types/auction';
import { LoadingOverlay } from './LoadingOverlay';

interface PaymentConfirmModalProps {
  item: AuctionItem;
  user: UserAccount;
  onClose: () => void;
  onSuccess: () => void;
}

export function PaymentConfirmModal({
  item,
  user,
  onClose,
  onSuccess,
}: PaymentConfirmModalProps) {
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);

  const idempotencyKey = useMemo(() => createSafeId(`pay_${item.id}`), [item.id]);

  const price = item.currentBid;
  const balanceAfter = user.balance - price;
  const hasBalance = balanceAfter >= 0;

  const handleConfirmPayment = async () => {
    if (inFlightRef.current || !hasBalance || submitting) return;
    inFlightRef.current = true;
    setError('');
    setSubmitting(true);
    try {
      await payAuctionItem({
        itemId: item.id,
        user,
        idempotencyKey,
      });
      onSuccess();
    } catch (err) {
      setError(extractFriendlyError(err, 'Não foi possível processar o pagamento.'));
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <LoadingOverlay
        visible={submitting}
        message="Processando pagamento..."
        subtitle="Debitando seu saldo, creditando a Carteira ADM e arquivando o item."
      />
      <div
        className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-modal-title"
      >
      <div className="w-full sm:max-w-md bg-white sm:rounded-2xl rounded-t-2xl border border-[#E2E8F0] overflow-hidden shadow-lg">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
            <h2
              id="payment-modal-title"
              className="font-display text-lg font-bold text-[#0F172A]"
            >
              Confirmar pagamento
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Fechar"
            className="p-1.5 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div>
            <p className="text-xs text-[#64748B] mb-1">Item arrematado</p>
            <p className="text-base font-bold text-[#0F172A]">{item.title}</p>
            <p className="text-xs text-[#475569] mt-0.5 font-mono tabular-nums">
              {user.displayName} · {user.matricula}
            </p>
          </div>

          <div className="bg-[#F4F6FB] border border-[#E2E8F0] rounded-xl p-4 space-y-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-[#475569]">Saldo atual</span>
              <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                {formatCoins(user.balance)} moedas
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#475569]">Valor enviado à Carteira ADM</span>
              <span className="font-mono font-semibold text-[#E11D48] tabular-nums">
                -{formatCoins(price)} moedas
              </span>
            </div>
            <div className="pt-2.5 border-t border-[#E2E8F0] flex items-center justify-between">
              <span className="font-medium text-[#0F172A]">Saldo após pagamento</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  hasBalance ? 'text-[#059669]' : 'text-[#E11D48]'
                }`}
              >
                {formatCoins(balanceAfter)} moedas
              </span>
            </div>
          </div>

          <div className="text-xs text-[#64748B] flex items-center justify-between gap-2">
            <span>Código anti-duplicidade</span>
            <span className="font-mono text-[#0F172A] truncate max-w-[200px]">
              {idempotencyKey}
            </span>
          </div>

          {!hasBalance && (
            <div
              role="alert"
              className="text-sm text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-4 py-3"
            >
              Saldo insuficiente para concluir este pagamento. Peça um ajuste ao administrador ou verifique sua carteira.
            </div>
          )}

          {hasBalance && confirmStep && (
            <div
              role="status"
              className="text-sm text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-3 leading-relaxed"
            >
              Confirmar o pagamento de{' '}
              <strong className="font-mono tabular-nums">
                {formatCoins(price)}
              </strong>{' '}
              moedas para a Carteira ADM? Ao concluir, este item será arquivado automaticamente.
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="text-sm text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-4 py-3"
            >
              {error}
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            {confirmStep && hasBalance ? (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmStep(false)}
                  disabled={submitting}
                  className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-medium text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl transition-colors cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleConfirmPayment()}
                  className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-[#059669] hover:bg-[#047857] disabled:opacity-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  {submitting ? 'Concluindo...' : 'Confirmar'}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-medium text-[#0F172A] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={!hasBalance || submitting}
                  onClick={() => setConfirmStep(true)}
                  className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                >
                  Pagar agora
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      </div>
    </>
  );
}
