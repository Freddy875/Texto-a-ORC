import React, { useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import { AlertCircle, ArrowRight, Eye, EyeOff, Mail, ScanText } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

function mapAuthError(error: unknown): string {
  const code = (error as { code?: string })?.code || '';
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Correo o contraseña incorrectos.';
    case 'auth/email-already-in-use':
      return 'Este correo ya está registrado. Inicia sesión para continuar.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/invalid-email':
      return 'Ingresa un correo electrónico válido.';
    case 'auth/operation-not-allowed':
      return 'El inicio de sesión con correo y contraseña aún no está activado en Firebase Console. Actívalo en Authentication > Sign-in method o entra con Google.';
    case 'auth/popup-closed-by-user':
      return 'Se cerró la ventana de inicio de sesión con Google.';
    case 'auth/popup-blocked':
      return 'Tu navegador bloqueó la ventana emergente. Permite ventanas emergentes e intenta de nuevo.';
    default:
      return error instanceof Error ? error.message : 'No se pudo iniciar sesión.';
  }
}

export function AuthScreen() {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    if (!email.trim() || !password) {
      setError('Completa tu correo y contraseña.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'login') {
        await signInWithEmailAndPassword(auth, email.trim(), password);
      } else {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        if (displayName.trim()) {
          await updateProfile(cred.user, { displayName: displayName.trim().slice(0, 120) });
        }
        try {
          await sendEmailVerification(cred.user);
          setInfo('Cuenta creada. Te enviamos un correo de verificación.');
        } catch {
          // Non-blocking verification email error
        }
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleLogin = async () => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0b090a] text-[#f6f4f4] lg:grid lg:grid-cols-12">
      {/* Left Brand / Editorial Panel */}
      <div className="relative flex flex-col justify-between bg-[#070607] p-8 sm:p-12 lg:col-span-6 lg:border-r lg:border-white/10">
        <div>
          <div className="mb-12 flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#dc1d2e] text-white">
              <ScanText className="h-5 w-5" />
            </div>
            <span className="font-[var(--font-display)] text-xl font-bold tracking-tight text-white">
              TextoOCR
            </span>
          </div>

          <h1 className="max-w-lg text-3xl font-bold leading-tight tracking-tight text-[#f6f4f4] sm:text-5xl">
            Convierte cualquier imagen en texto editable en segundos
          </h1>
          <p className="mt-5 max-w-md text-base leading-relaxed text-[#a69ea0]">
            Sube fotos una por una o en lote desde el panel principal o desde el chat flotante
            en modo burbuja. Tu historial queda guardado en tu cuenta.
          </p>

          <div className="hero-crimson-panel mt-10 max-w-lg rounded-2xl p-6">
            <div className="grid grid-cols-2 gap-6">
              <div>
                <p className="text-xs font-medium text-[#a69ea0]">Plan Gratis</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
                  10 imágenes
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#a69ea0]">
                  Se recargan cada 24 horas desde tu última subida.
                </p>
              </div>
              <div className="border-l border-white/10 pl-6">
                <p className="text-xs font-medium text-[#ef233c]">Plan Premium</p>
                <p className="mt-1 font-mono text-2xl font-semibold text-white tabular-nums">
                  50 / día
                </p>
                <p className="mt-1 text-xs leading-relaxed text-[#a69ea0]">
                  Recarga cada 24 horas y hasta 800 créditos por periodo.
                </p>
              </div>
            </div>
          </div>
        </div>

        <p className="mt-10 text-xs text-[#736b6d]">
          Acceso con correo y contraseña o Google · Historial sincronizado con Firebase.
        </p>
      </div>

      {/* Right Auth Form */}
      <div className="flex items-center justify-center p-6 sm:p-12 lg:col-span-6">
        <div className="w-full max-w-md">
          <h2 className="text-2xl font-bold tracking-tight text-[#f6f4f4]">
            {mode === 'login' ? 'Inicia sesión' : 'Crea tu cuenta'}
          </h2>
          <p className="mt-1.5 text-sm text-[#a69ea0]">
            {mode === 'login'
              ? 'Accede con tu correo o con tu cuenta de Google.'
              : 'Empieza gratis con 10 extracciones recargables cada 24 horas.'}
          </p>

          {/* Segmented Mode Switch */}
          <div className="mt-6 grid grid-cols-2 gap-1 rounded-xl bg-[#141112] p-1 border border-white/8">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-[#dc1d2e] text-white'
                  : 'text-[#a69ea0] hover:text-white'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-lg px-3 py-2 text-sm font-medium transition whitespace-nowrap ${
                mode === 'register'
                  ? 'bg-[#dc1d2e] text-white'
                  : 'text-[#a69ea0] hover:text-white'
              }`}
            >
              Registrarse
            </button>
          </div>

          <form onSubmit={handleEmailSubmit} className="mt-6 space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                  Nombre
                </label>
                <input
                  id="auth-name"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={120}
                  placeholder="Tu nombre"
                  className="w-full rounded-xl border border-white/10 bg-[#141112] px-4 py-2.5 text-sm text-white placeholder-[#736b6d] outline-none transition focus:border-[#dc1d2e]"
                />
              </div>
            )}

            <div>
              <label htmlFor="auth-email" className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                Correo electrónico
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#736b6d]" />
                <input
                  id="auth-email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={254}
                  placeholder="tu@correo.com"
                  className="w-full rounded-xl border border-white/10 bg-[#141112] py-2.5 pl-10 pr-4 text-sm text-white placeholder-[#736b6d] outline-none transition focus:border-[#dc1d2e]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="auth-pass" className="mb-1.5 block text-xs font-medium text-[#d4cecf]">
                Contraseña
              </label>
              <div className="relative">
                <input
                  id="auth-pass"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo 6 caracteres"
                  className="w-full rounded-xl border border-white/10 bg-[#141112] px-4 py-2.5 pr-11 text-sm text-white placeholder-[#736b6d] outline-none transition focus:border-[#dc1d2e]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Ocultar contraseña' : 'Ver contraseña'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#736b6d] hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#dc1d2e]/40 bg-[#2d090e]/70 p-3 text-xs leading-relaxed text-[#ffd7dc]">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#ef233c]" />
                <span>{error}</span>
              </div>
            )}

            {info && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/50 p-3 text-xs text-emerald-200">
                {info}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#dc1d2e] px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-[#ef233c] disabled:opacity-60 whitespace-nowrap"
            >
              {busy ? 'Conectando...' : mode === 'login' ? 'Iniciar sesión' : 'Crear cuenta'}
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          <div className="my-6 flex items-center gap-3">
            <div className="h-px flex-1 bg-white/10" />
            <span className="text-xs text-[#736b6d]">o continúa con</span>
            <div className="h-px flex-1 bg-white/10" />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleGoogleLogin}
            className="flex w-full items-center justify-center gap-3 rounded-xl border border-white/12 bg-[#141112] px-4 py-2.5 text-sm font-medium text-white transition hover:bg-[#1c1819] disabled:opacity-60 whitespace-nowrap"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#EA4335"
                d="M12 5.04c1.66 0 3.16.57 4.34 1.69l3.25-3.25C17.63 1.65 15.05.5 12 .5 7.45.5 3.51 3.11 1.62 6.92l3.82 2.97C6.35 7.03 8.96 5.04 12 5.04z"
              />
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.55-.2-2.27H12v4.31h6.45c-.28 1.49-1.12 2.75-2.38 3.6l3.67 2.85c2.14-1.97 3.75-4.88 3.75-8.49z"
              />
              <path
                fill="#FBBC05"
                d="M5.44 14.11a6.94 6.94 0 010-4.22L1.62 6.92a11.5 11.5 0 000 10.16l3.82-2.97z"
              />
              <path
                fill="#34A853"
                d="M12 23.5c3.11 0 5.72-1.03 7.63-2.79l-3.67-2.85c-1.03.69-2.35 1.1-3.96 1.1-3.04 0-5.65-1.99-6.56-4.85l-3.82 2.97C3.51 20.89 7.45 23.5 12 23.5z"
              />
            </svg>
            Continuar con Google
          </button>
        </div>
      </div>
    </div>
  );
}
