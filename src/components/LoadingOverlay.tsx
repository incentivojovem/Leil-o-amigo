import { Loader2 } from 'lucide-react';

interface LoadingOverlayProps {
  visible: boolean;
  message?: string;
  subtitle?: string;
}

/**
 * Full-screen blocking overlay used during auth, refreshes, bids, payments,
 * and admin mutations to prevent accidental double taps.
 */
export function LoadingOverlay({
  visible,
  message = 'Carregando...',
  subtitle = 'Aguarde um instante para evitar toques duplicados.',
}: LoadingOverlayProps) {
  if (!visible) return null;

  return (
    <div
      className="fixed inset-0 z-[100] bg-[#0F172A]/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="w-full max-w-xs bg-white border border-[#E2E8F0] rounded-2xl p-6 shadow-xl flex flex-col items-center text-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-center">
          <Loader2 className="w-6 h-6 text-[#2563EB] animate-spin" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="font-display text-base font-bold text-[#0F172A]">{message}</p>
          {subtitle && (
            <p className="text-xs text-[#64748B] leading-relaxed">{subtitle}</p>
          )}
        </div>
      </div>
    </div>
  );
}
