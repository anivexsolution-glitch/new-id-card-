import React, { useState } from 'react';
import { SchoolAccountPanel } from './PlatformOperationsPanel';
import { SchoolBillingBanners } from './SchoolBillingBanners';
import { ArrowRight, Building2, CalendarCheck, CreditCard, Lock, LogOut } from 'lucide-react';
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
  const modules = [
    {
      id: 'id_maker' as const,
      title: 'The ID Maker',
      description: 'Manage students, design ID cards, import Excel files and print in bulk.',
      icon: CreditCard,
      enabled: enabledModules.idMaker !== false,
      action: 'Open ID Maker',
      tone: 'navy' as const,
    },
    {
      id: 'attendance' as const,
      title: 'Student Attendance',
      description: 'Scan QR cards, manage class registers, assign teachers and review reports.',
      icon: CalendarCheck,
      enabled: enabledModules.attendance !== false,
      action: 'Open Attendance',
      tone: 'green' as const,
    },
  ];

  return (
    <div className="school-portal-shell min-h-screen bg-[#F4F6F8] text-[#202B38]">
      <section aria-label="School workspace" className="border-b border-[#E3E7EB] bg-white">
        <div className="mx-auto flex w-full max-w-[920px] items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#24364B]">
              {schoolLogoUrl ? (
                <img src={schoolLogoUrl} alt="" className="h-full w-full object-contain bg-white p-1" referrerPolicy="no-referrer" />
              ) : (
                <Building2 aria-hidden="true" className="h-5 w-5 text-white" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#75808C]">ScholarCard Pro</p>
              <h1 className="truncate text-base font-semibold leading-snug sm:text-lg">{schoolName || 'Your school'}</h1>
              {userEmail && <p className="truncate text-xs text-[#536477]">{userEmail}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-lg border border-[#E3E7EB] bg-white px-3 text-sm font-medium text-[#536477] hover:text-[#C44949]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </section>

      {schoolId && <SchoolBillingBanners schoolId={schoolId} />}

      <main className="mx-auto w-full max-w-[920px] space-y-5 px-4 py-6 sm:px-6 sm:py-8">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight sm:text-[28px]">Choose your module</h2>
          <p className="mt-1 text-sm text-[#536477]">Open a dedicated workspace for the task you need.</p>
        </div>

        <section aria-label="Available modules" className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {modules.map(({ id, title, description, icon: Icon, enabled, action, tone }) => (
            <button
              key={id}
              type="button"
              disabled={!enabled}
              onClick={() => enabled && onSelectModule(id)}
              className={`group flex min-h-[220px] w-full min-w-0 flex-col justify-between rounded-2xl border p-5 text-left shadow-[0_10px_30px_rgba(36,54,75,0.06)] transition ${
                enabled
                  ? 'cursor-pointer border-[#E3E7EB] bg-white hover:-translate-y-0.5 hover:border-[#24364B]/30 hover:shadow-[0_16px_36px_rgba(36,54,75,0.10)]'
                  : 'cursor-not-allowed border-[#E3E7EB] bg-[#F0F2F4]'
              }`}
            >
              <div className="flex items-start gap-4">
                <div
                  className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${
                    !enabled ? 'bg-[#E3E7EB] text-[#536477]' : tone === 'green' ? 'bg-[#E4F2EB] text-[#25845A]' : 'bg-[#24364B] text-white'
                  }`}
                >
                  {enabled ? <Icon className="h-6 w-6" aria-hidden="true" /> : <Lock className="h-5 w-5" aria-hidden="true" />}
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-semibold leading-snug">{title}</h2>
                  <p className="mt-2 text-sm leading-relaxed text-[#536477]">{description}</p>
                </div>
              </div>
              <div
                className={`mt-5 flex items-center justify-between gap-2 border-t border-[#EEF1F4] pt-3 text-sm font-semibold ${
                  !enabled ? 'text-[#536477]' : tone === 'green' ? 'text-[#25845A]' : 'text-[#24364B]'
                }`}
              >
                <span>{enabled ? action : 'Disabled by platform'}</span>
                {enabled ? (
                  <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-[#F4F6F8] transition group-hover:translate-x-0.5">
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </span>
                ) : (
                  <Lock className="h-4 w-4 text-[#75808C]" aria-hidden="true" />
                )}
              </div>
            </button>
          ))}
        </section>

        {onEnrollLegacy && (
          <section className="min-w-0 space-y-3 rounded-xl border border-[#E3E7EB] bg-white p-4">
            <h3 className="text-base font-semibold">Connect existing school to platform directory</h3>
            <p className="text-sm text-[#536477]">Preserves the existing account, student records and templates. Enables school billing and unique-code joins.</p>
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
                  className="ui-code min-h-[44px] w-full rounded-lg border border-[#E3E7EB] px-3 py-2 text-base"
                />
                {enrollError && (
                  <p role="alert" className="break-words text-sm text-red-700">
                    {enrollError}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button disabled={enrollBusy} className="min-h-[44px] rounded-lg bg-[#24364B] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                    {enrollBusy ? 'Enrolling…' : 'Confirm enrollment'}
                  </button>
                  <button
                    type="button"
                    disabled={enrollBusy}
                    onClick={() => {
                      setEnrollOpen(false);
                      setEnrollError('');
                    }}
                    className="min-h-[44px] rounded-lg border px-4 py-2 text-sm text-[#536477]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            ) : (
              <button type="button" onClick={() => setEnrollOpen(true)} className="min-h-[44px] text-sm font-semibold text-[#24364B] underline">
                Enroll existing workspace
              </button>
            )}
          </section>
        )}
        {schoolId && <SchoolAccountPanel key={schoolId} schoolId={schoolId} />}
        <footer className="pt-2 text-center text-xs text-[#536477]">
          Anivex Solution ·{' '}
          <a href="https://anivexsolution.in" target="_blank" rel="noopener noreferrer" className="hover:underline">
            anivexsolution.in
          </a>
        </footer>
      </main>
    </div>
  );
};
