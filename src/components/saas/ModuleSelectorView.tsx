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
      tone: 'navy',
    },
    {
      id: 'attendance' as const,
      title: 'Student Attendance',
      description: 'Scan QR cards, manage class registers, assign teachers and review reports.',
      icon: CalendarCheck,
      enabled: enabledModules.attendance !== false,
      action: 'Open Attendance',
      tone: 'green',
    },
  ];

  return (
    <div className="school-portal-shell bg-[#F5F6F7] px-3.5 sm:px-6 py-5 sm:py-12 text-[#202B38]">
      <main className="mx-auto w-full max-w-[880px] min-w-0 space-y-4 sm:space-y-6">
        <section aria-label="School workspace" className="flex items-start justify-between gap-3 min-w-0">
          <div className="flex gap-3 min-w-0 flex-1">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-[#24364B] flex items-center justify-center shrink-0 overflow-hidden">
              {schoolLogoUrl ? (
                <img src={schoolLogoUrl} alt="" className="w-full h-full object-contain bg-white p-1" referrerPolicy="no-referrer" />
              ) : <Building2 aria-hidden="true" className="w-6 h-6 text-white" />}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[#536477]">ScholarCard Pro · School workspace</p>
              <h1 className="text-lg sm:text-2xl font-semibold leading-snug break-words">{schoolName || 'Your school'}</h1>
              {userEmail && <p className="text-xs text-[#536477] break-all">{userEmail}</p>}
            </div>
          </div>
          <button type="button" onClick={onLogout}
            className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium text-[#536477] hover:text-[#C44949] px-2 sm:px-3 rounded-lg border border-[#E3E7EB] bg-white">
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </section>

        <div>
          <h2 className="text-xl sm:text-2xl font-semibold leading-tight">Choose your module</h2>
          <p className="mt-1 text-sm text-[#536477]">Open a dedicated workspace for the task you need.</p>
        </div>

        <section aria-label="Available modules" className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-4">
          {modules.map(({ id, title, description, icon: Icon, enabled, action, tone }) => (
            <button key={id} type="button" disabled={!enabled}
              onClick={() => enabled && onSelectModule(id)}
              className={`group min-w-0 w-full text-left rounded-2xl border p-4 sm:p-6 flex flex-col gap-4 md:min-h-[215px] justify-between transition-colors ${enabled
                ? 'bg-white border-[#DDE3E8] hover:border-[#648275] hover:shadow-sm cursor-pointer'
                : 'bg-[#F0F2F4] border-[#E3E7EB] cursor-not-allowed'}`}>
              <div className="flex items-start gap-3 sm:gap-4 min-w-0">
                <div className={`w-12 h-12 rounded-xl shrink-0 flex items-center justify-center ${!enabled ? 'bg-[#E3E7EB] text-[#536477]' : tone === 'green' ? 'bg-[#E4F2EB] text-[#25845A]' : 'bg-[#24364B] text-white'}`}>
                  {enabled ? <Icon className="w-6 h-6" aria-hidden="true" /> : <Lock className="w-5 h-5" aria-hidden="true" />}
                </div>
                <div className="flex-1 min-w-0">
                  <h2 className="text-lg sm:text-xl font-semibold leading-snug break-words">{title}</h2>
                  <p className="text-sm mt-1.5 leading-relaxed text-[#536477] break-words">{description}</p>
                </div>
              </div>
              <div className={`flex items-center justify-between gap-2 min-w-0 border-t border-[#E3E7EB] pt-3 text-sm font-semibold ${!enabled ? 'text-[#536477]' : tone === 'green' ? 'text-[#25845A]' : 'text-[#24364B]'}`}>
                <span>{enabled ? action : 'Disabled by platform'}</span>
                {enabled ? <ArrowRight className="w-4 h-4 shrink-0 transition-transform group-hover:translate-x-1" aria-hidden="true" /> : <Lock className="w-4 h-4 text-[#75808C]" aria-hidden="true" />}
              </div>
            </button>
          ))}
        </section>

        {onEnrollLegacy && (
          <section className="bg-white border border-[#E3E7EB] rounded-xl p-4 space-y-3 min-w-0">
            <h3 className="text-base font-semibold">Connect existing school to platform directory</h3>
            <p className="text-sm text-[#536477]">Preserves the existing account, student records and templates. Enables school billing and unique-code joins.</p>
            {enrollOpen ? (
              <form className="space-y-3" onSubmit={async e => {
                e.preventDefault();
                setEnrollBusy(true);
                setEnrollError('');
                try { await onEnrollLegacy(enrollCode); }
                catch (err) { setEnrollError(err instanceof Error ? err.message : 'Could not enroll school.'); }
                finally { setEnrollBusy(false); }
              }}>
                <label htmlFor="legacy-code" className="block text-sm font-medium">Existing unique school code</label>
                <input id="legacy-code" required minLength={3} maxLength={40} value={enrollCode}
                  onChange={e => setEnrollCode(e.target.value)}
                  className="w-full min-h-[44px] border border-[#E3E7EB] rounded-lg px-3 py-2 text-base ui-code" />
                {enrollError && <p role="alert" className="text-sm text-red-700 break-words">{enrollError}</p>}
                <div className="flex flex-wrap gap-2">
                  <button disabled={enrollBusy} className="min-h-[44px] bg-[#24364B] text-white rounded-lg px-4 py-2 text-sm font-semibold disabled:opacity-50">
                    {enrollBusy ? 'Enrolling…' : 'Confirm enrollment'}
                  </button>
                  <button type="button" disabled={enrollBusy} onClick={() => {setEnrollOpen(false); setEnrollError('');}}
                    className="min-h-[44px] px-4 py-2 text-sm text-[#536477] border rounded-lg">Cancel</button>
                </div>
              </form>
            ) : (
              <button type="button" onClick={() => setEnrollOpen(true)} className="min-h-[44px] text-sm font-semibold text-[#24364B] underline">Enroll existing workspace</button>
            )}
          </section>
        )}
        {schoolId && <SchoolBillingBanners schoolId={schoolId} />}
        {schoolId && <SchoolAccountPanel key={schoolId} schoolId={schoolId} />}
        <footer className="text-center text-xs text-[#536477] pt-2">Anivex Solution · <a href="https://anivexsolution.in" target="_blank" rel="noopener noreferrer" className="hover:underline">anivexsolution.in</a></footer>
      </main>
    </div>
  );
};
