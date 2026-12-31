import { useMemo, useRef, useState } from 'react';
import { BellRing, ShieldCheck, X } from 'lucide-react';
import { extractFriendlyError, payDebitRequest } from '../lib/auctionService';
import { createSafeId, formatCoins, formatTimestamp } from '../lib/format';
import type { DebitRequest, UserAccount } from '../types/auction';
import { LoadingOverlay } from './LoadingOverlay';

interface DebitPaymentCardModalProps {
  request: DebitRequest;
  user: UserAccount;
  onLater: () => void;
  onSuccess: (message: string) => void;
}

export function DebitPaymentCardModal({
  request,
  user,
  onLater,
  onSuccess,
}: DebitPaymentCardModalProps) {
  const [confirmStep, setConfirmStep] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);

  const idempotencyKey = useMemo(
    () => createSafeId(`debpay_${request.id}`),
    [request.id]
  );

  const balanceAfter = user.balance - request.amount;
  const hasBalance = balanceAfter >= 0;

  const handlePay = async () => {
    if (inFlightRef.current || submitting || !hasBalance) return;
    inFlightRef.current = true;
    setError('');
    setSubmitting(true);
    try {
      await payDebitRequest({
        requestId: request.id,
        user,
        idempotencyKey,
      });
      onSuccess(
        `Pagamento de "${request.title}" (${formatCoins(request.amount)} moedas) concluído e enviado à Carteira ADM.`
      );
    } catch (err) {
      setError(extractFriendlyError(err, 'Não foi possível concluir o pagamento.'));
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <LoadingOverlay
        visible={submitting}
        message="Processando pagamento..."
        subtitle="Debitando seu saldo e creditando a Carteira ADM."
      />
      <div
        className="fixed inset-0 z-[60] bg-[#0F172A]/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="debit-card-title"
      >
        <div className="w-full sm:max-w-md bg-white sm:rounded-2xl rounded-t-2xl border-2 border-[#2563EB]/30 overflow-hidden shadow-2xl">
          <div className="bg-gradient-to-r from-[#2563EB] to-[#1D4ED8] text-white px-6 py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5 text-white" />
              </div>
              <div>
                <p className="text-[11px] font-medium text-blue-100">
                  Cobrança recebida em tempo real
                </p>
                <h2
                  id="debit-card-title"
                  className="font-display text-base font-bold leading-tight"
                >
                  Pagamento instantâneo
                </h2>
              </div>
            </div>
            <button
              type="button"
              onClick={onLater}
              disabled={submitting}
              aria-label="Ver depois"
              className="p-1.5 text-blue-100 hover:text-white rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-6 space-y-5">
            <div className="space-y-1.5">
              <p className="text-lg font-bold text-[#0F172A] leading-snug">
                {request.title}
              </p>
              <p className="text-sm text-[#475569] leading-relaxed">
                {request.reason}
              </p>
              <p className="text-xs text-[#64748B] font-mono tabular-nums">
                Enviado por {request.createdByName}
                {request.createdAt ? ` · ${formatTimestamp(request.createdAt)}` : ''}
              </p>
            </div>

            <div className="bg-[#F4F6FB] border border-[#E2E8F0] rounded-xl p-4 space-y-2.5 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[#475569]">Seu saldo atual</span>
                <span className="font-mono font-medium text-[#0F172A] tabular-nums">
                  {formatCoins(user.balance)} moedas
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[#475569]">Débito para Carteira ADM</span>
                <span className="font-mono font-bold text-[#E11D48] tabular-nums">
                  -{formatCoins(request.amount)} moedas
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

            {!hasBalance ? (
              <div
                role="alert"
                className="text-sm text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-4 py-3 leading-relaxed"
              >
                Saldo insuficiente no momento. Fale com o administrador para creditar moedas e depois pague pela aba <strong>Carteira</strong>.
              </div>
            ) : confirmStep ? (
              <div
                role="status"
                className="text-sm text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-3 leading-relaxed"
              >
                Confirmar o débito imediato de{' '}
                <strong className="font-mono tabular-nums">
                  {formatCoins(request.amount)}
                </strong>{' '}
                moedas para a Carteira ADM?
              </div>
            ) : null}

            <div className="flex items-center gap-2 text-[11px] text-[#64748B]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#2563EB] shrink-0" />
              <span>Transação protegida contra pagamento duplicado.</span>
            </div>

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
                    className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-medium text-[#475569] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl transition-colors cursor-pointer"
                  >
                    Voltar
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handlePay()}
                    className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-semibold text-white bg-[#059669] hover:bg-[#047857] disabled:opacity-50 rounded-xl transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {submitting ? 'Concluindo...' : 'Confirmar'}
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={onLater}
                    disabled={submitting}
                    className="flex-1 min-h-[44px] px-4 py-2.5 text-sm font-medium text-[#475569] bg-white border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl transition-colors cursor-pointer"
                  >
                    Ver depois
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
