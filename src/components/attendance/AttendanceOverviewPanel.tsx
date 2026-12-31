import React, { useMemo } from 'react';
import { CalendarCheck, Lock } from 'lucide-react';
import type { Student } from '../../types';
import type {
  AttendanceConfig,
  AttendanceRecord,
  AttendanceRole,
  AttendanceSession,
  ClassTeacherAssignment,
} from '../../types/attendance';
import {
  attendanceDayStatusLabel,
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
  onNavigateSection?: (section: 'scanner' | 'roster' | 'teachers' | 'reports' | 'settings') => void;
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

  return (
    <div className="attendance-overview min-w-0 space-y-4">
      {/* KPI Row — Single-layer hairline cards, zero pulsing/decorative clutter */}
      <section aria-label="Today's attendance summary" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        <div className="admin-kpi">
          <p className="admin-kpi-label">Present</p>
          <p className="admin-kpi-value" style={{ color: 'var(--admin-success)' }}>
            {totals.present}
          </p>
          <p className="admin-kpi-hint">
            {totals.attendanceRate}% incl. late
          </p>
        </div>

        <div className="admin-kpi">
          <p className="admin-kpi-label">Late</p>
          <p className="admin-kpi-value" style={{ color: 'var(--admin-warning)' }}>
            {totals.late}
          </p>
          <p className="admin-kpi-hint">
            After {config.lateCutoffTime}
          </p>
        </div>

        <div className="admin-kpi">
          <p className="admin-kpi-label">Absent</p>
          <p className="admin-kpi-value" style={{ color: 'var(--admin-danger)' }}>
            {totals.absent}
          </p>
          <p className="admin-kpi-hint">
            {totals.leave} on leave
          </p>
        </div>

        <div className="admin-kpi">
          <p className="admin-kpi-label">Pending</p>
          <p className="admin-kpi-value">
            {totals.notMarked}
          </p>
          <p className="admin-kpi-hint">
            of {totals.totalStudents} students
          </p>
        </div>

        <div className="admin-kpi col-span-2 lg:col-span-1">
          <p className="admin-kpi-label">Classes locked</p>
          <p className="admin-kpi-value">
            {totals.finalized}
            <span className="text-sm font-normal text-[var(--admin-text-muted)]"> / {classRows.length}</span>
          </p>
          <p className="admin-kpi-hint">
            {attendanceDayStatusLabel(dayInfo)}
          </p>
        </div>
      </section>

      {classRows.length > 0 && (
        <section className="admin-card p-4">
          <h2 className="text-sm font-semibold mb-3">Class-wise attendance</h2>
          <div className="flex items-end gap-2 h-36 overflow-x-auto pb-1">
            {classRows.map((row) => {
              const max = Math.max(1, ...classRows.map((r) => r.totalStudents));
              return (
                <div key={row.classKey} className="flex-1 min-w-[42px] flex flex-col items-center gap-1">
                  <div className="w-full flex items-end justify-center gap-1 h-24">
                    <div className="w-2.5 rounded-t-md bg-[#8b919a]" style={{ height: `${Math.max(8, ((row.present + row.late) / max) * 100)}%` }} title={`${row.present + row.late} present`} />
                    <div className="w-2.5 rounded-t-md bg-[#c5c9d1]" style={{ height: `${Math.max(8, ((row.notMarked + row.absent) / max) * 100)}%` }} title={`${row.notMarked} pending`} />
                  </div>
                  <span className="admin-pill">{row.attendanceRatePct}%</span>
                  <span className="text-[10px] text-[var(--admin-text-muted)] truncate max-w-full">{row.classKey}</span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {dayInfo.isHoliday && (
        <div className="bg-[#FDF8EE] border border-[#EED6A5] rounded-[10px] px-4 py-2.5 text-xs text-[#8A5D1B]" role="status">
          <strong>Holiday · {dayInfo.calendarLabel || dayInfo.reason}:</strong> Today is a declared holiday. Auto-absent backup skips this date.
        </div>
      )}
      {(dayInfo.calendarType === 'exam' || dayInfo.calendarType === 'half_day') && (
        <div className="bg-[#EEF5FF] border border-[#C9DEFF] rounded-[10px] px-4 py-2.5 text-xs text-[#1D4E89]" role="status">
          <strong>{dayInfo.calendarType === 'exam' ? 'Exam' : 'Half-Day'} · {dayInfo.calendarLabel}:</strong> Attendance can still be taken normally today.
        </div>
      )}

      {/* Class Readiness Table */}
      <section className="admin-card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E3E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[#202B38]">
              {isTeacherPortal ? 'Assigned Class Readiness' : 'Class-wise Readiness'}
            </h2>
            <p className="text-[11px] text-[#75808C]">
              {schoolName} · <span className="tabular-nums">{todayKey}</span> ·{' '}
              {config.timezone}
            </p>
          </div>
          {!isTeacherPortal && operatorRole === 'admin' && (
            <p className="text-[11px] text-[#75808C] self-start sm:self-auto whitespace-nowrap">
              Entry {config.entryStartTime} · Late after {config.lateCutoffTime}
            </p>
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
                ? 'Ask your school admin to assign your class.'
                : 'Add students in The ID Maker to start attendance.'}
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
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#202B38]">
                        {row.totalStudents}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#25845A] font-medium">
                        {row.present}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#C18A38] font-medium">
                        {row.late}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#C44949] font-medium">
                        {row.absent}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#536477]">
                        {row.leave}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums text-[#75808C]">
                        {row.notMarked}
                      </td>
                      <td className="py-2.5 px-3 text-right tabular-nums font-semibold text-[#202B38]">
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
