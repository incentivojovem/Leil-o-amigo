import { useEffect, useRef, useState, type FormEvent } from 'react';
import { signInAnonymously, type User } from 'firebase/auth';
import { LogOut, ShieldCheck } from 'lucide-react';
import { extractFriendlyError, registerUserProfile } from '../lib/auctionService';
import { auth } from '../lib/firebase';
import { SAMPLE_GALLERY, formatCoins } from '../lib/format';
import { INITIAL_USER_BONUS, type UserAccount } from '../types/auction';

interface AuthGateProps {
  firebaseUser: User | null;
  authLoading: boolean;
  onGoogleSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onRegistered: (account: UserAccount) => void;
  authError: string;
}

export function AuthGate({
  firebaseUser,
  authLoading,
  onGoogleSignIn,
  onSignOut,
  onRegistered,
  authError,
}: AuthGateProps) {
  const [displayName, setDisplayName] = useState(firebaseUser?.displayName || '');
  const [birthDate, setBirthDate] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (firebaseUser?.displayName) {
      setDisplayName((prev) => prev || firebaseUser.displayName || '');
    }
  }, [firebaseUser?.displayName]);

  const effectiveName = displayName || firebaseUser?.displayName || '';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting || googleLoading) return;
    inFlightRef.current = true;
    setError('');
    setSubmitting(true);

    try {
      let activeUser = firebaseUser;

      if (!activeUser) {
        try {
          const cred = await signInAnonymously(auth);
          activeUser = cred.user;
        } catch (anonErr) {
          const code =
            anonErr && typeof anonErr === 'object' && 'code' in anonErr
              ? String((anonErr as { code?: unknown }).code)
              : '';
          if (
            code === 'auth/operation-not-allowed' ||
            code === 'auth/admin-restricted-operator'
          ) {
            throw new Error(
              'O login sem Google (Anônimo) ainda não foi ativado no Firebase Console. Ative em Authentication → Sign-in method → Anônimo, ou use a opção Google abaixo.'
            );
          }
          throw anonErr;
        }
      }

      const account = await registerUserProfile({
        uid: activeUser.uid,
        email: activeUser.email || '',
        displayName: effectiveName,
        birthDate,
        emailVerified: activeUser.emailVerified,
        isAnonymous: activeUser.isAnonymous,
      });
      onRegistered(account);
    } catch (err) {
      setError(extractFriendlyError(err, 'Não foi possível concluir seu cadastro.'));
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    if (inFlightRef.current || submitting || googleLoading) return;
    inFlightRef.current = true;
    setError('');
    setGoogleLoading(true);
    try {
      await onGoogleSignIn();
    } finally {
      inFlightRef.current = false;
      setGoogleLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F4F6FB] flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-4">
          <div className="h-7 w-36 bg-[#DCE4F2] rounded-lg animate-pulse mx-auto" />
          <div className="h-4 w-56 bg-[#DCE4F2] rounded-lg animate-pulse mx-auto" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6FB] flex flex-col">
      <header className="w-full max-w-[1200px] mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-8">
        <span className="font-display text-lg font-extrabold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0">
          Lance<span className="text-[#2563EB]">Amigo</span>
        </span>
        {firebaseUser && (
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-2 text-sm text-[#475569] hover:text-[#0F172A] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-4 h-4" />
            Sair
          </button>
        )}
      </header>

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-8 py-8 lg:py-12 flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          {/* Left editorial column */}
          <div className="lg:col-span-6 flex flex-col justify-between gap-8">
            <div className="space-y-5">
              <p className="text-xs font-semibold tracking-wide text-[#2563EB]">
                Leilões entre amigos
              </p>
              <h1 className="font-display text-[clamp(2rem,4vw,3.35rem)] font-extrabold leading-[1.08] tracking-tight text-[#0F172A]">
                Dê lances, dispute itens e controle tudo em tempo real.
              </h1>
              <p className="text-base text-[#475569] leading-relaxed max-w-[48ch]">
                Cadastre-se em segundos para receber sua matrícula automática e{' '}
                <strong className="font-semibold text-[#059669] tabular-nums">
                  {formatCoins(INITIAL_USER_BONUS)} moedas
                </strong>{' '}
                iniciais. Pagamentos, créditos e débitos com total segurança e histórico transparente.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#E8EDF7] border border-[#E2E8F0]">
                <img
                  src={SAMPLE_GALLERY[0].url}
                  alt="Câmera vintage 35mm"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#E8EDF7] border border-[#E2E8F0]">
                <img
                  src={SAMPLE_GALLERY[3].url}
                  alt="Jogo de xadrez em nogueira"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Right registration card: Name + Birthdate FIRST, Google SECOND */}
          <div className="lg:col-span-6 flex items-center">
            <div className="w-full max-w-md lg:ml-auto bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
              <div>
                <h2 className="font-display text-2xl font-bold text-[#0F172A] tracking-tight">
                  {firebaseUser ? 'Complete seu cadastro' : 'Criar cadastro'}
                </h2>
                <p className="text-sm text-[#475569] mt-1.5 leading-relaxed">
                  Informe nome e data de nascimento para ganhar sua matrícula única e{' '}
                  <span className="font-mono font-semibold text-[#059669] tabular-nums">
                    {formatCoins(INITIAL_USER_BONUS)} moedas
                  </span>
                  .
                </p>
              </div>

              <form onSubmit={handleSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="reg-name"
                    className="block text-sm font-medium text-[#0F172A] mb-1.5"
                  >
                    Nome completo
                  </label>
                  <input
                    id="reg-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder={firebaseUser?.displayName || 'Digite seu nome completo'}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors"
                  />
                </div>

                <div>
                  <label
                    htmlFor="reg-birth"
                    className="block text-sm font-medium text-[#0F172A] mb-1.5"
                  >
                    Data de nascimento
                  </label>
                  <input
                    id="reg-birth"
                    type="date"
                    required
                    max={new Date().toISOString().slice(0, 10)}
                    min="1900-01-01"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors tabular-nums"
                  />
                </div>

                {firebaseUser && !firebaseUser.isAnonymous && firebaseUser.email && (
                  <div className="text-xs text-[#475569] bg-[#F1F5F9] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <span>Conta Google</span>
                    <span className="font-mono text-[#0F172A] truncate">
                      {firebaseUser.email}
                    </span>
                  </div>
                )}

                {(error || authError) && (
                  <div
                    role="alert"
                    className="text-sm text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-4 py-3 leading-relaxed"
                  >
                    {error || authError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting || googleLoading}
                  className="w-full min-h-[48px] px-5 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  {submitting
                    ? 'Gerando matrícula e saldo...'
                    : 'Criar perfil e receber 1.000 moedas'}
                </button>
              </form>

              {!firebaseUser && (
                <>
                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-[#E2E8F0]" />
                    <span className="px-3 text-xs text-[#64748B]">ou</span>
                    <div className="flex-grow border-t border-[#E2E8F0]" />
                  </div>

                  <button
                    type="button"
                    disabled={submitting || googleLoading}
                    onClick={() => void handleGoogleClick()}
                    className="w-full min-h-[46px] px-5 py-2.5 bg-white hover:bg-[#F1F5F9] disabled:opacity-60 text-[#0F172A] border border-[#CBD5E1] text-sm font-medium rounded-xl transition-colors flex items-center justify-center gap-2.5 cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    {googleLoading ? 'Conectando...' : 'Entrar com Google'}
                  </button>
                </>
              )}

              <div className="pt-4 border-t border-[#E2E8F0] flex items-start gap-2.5 text-xs text-[#475569] leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                <span>
                  Toda conta inicia com status ativo. Seus dados pessoais ficam protegidos e o histórico de moedas é auditado.
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
