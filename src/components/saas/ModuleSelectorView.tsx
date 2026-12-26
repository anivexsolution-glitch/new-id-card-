import React, {useState} from 'react';
import { SchoolAccountPanel } from './PlatformOperationsPanel';
import {
  ArrowRight,
  CalendarCheck,
  CreditCard,
  Lock,
  LogOut,
} from 'lucide-react';
import type { ActiveModule, SchoolEnabledModules } from '../../types/saas';

interface ModuleSelectorViewProps {
  schoolName: string;
  schoolId?: string;
  legacySchoolCode?: string;
  onEnrollLegacy?: (code:string)=>Promise<void>;
  schoolLogoUrl?: string;
  userEmail?: string | null;
  enabledModules?: SchoolEnabledModules;
  onSelectModule: (module: Exclude<ActiveModule, 'none'>) => void;
  onLogout: () => void;
}

/**
 * Full-screen clean Module Selector shell shown after School Admin login.
 *
 * STRICT OWNER REQUIREMENT:
 *   - NO sidebar
 *   - NO topbar / header bar / breadcrumb
 *   - NO mixed stats / KPIs / other module content
 *   - TWO large primary cards ONLY: The ID Maker (first) and Student Attendance (second)
 *   - Subtle school context + discreet Sign out action only
 */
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
  const [enrollOpen,setEnrollOpen]=useState(false);
  const [enrollCode,setEnrollCode]=useState(legacySchoolCode);
  const [enrollBusy,setEnrollBusy]=useState(false);
  const [enrollError,setEnrollError]=useState('');
  const idMakerEnabled = enabledModules.idMaker !== false;
  const attendanceEnabled = enabledModules.attendance !== false;

  return (
    <div className="min-h-screen bg-[#F5F6F7] flex flex-col justify-center items-center px-4 py-10 sm:px-6 text-[#202B38]">
      <div className="w-full max-w-[820px] space-y-8">
        {/* Subtle School Context (NOT a topbar or navbar) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-[#24364B] border border-[#E3E7EB] flex items-center justify-center shrink-0 overflow-hidden">
              {schoolLogoUrl ? (
                <img
                  src={schoolLogoUrl}
                  alt={schoolName}
                  className="w-full h-full object-contain bg-white p-1"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <CreditCard className="w-5 h-5 text-[#A77C50]" />
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold tracking-tight text-[#202B38] truncate">
                {schoolName || 'School Workspace'}
              </p>
              <p className="text-xs text-[#75808C] truncate">
                Choose a module to open{userEmail ? ` · ${userEmail}` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="self-start sm:self-center inline-flex items-center gap-1.5 text-xs font-semibold text-[#75808C] hover:text-[#C44949] transition-colors cursor-pointer px-2 py-1.5 rounded-lg"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>

        {/* EXACTLY Two Large Module Cards — The ID Maker FIRST, Student Attendance SECOND */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
          {/* Card 1: The ID Maker */}
          <button
            type="button"
            disabled={!idMakerEnabled}
            onClick={() => idMakerEnabled && onSelectModule('id_maker')}
            className={`group text-left rounded-[16px] border p-7 sm:p-8 flex flex-col justify-between min-h-[240px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24364B] focus-visible:ring-offset-2 ${
              idMakerEnabled
                ? 'bg-white border-[#E3E7EB] hover:border-[#24364B] cursor-pointer'
                : 'bg-[#F0F2F4] border-[#E3E7EB] opacity-70 cursor-not-allowed'
            }`}
          >
            <div className="space-y-5">
              <div className="w-14 h-14 rounded-[12px] bg-[#24364B] text-[#E5C192] flex items-center justify-center">
                {idMakerEnabled ? (
                  <CreditCard className="w-7 h-7" />
                ) : (
                  <Lock className="w-6 h-6" />
                )}
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#202B38]">
                  The ID Maker
                </h1>
                <p className="text-sm text-[#536477] mt-2 leading-relaxed">
                  Student records, 30 ID card templates, studio editor, bulk Excel import, and
                  duplex A4/PVC printing.
                </p>
              </div>
            </div>

            <div className="pt-6 flex items-center justify-between text-sm font-bold text-[#24364B]">
              <span>{idMakerEnabled ? 'Open ID Maker' : 'Disabled by platform'}</span>
              {idMakerEnabled && (
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              )}
            </div>
          </button>

          {/* Card 2: Student Attendance */}
          <button
            type="button"
            disabled={!attendanceEnabled}
            onClick={() => attendanceEnabled && onSelectModule('attendance')}
            className={`group text-left rounded-[16px] border p-7 sm:p-8 flex flex-col justify-between min-h-[240px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#25845A] focus-visible:ring-offset-2 ${
              attendanceEnabled
                ? 'bg-white border-[#E3E7EB] hover:border-[#25845A] cursor-pointer'
                : 'bg-[#F0F2F4] border-[#E3E7EB] opacity-70 cursor-not-allowed'
            }`}
          >
            <div className="space-y-5">
              <div className="w-14 h-14 rounded-[12px] bg-[#25845A]/12 text-[#25845A] flex items-center justify-center">
                {attendanceEnabled ? (
                  <CalendarCheck className="w-7 h-7" />
                ) : (
                  <Lock className="w-6 h-6" />
                )}
              </div>
              <div>
                <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#202B38]">
                  Student Attendance
                </h2>
                <p className="text-sm text-[#536477] mt-2 leading-relaxed">
                  QR gate scanner, daily class register, teacher approvals &amp; assignments, and
                  attendance reports.
                </p>
              </div>
            </div>

            <div className="pt-6 flex items-center justify-between text-sm font-bold text-[#25845A]">
              <span>{attendanceEnabled ? 'Open Attendance' : 'Disabled by platform'}</span>
              {attendanceEnabled && (
                <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
              )}
            </div>
          </button>
        </div>
        {onEnrollLegacy && <section className="bg-white border border-[#E3E7EB] rounded-xl p-4 space-y-3"><p className="text-sm font-semibold">Connect existing school to platform directory</p><p className="text-xs text-[#75808C]">Preserves the existing account, student records and templates. Enables school billing and unique-code joins.</p>{enrollOpen?<form className="space-y-2" onSubmit={async e=>{e.preventDefault();setEnrollBusy(true);setEnrollError('');try{await onEnrollLegacy(enrollCode)}catch(err){setEnrollError(err instanceof Error?err.message:'Could not enroll school.')}finally{setEnrollBusy(false)}}}><label htmlFor="legacy-code" className="text-xs font-semibold">Existing unique school code</label><input id="legacy-code" required minLength={3} maxLength={40} value={enrollCode} onChange={e=>setEnrollCode(e.target.value)} className="w-full border rounded-lg px-3 py-2 text-sm"/>{enrollError&&<p role="alert" className="text-xs text-red-700">{enrollError}</p>}<button disabled={enrollBusy} className="bg-[#24364B] text-white rounded-lg px-3 py-2 text-sm">Confirm enrollment</button></form>:<button type="button" onClick={()=>setEnrollOpen(true)} className="text-sm underline">Enroll existing workspace</button>}</section>}
        {schoolId && <SchoolAccountPanel key={schoolId} schoolId={schoolId} />}
      </div>
    </div>
  );
};
