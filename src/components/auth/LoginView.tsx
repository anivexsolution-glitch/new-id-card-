import React, { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { auth, googleProvider } from '../../firebase';
import { TEACHER_ANDROID } from '../../teacherAndroid';
import { isNativeGoogleSignInError, signInWithNativeGoogle } from '../../nativeGoogleSignIn';
import { AuthenticatedUser, SchoolSettings } from '../../types';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  Building2,
  CheckCircle2,
  Cloud,
  CreditCard,
  Eye,
  EyeOff,
  Globe,
  Hash,
  Loader2,
  Lock,
  LogOut,
  Mail,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import type {
  LoginIntent,
  PendingAdminSignupDraft,
  PendingTeacherSignupDraft,
} from '../../types/saas';
import { normalizeSchoolCode } from '../../utils/saasCore';
import './teacher-login.css';
import '../attendance/teacher-flat.css';
import { TeacherThemeToggle, useTeacherTheme } from '../attendance/TeacherThemeToggle';

export type { LoginIntent };

interface LoginViewProps {
  schoolSettings: SchoolSettings;
  teacherOnly?: boolean;
  pendingVerificationUser?: AuthenticatedUser | null;
  onCheckVerification?: () => Promise<boolean>;
  loginIntent?: LoginIntent;
  onSelectLoginIntent?: (intent: LoginIntent) => void;
  hasInviteCode?: boolean;
  onSaveAdminSignupDraft?: (draft: PendingAdminSignupDraft) => void;
  onSaveTeacherSignupDraft?: (draft: PendingTeacherSignupDraft) => void;
}

type AuthMode = 'signin' | 'signup';
const RESEND_COOLDOWN_SECONDS = 60;

function mapFirebaseAuthError(err: any): string {
  const code = err?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'Sign-in window was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Browser blocked the sign-in popup. Please allow popups for this site and try again.';
    case 'auth/cancelled-popup-request':
      return '';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized in Firebase Authentication. Add this hostname under Authentication > Settings > Authorized domains in Firebase Console.';
    case 'auth/operation-not-allowed':
      return 'Email/Password sign-in is not enabled in Firebase Console yet. Enable it under Authentication > Sign-in method > Email/Password.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email address or password. Please check your credentials and try again.';
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please switch to Sign In or continue with Google.';
    case 'auth/weak-password':
      return 'Password must be at least 6 characters long.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a few minutes and try again.';
    case 'auth/network-request-failed':
      return 'Network connection error while contacting Firebase Authentication. Please check your internet connection.';
    default:
      return err?.message || 'Authentication failed. Please try again.';
  }
}

