import React, { useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  Clock,
  Hash,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  User as UserIcon,
  XCircle,
} from 'lucide-react';
import type { AuthenticatedUser } from '../../types';
import { normalizeSchoolCode } from '../../utils/saasCore';
import { TeacherThemeToggle, useTeacherTheme } from './TeacherThemeToggle';
import './teacher-flat.css';

interface TeacherJoinCardProps {
  currentUser: AuthenticatedUser;
  initialInviteCode?: string;
  initialSchoolCode?: string;
  initialFullName?: string;
  initialSubject?: string;
  mode: 'invite' | 'pending_approval' | 'rejected' | 'revoked' | 'no_classes';
  schoolName?: string;
  schoolCodeLower?: string;
  subject?: string;
  requestedClassSlugs?: string[];
  reviewNote?: string;
  onAcceptInvite?: (inviteCode: string) => Promise<void>;
  onJoinBySchoolCode?: (input: {
    schoolCode: string;
    displayName: string;
    subject: string;
  }) => Promise<void>;
  onCancelInvite?: () => void;
  onRefreshStatus?: () => Promise<void> | void;
  onLogout: () => void;
}

export const TeacherJoinCard: React.FC<TeacherJoinCardProps> = ({
  currentUser,
  initialInviteCode = '',
  initialSchoolCode = '',
  initialFullName = '',
  initialSubject = '',
  mode,
  schoolName,
  schoolCodeLower,
  subject,
  requestedClassSlugs = [],
  reviewNote,
  onAcceptInvite,
  onJoinBySchoolCode,
  onCancelInvite,
  onRefreshStatus,
  onLogout,
}) => {
  const [joinTab, setJoinTab] = useState<'school_code' | 'invite'>(
    initialInviteCode ? 'invite' : 'school_code'
  );
  const [code, setCode] = useState(initialInviteCode);
  const [schoolCode, setSchoolCode] = useState(initialSchoolCode);
  const [displayName, setDisplayName] = useState(
    initialFullName || currentUser.displayName || ''
  );
  const [teacherSubject, setTeacherSubject] = useState(initialSubject);

  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  const normalizedCode = normalizeSchoolCode(schoolCode);

  const handleSubmitInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAcceptInvite) return;
    setError('');
    setBusy(true);
    try {
      await onAcceptInvite(code.trim());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit teacher access request.');
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitSchoolCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onJoinBySchoolCode) return;
    setError('');
    if (normalizedCode.length < 3 || normalizedCode.length > 40) {
      setError('Enter a valid school code (3 to 40 letters, numbers, or hyphens).');
      return;
    }
    if (displayName.trim().length < 2) {
      setError('Enter your full name.');
      return;
    }
    if (teacherSubject.trim().length < 2) {
      setError('Enter the subject you teach.');
      return;
    }
    setBusy(true);
    try {
      await onJoinBySchoolCode({
        schoolCode: normalizedCode.toUpperCase(),
        displayName: displayName.trim(),
        subject: teacherSubject.trim(),
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit school join request.');
    } finally {
      setBusy(false);
    }
  };

  const { theme, toggleTheme } = useTeacherTheme();

  const handleRefresh = async () => {
    if (!onRefreshStatus) return;
    setError('');
    setRefreshing(true);
    try {
      await onRefreshStatus();
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="teacher-join min-h-screen min-h-[100dvh] bg-[#F5F6F7] flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white border border-[#E3E7EB] rounded-[10px] max-w-md w-full min-w-0 p-4 sm:p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#24364B] text-white flex items-center justify-center shrink-0">
            {mode === 'revoked' ? (
              <AlertCircle className="w-5 h-5 text-[#C44949]" />
            ) : mode === 'rejected' ? (
              <XCircle className="w-5 h-5 text-[#C44949]" />
            ) : mode === 'pending_approval' ? (
              <Clock className="w-5 h-5 text-[#E5C192]" />
            ) : mode === 'no_classes' ? (
              <ShieldCheck className="w-5 h-5 text-[#A77C50]" />
            ) : (
              <KeyRound className="w-5 h-5 text-[#A77C50]" />
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#75808C]">
              ScholarCard Pro · Teacher Portal
            </p>
            <h1 className="text-lg font-bold text-[#202B38] leading-snug mt-0.5">
              {mode === 'revoked'
                ? 'Teacher Access Revoked'
                : mode === 'rejected'
                  ? 'Access Request Declined'
                  : mode === 'pending_approval'
                    ? 'Pending Admin Approval'
                    : mode === 'no_classes'
                      ? 'Waiting for Class Assignment'
                      : 'Request Teacher Access'}
            </h1>
          </div>
          <div className="ml-auto shrink-0">
            <TeacherThemeToggle theme={theme} onToggle={toggleTheme} />
          </div>
        </div>

        <p className="text-xs text-[#536477] leading-relaxed">
          Signed in as{' '}
          <span className="font-semibold break-all text-[#202B38]">{currentUser.email}</span>.{' '}
          {mode === 'revoked'
            ? `Your teacher access${schoolName ? ` for ${schoolName}` : ''} has been revoked by the school administrator. No roster or attendance records are accessible.`
            : mode === 'rejected'
              ? `Your teacher access request${schoolName ? ` for ${schoolName}` : ''} was declined by the school administrator. No school records, rosters, or ID Maker tools are accessible.`
              : mode === 'pending_approval'
                ? `Your email is verified and your request${schoolName ? ` for ${schoolName}` : ''} is waiting for explicit approval. Zero roster, dashboard, or ID Maker data is accessible until the school administrator approves your account and assigns your class/section.`
                : mode === 'no_classes'
                  ? `Your teacher account${schoolName ? ` at ${schoolName}` : ''} is active, but no class or section is currently assigned. Ask the school administrator to assign your class.`
                  : 'Enter your school code along with your name and subject, or redeem a single-use invite code. Access stays pending until the same-school admin approves and assigns your class.'}
        </p>

        {mode === 'pending_approval' && (
          <div className="p-3.5 rounded-lg bg-[#F5F6F7] border border-[#E3E7EB] space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-[#202B38]">Request Status</span>
              <span className="font-semibold text-[#A77C50]">Pending Approval</span>
            </div>
            {schoolCodeLower && (
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#75808C]">School Code</span>
                <span className="font-mono font-semibold text-[#202B38]">
                  {schoolCodeLower.toUpperCase()}
                </span>
              </div>
            )}
            {subject && (
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="text-[#75808C]">Subject</span>
                <span className="font-medium text-[#202B38]">{subject}</span>
              </div>
            )}
            {requestedClassSlugs.length > 0 && (
              <p className="text-[11px] text-[#536477]">
                Invited classes (not yet active):{' '}
                <span className="font-mono text-[#202B38]">
                  {requestedClassSlugs.join(', ')}
                </span>
              </p>
            )}
          </div>
        )}

        {mode === 'rejected' && reviewNote && (
          <div className="p-3 rounded-lg bg-[#C44949]/5 border border-[#C44949]/20 text-xs text-[#C44949]">
            <span className="font-semibold">Admin note: </span>
            {reviewNote}
          </div>
        )}

        {mode === 'invite' && (onJoinBySchoolCode || onAcceptInvite) && (
          <div className="space-y-4">
            {onJoinBySchoolCode && onAcceptInvite && (
              <div
                role="tablist"
                aria-label="Teacher request method"
                className="grid grid-cols-2 p-1 rounded-lg bg-[#EEF0F2] border border-[#E3E7EB] gap-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={joinTab === 'school_code'}
                  onClick={() => {
                    setJoinTab('school_code');
                    setError('');
                  }}
                  className={`h-8 px-2 text-xs rounded-md transition-colors cursor-pointer ${
                    joinTab === 'school_code'
                      ? 'bg-white text-[#202B38] border border-[#D8DEE4] font-semibold'
                      : 'text-[#536477] border border-transparent font-medium hover:text-[#202B38]'
                  }`}
                >
                  School Code
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={joinTab === 'invite'}
                  onClick={() => {
                    setJoinTab('invite');
                    setError('');
                  }}
                  className={`h-8 px-2 text-xs rounded-md transition-colors cursor-pointer ${
                    joinTab === 'invite'
                      ? 'bg-white text-[#202B38] border border-[#D8DEE4] font-semibold'
                      : 'text-[#536477] border border-transparent font-medium hover:text-[#202B38]'
                  }`}
                >
                  Invite Code
                </button>
              </div>
            )}

            {joinTab === 'school_code' && onJoinBySchoolCode ? (
              <form onSubmit={handleSubmitSchoolCode} className="space-y-3">
                <div>
                  <label
                    htmlFor="teacher-join-school-code"
                    className="block text-[11px] font-semibold text-[#536477] mb-1"
                  >
                    School Code *
                  </label>
                  <div className="relative">
                    <Hash className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="teacher-join-school-code"
                      type="text"
                      required
                      value={schoolCode}
                      onChange={(e) => setSchoolCode(e.target.value)}
                      placeholder="e.g., SCHOOL-101"
                      className="w-full h-9 pl-9 pr-3 text-sm font-mono uppercase border border-[#E3E7EB] rounded-lg text-[#202B38] focus:outline-none focus:border-[#24364B]"
                    />
                  </div>
                  {normalizedCode && (
                    <p className="text-[11px] font-mono text-[#75808C] mt-1">
                      Normalized code: {normalizedCode}
                    </p>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="teacher-join-fullname"
                    className="block text-[11px] font-semibold text-[#536477] mb-1"
                  >
                    Full Name *
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="teacher-join-fullname"
                      type="text"
                      required
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g., Priya Verma"
                      className="w-full h-9 pl-9 pr-3 text-sm border border-[#E3E7EB] rounded-lg text-[#202B38] focus:outline-none focus:border-[#24364B]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="teacher-join-subject"
                    className="block text-[11px] font-semibold text-[#536477] mb-1"
                  >
                    Subject *
                  </label>
                  <div className="relative">
                    <BookOpen className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="teacher-join-subject"
                      type="text"
                      required
                      value={teacherSubject}
                      onChange={(e) => setTeacherSubject(e.target.value)}
                      placeholder="e.g., Mathematics"
                      className="w-full h-9 pl-9 pr-3 text-sm border border-[#E3E7EB] rounded-lg text-[#202B38] focus:outline-none focus:border-[#24364B]"
                    />
                  </div>
                </div>

                {error && (
                  <p
                    role="alert"
                    className="text-xs text-[#C44949] bg-[#C44949]/5 border border-[#C44949]/20 rounded-lg px-3 py-2"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy || !schoolCode.trim() || !displayName.trim() || !teacherSubject.trim()}
                  className="w-full h-10 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {busy ? 'Submitting Request...' : 'Request to Join School'}
                </button>
              </form>
            ) : onAcceptInvite ? (
              <form onSubmit={handleSubmitInvite} className="space-y-3">
                <div>
                  <label
                    htmlFor="teacher-invite-code"
                    className="block text-[11px] font-semibold text-[#536477] mb-1"
                  >
                    Single-Use Invite Code
                  </label>
                  <input
                    id="teacher-invite-code"
                    type="text"
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Paste invite code from school admin"
                    className="w-full h-10 px-3 text-xs font-mono border border-[#E3E7EB] rounded-lg text-[#202B38] focus:outline-none focus:border-[#24364B]"
                  />
                </div>

                {error && (
                  <p
                    role="alert"
                    className="text-xs text-[#C44949] bg-[#C44949]/5 border border-[#C44949]/20 rounded-lg px-3 py-2"
                  >
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={busy || !code.trim()}
                  className="w-full h-10 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg disabled:opacity-60 transition-colors cursor-pointer"
                >
                  {busy ? 'Submitting Request...' : 'Submit Access Request'}
                </button>
              </form>
            ) : null}

            {onCancelInvite && (
              <button
                type="button"
                onClick={onCancelInvite}
                className="w-full h-9 text-xs font-medium text-[#536477] hover:text-[#202B38] rounded-lg transition-colors cursor-pointer"
              >
                Continue to my own workspace instead
              </button>
            )}
          </div>
        )}

        <div className="pt-3 border-t border-[#E3E7EB] flex items-center justify-between gap-2">
          {(mode === 'pending_approval' || mode === 'no_classes') && onRefreshStatus ? (
            <button
              type="button"
              onClick={handleRefresh}
              disabled={refreshing}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#24364B] bg-white border border-[#E3E7EB] hover:bg-[#F5F6F7] rounded-lg disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{refreshing ? 'Checking...' : 'Refresh Status'}</span>
            </button>
          ) : (
            <span />
          )}

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-[#536477] bg-white border border-[#E3E7EB] hover:bg-[#F5F6F7] rounded-lg cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );
};
