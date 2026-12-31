import React, { useState } from 'react';
import { SchoolAccountPanel } from './PlatformOperationsPanel';
import { SchoolBillingBanners } from './SchoolBillingBanners';
import { Building2, CalendarCheck, CreditCard, Lock, LogOut, Mail } from 'lucide-react';
import type { ActiveModule, SchoolEnabledModules } from '../../types/saas';

interface ModuleSelectorViewProps {
  schoolName: string;
  schoolId?: string;
  legacySchoolCode?: string;
  onEnrollLegacy?: (code: string) => Promise<void>;
  schoolLogoUrl?: string;
  userEmail?: string | null;
  enabledModules?: SchoolEnabledModules;
  onSelectModule: (module: Exclude<ActiveModule, 'none'>) => void;
  onLogout: () => void;
}

function BrandMark() {
  return (
    <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden="true">
      <path d="M20 2.5 34.5 8v11.2c0 8.4-5.7 14.8-14.5 18.3C11.2 34 5.5 27.6 5.5 19.2V8L20 2.5Z" fill="#C62828" />
      <path d="M20 6.2 31.2 10.4v8.4c0 6.3-4.2 11.2-11.2 14-7-2.8-11.2-7.7-11.2-14v-8.4L20 6.2Z" fill="#F7E7C8" />
      <path d="M20 11.2 27.4 18H12.6L20 11.2Z" fill="#C62828" />
      <rect x="14.2" y="18" width="11.6" height="8.2" rx="1.2" fill="#C62828" />
      <rect x="18.4" y="20.2" width="3.2" height="6" rx="0.6" fill="#F7E7C8" />
    </svg>
  );
}

function IdMakerIllustration() {
  return (
    <svg viewBox="0 0 180 168" className="h-auto w-full max-w-[148px] sm:h-[150px] sm:w-[168px] sm:max-w-none" aria-hidden="true">
      <ellipse cx="96" cy="150" rx="52" ry="8" fill="#C9D8F2" opacity="0.7" />
      <path d="M108 18c18 8 28 28 22 48" fill="none" stroke="#2F6FE0" strokeWidth="10" strokeLinecap="round" />
      <path d="M108 18c-8 18-6 36 8 50" fill="none" stroke="#1E4FBF" strokeWidth="10" strokeLinecap="round" />
      <rect x="118" y="58" width="16" height="10" rx="2" fill="#D9E4F7" stroke="#8AA4D4" />
      <g transform="rotate(-8 86 96)">
        <rect x="48" y="52" width="78" height="104" rx="10" fill="#fff" stroke="#D5E2F6" />
        <rect x="56" y="60" width="62" height="16" rx="4" fill="#EAF1FC" />
        <circle cx="66" cy="68" r="5" fill="#C62828" />
        <rect x="74" y="64" width="36" height="3.5" rx="1.5" fill="#8AA4D4" />
        <rect x="74" y="70" width="24" height="3" rx="1.5" fill="#C5D4EE" />
        <circle cx="87" cy="98" r="16" fill="#F3D2B5" />
        <path d="M73 96c2-12 26-12 28 0" fill="#3B2A22" />
        <circle cx="81" cy="98" r="1.6" fill="#3B2A22" />
        <circle cx="93" cy="98" r="1.6" fill="#3B2A22" />
        <path d="M82 105c3 3 8 3 11 0" fill="none" stroke="#3B2A22" strokeWidth="1.4" strokeLinecap="round" />
        <rect x="60" y="120" width="54" height="4" rx="2" fill="#D5E2F6" />
        <rect x="60" y="128" width="40" height="3.5" rx="1.5" fill="#E4ECF8" />
        <rect x="62" y="138" width="50" height="10" fill="#1F2A44" />
        <rect x="66" y="140" width="2" height="6" fill="#fff" />
        <rect x="71" y="140" width="1.5" height="6" fill="#fff" />
        <rect x="76" y="140" width="3" height="6" fill="#fff" />
        <rect x="82" y="140" width="1.5" height="6" fill="#fff" />
        <rect x="87" y="140" width="2.5" height="6" fill="#fff" />
        <rect x="93" y="140" width="1.5" height="6" fill="#fff" />
        <rect x="98" y="140" width="3" height="6" fill="#fff" />
        <rect x="104" y="140" width="2" height="6" fill="#fff" />
      </g>
      <path d="M38 46 42 54 50 56 42 58 38 66 34 58 26 56 34 54Z" fill="#F5C542" />
      <path d="M148 118 151 124 157 126 151 128 148 134 145 128 139 126 145 124Z" fill="#F5C542" />
      <circle cx="42" cy="108" r="4" fill="#7BA4EA" />
      <circle cx="52" cy="122" r="3" fill="#A9C4F2" />
    </svg>
  );
}

