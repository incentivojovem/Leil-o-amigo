import { useMemo, useRef, useState, type FormEvent } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { adminAdjustUserBalance, extractFriendlyError } from '../lib/auctionService';
import { createSafeId, formatCoins } from '../lib/format';
import type { TreasuryWallet, UserAccount } from '../types/auction';
import { LoadingOverlay } from './LoadingOverlay';

interface AdminBalanceModalProps {
  targetUser: UserAccount;
  initialMode: 'admin_credit' | 'admin_debit';
  adminUser: UserAccount;
  treasury: TreasuryWallet | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdminBalanceModal({
  targetUser,
  initialMode,
  adminUser,
  treasury,
  onClose,
  onSuccess,
}: AdminBalanceModalProps) {
  const [mode, setMode] = useState<'admin_credit' | 'admin_debit'>(initialMode);
  const [amountStr, setAmountStr] = useState('100');
  const [reason, setReason] = useState('');
  const [useTreasury, setUseTreasury] = useState(
    initialMode === 'admin_debit' ? true : false
  );
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);

  const idempotencyKey = useMemo(
    () => createSafeId(`adm_${targetUser.registrationSeq}`),
    [targetUser.registrationSeq]
  );

  const treasuryBalance = treasury?.balance ?? 0;
  const amount = Number(amountStr);
  const validAmount = Number.isSafeInteger(amount) && amount >= 1 && amount <= 10000000;
  const delta = mode === 'admin_credit' ? amount : -amount;
  const balanceAfter = validAmount ? targetUser.balance + delta : targetUser.balance;
  const negativeBlocked = balanceAfter < 0;
  const treasuryInsufficient =
    useTreasury && mode === 'admin_credit' && validAmount && treasuryBalance < amount;
  const reasonValid = reason.trim().length >= 5;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      inFlightRef.current ||
      !validAmount ||
      negativeBlocked ||
      treasuryInsufficient ||
      !reasonValid ||
      !confirmed ||
      submitting
    ) {
      return;
    }

    inFlightRef.current = true;
    setError('');
    setSubmitting(true);
    try {
      await adminAdjustUserBalance({
        targetUid: targetUser.uid,
        type: mode,
        amount,
        reason,
        idempotencyKey,
        adminUser,
        useTreasury,
      });
      const label = mode === 'admin_credit' ? 'Crédito' : 'Débito';
      onSuccess(
        `${label} de ${formatCoins(amount)} moedas registrado para ${targetUser.displayName}.`
      );
    } catch (err) {
      setError(extractFriendlyError(err, 'Falha ao registrar ajuste de saldo.'));
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <LoadingOverlay
        visible={submitting}
        message="Registrando ajuste de saldo..."
        subtitle="Atualizando saldo e livro-razão com proteção contra duplicidade."
      />
      <div
        className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="balance-modal-title"
      >
      <div className="w-full sm:max-w-md bg-white sm:rounded-2xl rounded-t-2xl border border-[#E2E8F0] overflow-hidden shadow-lg max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#2563EB]" />
            <h2
              id="balance-modal-title"
              className="font-display text-lg font-bold text-[#0F172A]"
            >
              Ajuste seguro de saldo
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

        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-4">
          <div className="text-sm">
            <p className="font-bold text-[#0F172A]">{targetUser.displayName}</p>
            <p className="text-xs font-mono text-[#64748B] tabular-nums mt-0.5">
              {targetUser.matricula} · {targetUser.email || 'Cadastro direto (sem Google)'}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 bg-[#F1F5F9] rounded-xl">
            <button
              type="button"
              onClick={() => {
                setMode('admin_credit');
                setConfirmed(false);
              }}
              className={`min-h-[38px] text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'admin_credit'
                  ? 'bg-white text-[#059669] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Creditar (+)
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('admin_debit');
                setConfirmed(false);
              }}
              className={`min-h-[38px] text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                mode === 'admin_debit'
                  ? 'bg-white text-[#E11D48] shadow-xs'
                  : 'text-[#64748B] hover:text-[#0F172A]'
              }`}
            >
              Debitar (-)
            </button>
          </div>

          <div>
            <label
              htmlFor="adj-amount"
              className="block text-sm font-medium text-[#0F172A] mb-1.5"
            >
              Quantidade de moedas
            </label>
            <input
              id="adj-amount"
              type="number"
              min={1}
              step={1}
              required
              value={amountStr}
              onChange={(e) => {
                setAmountStr(e.target.value);
                setConfirmed(false);
              }}
              className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB]"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-[#0F172A] bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl px-3.5 py-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={useTreasury}
              onChange={(e) => {
                setUseTreasury(e.target.checked);
                setConfirmed(false);
              }}
              disabled={submitting}
              className="mt-0.5 w-4 h-4 accent-[#2563EB] rounded cursor-pointer"
            />
            <span className="leading-relaxed">
              {mode === 'admin_credit' ? (
                <>
                  Descontar da <strong>Carteira ADM</strong> (saldo disponível:{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCoins(treasuryBalance)}
                  </span>{' '}
                  moedas). Desmarque para emitir moedas bônus do sistema.
                </>
              ) : (
                <>
                  Devolver moedas debitadas para a <strong>Carteira ADM</strong> (saldo atual:{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {formatCoins(treasuryBalance)}
                  </span>{' '}
                  moedas).
                </>
              )}
            </span>
          </label>

          <div>
            <label
              htmlFor="adj-reason"
              className="block text-sm font-medium text-[#0F172A] mb-1.5"
            >
              Motivo obrigatório (auditoria)
            </label>
            <textarea
              id="adj-reason"
              required
              minLength={5}
              maxLength={300}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: Bônus da rodada semanal ou repasse da Carteira ADM."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] resize-none"
            />
          </div>

          <div className="bg-[#F4F6FB] border border-[#E2E8F0] rounded-xl p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-[#475569]">Saldo atual do usuário</span>
              <span className="font-mono text-[#0F172A] tabular-nums">
                {formatCoins(targetUser.balance)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#475569]">Operação</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  mode === 'admin_credit' ? 'text-[#059669]' : 'text-[#E11D48]'
                }`}
              >
                {validAmount
                  ? `${mode === 'admin_credit' ? '+' : '-'}${formatCoins(amount)}`
                  : '—'}
              </span>
            </div>
            <div className="pt-2 border-t border-[#E2E8F0] flex justify-between font-semibold">
              <span className="text-[#0F172A]">Novo saldo do usuário</span>
              <span
                className={`font-mono font-bold tabular-nums ${
                  negativeBlocked ? 'text-[#E11D48]' : 'text-[#0F172A]'
                }`}
              >
                {formatCoins(balanceAfter)} moedas
              </span>
            </div>
          </div>

          {negativeBlocked && (
            <p className="text-xs text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-3.5 py-2.5">
              O débito não pode deixar o saldo do participante negativo.
            </p>
          )}

          {treasuryInsufficient && (
            <p className="text-xs text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-3.5 py-2.5">
              Saldo insuficiente na Carteira ADM ({formatCoins(treasuryBalance)} moedas disponíveis).
            </p>
          )}

          <label className="flex items-start gap-2.5 text-xs text-[#0F172A] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(e) => setConfirmed(e.target.checked)}
              disabled={submitting || negativeBlocked || treasuryInsufficient}
              className="mt-0.5 w-4 h-4 accent-[#2563EB] rounded cursor-pointer"
            />
            <span>
              Confirmo o lançamento definitivo com chave anti-duplicidade{' '}
              <span className="font-mono">{idempotencyKey}</span>.
            </span>
          </label>

          {error && (
            <div
              role="alert"
              className="text-xs text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-3.5 py-2.5"
            >
              {error}
            </div>
          )}

          <div className="flex gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="flex-1 min-h-[44px] text-sm font-medium border border-[#CBD5E1] hover:bg-[#F1F5F9] rounded-xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={
                !validAmount ||
                negativeBlocked ||
                treasuryInsufficient ||
                !reasonValid ||
                !confirmed ||
                submitting
              }
              className={`flex-1 min-h-[44px] text-sm font-semibold text-white rounded-xl disabled:opacity-50 transition-colors cursor-pointer ${
                mode === 'admin_credit'
                  ? 'bg-[#059669] hover:bg-[#047857]'
                  : 'bg-[#E11D48] hover:bg-[#BE123C]'
              }`}
            >
              {submitting
                ? 'Gravando...'
                : mode === 'admin_credit'
                ? 'Confirmar crédito'
                : 'Confirmar débito'}
            </button>
          </div>
        </form>
      </div>
      </div>
    </>
  );
}
