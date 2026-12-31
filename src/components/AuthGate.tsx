import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { Eye, EyeOff, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import {
  extractFriendlyError,
  findLoginAlias,
  registerUserProfile,
} from '../lib/auctionService';
import { applyAuthPersistence, auth, db } from '../lib/firebase';
import { formatCoins, resolveAssetUrl, SAMPLE_GALLERY } from '../lib/format';
import { INITIAL_USER_BONUS, type UserAccount } from '../types/auction';
import { LoadingOverlay } from './LoadingOverlay';

type AuthMode = 'login' | 'register' | 'reset';

interface AuthGateProps {
  firebaseUser: User | null;
  authLoading: boolean;
  onGoogleSignIn: (keepSignedIn: boolean) => Promise<void>;
  onSignOut: () => Promise<void>;
  onRegistered: (account: UserAccount) => void;
  authError: string;
}

function getFriendlyAuthError(err: unknown, fallback: string): string {
  const code =
    err && typeof err === 'object' && 'code' in err
      ? String((err as { code?: unknown }).code)
      : '';
  switch (code) {
    case 'auth/operation-not-allowed':
    case 'auth/admin-restricted-operator':
      return 'O login por E-mail/senha ainda não está ativado no Firebase Console. Ative em Authentication → Sign-in method → E-mail/senha.';
    case 'auth/email-already-in-use':
      return 'Este e-mail já está cadastrado. Use a aba "Entrar" ou clique em "Esqueci minha senha".';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Nome/e-mail ou senha incorretos. Confira os dados ou recupere sua senha.';
    case 'auth/invalid-email':
      return 'Informe um endereço de e-mail válido.';
    case 'auth/weak-password':
      return 'A senha precisa ter pelo menos 6 caracteres.';
    case 'auth/too-many-requests':
      return 'Muitas tentativas seguidas. Aguarde alguns minutos e tente novamente.';
    default:
      return extractFriendlyError(err, fallback);
  }
}

export function AuthGate({
  firebaseUser,
  authLoading,
  onGoogleSignIn,
  onSignOut,
  onRegistered,
  authError,
}: AuthGateProps) {
  const isCompletingGoogle = Boolean(
    firebaseUser &&
      !firebaseUser.isAnonymous &&
      firebaseUser.providerData.some((p) => p.providerId === 'google.com')
  );

  const [mode, setMode] = useState<AuthMode>(isCompletingGoogle ? 'register' : 'login');
  const [identifier, setIdentifier] = useState('');
  const [displayName, setDisplayName] = useState(firebaseUser?.displayName || '');
  const [birthDate, setBirthDate] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [keepSignedIn, setKeepSignedIn] = useState(true);
  const [highlightGoogle, setHighlightGoogle] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (isCompletingGoogle) {
      setMode('register');
    }
    if (firebaseUser?.displayName) {
      setDisplayName((prev) => prev || firebaseUser.displayName || '');
    }
  }, [firebaseUser, isCompletingGoogle]);

  const effectiveName = displayName || firebaseUser?.displayName || '';

  const resetMessages = () => {
    setError('');
    setInfoMessage('');
    setHighlightGoogle(false);
  };

  /**
   * Resolves a user-entered "nome" (without @) to its registered email via /loginAliases.
   * Uses a brief anonymous session if the user isn't signed in yet, then signs out immediately.
   */
  const resolveEmailFromIdentifier = async (
    rawInput: string
  ): Promise<{ email: string; authMethod: 'password' | 'google' | 'unknown' } | null> => {
    const clean = rawInput.trim();
    if (clean.includes('@')) {
      return { email: clean, authMethod: 'unknown' };
    }

    let createdTemp = false;
    try {
      if (!auth.currentUser) {
        await applyAuthPersistence(false);
        await signInAnonymously(auth);
        createdTemp = true;
      }
      const alias = await findLoginAlias(clean);
      if (!alias) {
        return null;
      }
      return { email: alias.email, authMethod: alias.authMethod };
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (
        code === 'auth/operation-not-allowed' ||
        code === 'auth/admin-restricted-operator'
      ) {
        throw new Error(
          'Para entrar pelo nome (sem @), ative o provedor Anônimo no Firebase Console — ou digite seu e-mail completo.'
        );
      }
      throw err;
    } finally {
      if (createdTemp) {
        await signOut(auth).catch(() => {});
      }
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting || googleLoading) return;
    inFlightRef.current = true;
    resetMessages();
    setSubmitting(true);

    try {
      const cleanIdentifier = identifier.trim();
      if (cleanIdentifier.length < 2) {
        throw new Error('Informe seu nome de usuário ou e-mail.');
      }
      if (password.length < 6) {
        throw new Error('Informe sua senha (mínimo 6 caracteres).');
      }

      const resolved = await resolveEmailFromIdentifier(cleanIdentifier);
      if (!resolved) {
        setError(
          'Nenhuma conta encontrada com esse nome. Tente digitar seu e-mail completo ou crie uma conta.'
        );
        return;
      }
      if (resolved.authMethod === 'google') {
        setHighlightGoogle(true);
        setInfoMessage(
          'Esta conta foi cadastrada com Google. Clique em "Entrar com Google" abaixo.'
        );
        return;
      }

      await applyAuthPersistence(keepSignedIn);
      const cred = await signInWithEmailAndPassword(auth, resolved.email, password);
      const userSnap = await getDoc(doc(db, 'users', cred.user.uid));
      if (userSnap.exists()) {
        onRegistered(userSnap.data() as UserAccount);
      } else {
        setInfoMessage(
          'Login confirmado! Complete seu nome e data de nascimento para ativar seu perfil.'
        );
        setMode('register');
        setEmail(resolved.email);
      }
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Não foi possível entrar na sua conta.'));
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleRegisterSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting || googleLoading) return;
    inFlightRef.current = true;
    resetMessages();
    setSubmitting(true);

    try {
      if (isCompletingGoogle && firebaseUser) {
        const account = await registerUserProfile({
          uid: firebaseUser.uid,
          email: firebaseUser.email || '',
          displayName: effectiveName,
          birthDate,
          emailVerified: firebaseUser.emailVerified,
          isAnonymous: false,
          authMethod: 'google',
        });
        onRegistered(account);
        return;
      }

      // Already authenticated via password (finishing incomplete profile)
      if (firebaseUser && !firebaseUser.isAnonymous) {
        const account = await registerUserProfile({
          uid: firebaseUser.uid,
          email: firebaseUser.email || email,
          displayName: effectiveName,
          birthDate,
          emailVerified: firebaseUser.emailVerified,
          isAnonymous: false,
          authMethod: 'password',
        });
        onRegistered(account);
        return;
      }

      // New Email/Password account
      const cleanEmail = email.trim();
      if (!cleanEmail.includes('@')) {
        throw new Error('Informe um endereço de e-mail válido.');
      }
      if (password.length < 6) {
        throw new Error('A senha precisa ter pelo menos 6 caracteres.');
      }
      if (password !== confirmPassword) {
        throw new Error('As senhas digitadas não conferem.');
      }

      await applyAuthPersistence(keepSignedIn);
      const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
      const account = await registerUserProfile({
        uid: cred.user.uid,
        email: cred.user.email || cleanEmail,
        displayName: effectiveName,
        birthDate,
        emailVerified: cred.user.emailVerified,
        isAnonymous: false,
        authMethod: 'password',
      });
      onRegistered(account);
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Não foi possível concluir seu cadastro.'));
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current || submitting || googleLoading) return;
    inFlightRef.current = true;
    resetMessages();
    setSubmitting(true);

    try {
      const cleanIdentifier = identifier.trim();
      if (cleanIdentifier.length < 2) {
        throw new Error('Informe seu nome cadastrado ou e-mail.');
      }

      const resolved = await resolveEmailFromIdentifier(cleanIdentifier);
      if (!resolved) {
        setError(
          'Não encontramos conta com esse nome. Tente informar o e-mail completo.'
        );
        return;
      }
      if (resolved.authMethod === 'google') {
        setHighlightGoogle(true);
        setInfoMessage(
          'Esta conta usa login do Google — não precisa de senha. Clique em "Entrar com Google" abaixo.'
        );
        return;
      }

      await sendPasswordResetEmail(auth, resolved.email);
      setInfoMessage(
        `Enviamos um link de redefinição de senha para ${resolved.email}. Confira sua caixa de entrada e a pasta de spam.`
      );
    } catch (err) {
      setError(getFriendlyAuthError(err, 'Não foi possível enviar o e-mail de recuperação.'));
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleGoogleClick = async () => {
    if (inFlightRef.current || submitting || googleLoading) return;
    inFlightRef.current = true;
    resetMessages();
    setGoogleLoading(true);
    try {
      await onGoogleSignIn(keepSignedIn);
    } finally {
      inFlightRef.current = false;
      setGoogleLoading(false);
    }
  };

  if (authLoading) {
    return (
      <div className="min-h-screen bg-[#F4F6FB]">
        <LoadingOverlay
          visible={true}
          message="Carregando sua conta..."
          subtitle="Aguarde um instante enquanto verificamos seu acesso."
        />
      </div>
    );
  }

  const loadingMessage = googleLoading
    ? 'Conectando com o Google...'
    : mode === 'reset'
    ? 'Enviando recuperação...'
    : mode === 'register' || isCompletingGoogle
    ? 'Criando sua conta...'
    : 'Entrando na conta...';

  return (
    <div className="min-h-screen bg-[#F4F6FB] flex flex-col">
      <LoadingOverlay
        visible={submitting || googleLoading}
        message={loadingMessage}
      />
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

      <main className="flex-1 w-full max-w-[1200px] mx-auto px-5 sm:px-8 py-6 lg:py-12 flex items-center justify-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          {/* Left editorial column (desktop only to keep mobile login clean) */}
          <div className="hidden lg:flex lg:col-span-6 flex-col justify-between gap-8">
            <div className="space-y-5">
              <p className="text-xs font-semibold tracking-wide text-[#2563EB]">
                Leilões entre amigos
              </p>
              <h1 className="font-display text-[clamp(2rem,4vw,3.35rem)] font-extrabold leading-[1.08] tracking-tight text-[#0F172A]">
                Dê lances, dispute itens e controle tudo em tempo real.
              </h1>
              <p className="text-base text-[#475569] leading-relaxed max-w-[48ch]">
                Entre com seu nome ou e-mail e senha de qualquer celular ou computador. Novos cadastros recebem matrícula automática e{' '}
                <strong className="font-semibold text-[#059669] tabular-nums">
                  {formatCoins(INITIAL_USER_BONUS)} moedas
                </strong>{' '}
                iniciais.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#E8EDF7] border border-[#E2E8F0]">
                <img
                  src={resolveAssetUrl(SAMPLE_GALLERY[0].url)}
                  alt="Câmera vintage 35mm"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#E8EDF7] border border-[#E2E8F0]">
                <img
                  src={resolveAssetUrl(SAMPLE_GALLERY[3].url)}
                  alt="Jogo de xadrez em nogueira"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            </div>
          </div>

          {/* Right auth card: Entrar / Criar conta / Recuperar senha */}
          <div className="lg:col-span-6 flex items-center justify-center lg:justify-end">
            <div className="w-full max-w-md bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-8 shadow-sm space-y-5">
              {!isCompletingGoogle && mode !== 'reset' && (
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#E8EDF7] rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      resetMessages();
                    }}
                    className={`min-h-[38px] text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                      mode === 'login'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('register');
                      resetMessages();
                    }}
                    className={`min-h-[38px] text-sm font-semibold rounded-lg transition-colors cursor-pointer ${
                      mode === 'register'
                        ? 'bg-white text-[#0F172A] shadow-xs'
                        : 'text-[#475569] hover:text-[#0F172A]'
                    }`}
                  >
                    Criar conta
                  </button>
                </div>
              )}

              <div>
                <h2 className="font-display text-2xl font-bold text-[#0F172A] tracking-tight">
                  {isCompletingGoogle
                    ? 'Complete seu cadastro'
                    : mode === 'reset'
                    ? 'Recuperar senha'
                    : mode === 'login'
                    ? 'Acessar minha conta'
                    : 'Criar cadastro'}
                </h2>
                <p className="text-sm text-[#475569] mt-1.5 leading-relaxed">
                  {mode === 'reset' ? (
                    'Informe seu nome cadastrado ou e-mail para receber o link de nova senha.'
                  ) : isCompletingGoogle || mode === 'register' ? (
                    <>
                      Crie seu acesso com e-mail e senha para ganhar sua matrícula e{' '}
                      <span className="font-mono font-semibold text-[#059669] tabular-nums">
                        {formatCoins(INITIAL_USER_BONUS)} moedas
                      </span>
                      .
                    </>
                  ) : (
                    'Use seu nome de usuário ou e-mail junto com sua senha.'
                  )}
                </p>
              </div>

              {/* LOGIN FORM */}
              {!isCompletingGoogle && mode === 'login' && (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-id"
                      className="block text-sm font-medium text-[#0F172A] mb-1.5"
                    >
                      Nome de usuário ou e-mail
                    </label>
                    <input
                      id="login-id"
                      type="text"
                      required
                      minLength={2}
                      maxLength={200}
                      autoComplete="username"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Ex.: joao@email.com ou João Silva"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="login-password"
                        className="block text-sm font-medium text-[#0F172A]"
                      >
                        Senha
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset');
                          resetMessages();
                        }}
                        className="text-xs font-medium text-[#2563EB] hover:underline cursor-pointer"
                      >
                        Esqueci minha senha
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Digite sua senha"
                        className="w-full min-h-[44px] pl-3.5 pr-11 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                      >
                        {showPassword ? (
                          <EyeOff className="w-4 h-4" />
                        ) : (
                          <Eye className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-xs text-[#475569] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={keepSignedIn}
                      onChange={(e) => setKeepSignedIn(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#2563EB] shrink-0"
                    />
                    <span>Manter conectado neste dispositivo</span>
                  </label>

                  {infoMessage && (
                    <div
                      role="status"
                      className="text-sm text-[#1E3A8A] bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl px-4 py-3 leading-relaxed"
                    >
                      {infoMessage}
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
                    className="w-full min-h-[48px] px-5 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    {submitting ? 'Entrando...' : 'Entrar'}
                  </button>
                </form>
              )}

              {/* REGISTER / COMPLETE PROFILE FORM */}
              {(isCompletingGoogle || mode === 'register') && (
                <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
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
                      autoComplete="name"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={firebaseUser?.displayName || 'Seu nome completo'}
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
                      autoComplete="bday"
                      value={birthDate}
                      onChange={(e) => setBirthDate(e.target.value)}
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors tabular-nums"
                    />
                  </div>

                  {!isCompletingGoogle && !(firebaseUser && !firebaseUser.isAnonymous) && (
                    <>
                      <div>
                        <label
                          htmlFor="reg-email"
                          className="block text-sm font-medium text-[#0F172A] mb-1.5"
                        >
                          E-mail
                        </label>
                        <input
                          id="reg-email"
                          type="email"
                          required
                          maxLength={200}
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="voce@email.com"
                          className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="reg-password"
                            className="block text-sm font-medium text-[#0F172A] mb-1.5"
                          >
                            Senha
                          </label>
                          <div className="relative">
                            <input
                              id="reg-password"
                              type={showPassword ? 'text' : 'password'}
                              required
                              minLength={6}
                              autoComplete="new-password"
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="Mínimo 6"
                              className="w-full min-h-[44px] pl-3.5 pr-9 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors"
                            />
                            <button
                              type="button"
                              onClick={() => setShowPassword((prev) => !prev)}
                              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#0F172A] cursor-pointer"
                            >
                              {showPassword ? (
                                <EyeOff className="w-4 h-4" />
                              ) : (
                                <Eye className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <label
                            htmlFor="reg-password-confirm"
                            className="block text-sm font-medium text-[#0F172A] mb-1.5"
                          >
                            Confirmar senha
                          </label>
                          <input
                            id="reg-password-confirm"
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={6}
                            autoComplete="new-password"
                            value={confirmPassword}
                            onChange={(e) => setConfirmPassword(e.target.value)}
                            placeholder="Repita a senha"
                            className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors"
                          />
                        </div>
                      </div>

                      <label className="flex items-center gap-2.5 text-xs text-[#475569] cursor-pointer select-none pt-0.5">
                        <input
                          type="checkbox"
                          checked={keepSignedIn}
                          onChange={(e) => setKeepSignedIn(e.target.checked)}
                          className="w-4 h-4 rounded accent-[#2563EB] shrink-0"
                        />
                        <span>Manter conectado neste dispositivo</span>
                      </label>
                    </>
                  )}

                  {isCompletingGoogle && firebaseUser?.email && (
                    <div className="text-xs text-[#475569] bg-[#F1F5F9] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span>Conta Google</span>
                      <span className="font-mono text-[#0F172A] truncate">
                        {firebaseUser.email}
                      </span>
                    </div>
                  )}

                  {infoMessage && (
                    <div
                      role="status"
                      className="text-sm text-[#1E3A8A] bg-[#EFF6FF] border border-[#BFDBFE] rounded-xl px-4 py-3 leading-relaxed"
                    >
                      {infoMessage}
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
                    className="w-full min-h-[48px] px-5 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors cursor-pointer"
                  >
                    {submitting
                      ? 'Gerando matrícula e saldo...'
                      : 'Criar perfil e receber 1.000 moedas'}
                  </button>
                </form>
              )}

              {/* PASSWORD RECOVERY FORM */}
              {!isCompletingGoogle && mode === 'reset' && (
                <form onSubmit={handleResetSubmit} className="space-y-4">
                  <div>
                    <label
                      htmlFor="reset-id"
                      className="block text-sm font-medium text-[#0F172A] mb-1.5"
                    >
                      Nome cadastrado ou e-mail
                    </label>
                    <input
                      id="reset-id"
                      type="text"
                      required
                      minLength={2}
                      maxLength={200}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder="Ex.: joao@email.com ou João Silva"
                      className="w-full min-h-[44px] px-3.5 py-2.5 text-sm text-[#0F172A] bg-[#F8FAFC] border border-[#CBD5E1] rounded-xl focus:outline-none focus:bg-white focus:ring-2 focus:ring-[#2563EB]/20 focus:border-[#2563EB] transition-colors"
                    />
                  </div>

                  {infoMessage && (
                    <div
                      role="status"
                      className="text-sm text-[#047857] bg-[#ECFDF5] border border-[#A7F3D0] rounded-xl px-4 py-3 leading-relaxed"
                    >
                      {infoMessage}
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="text-sm text-[#BE123C] bg-[#FFF1F2] border border-[#FECDD3] rounded-xl px-4 py-3 leading-relaxed"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting || googleLoading}
                    className="w-full min-h-[48px] px-5 py-3 bg-[#2563EB] hover:bg-[#1D4ED8] disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <KeyRound className="w-4 h-4" />
                    {submitting ? 'Enviando...' : 'Enviar link de recuperação'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMode('login');
                      resetMessages();
                    }}
                    className="w-full min-h-[40px] text-sm font-medium text-[#475569] hover:text-[#0F172A] cursor-pointer"
                  >
                    Voltar para Entrar
                  </button>
                </form>
              )}

              {!isCompletingGoogle && mode !== 'reset' && (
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
                    className={`w-full min-h-[46px] px-5 py-2.5 disabled:opacity-60 text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2.5 cursor-pointer border ${
                      highlightGoogle
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#2563EB] ring-2 ring-[#2563EB]/20 hover:bg-[#DBEAFE]'
                        : 'bg-white text-[#0F172A] border-[#CBD5E1] hover:bg-[#F1F5F9] font-medium'
                    }`}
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
                    {googleLoading
                      ? 'Conectando...'
                      : mode === 'login'
                      ? 'Entrar com Google'
                      : 'Cadastrar com Google'}
                  </button>
                </>
              )}

              <div className="pt-4 border-t border-[#E2E8F0] flex items-start gap-2.5 text-xs text-[#475569] leading-relaxed">
                <ShieldCheck className="w-4 h-4 text-[#2563EB] shrink-0 mt-0.5" />
                <span>
                  Acesso protegido com senha criptografada pelo Firebase Auth e persistência automática para continuar logado.
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