function AttendanceIllustration() {
  return (
    <svg viewBox="0 0 180 168" className="h-auto w-full max-w-[148px] sm:h-[150px] sm:w-[168px] sm:max-w-none" aria-hidden="true">
      <ellipse cx="98" cy="150" rx="54" ry="8" fill="#C9E6D4" opacity="0.75" />
      <rect x="86" y="18" width="62" height="118" rx="14" fill="#243044" />
      <rect x="92" y="28" width="50" height="96" rx="6" fill="#F4FFF8" />
      <rect x="108" y="22" width="18" height="4" rx="2" fill="#1A2433" />
      <rect x="102" y="42" width="30" height="30" rx="3" fill="#fff" stroke="#1F7A4D" strokeWidth="2" />
      <rect x="106" y="46" width="8" height="8" fill="#1F7A4D" />
      <rect x="120" y="46" width="8" height="8" fill="#1F7A4D" />
      <rect x="106" y="60" width="8" height="8" fill="#1F7A4D" />
      <rect x="118" y="58" width="4" height="4" fill="#1F7A4D" />
      <rect x="124" y="62" width="4" height="6" fill="#1F7A4D" />
      <path d="M100 40h8M132 40h8M100 76h8M132 76h8" stroke="#1F7A4D" strokeWidth="2" strokeLinecap="round" />
      <circle cx="117" cy="108" r="8" fill="#D7F0E2" />
      <circle cx="117" cy="106" r="3.2" fill="#1F7A4D" />
      <path d="M111 114c2-4 10-4 12 0" fill="#1F7A4D" />
      <g transform="translate(28 78)">
        <rect x="0" y="18" width="58" height="46" rx="8" fill="#2FA36A" />
        <rect x="8" y="26" width="42" height="30" rx="4" fill="#F4FFF8" />
        <rect x="14" y="32" width="10" height="10" fill="#1F7A4D" />
        <rect x="30" y="32" width="10" height="10" fill="#1F7A4D" />
        <rect x="14" y="44" width="10" height="8" fill="#1F7A4D" />
        <rect x="28" y="44" width="6" height="4" fill="#1F7A4D" />
        <rect x="36" y="46" width="6" height="6" fill="#1F7A4D" />
      </g>
      <circle cx="142" cy="128" r="14" fill="#2FA36A" />
      <path d="M135 128.5 140 133.5 150 122.5" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M150 86c10 2 16 12 12 22-10-2-16-12-12-22Z" fill="#7BC89A" />
      <path d="M158 96c8 6 8 16 2 22" fill="none" stroke="#5EAE80" strokeWidth="2" />
      <circle cx="48" cy="52" r="3.5" fill="#8FCBAA" />
      <circle cx="60" cy="64" r="2.5" fill="#B7E0C8" />
    </svg>
  );
}

