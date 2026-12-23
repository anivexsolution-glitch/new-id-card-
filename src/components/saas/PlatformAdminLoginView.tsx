import React, { useEffect, useState } from 'react';
import {
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider } from '../../firebase';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
} from 'lucide-react';

interface PlatformAdminLoginViewProps {
  pendingVerification?: boolean;
  onCheckVerification?: () => Promise<boolean>;
}

const RESEND_COOLDOWN_SECONDS = 60;

function mapAuthError(err: any): string {
  const code = err?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed.';
    case 'auth/popup-blocked':
      return 'Browser blocked the sign-in popup. Please allow popups and try again.';
    case 'auth/cancelled-popup-request':
      return '';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid credentials. Please try again.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a moment and try again.';
    case 'auth/network-request-failed':
      return 'Network error. Check your connection and try again.';
    default:
      return 'Sign-in could not be completed. Please try again.';
  }
}

export const PlatformAdminLoginView: React.FC<PlatformAdminLoginViewProps> = ({
  pendingVerification = false,
  onCheckVerification,
}) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const t = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(t);
  }, [resendCooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');
    if (!email.trim() || !password) {
      setErrorMsg('Enter both email and password.');
      return;
    }
    setBusy(true);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (err: any) {
      const mapped = mapAuthError(err);
      if (mapped) setErrorMsg(mapped);
    } finally {
      setBusy(false);
    }
  };

  const handleGoogle = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      const mapped = mapAuthError(err);
      if (mapped) setErrorMsg(mapped);
      setBusy(false);
    }
  };

  const handleResend = async () => {
    setErrorMsg('');
    setInfoMsg('');
    if (!auth.currentUser || resendCooldown > 0) return;
    setBusy(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setInfoMsg('Verification email sent. Check your inbox.');
    } catch {
      setErrorMsg('Could not send verification email right now.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheck = async () => {
    setErrorMsg('');
    setInfoMsg('');
    if (!onCheckVerification) return;
    setBusy(true);
    try {
      const ok = await onCheckVerification();
      if (!ok) {
        setErrorMsg('Email is not verified yet.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setErrorMsg('');
    setInfoMsg('');
    await signOut(auth);
  };

  return (
    <div className="min-h-screen bg-[#F5F6F7] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-[380px] bg-white border border-[#E3E7EB] rounded-[10px] overflow-hidden">
        <div className="px-6 py-5 border-b border-[#E3E7EB] flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#202B38] text-[#E5C192] flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-bold text-[#202B38] tracking-tight">
              Console Sign In
            </h1>
            <p className="text-[11px] text-[#75808C]">
              Restricted access
            </p>
          </div>
        </div>

        {pendingVerification ? (
          <div className="p-6 space-y-4">
            <p className="text-xs text-[#536477] leading-relaxed">
              Email verification is required before continuing.
            </p>

            {errorMsg && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-[#C44949]/8 border border-[#C44949]/25 flex items-start gap-2 text-xs text-[#C44949]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="p-2.5 rounded-lg bg-[#25845A]/8 border border-[#25845A]/25 flex items-start gap-2 text-xs text-[#25845A]">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleCheck}
              disabled={busy}
              className="w-full h-10 bg-[#24364B] hover:bg-[#304A64] text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>Refresh Verification Status</span>
            </button>

            <div className="flex items-center justify-between text-xs pt-1">
              <button
                type="button"
                onClick={handleResend}
                disabled={busy || resendCooldown > 0}
                className="font-semibold text-[#24364B] hover:underline disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed"
              >
                {resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend email'}
              </button>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={busy}
                className="inline-flex items-center gap-1 font-semibold text-[#C44949] hover:underline cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="p-6 space-y-4">
            {errorMsg && (
              <div
                role="alert"
                className="p-2.5 rounded-lg bg-[#C44949]/8 border border-[#C44949]/25 flex items-start gap-2 text-xs text-[#C44949]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div>
                <label
                  htmlFor="pa-email"
                  className="block text-xs font-semibold text-[#202B38] mb-1.5"
                >
                  Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="pa-email"
                    type="email"
                    required
                    autoComplete="username"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@domain.com"
                    className="w-full h-10 text-sm pl-9 pr-3 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="pa-password"
                  className="block text-xs font-semibold text-[#202B38] mb-1.5"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="pa-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full h-10 text-sm pl-9 pr-10 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#75808C] hover:text-[#202B38] cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 bg-[#202B38] hover:bg-[#24364B] text-white text-sm font-semibold rounded-lg flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Sign In</span>
              </button>
            </form>

            <div className="relative flex items-center py-0.5">
              <div className="flex-grow border-t border-[#E3E7EB]" />
              <span className="shrink-0 mx-3 text-[10px] font-medium text-[#75808C] uppercase tracking-wider">
                Or
              </span>
              <div className="flex-grow border-t border-[#E3E7EB]" />
            </div>

            <button
              type="button"
              onClick={handleGoogle}
              disabled={busy}
              className="w-full h-10 bg-white hover:bg-[#F5F6F7] text-[#202B38] border border-[#E3E7EB] text-sm font-semibold rounded-lg flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
            >
              <span>Continue with Google</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface PlatformAdminUnauthorizedViewProps {
  onLogout: () => void;
}

/**
 * Generic unauthorized state for `/platform-admin`.
 * STRICT ZERO-PII POLICY: Never displays user email, UID, school names, claim names,
 * or internal collection/registry paths.
 */
export const PlatformAdminUnauthorizedView: React.FC<PlatformAdminUnauthorizedViewProps> = ({
  onLogout,
}) => {
  return (
    <div className="min-h-screen bg-[#F5F6F7] flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-[380px] bg-white border border-[#E3E7EB] rounded-[10px] p-6 space-y-4">
        <div className="w-10 h-10 rounded-lg bg-[#F5F6F7] border border-[#E3E7EB] text-[#536477] flex items-center justify-center">
          <Lock className="w-4 h-4" />
        </div>
        <div className="space-y-1">
          <h1 className="text-base font-bold text-[#202B38]">Access Denied</h1>
          <p className="text-xs text-[#75808C] leading-relaxed">
            You do not have permission to access this area.
          </p>
        </div>
        <div className="pt-2 border-t border-[#E3E7EB] flex justify-end">
          <button
            type="button"
            onClick={onLogout}
            className="h-9 px-3.5 rounded-lg border border-[#E3E7EB] bg-white hover:bg-[#F5F6F7] text-[#202B38] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
