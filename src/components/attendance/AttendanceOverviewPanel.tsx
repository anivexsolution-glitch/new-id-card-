import React, { useMemo } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  Clock,
  FileBarChart2,
  Lock,
  QrCode,
  UserCheck,
  Users,
} from 'lucide-react';
import type { Student } from '../../types';
import type {
  AttendanceConfig,
  AttendanceRecord,
  AttendanceRole,
  AttendanceSession,
  ClassTeacherAssignment,
} from '../../types/attendance';
import {
  buildDailyClassReport,
  getLocalDateKey,
  isWorkingDay,
  normalizeClassSlug,
} from '../../utils/attendanceCore';

interface AttendanceOverviewPanelProps {
  students: Student[];
  records: AttendanceRecord[];
  sessions: AttendanceSession[];
  config: AttendanceConfig;
  operatorRole: AttendanceRole;
  assignments?: ClassTeacherAssignment[];
  schoolName: string;
  isTeacherPortal?: boolean;
  onNavigateSection: (section: 'scanner' | 'roster' | 'teachers' | 'reports' | 'settings') => void;
}

export const AttendanceOverviewPanel: React.FC<AttendanceOverviewPanelProps> = ({
  students,
  records,
  sessions,
  config,
  operatorRole,
  assignments = [],
  schoolName,
  isTeacherPortal = false,
  onNavigateSection,
}) => {
  const todayKey = useMemo(
    () => getLocalDateKey(new Date(), config.timezone),
    [config.timezone]
  );

  const dayInfo = useMemo(() => isWorkingDay(todayKey, config), [todayKey, config]);

  const classRows = useMemo(
    () => buildDailyClassReport(students, records, sessions, todayKey),
    [students, records, sessions, todayKey]
  );

  const totals = useMemo(() => {
    const totalStudents = students.length;
    const todayRecs = records.filter((r) => r.dateKey === todayKey);
    const present = todayRecs.filter((r) => r.status === 'present').length;
    const late = todayRecs.filter((r) => r.status === 'late').length;
    const absent = todayRecs.filter((r) => r.status === 'absent').length;
    const leave = todayRecs.filter((r) => r.status === 'leave').length;
    const notMarked = Math.max(0, totalStudents - todayRecs.length);
    const finalized = classRows.filter((r) => r.sessionStatus === 'finalized').length;
    const attendanceRate =
      totalStudents > 0 ? Math.round(((present + late) / totalStudents) * 1000) / 10 : 0;
    return { totalStudents, present, late, absent, leave, notMarked, finalized, attendanceRate };
  }, [students.length, records, todayKey, classRows]);

  const teacherBySlug = useMemo(() => {
    const map = new Map<string, ClassTeacherAssignment>();
    for (const a of assignments) {
      if (a.status === 'active' || a.status === 'pending') {
        map.set(a.classSlug, a);
      }
    }
    return map;
  }, [assignments]);

  const weekdayLabels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const workingDayText = config.workingDays
    .slice()
    .sort((a, b) => a - b)
    .map((d) => weekdayLabels[d] || '')
    .filter(Boolean)
    .join(', ');

  return (
    <div className="space-y-5">
      {/* KPI Row — Single-layer hairline cards, zero pulsing/decorative clutter */}
      <section aria-label="Today's attendance summary" className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4">
          <p className="text-xs font-medium text-[#75808C]">Present</p>
          <p className="text-2xl font-bold text-[#25845A] font-mono tabular-nums mt-1">
            {totals.present}
          </p>
          <p className="text-[11px] text-[#75808C] mt-1 font-mono tabular-nums">
            {totals.attendanceRate}% incl. late
          </p>
        </div>

        <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4">
          <p className="text-xs font-medium text-[#75808C]">Late</p>
          <p className="text-2xl font-bold text-[#C18A38] font-mono tabular-nums mt-1">
            {totals.late}
          </p>
          <p className="text-[11px] text-[#75808C] mt-1 font-mono tabular-nums">
            After {config.lateCutoffTime}
          </p>
        </div>

        <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4">
          <p className="text-xs font-medium text-[#75808C]">Absent</p>
          <p className="text-2xl font-bold text-[#C44949] font-mono tabular-nums mt-1">
            {totals.absent}
          </p>
          <p className="text-[11px] text-[#75808C] mt-1 font-mono tabular-nums">
            {totals.leave} on leave
          </p>
        </div>

        <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4">
          <p className="text-xs font-medium text-[#75808C]">Not Marked</p>
          <p className="text-2xl font-bold text-[#202B38] font-mono tabular-nums mt-1">
            {totals.notMarked}
          </p>
          <p className="text-[11px] text-[#75808C] mt-1 font-mono tabular-nums">
            of {totals.totalStudents} students
          </p>
        </div>

        <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4 col-span-2 lg:col-span-1">
          <p className="text-xs font-medium text-[#75808C]">Classes Locked</p>
          <p className="text-2xl font-bold text-[#202B38] font-mono tabular-nums mt-1">
            {totals.finalized}
            <span className="text-sm font-normal text-[#75808C]"> / {classRows.length}</span>
          </p>
          <p className="text-[11px] text-[#75808C] mt-1">
            {dayInfo.isWorking ? 'Working day' : dayInfo.reason}
          </p>
        </div>
      </section>

      {/* Quick Actions */}
      <section aria-label="Attendance shortcuts" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigateSection('scanner')}
          className="bg-white border border-[#E3E7EB] hover:border-[#24364B] rounded-[12px] p-4 text-left transition-colors flex items-center justify-between gap-3 min-h-[68px] focus:outline-none focus:ring-2 focus:ring-[#24364B]/30"
        >
          <div className="flex items-center gap-3 min-w-0">
            <QrCode className="w-5 h-5 text-[#24364B] shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#202B38] truncate">QR Gate Scanner</p>
              <p className="text-[11px] text-[#75808C] truncate">Camera, USB, image or manual</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#75808C] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('roster')}
          className="bg-white border border-[#E3E7EB] hover:border-[#24364B] rounded-[12px] p-4 text-left transition-colors flex items-center justify-between gap-3 min-h-[68px] focus:outline-none focus:ring-2 focus:ring-[#24364B]/30"
        >
          <div className="flex items-center gap-3 min-w-0">
            <Users className="w-5 h-5 text-[#24364B] shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#202B38] truncate">Attendance Register</p>
              <p className="text-[11px] text-[#75808C] truncate">Mark status &amp; finalize class</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#75808C] shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onNavigateSection('reports')}
          className="bg-white border border-[#E3E7EB] hover:border-[#24364B] rounded-[12px] p-4 text-left transition-colors flex items-center justify-between gap-3 min-h-[68px] focus:outline-none focus:ring-2 focus:ring-[#24364B]/30"
        >
          <div className="flex items-center gap-3 min-w-0">
            <FileBarChart2 className="w-5 h-5 text-[#24364B] shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#202B38] truncate">Attendance Reports</p>
              <p className="text-[11px] text-[#75808C] truncate">Daily, monthly, print &amp; CSV</p>
            </div>
          </div>
          <ArrowRight className="w-4 h-4 text-[#75808C] shrink-0" />
        </button>

        {!isTeacherPortal && operatorRole === 'admin' ? (
          <button
            type="button"
            onClick={() => onNavigateSection('teachers')}
            className="bg-white border border-[#E3E7EB] hover:border-[#24364B] rounded-[12px] p-4 text-left transition-colors flex items-center justify-between gap-3 min-h-[68px] focus:outline-none focus:ring-2 focus:ring-[#24364B]/30"
          >
            <div className="flex items-center gap-3 min-w-0">
              <UserCheck className="w-5 h-5 text-[#A77C50] shrink-0" />
              <div className="min-w-0">
                <p className="text-[13px] font-semibold text-[#202B38] truncate">Teachers &amp; Classes</p>
                <p className="text-[11px] text-[#75808C] truncate">
                  {assignments.filter((a) => a.status === 'active').length} active assignments
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[#75808C] shrink-0" />
          </button>
        ) : (
          <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4 flex items-center gap-3 min-h-[68px]">
            <Clock className="w-5 h-5 text-[#75808C] shrink-0" />
            <div className="min-w-0">
              <p className="text-[13px] font-semibold text-[#202B38] font-mono tabular-nums truncate">
                {config.entryStartTime} – {config.lateCutoffTime}
              </p>
              <p className="text-[11px] text-[#75808C] truncate">{workingDayText || 'Mon–Sat'}</p>
            </div>
          </div>
        )}
      </section>

      {/* Class Readiness Table */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E3E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#202B38]">
              {isTeacherPortal ? 'Assigned Class Readiness' : 'Class-wise Readiness'}
            </h2>
            <p className="text-[11px] text-[#75808C]">
              {schoolName} · <span className="font-mono tabular-nums">{todayKey}</span> ·{' '}
              {config.timezone}
            </p>
          </div>
          {!isTeacherPortal && operatorRole === 'admin' && (
            <button
              type="button"
              onClick={() => onNavigateSection('settings')}
              className="text-xs font-semibold text-[#24364B] hover:underline self-start sm:self-auto whitespace-nowrap"
            >
              Schedule &amp; Cutoffs
            </button>
          )}
        </div>

        {classRows.length === 0 ? (
          <div className="p-8 text-center space-y-1.5">
            <CalendarCheck className="w-6 h-6 text-[#75808C] mx-auto" />
            <p className="text-sm font-semibold text-[#202B38]">
              {isTeacherPortal ? 'No students synced for your assigned class yet' : 'No students in roster yet'}
            </p>
            <p className="text-xs text-[#75808C] max-w-md mx-auto">
              {isTeacherPortal
                ? 'Ask your school administrator to sync the class teacher roster projection from Teachers & Classes.'
                : 'Add students in The ID Maker module to begin daily attendance tracking.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F5F6F7] border-b border-[#E3E7EB] text-[#75808C] uppercase tracking-[0.04em] text-[10px] font-bold">
                  <th className="py-2.5 px-4">Class / Section</th>
                  {!isTeacherPortal && <th className="py-2.5 px-3">Class Teacher</th>}
                  <th className="py-2.5 px-3 text-right">Students</th>
                  <th className="py-2.5 px-3 text-right">P</th>
                  <th className="py-2.5 px-3 text-right">L</th>
                  <th className="py-2.5 px-3 text-right">A</th>
                  <th className="py-2.5 px-3 text-right">LV</th>
                  <th className="py-2.5 px-3 text-right">NM</th>
                  <th className="py-2.5 px-3 text-right">Rate</th>
                  <th className="py-2.5 px-4 text-right">Session</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB]">
                {classRows.map((row) => {
                  const slug = normalizeClassSlug(row.classKey);
                  const assigned = teacherBySlug.get(slug);
                  return (
                    <tr key={row.classKey} className="hover:bg-[#F5F6F7]/70 transition-colors">
                      <td className="py-2.5 px-4 font-semibold text-[#202B38] whitespace-nowrap">
                        {row.classKey}
                      </td>
                      {!isTeacherPortal && (
                        <td className="py-2.5 px-3 text-[#536477] whitespace-nowrap">
                          {assigned ? (
                            <span>
                              {assigned.teacherName}
                              {assigned.status === 'pending' && (
                                <span className="ml-1.5 text-[10px] text-[#C18A38] font-medium">
                                  (pending)
                                </span>
                              )}
                            </span>
                          ) : (
                            <span className="text-[#75808C]">Unassigned</span>
                          )}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#202B38]">
                        {row.totalStudents}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#25845A] font-medium">
                        {row.present}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C18A38] font-medium">
                        {row.late}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#C44949] font-medium">
                        {row.absent}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#536477]">
                        {row.leave}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#75808C]">
                        {row.notMarked}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#202B38]">
                        {row.attendanceRatePct}%
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {row.sessionStatus === 'finalized' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#25845A]">
                            <Lock className="w-3 h-3" />
                            <span>Finalized</span>
                          </span>
                        ) : (
                          <span className="text-[11px] font-medium text-[#75808C]">Open</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