/** Intentionally separate from module navigation; no data from either module is shown here. */
export const ModuleSelectorView: React.FC<ModuleSelectorViewProps> = ({
  schoolName,
  schoolId,
  legacySchoolCode = '',
  onEnrollLegacy,
  schoolLogoUrl,
  userEmail,
  enabledModules = { idMaker: true, attendance: true },
  onSelectModule,
  onLogout,
}) => {
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [enrollCode, setEnrollCode] = useState(legacySchoolCode);
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const displayName = schoolName || 'Your school';
  const modules = [
    {
      id: 'id_maker' as const,
      title: 'The ID Maker',
      description: 'Manage students, design ID cards, import Excel and print in bulk.',
      icon: CreditCard,
      enabled: enabledModules.idMaker !== false,
      action: 'Open ID Maker',
      tone: 'blue' as const,
    },
    {
      id: 'attendance' as const,
      title: 'Student Attendance',
      description: 'Scan QR cards, manage class registers, assign teachers and review reports.',
      icon: CalendarCheck,
      enabled: enabledModules.attendance !== false,
      action: 'Open Attendance',
      tone: 'mint' as const,
    },
  ];

  return (
    <div className="school-portal-shell relative flex min-h-[100dvh] flex-col overflow-x-hidden bg-[#FBF6EF] text-[#1F2A44]">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-24 -top-16 h-72 w-72 rounded-full bg-[#F8D9C8]/70 blur-2xl" />
        <div className="absolute -right-16 top-0 h-80 w-80 rounded-full bg-[#E4D8F6]/80 blur-2xl" />
        <div className="absolute -bottom-20 -left-10 h-64 w-64 rounded-full bg-[#FBE7B8]/70 blur-2xl" />
        <div className="absolute -bottom-16 right-0 h-72 w-72 rounded-full bg-[#F8D7C4]/60 blur-2xl" />
      </div>

      <section aria-label="School workspace" className="relative z-10">
        <div className="mx-auto flex w-full max-w-[1080px] flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-6">
          <div className="flex min-w-0 flex-wrap items-center gap-3 sm:gap-4">
            <div className="flex items-center gap-2">
              <BrandMark />
              <p className="text-base font-bold tracking-tight text-[#1F2A44] sm:text-lg">
                ScholarCard <span className="text-[#D64545]">Pro</span>
              </p>
            </div>
            <div className="hidden h-8 w-px bg-[#E7D8C8] sm:block" />
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#D64545] text-white">
                {schoolLogoUrl ? (
                  <img src={schoolLogoUrl} alt="" className="h-full w-full object-contain bg-white p-0.5" referrerPolicy="no-referrer" />
                ) : (
                  <Building2 aria-hidden="true" className="h-4 w-4" />
                )}
              </div>
              <p className="truncate text-sm font-semibold text-[#1F2A44]">{displayName}</p>
            </div>
          </div>
          <div className="flex min-w-0 items-center gap-2">
            {userEmail && (
              <div className="inline-flex min-h-[40px] max-w-[min(100%,240px)] items-center gap-2 rounded-full border border-[#E7D8C8] bg-white px-3 text-sm text-[#3D4A63]">
                <Mail className="h-4 w-4 shrink-0 text-[#D64545]" aria-hidden="true" />
                <span className="truncate">{userEmail}</span>
              </div>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-xl bg-[#E24B4B] px-3.5 text-sm font-semibold text-white shadow-sm hover:bg-[#CF3F3F]"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Sign out</span>
            </button>
          </div>
        </div>
      </section>

      {schoolId && (
        <div className="relative z-10">
          <SchoolBillingBanners schoolId={schoolId} />
        </div>
      )}

      <main className="relative z-10 mx-auto flex w-full max-w-[1080px] flex-1 flex-col space-y-5 px-4 py-5 sm:px-6 sm:py-7">
        <div>
          <h1 className="text-[28px] font-extrabold leading-tight tracking-tight text-[#1B2A4A] sm:text-[40px]">
            Hello, <span className="text-[#D64545]">{displayName}</span> <span aria-hidden="true">👋</span>
          </h1>
          <p className="mt-1 text-sm text-[#6B7280] sm:text-base">What would you like to do today?</p>
        </div>

        <section aria-label="Available modules" className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {modules.map(({ id, title, description, icon: Icon, enabled, action, tone }) => (
            <button
              key={id}
              type="button"
              disabled={!enabled}
              onClick={() => enabled && onSelectModule(id)}
              className={`group relative flex min-h-[220px] w-full min-w-0 flex-col justify-between overflow-hidden rounded-[28px] border p-5 text-left shadow-[0_14px_34px_rgba(80,70,50,0.08)] transition sm:min-h-[248px] sm:p-6 ${
                enabled
                  ? tone === 'mint'
                    ? 'cursor-pointer border-[#D5EBDD] bg-[#EAF7EF] hover:-translate-y-0.5'
                    : 'cursor-pointer border-[#D5E3F8] bg-[#EAF2FC] hover:-translate-y-0.5'
                  : 'cursor-not-allowed border-[#E7D8C8] bg-[#F3EEE7]'
              }`}
            >
              <div className="relative z-10 max-w-[62%] min-w-0">
                <h2 className={`text-2xl font-extrabold leading-snug ${tone === 'mint' ? 'text-[#1F7A4D]' : 'text-[#1B2A4A]'}`}>{title}</h2>
                <p className="mt-2 text-sm leading-relaxed text-[#5C677A]">{description}</p>
              </div>
              <div className="pointer-events-none absolute right-1 top-8 hidden sm:block">
                {enabled ? (tone === 'mint' ? <AttendanceIllustration /> : <IdMakerIllustration />) : null}
              </div>
              <div className="relative z-10 mt-5 flex items-center justify-between gap-3">
                <span
                  className={`inline-flex min-h-[44px] items-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold text-white ${
                    !enabled ? 'bg-[#9AA3B2]' : tone === 'mint' ? 'bg-[#2FA36A]' : 'bg-[#2F6FE0]'
                  }`}
                >
                  {enabled ? <Icon className="h-4 w-4" aria-hidden="true" /> : <Lock className="h-4 w-4" aria-hidden="true" />}
                  {enabled ? action : 'Disabled by platform'}
                </span>
                <div className="max-w-[42%] sm:hidden">
                  {enabled ? (tone === 'mint' ? <AttendanceIllustration /> : <IdMakerIllustration />) : <Lock className="h-5 w-5 text-[#75808C]" aria-hidden="true" />}
                </div>
              </div>
            </button>
          ))}
        </section>

        {onEnrollLegacy && (
          <section className="min-w-0 space-y-3 rounded-[22px] border border-[#F0E2D4] bg-white/90 p-4">
            <h3 className="text-base font-semibold">Connect existing school to platform directory</h3>
            <p className="text-sm text-[#5C677A]">Preserves the existing account, student records and templates. Enables school billing and unique-code joins.</p>
            {enrollOpen ? (
              <form
                className="space-y-3"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setEnrollBusy(true);
                  setEnrollError('');
                  try {
                    await onEnrollLegacy(enrollCode);
                  } catch (err) {
                    setEnrollError(err instanceof Error ? err.message : 'Could not enroll school.');
                  } finally {
                    setEnrollBusy(false);
                  }
                }}
              >
                <label htmlFor="legacy-code" className="block text-sm font-medium">
                  Existing unique school code
                </label>
                <input
                  id="legacy-code"
                  required
                  minLength={3}
                  maxLength={40}
                  value={enrollCode}
                  onChange={(e) => setEnrollCode(e.target.value)}
                  className="ui-code min-h-[44px] w-full rounded-lg border border-[#E7D8C8] px-3 py-2 text-base"
                />
                {enrollError && (
                  <p role="alert" className="break-words text-sm text-red-700">
                    {enrollError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button disabled={enrollBusy} className="min-h-[44px] rounded-lg bg-[#1F2A44] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                    {enrollBusy ? 'Enrolling…' : 'Confirm enrollment'}
                  </button>
                  <button
                    type="button"
                    disabled={enrollBusy}
                    onClick={() => {
                      setEnrollOpen(false);
                      setEnrollError('');
                    }}
                    className="min-h-[44px] rounded-lg border px-4 py-2 text-sm text-[#5C677A]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button type="button" onClick={() => setEnrollOpen(true)} className="min-h-[44px] text-sm font-semibold text-[#1F2A44] underline">
                Enroll existing workspace
              </button>
            )}
          </section>
        )}
        {schoolId && <SchoolAccountPanel key={schoolId} schoolId={schoolId} appearance="module" />}
      </main>
      <footer className="relative z-10 mt-auto flex items-center justify-center gap-2 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 text-center text-xs text-[#6B7280]">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#D64545] text-[10px] font-bold text-white" aria-hidden="true">
          A
        </span>
        Anivex Solution ·{' '}
        <a href="https://anivexsolution.in" target="_blank" rel="noopener noreferrer" className="hover:underline">
          anivexsolution.in
        </a>
      </footer>
    </div>
  );
};
