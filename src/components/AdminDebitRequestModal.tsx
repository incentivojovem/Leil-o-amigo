import { useMemo, useRef, useState, type FormEvent } from 'react';
import { BellRing, X } from 'lucide-react';
import { createDebitRequest, extractFriendlyError } from '../lib/auctionService';
import { formatCoins } from '../lib/format';
import type { UserAccount } from '../types/auction';
import { LoadingOverlay } from './LoadingOverlay';

interface AdminDebitRequestModalProps {
  users: UserAccount[];
  initialTargetUser?: UserAccount | null;
  adminUser: UserAccount;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function AdminDebitRequestModal({
  users,
  initialTargetUser = null,
  adminUser,
  onClose,
  onSuccess,
}: AdminDebitRequestModalProps) {
  const selectableUsers = useMemo(
    () => users.filter((u) => u.uid !== adminUser.uid),
    [users, adminUser.uid]
  );

  const [selectedUid, setSelectedUid] = useState(
    initialTargetUser?.uid || selectableUsers[0]?.uid || ''
  );
  const [title, setTitle] = useState('');
  const [amountStr, setAmountStr] = useState('50');
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);

  const targetUser =
    initialTargetUser ||
    selectableUsers.find((u) => u.uid === selectedUid) ||
    users.find((u) => u.uid === selectedUid) ||
    null;

  const amount = Number(amountStr);
  const validAmount = Number.isSafeInteger(amount) && amount >= 1 && amount <= 10000000;
  const titleValid = title.trim().length >= 2;
  const reasonValid = reason.trim().length >= 3;
  const projectedBalance = targetUser && validAmount ? targetUser.balance - amount : null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (
      inFlightRef.current ||
      submitting ||
      !targetUser ||
      !validAmount ||
      !titleValid ||
      !reasonValid ||
      !confirmed
    ) {
      return;
    }

    inFlightRef.current = true;
    setError('');
    setSubmitting(true);
    try {
      await createDebitRequest({
        targetUser,
        amount,
        title,
        reason,
        adminUser,
      });
      onSuccess(
        `Notificação de débito de ${formatCoins(amount)} moedas enviada para ${targetUser.displayName}.`
      );
    } catch (err) {
      setError(extractFriendlyError(err, 'Não foi possível enviar a notificação de débito.'));
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <LoadingOverlay
        visible={submitting}
        message="Enviando notificação..."
        subtitle="O card de pagamento aparecerá instantaneamente para o usuário."
      />
      <div
        className="fixed inset-0 z-50 bg-[#0F172A]/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="debit-request-modal-title"
      >
        <div className="w-full sm:max-w-md bg-white sm:rounded-2xl rounded-t-2xl border border-[#E2E8F0] overflow-hidden shadow-lg max-h-[92vh] flex flex-col">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[#E2E8F0] shrink-0">
            <div className="flex items-center gap-2">
              <BellRing className="w-5 h-5 text-[#2563EB]" />
              <h2
                id="debit-request-modal-title"
                className="font-display text-lg font-bold text-[#0F172A]"
              >
                Notificação de débito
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
            <p className="text-xs text-[#475569] leading-relaxed">
              Envie uma cobrança em tempo real. Um card de pagamento aparecerá instantaneamente na tela do participante e, ao confirmar, o valor será creditado na <strong>Carteira ADM</strong>.
            </p>

            <div>
              <label
                htmlFor="debit-target"
                className="block text-sm font-medium text-[#0F172A] mb-1.5"
              >
                Participante
              </label>
              {initialTargetUser ? (
                <div className="px-3.5 py-2.5 bg-[#F4F6FB] border border-[#E2E8F0] rounded-xl text-sm">
                  <p className="font-semibold text-[#0F172A]">
                    {initialTargetUser.displayName}
                  </p>
                  <p className="text-xs font-mono text-[#64748B] tabular-nums mt-0.5">
                    {initialTargetUser.matricula} · Saldo: {formatCoins(initialTargetUser.balance)} moedas
                  </p>
                </div>
              ) : selectableUsers.length === 0 ? (
                <p className="text-xs text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-3.5 py-2.5">
                  Ainda não há outros participantes cadastrados para enviar uma cobrança.
                </p>
              ) : (
                <select
                  id="debit-target"
                  value={selectedUid}
                  onChange={(e) => {
                    setSelectedUid(e.target.value);
                    setConfirmed(false);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
                >
                  {selectableUsers.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      {u.displayName} ({u.matricula}) — {formatCoins(u.balance)} moedas
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label
                htmlFor="debit-title"
                className="block text-sm font-medium text-[#0F172A] mb-1.5"
              >
                Título da cobrança
              </label>
              <input
                id="debit-title"
                type="text"
                required
                minLength={2}
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Taxa da rodada ou Frete do item"
                className="w-full min-h-[44px] px-3.5 py-2 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="debit-amount"
                className="block text-sm font-medium text-[#0F172A] mb-1.5"
              >
                Valor (moedas)
              </label>
              <input
                id="debit-amount"
                type="number"
                required
                min={1}
                step={1}
                value={amountStr}
                onChange={(e) => {
                  setAmountStr(e.target.value);
                  setConfirmed(false);
                }}
                className="w-full min-h-[44px] px-3.5 py-2 text-sm font-mono tabular-nums bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB]"
              />
            </div>

            <div>
              <label
                htmlFor="debit-reason"
                className="block text-sm font-medium text-[#0F172A] mb-1.5"
              >
                Descrição / motivo
              </label>
              <textarea
                id="debit-reason"
                required
                minLength={3}
                maxLength={300}
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explique ao participante do que se trata esta cobrança."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:border-[#2563EB] resize-none"
              />
            </div>

            {targetUser && validAmount && (
              <div className="bg-[#F4F6FB] border border-[#E2E8F0] rounded-xl p-3.5 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#475569]">Saldo atual de {targetUser.displayName}</span>
                  <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                    {formatCoins(targetUser.balance)} moedas
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#475569]">Saldo após confirmação do usuário</span>
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      projectedBalance !== null && projectedBalance < 0
                        ? 'text-[#E11D48]'
                        : 'text-[#059669]'
                    }`}
                  >
                    {formatCoins(projectedBalance ?? 0)} moedas
                  </span>
                </div>
                {projectedBalance !== null && projectedBalance < 0 && (
                  <p className="text-[11px] text-[#B45309] pt-1">
                    Aviso: o usuário ainda não tem saldo suficiente agora, mas poderá pagar assim que receber moedas.
                  </p>
                )}
              </div>
            )}

            <label className="flex items-start gap-2.5 text-xs text-[#0F172A] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                disabled={submitting || !targetUser}
                className="mt-0.5 w-4 h-4 accent-[#2563EB] rounded cursor-pointer"
              />
              <span>
                Confirmo o envio desta notificação de débito para exibição imediata na tela do participante.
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
                  submitting ||
                  !targetUser ||
                  !validAmount ||
                  !titleValid ||
                  !reasonValid ||
                  !confirmed
                }
                className="flex-1 min-h-[44px] text-sm font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-50 rounded-xl transition-colors cursor-pointer"
              >
                {submitting ? 'Enviando...' : 'Enviar cobrança'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </>
  );
}
