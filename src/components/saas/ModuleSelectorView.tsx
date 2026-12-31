import React, { useEffect, useState } from 'react';
import { SchoolAccountPanel } from './PlatformOperationsPanel';
import { SchoolBillingBanners } from './SchoolBillingBanners';
import { ArrowRight, Building2, CalendarCheck, CreditCard, Lock, LogOut, Moon, Sun } from 'lucide-react';
import { persistTextScale, readStoredTextScale } from '../../adminTheme';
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
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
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
  theme = 'light',
  onToggleTheme,
}) => {
  const [enrollOpen, setEnrollOpen] = useState(false);
  const [textScale, setTextScale] = useState<number>(() => readStoredTextScale());
  useEffect(() => { persistTextScale(textScale); }, [textScale]);
  const [enrollCode, setEnrollCode] = useState(legacySchoolCode);
  const [enrollBusy, setEnrollBusy] = useState(false);
  const [enrollError, setEnrollError] = useState('');
  const modules = [
    {
      id: 'id_maker' as const,
      title: 'The ID Maker',
      description: 'Students, ID cards, import, and print.',
      icon: CreditCard,
      enabled: enabledModules.idMaker !== false,
      action: 'Open ID Maker',
      tone: 'navy',
    },
    {
      id: 'attendance' as const,
      title: 'Student Attendance',
      description: 'QR attendance, registers, teachers, and reports.',
      icon: CalendarCheck,
      enabled: enabledModules.attendance !== false,
      action: 'Open Attendance',
      tone: 'green',
    },
  ];

  return (
    <div className="school-portal-shell admin-portal px-3.5 sm:px-6 py-5 sm:py-12">
      <main className="mx-auto w-full max-w-[880px] min-w-0 space-y-4 sm:space-y-6">
        <section aria-label="School workspace" className="flex items-start justify-between gap-3 min-w-0">
          <div className="flex gap-3 min-w-0 flex-1">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-xl bg-[#24364B] flex items-center justify-center shrink-0 overflow-hidden">
              {schoolLogoUrl ? (
                <img src={schoolLogoUrl} alt="" className="w-full h-full object-contain bg-white p-1" referrerPolicy="no-referrer" />
              ) : <Building2 aria-hidden="true" className="w-6 h-6 text-white" />}
            </div>
            <div className="min-w-0">
              <p className="text-xs font-medium text-[var(--admin-text-secondary)]">ScholarCard Pro</p>
              <h1 className="text-lg sm:text-2xl font-semibold leading-snug break-words">{schoolName || 'Your school'}</h1>
              {userEmail && <p className="text-xs text-[var(--admin-text-secondary)] break-all">{userEmail}</p>}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
          <div role="group" aria-label="Text size controls" className="inline-flex items-center h-9 rounded-lg bg-[var(--admin-hover)] overflow-hidden">
            <button type="button" onClick={() => setTextScale((s) => Math.max(85, s - 5))} disabled={textScale <= 85} aria-label="Decrease text size" className="h-full min-w-[36px] px-2 text-sm font-semibold disabled:opacity-40">A-</button>
            <button type="button" onClick={() => setTextScale((s) => Math.min(125, s + 5))} disabled={textScale >= 125} aria-label="Increase text size" className="h-full min-w-[36px] px-2 text-sm font-semibold disabled:opacity-40">A+</button>
          </div>
          {onToggleTheme && (
            <button type="button" onClick={onToggleTheme} aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} className="admin-icon-btn">
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          )}
          <button type="button" onClick={onLogout}
            className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 text-sm font-medium px-2 sm:px-3 rounded-lg">
            <LogOut className="w-4 h-4" aria-hidden="true" />
            <span>Sign out</span>
          </button>
          </div>
        </section>

        <div>
          <h2 className="text-xl sm:text-2xl font-semibold leading-tight">Choose a module</h2>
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
            <p className="text-sm text-[var(--admin-text-secondary)]">Keeps existing records and enables billing.</p>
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
        <footer className="text-center text-xs text-[var(--admin-text-secondary)] pt-2">Developed by Anivex Solution</footer>
      </main>
    </div>
  );
};