export const LoginView: React.FC<LoginViewProps> = ({
  schoolSettings,
  teacherOnly = false,
  pendingVerificationUser,
  onCheckVerification,
  loginIntent: controlledIntent,
  onSelectLoginIntent,
  hasInviteCode = false,
  onSaveAdminSignupDraft,
  onSaveTeacherSignupDraft,
}) => {
  const [localIntent, setLocalIntent] = useState<LoginIntent>(
    hasInviteCode ? 'teacher' : 'admin'
  );
  const selectedIntent: LoginIntent = teacherOnly ? 'teacher' : (controlledIntent ?? localIntent);
  const teacherChrome = teacherOnly || selectedIntent === 'teacher';
  const { theme, toggleTheme } = useTeacherTheme(teacherChrome);
  const [authMode, setAuthMode] = useState<AuthMode>('signin');

  // Shared credentials
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // School Admin signup fields
  const [schoolName, setSchoolName] = useState('');
  const [adminSchoolCode, setAdminSchoolCode] = useState('');

  // Teacher signup fields
  const [teacherSchoolCode, setTeacherSchoolCode] = useState('');
  const [subject, setSubject] = useState('');

  // Status feedback
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const [isEmailLoading, setIsEmailLoading] = useState(false);
  const [isResetLoading, setIsResetLoading] = useState(false);
  const [isVerifyActionLoading, setIsVerifyActionLoading] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);

  const normalizedAdminCode = normalizeSchoolCode(adminSchoolCode);
  const normalizedTeacherCode = normalizeSchoolCode(teacherSchoolCode);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const selectIntent = (intent: LoginIntent) => {
    if (teacherOnly) return;
    setLocalIntent(intent);
    onSelectLoginIntent?.(intent);
    setErrorMsg('');
    setInfoMsg('');
  };

  const switchMode = (nextMode: AuthMode) => {
    setAuthMode(nextMode);
    setErrorMsg('');
    setInfoMsg('');
    setPassword('');
    setConfirmPassword('');
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg('');
    setInfoMsg('');
    onSelectLoginIntent?.(selectedIntent);
    setIsGoogleLoading(true);
    try {
      if (TEACHER_ANDROID) {
        await signInWithNativeGoogle(auth);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
    } catch (err: any) {
      const mapped = isNativeGoogleSignInError(err) ? err.message : mapFirebaseAuthError(err);
      setErrorMsg(mapped);
      setIsGoogleLoading(false);
    }
  };

  const handleEmailAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setInfoMsg('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setErrorMsg('Please enter both email address and password.');
      return;
    }

    if (authMode === 'signup') {
      if (selectedIntent === 'admin') {
        if (schoolName.trim().length < 2) {
          setErrorMsg('Please enter your official school name.');
          return;
        }
        if (normalizedAdminCode.length < 3 || normalizedAdminCode.length > 40) {
          setErrorMsg('Unique school code must be 3 to 40 letters, numbers, or hyphens.');
          return;
        }
        if (fullName.trim().length < 2) {
          setErrorMsg('Please enter the school administrator name.');
          return;
        }
      } else {
        if (normalizedTeacherCode.length < 3 || normalizedTeacherCode.length > 40) {
          setErrorMsg('Please enter a valid school code (3 to 40 letters, numbers, or hyphens).');
          return;
        }
        if (fullName.trim().length < 2) {
          setErrorMsg('Please enter your full name.');
          return;
        }
        if (subject.trim().length < 2) {
          setErrorMsg('Please enter the subject you teach.');
          return;
        }
      }
      if (password.length < 6) {
        setErrorMsg('Password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setErrorMsg('Passwords do not match.');
        return;
      }
    }

    onSelectLoginIntent?.(selectedIntent);
    setIsEmailLoading(true);
    try {
      if (authMode === 'signin') {
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        if (!cred.user.emailVerified) {
          setInfoMsg(
            `Please verify ${cred.user.email} before opening any workspace or data.`
          );
        }
      } else {
        if (selectedIntent === 'admin') {
          onSaveAdminSignupDraft?.({
            schoolName: schoolName.trim(),
            schoolCode: normalizedAdminCode.toUpperCase(),
            fullName: fullName.trim(),
            email: trimmedEmail.toLowerCase(),
          });
        } else {
          onSaveTeacherSignupDraft?.({
            schoolCode: normalizedTeacherCode.toUpperCase(),
            fullName: fullName.trim(),
            subject: subject.trim(),
            email: trimmedEmail.toLowerCase(),
          });
        }

        const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
        if (fullName.trim()) {
          await updateProfile(cred.user, { displayName: fullName.trim() });
        }
        await sendEmailVerification(cred.user);
        setResendCooldown(RESEND_COOLDOWN_SECONDS);
        setInfoMsg(
          selectedIntent === 'teacher'
            ? `Account created! Verify ${trimmedEmail}, then submit your join request for ${normalizedTeacherCode.toUpperCase()} for admin approval.`
            : `Account created! Verify ${trimmedEmail} to complete registration for ${schoolName.trim()} (${normalizedAdminCode.toUpperCase()}).`
        );
      }
    } catch (err: any) {
      const mapped = mapFirebaseAuthError(err);
      if (mapped) setErrorMsg(mapped);
    } finally {
      setIsEmailLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setErrorMsg('');
    setInfoMsg('');
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setErrorMsg('Enter your email address above first, then click Forgot password.');
      return;
    }

    setIsResetLoading(true);
    try {
      await sendPasswordResetEmail(auth, trimmedEmail);
      setInfoMsg(`Password reset email sent to ${trimmedEmail}. Please check your inbox.`);
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setIsResetLoading(false);
    }
  };

  const handleResendVerification = async () => {
    setErrorMsg('');
    setInfoMsg('');
    if (!auth.currentUser || resendCooldown > 0) return;
    setIsVerifyActionLoading(true);
    try {
      await sendEmailVerification(auth.currentUser);
      setResendCooldown(RESEND_COOLDOWN_SECONDS);
      setInfoMsg(
        `Verification email re-sent to ${auth.currentUser.email}. Please check your inbox or spam folder.`
      );
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setIsVerifyActionLoading(false);
    }
  };

  const handleVerifyContinue = async () => {
    setErrorMsg('');
    setInfoMsg('');
    if (!onCheckVerification) return;
    setIsVerifyActionLoading(true);
    try {
      const verified = await onCheckVerification();
      if (!verified) {
        setErrorMsg(
          'Your email is not verified yet. Open the verification link in your inbox first, then click Refresh Status.'
        );
      }
    } catch (err: any) {
      setErrorMsg(mapFirebaseAuthError(err));
    } finally {
      setIsVerifyActionLoading(false);
    }
  };

  const handleSignOutPending = async () => {
    setErrorMsg('');
    setInfoMsg('');
    setResendCooldown(0);
    await signOut(auth);
  };

  const anyBusy = isGoogleLoading || isEmailLoading || isResetLoading || isVerifyActionLoading;

  return (
    <div className={`school-portal-shell ${teacherChrome ? 'teacher-login-shell' : 'bg-[#F5F6F7]'} flex flex-col justify-start sm:justify-center items-center px-3.5 sm:px-6 py-5 sm:py-10`}>
      <div className="w-full max-w-[460px] min-w-0">
        {/* Brand Header */}
        <div className="flex items-center gap-3 mb-5">
          <div className={teacherOnly ? 'teacher-login-icon shrink-0' : 'w-12 h-12 rounded-xl bg-[#24364B] border border-[#E3E7EB] flex items-center justify-center shrink-0 overflow-hidden'}>
            {!teacherOnly && schoolSettings.logoUrl ? (
              <img
                src={schoolSettings.logoUrl}
                alt={schoolSettings.schoolName}
                className="w-full h-full object-contain bg-white p-1"
                referrerPolicy="no-referrer"
              />
            ) : teacherOnly ? (
              <svg viewBox="0 0 108 108" className="teacher-login-logo" aria-hidden="true">
                <path fill="#166A58" d="M16 0h76q16 0 16 16v76q0 16-16 16H16Q0 108 0 92V16Q0 0 16 0z" />
                <path
                  d="M33 33h42q4 0 4 4v40q0 4-4 4H33q-4 0-4-4V37q0-4 4-4zm8-7v14m26-14v14M30 47h48M41 62l9 8 18-17"
                  fill="none"
                  stroke="#FFFFFF"
                  strokeWidth="6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            ) : (
              <CreditCard className="w-6 h-6 text-[#E5C192]" />
            )}
          </div>
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-normal text-[#202B38] leading-tight">
              {teacherOnly ? 'ScholarCard Pro' : 'ScholarCard Pro'}
            </h1>
            <p className="text-xs text-[#536477] leading-snug">
              {teacherOnly ? 'Teacher Attendance' : 'School Identity, ID Cards & Attendance'}
            </p>
          </div>
          {teacherChrome && (
            <div className="teacher-login-theme">
              <TeacherThemeToggle theme={theme} onToggle={toggleTheme} />
            </div>
          )}
        </div>

        {/* Pending Email Verification Gate */}
        {pendingVerificationUser ? (
          <div className={teacherOnly ? 'teacher-login-card' : 'bg-white rounded-2xl border border-[#E3E7EB] overflow-hidden shadow-sm'}>
            <div className="px-4 sm:px-6 pt-5 pb-4 border-b border-[#E3E7EB]">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#A77C50]">
                Verification Pending
              </p>
              <h2 className="text-lg font-semibold text-[#202B38] mt-0.5">
                Verify Your Email Address
              </h2>
              <p className="text-xs text-[#75808C] mt-1 leading-relaxed">
                No workspace or school data loads until your email is confirmed.
              </p>
            </div>

            <div className="p-4 sm:p-6 space-y-4">
              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-[#C44949]/8 border border-[#C44949]/30 flex items-start gap-2.5 text-xs text-[#C44949]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div className="p-3 rounded-lg bg-[#25845A]/10 border border-[#25845A]/30 flex items-start gap-2.5 text-xs text-[#25845A]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <div className="p-3.5 rounded-lg bg-[#F5F6F7] border border-[#E3E7EB] text-xs space-y-1">
                <p className="font-semibold text-[#202B38]">Verification link sent to:</p>
                <p className="ui-code text-[#24364B] break-all">
                  {pendingVerificationUser.email}
                </p>
                {selectedIntent === 'teacher' && (
                  <p className="text-[11px] text-[#536477] pt-1">
                    After verifying, your join request stays pending until the school admin approves and assigns your class.
                  </p>
                )}
              </div>

              <button
                type="button"
                onClick={handleVerifyContinue}
                disabled={isVerifyActionLoading}
                className="w-full min-h-[46px] bg-[#24364B] hover:bg-[#304A64] text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
              >
                {isVerifyActionLoading ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <RefreshCw className="w-4 h-4" />
                )}
                <span>I&apos;ve Verified My Email — Refresh</span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleResendVerification}
                  disabled={isVerifyActionLoading || resendCooldown > 0}
                  className="text-xs font-semibold text-[#24364B] hover:underline disabled:opacity-50 disabled:no-underline cursor-pointer disabled:cursor-not-allowed"
                >
                  {resendCooldown > 0
                    ? `Resend email in ${resendCooldown}s`
                    : 'Resend verification email'}
                </button>
                <button
                  type="button"
                  onClick={handleSignOutPending}
                  disabled={isVerifyActionLoading}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#C44949] hover:underline disabled:opacity-60 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className={teacherOnly ? 'teacher-login-card' : 'bg-white rounded-2xl border border-[#E3E7EB] overflow-hidden shadow-sm'}>
            {/* Compact Flat Segmented Selector: School Admin Login vs Teacher Login */}
            {!teacherOnly && <div className="px-4 sm:px-5 pt-5">
              <div
                role="radiogroup"
                aria-label="Account type"
                className="grid grid-cols-2 p-1 rounded-lg bg-[#EEF0F2] border border-[#E3E7EB] gap-1"
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedIntent === 'admin'}
                  onClick={() => selectIntent('admin')}
                  className={`min-h-[44px] px-2 text-sm leading-tight rounded-lg transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#24364B] ${
                    selectedIntent === 'admin'
                      ? 'bg-white text-[#202B38] border border-[#D8DEE4] font-semibold'
                      : 'bg-transparent text-[#536477] border border-transparent font-medium hover:text-[#202B38]'
                  }`}
                >
                  School Admin Login
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedIntent === 'teacher'}
                  onClick={() => selectIntent('teacher')}
                  className={`min-h-[44px] px-2 text-sm leading-tight rounded-lg transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#24364B] ${
                    selectedIntent === 'teacher'
                      ? 'bg-white text-[#202B38] border border-[#D8DEE4] font-semibold'
                      : 'bg-transparent text-[#536477] border border-transparent font-medium hover:text-[#202B38]'
                  }`}
                >
                  Teacher Login
                </button>
              </div>
            </div>}

            {/* Sign In / Create Account Tabs */}
            <div className={teacherOnly ? 'teacher-login-segment' : 'grid grid-cols-2 border-b border-[#E3E7EB] mt-4'}>
              <button
                type="button"
                onClick={() => switchMode('signin')}
                aria-pressed={teacherOnly ? authMode === 'signin' : undefined}
                className={teacherOnly
                  ? (authMode === 'signin' ? 'is-active' : '')
                  : `min-h-[44px] py-2.5 text-sm font-semibold transition-colors cursor-pointer border-b-2 ${
                  authMode === 'signin'
                    ? 'text-[#202B38] border-[#24364B]'
                    : 'text-[#75808C] border-transparent hover:text-[#202B38]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => switchMode('signup')}
                aria-pressed={teacherOnly ? authMode === 'signup' : undefined}
                className={teacherOnly
                  ? (authMode === 'signup' ? 'is-active' : '')
                  : `min-h-[44px] py-2.5 text-sm font-semibold transition-colors cursor-pointer border-b-2 ${
                  authMode === 'signup'
                    ? 'text-[#202B38] border-[#24364B]'
                    : 'text-[#75808C] border-transparent hover:text-[#202B38]'
                }`}
              >
                Create Account
              </button>
            </div>

            <div className="p-5 sm:p-4 sm:p-6 space-y-4">
              <div>
                <h2 className="text-lg font-semibold text-[#202B38]">
                  {selectedIntent === 'teacher'
                    ? authMode === 'signin'
                      ? 'Teacher Sign In'
                      : 'Join Your School as Teacher'
                    : authMode === 'signin'
                      ? 'School Admin Sign In'
                      : 'Register Your School'}
                </h2>
                <p className="text-[11px] text-[#75808C] mt-0.5 leading-relaxed">
                  {selectedIntent === 'teacher'
                    ? authMode === 'signin'
                      ? 'Sign in with your verified school teacher account.'
                      : 'Enter your school code, name, and subject. Access requires admin approval and class assignment.'
                    : authMode === 'signin'
                      ? 'Manage your school ID cards, attendance, and staff.'
                      : 'Enter your school name and unique school code. New schools await approval before opening.'}
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-[#C44949]/8 border border-[#C44949]/30 flex items-start gap-2.5 text-xs text-[#C44949]"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {infoMsg && (
                <div className="p-3 rounded-lg bg-[#25845A]/10 border border-[#25845A]/30 flex items-start gap-2.5 text-xs text-[#25845A]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{infoMsg}</span>
                </div>
              )}

              <form onSubmit={handleEmailAuthSubmit} className="space-y-3">
                {/* School Admin Registration Required Fields */}
                {authMode === 'signup' && selectedIntent === 'admin' && (
                  <>
                    <div>
                      <label
                        htmlFor="auth-school-name"
                        className="block text-sm font-medium text-[#202B38] mb-1"
                      >
                        School Name *
                      </label>
                      <div className="relative">
                        <Building2 className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="auth-school-name"
                          type="text"
                          required
                          value={schoolName}
                          onChange={(e) => setSchoolName(e.target.value)}
                          placeholder="e.g., Sunrise Academy"
                          className="w-full min-h-[44px] text-base pl-9 pr-3 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="auth-admin-school-code"
                        className="block text-sm font-medium text-[#202B38] mb-1"
                      >
                        Unique School Code *
                      </label>
                      <div className="relative">
                        <Hash className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="auth-admin-school-code"
                          type="text"
                          required
                          value={adminSchoolCode}
                          onChange={(e) => setAdminSchoolCode(e.target.value)}
                          placeholder="e.g., SUNRISE-101"
                          className="w-full min-h-[44px] text-base font-mono uppercase pl-9 pr-3 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                        />
                      </div>
                      {normalizedAdminCode && (
                        <p className="text-xs ui-code text-[#536477] mt-1">
                          Reserved code: {normalizedAdminCode}
                        </p>
                      )}
                    </div>
                  </>
                )}

                {/* Teacher Registration Required Fields */}
                {authMode === 'signup' && selectedIntent === 'teacher' && (
                  <>
                    <div>
                      <label
                        htmlFor="auth-teacher-school-code"
                        className="block text-sm font-medium text-[#202B38] mb-1"
                      >
                        School Code *
                      </label>
                      <div className="relative">
                        <Hash className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="auth-teacher-school-code"
                          type="text"
                          required
                          value={teacherSchoolCode}
                          onChange={(e) => setTeacherSchoolCode(e.target.value)}
                          placeholder="e.g., SCHOOL-101"
                          className="w-full min-h-[44px] text-base font-mono uppercase pl-9 pr-3 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                        />
                      </div>
                      {normalizedTeacherCode && (
                        <p className="text-xs ui-code text-[#536477] mt-1">
                          School code: {normalizedTeacherCode}
                        </p>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor="auth-teacher-subject"
                        className="block text-sm font-medium text-[#202B38] mb-1"
                      >
                        Subject *
                      </label>
                      <div className="relative">
                        <BookOpen className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        <input
                          id="auth-teacher-subject"
                          type="text"
                          required
                          value={subject}
                          onChange={(e) => setSubject(e.target.value)}
                          placeholder="e.g., Mathematics"
                          className="w-full min-h-[44px] text-base pl-9 pr-3 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                        />
                      </div>
                    </div>
                  </>
                )}

                {authMode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-fullname"
                      className="block text-sm font-medium text-[#202B38] mb-1"
                    >
                      {selectedIntent === 'teacher' ? 'Full Name *' : 'Administrator Name *'}
                    </label>
                    <div className="relative">
                      <UserIcon className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-fullname"
                        type="text"
                        required
                        autoComplete="name"
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder={
                          selectedIntent === 'teacher'
                            ? 'e.g., Priya Verma'
                            : 'e.g., Rajesh Sharma'
                        }
                        className="w-full min-h-[44px] text-base pl-9 pr-3 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="auth-email"
                    className="block text-sm font-medium text-[#202B38] mb-1"
                  >
                    Email Address *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder={
                        selectedIntent === 'teacher' ? 'teacher@school.edu' : 'admin@school.edu'
                      }
                      className="w-full min-h-[44px] text-base pl-9 pr-3 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor="auth-password"
                      className="text-xs font-semibold text-[#202B38]"
                    >
                      Password *
                    </label>
                    {authMode === 'signin' ? (
                      <button
                        type="button"
                        onClick={handleForgotPassword}
                        disabled={anyBusy}
                        className="text-[11px] font-semibold text-[#24364B] hover:underline disabled:opacity-60 cursor-pointer"
                      >
                        {isResetLoading ? 'Sending reset...' : 'Forgot password?'}
                      </button>
                    ) : (
                      <span className="text-[11px] text-[#75808C]">Min. 6 characters</span>
                    )}
                  </div>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="auth-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={authMode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        authMode === 'signin' ? 'Enter your password' : 'Create a strong password'
                      }
                      className="w-full min-h-[44px] text-base pl-9 pr-10 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[#75808C] hover:text-[#202B38] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {authMode === 'signup' && (
                  <div>
                    <label
                      htmlFor="auth-confirm-password"
                      className="block text-sm font-medium text-[#202B38] mb-1"
                    >
                      Confirm Password *
                    </label>
                    <div className="relative">
                      <Lock className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="auth-confirm-password"
                        type={showPassword ? 'text' : 'password'}
                        required
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full min-h-[44px] text-base pl-9 pr-3 rounded-lg border border-[#E3E7EB] bg-white text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                      />
                    </div>
                  </div>
                )}

                <button
                  type="submit"
                  disabled={anyBusy}
                  className={`w-full min-h-[46px] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer mt-1 ${teacherOnly ? 'teacher-login-cta' : 'bg-[#24364B] hover:bg-[#304A64] rounded-lg'}`}
                >
                  {isEmailLoading ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>
                        {authMode === 'signin' ? 'Signing in...' : 'Creating account...'}
                      </span>
                    </>
                  ) : (
                    <>
                      <span>
                        {authMode === 'signin'
                          ? selectedIntent === 'teacher'
                            ? 'Sign In as Teacher'
                            : 'Sign In as School Admin'
                          : selectedIntent === 'teacher'
                            ? 'Create Teacher Account'
                            : 'Create School Admin Account'}
                      </span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </form>

              {/* Teacher APK uses native Credential Manager; web keeps Firebase popup sign-in. */}
              {(!teacherOnly || TEACHER_ANDROID) && <>
              <div className="relative flex items-center py-0.5">
                <div className="flex-grow border-t border-[#E3E7EB]" />
                <span className="shrink-0 mx-3 text-[10px] font-medium text-[#75808C] uppercase tracking-wider">
                  Or continue with
                </span>
                <div className="flex-grow border-t border-[#E3E7EB]" />
              </div>

              {/* Google Sign-In */}
              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={anyBusy}
                aria-label="Google"
                className={`w-full min-h-[46px] text-sm font-semibold transition-colors flex items-center justify-center gap-2.5 disabled:opacity-60 cursor-pointer ${teacherOnly ? 'teacher-login-google' : 'bg-white hover:bg-[#F5F6F7] text-[#202B38] border border-[#E3E7EB] rounded-lg'}`}
              >
                {isGoogleLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin text-[#24364B]" />
                    <span>Connecting...</span>
                  </>
                ) : (
                  <>
                    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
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
                    <span>{teacherOnly ? 'Continue with Google' : 'Google'}</span>
                  </>
                )}
              </button>
              </>}
              {teacherOnly && <p className="text-xs text-[#536477]">{TEACHER_ANDROID ? 'Sign in with Google or your verified teacher email and password.' : 'Use your verified teacher email and password. If you previously signed in with Google, use Forgot Password to set up password sign-in for the same account.'}</p>}

              <div className="pt-2 border-t border-[#E3E7EB] space-y-1.5 text-[11px] text-[#536477]">
                <div className="flex items-start gap-2">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#25845A] shrink-0 mt-0.5" />
                  <span>Each school workspace is strictly isolated. Portal choice does not grant permissions.</span>
                </div>
                <div className="flex items-start gap-2">
                  <Cloud className="w-3.5 h-3.5 text-[#24364B] shrink-0 mt-0.5" />
                  <span>Verified accounts sync safely across devices.</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Developer Footer */}
        <div className={`mt-4 px-4 py-2.5 text-[11px] text-[#536477] ${teacherOnly ? 'teacher-login-footer' : 'bg-white rounded-[10px] border border-[#E3E7EB]'}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-[#202B38]">
              <Building2 className="w-3.5 h-3.5 text-[#A77C50] shrink-0" />
              <span>Developed by Anivex Solution</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <a
                href="https://anivexsolution.in"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[#24364B] hover:underline font-medium"
              >
                <Globe className="w-3 h-3 text-[#75808C]" />
                <span>anivexsolution.in</span>
              </a>
              <a
                href="mailto:info@anivexsolution.in"
                className="inline-flex items-center gap-1 text-[#24364B] hover:underline font-medium"
              >
                <Mail className="w-3 h-3 text-[#75808C]" />
                <span>info@anivexsolution.in</span>
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
