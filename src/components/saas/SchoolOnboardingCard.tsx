import React, { useState } from 'react';
import { SchoolAccountPanel } from './PlatformOperationsPanel';
import {
  AlertCircle,
  Building2,
  Clock,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import type { AuthenticatedUser } from '../../types';
import type { SchoolRegistrationInput, SchoolSummaryDoc } from '../../types/saas';
import { normalizeSchoolCode } from '../../utils/saasCore';

export type SchoolOnboardingMode =
  | 'register'
  | 'pending_approval'
  | 'suspended'
  | 'super_admin_locked';

interface SchoolOnboardingCardProps {
  currentUser: AuthenticatedUser;
  mode: SchoolOnboardingMode;
  summary?: SchoolSummaryDoc | null;
  initialSchoolName?: string;
  initialSchoolCode?: string;
  onRegisterSchool?: (input: SchoolRegistrationInput) => Promise<void>;
  lookupWarning?: string;
  onRefreshStatus?: () => void;
  onSwitchToSchoolLogin?: () => void;
  onLogout: () => void;
}

export const SchoolOnboardingCard: React.FC<SchoolOnboardingCardProps> = ({
  currentUser,
  mode,
  summary,
  initialSchoolName = '',
  initialSchoolCode = '',
  onRegisterSchool,
  lookupWarning = '',
  onRefreshStatus,
  onSwitchToSchoolLogin,
  onLogout,
}) => {
  const [schoolName, setSchoolName] = useState(initialSchoolName);
  const [schoolCode, setSchoolCode] = useState(initialSchoolCode);
  const [contactEmail, setContactEmail] = useState(currentUser.email || '');
  const [contactPhone, setContactPhone] = useState('');
  const [city, setCity] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const normalizedCode = normalizeSchoolCode(schoolCode);

  const handleLogoFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Please select a valid PNG, JPG, or WebP logo image.');
      return;
    }
    if (file.size > 160 * 1024) {
      setErrorMsg('Logo file must be smaller than 160 KB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!onRegisterSchool) return;

    if (schoolName.trim().length < 2) {
      setErrorMsg('Please enter your official school name.');
      return;
    }
    if (normalizedCode.length < 3) {
      setErrorMsg('School code must be at least 3 letters, numbers, or hyphens.');
      return;
    }

    setSubmitting(true);
    try {
      await onRegisterSchool({
        schoolName: schoolName.trim(),
        schoolCode: normalizedCode.toUpperCase(),
        logoUrl,
        contactEmail: contactEmail.trim() || currentUser.email || '',
        contactPhone: contactPhone.trim(),
        city: city.trim(),
      });
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not submit school registration. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="school-portal-shell bg-[#F5F6F7] flex flex-col justify-start sm:justify-center items-center px-3.5 sm:px-4 sm:px-6 py-5 sm:py-10">
      <div className="w-full max-w-[580px] min-w-0">
        <div className="bg-white rounded-2xl border border-[#E3E7EB] overflow-hidden shadow-sm">
          {mode === 'register' && (
            <>
              <div className="px-4 sm:px-6 py-5 border-b border-[#E3E7EB]">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#A77C50]">
                  New School Onboarding
                </p>
                <h1 className="text-xl font-semibold text-[#202B38] mt-0.5">
                  Register Your School Workspace
                </h1>
                <p className="text-sm text-[#536477] mt-1 leading-relaxed">
                  Your account ({currentUser.email}) is verified. Submit your school details below.
                  New schools begin in <strong className="text-[#202B38]">Pending Approval</strong>{' '}
                  before student or attendance modules unlock.
                </p>
              </div>

              <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
                {lookupWarning && !errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-[#C18A38]/10 border border-[#C18A38]/30 flex items-start gap-2.5 text-xs text-[#8A6122]"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{lookupWarning}</span>
                  </div>
                )}

                {errorMsg && (
                  <div
                    role="alert"
                    className="p-3 rounded-lg bg-[#C44949]/8 border border-[#C44949]/30 flex items-start gap-2.5 text-xs text-[#C44949]"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="reg-school-name"
                    className="block text-sm font-medium text-[#202B38] mb-1.5"
                  >
                    School Display Name *
                  </label>
                  <input
                    id="reg-school-name"
                    type="text"
                    required
                    value={schoolName}
                    onChange={(e) => setSchoolName(e.target.value)}
                    placeholder="e.g., Sunrise Academy"
                    className="w-full min-h-[46px] px-3 text-base rounded-lg border border-[#E3E7EB] text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="reg-school-code"
                      className="block text-sm font-medium text-[#202B38] mb-1.5"
                    >
                      Unique School Code *
                    </label>
                    <input
                      id="reg-school-code"
                      type="text"
                      required
                      value={schoolCode}
                      onChange={(e) => setSchoolCode(e.target.value)}
                      placeholder="e.g., SUNRISE-01"
                      className="w-full min-h-[46px] px-3 text-base ui-code uppercase rounded-lg border border-[#E3E7EB] text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                    />
                    {normalizedCode && (
                      <p className="text-[11px] text-[#75808C] mt-1 font-mono">
                        ID: {normalizedCode}
                      </p>
                    )}
                  </div>
                  <div>
                    <label
                      htmlFor="reg-city"
                      className="block text-sm font-medium text-[#202B38] mb-1.5"
                    >
                      City / Location
                    </label>
                    <input
                      id="reg-city"
                      type="text"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="e.g., Lucknow"
                      className="w-full min-h-[46px] px-3 text-base rounded-lg border border-[#E3E7EB] text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="reg-contact-email"
                      className="block text-sm font-medium text-[#202B38] mb-1.5"
                    >
                      Official Contact Email *
                    </label>
                    <input
                      id="reg-contact-email"
                      type="email"
                      required
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="office@school.edu"
                      className="w-full min-h-[46px] px-3 text-base rounded-lg border border-[#E3E7EB] text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="reg-contact-phone"
                      className="block text-sm font-medium text-[#202B38] mb-1.5"
                    >
                      Contact Phone (Optional)
                    </label>
                    <input
                      id="reg-contact-phone"
                      type="tel"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="+91 98XXXXXX00"
                      className="w-full min-h-[46px] px-3 text-base rounded-lg border border-[#E3E7EB] text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:border-[#24364B]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-sm font-medium text-[#202B38] mb-1.5">
                    School Logo (Optional, max 160 KB)
                  </label>
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-lg border border-[#E3E7EB] bg-[#F5F6F7] flex items-center justify-center shrink-0 overflow-hidden">
                      {logoUrl ? (
                        <img
                          src={logoUrl}
                          alt="School logo preview"
                          className="w-full h-full object-contain bg-white p-1"
                        />
                      ) : (
                        <Building2 className="w-5 h-5 text-[#75808C]" />
                      )}
                    </div>
                    <label className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-[#E3E7EB] bg-white hover:bg-[#F5F6F7] text-xs font-semibold text-[#202B38] cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5 text-[#536477]" />
                      <span>{logoUrl ? 'Change logo' : 'Upload logo'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleLogoFileChange}
                        className="hidden"
                      />
                    </label>
                    {logoUrl && (
                      <button
                        type="button"
                        onClick={() => setLogoUrl('')}
                        className="text-xs font-semibold text-[#C44949] hover:underline cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[46px] px-5 rounded-lg bg-[#24364B] hover:bg-[#304A64] text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                  >
                    {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>Submit for Approval</span>
                  </button>
                  <button
                    type="button"
                    onClick={onLogout}
                    disabled={submitting}
                    className="inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#C44949] hover:underline cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign out</span>
                  </button>
                </div>
              </form>
            </>
          )}

          {mode === 'pending_approval' && (
            <div className="p-4 sm:p-8 space-y-5">
              <div className="w-11 h-11 rounded-[10px] bg-[#C18A38]/12 text-[#A77C50] flex items-center justify-center">
                <Clock className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#A77C50]">
                  Pending Approval
                </p>
                <h1 className="text-xl font-semibold text-[#202B38] mt-0.5">
                  {summary?.schoolName || 'School Registration'} is Under Review
                </h1>
                <p className="text-xs text-[#75808C] mt-1.5 leading-relaxed">
                  No student data, ID card studio, or attendance module is accessible until a
                  verified platform Super Admin activates this school workspace.
                </p>
              </div>
              {summary && (
                <div className="p-3.5 rounded-lg bg-[#F5F6F7] border border-[#E3E7EB] grid grid-cols-2 gap-3 text-xs">
                  <div>
                    <p className="text-[11px] text-[#75808C]">School Code</p>
                    <p className="ui-code font-semibold text-[#202B38] mt-0.5">
                      {summary.schoolCode}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#75808C]">Status</p>
                    <p className="font-semibold text-[#A77C50] mt-0.5">Pending approval</p>
                  </div>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {onRefreshStatus && (
                  <button
                    type="button"
                    onClick={onRefreshStatus}
                    className="min-h-[44px] px-4 rounded-lg bg-[#24364B] hover:bg-[#304A64] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Refresh Approval Status</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C44949] hover:underline cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'suspended' && (
            <div className="p-4 sm:p-8 space-y-5">
              <div className="w-11 h-11 rounded-[10px] bg-[#C44949]/12 text-[#C44949] flex items-center justify-center">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#C44949]">
                  Workspace Suspended
                </p>
                <h1 className="text-xl font-semibold text-[#202B38] mt-0.5">
                  {summary?.schoolName || 'School Workspace'} Access Disabled
                </h1>
                <p className="text-xs text-[#75808C] mt-1.5 leading-relaxed">
                  This school workspace is currently suspended by the platform administrator. Both
                  admin and teacher access to student and attendance records are blocked.
                </p>
                {summary?.reviewNote && (
                  <p className="mt-3 p-3 rounded-lg bg-[#F5F6F7] border border-[#E3E7EB] text-xs text-[#202B38]">
                    Note: {summary.reviewNote}
                  </p>
                )}
              </div>
              <div className="flex items-center justify-end pt-1">
                <button
                  type="button"
                  onClick={onLogout}
                  className="min-h-[44px] px-4 rounded-lg border border-[#E3E7EB] hover:bg-[#F5F6F7] text-[#C44949] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}

          {mode === 'super_admin_locked' && (
            <div className="p-4 sm:p-8 space-y-4">
              <div className="w-10 h-10 rounded-lg bg-[#F5F6F7] border border-[#E3E7EB] text-[#536477] flex items-center justify-center">
                <Lock className="w-4 h-4" />
              </div>
              <div className="space-y-1">
                <h1 className="text-base font-bold text-[#202B38]">Access Denied</h1>
                <p className="text-xs text-[#75808C] leading-relaxed">
                  You do not have permission to access this area.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E3E7EB]">
                {onSwitchToSchoolLogin ? (
                  <button
                    type="button"
                    onClick={onSwitchToSchoolLogin}
                    className="h-9 px-3.5 rounded-lg border border-[#E3E7EB] bg-white hover:bg-[#F5F6F7] text-[#202B38] text-xs font-semibold cursor-pointer"
                  >
                    Back
                  </button>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C44949] hover:underline cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              </div>
            </div>
          )}
        </div>
        {(mode === 'pending_approval' || mode === 'suspended') && summary && <div className="mt-4"><SchoolAccountPanel schoolId={currentUser.uid}/></div>}
      </div>
    </div>
  );
};
