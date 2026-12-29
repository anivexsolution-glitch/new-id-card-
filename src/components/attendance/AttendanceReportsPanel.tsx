import { TEACHER_ANDROID } from '../../teacherAndroid';
import React, { useMemo, useState } from 'react';
import { Download, Printer, Search } from 'lucide-react';
import type { Student } from '../../types';
import type {
  AttendanceConfig,
  AttendanceRecord,
  AttendanceSession,
} from '../../types/attendance';
import {
  buildCsvDocument,
  buildDailyClassReport,
  buildDailyStudentReport,
  buildMonthlyClassReport,
  buildMonthlyStudentReport,
  getLocalDateKey,
  parseClassSection,
} from '../../utils/attendanceCore';
import {
  buildMonthlyAttendanceMatrix,
  formatAttendanceMatrixMonthLabel,
  renderAttendanceMatrixHtml,
} from '../../utils/attendanceMatrix';
import { printAttendanceMatrixHtml } from '../../utils/attendanceMatrixPrint';
import { TeacherClassReportCards, TeacherStudentReportCards } from './TeacherReportCards';
import { TeacherStudentDetailModal } from './TeacherStudentDetailModal';

interface AttendanceReportsPanelProps {
  students: Student[];
  records: AttendanceRecord[];
  sessions: AttendanceSession[];
  config: AttendanceConfig;
  schoolName: string;
  teacherLayout?: boolean;
}

type ReportTab = 'daily_class' | 'daily_student' | 'monthly_student' | 'monthly_class';

function triggerCsvDownload(fileName: string, csvText: string) {
  const blob = new Blob(['\uFEFF' + csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', fileName);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const AttendanceReportsPanel: React.FC<AttendanceReportsPanelProps> = ({
  students,
  records,
  sessions,
  config,
  schoolName,
  teacherLayout = false,
}) => {
  const todayKey = useMemo(
    () => getLocalDateKey(new Date(), config.timezone),
    [config.timezone]
  );
  const [reportTab, setReportTab] = useState<ReportTab>('daily_class');
  const [dateKey, setDateKey] = useState<string>(todayKey);
  const [yearMonth, setYearMonth] = useState<string>(todayKey.slice(0, 7));
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [matrixHtml, setMatrixHtml] = useState<string>('');

  const classOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of students) set.add(parseClassSection(s.classGrade).classKey);
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [students]);

  const dailyClassRows = useMemo(
    () =>
      buildDailyClassReport(students, records, sessions, dateKey).filter((r) =>
        classFilter === 'ALL' ? true : r.classKey === classFilter
      ),
    [students, records, sessions, dateKey, classFilter]
  );

  const dailyStudentRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return buildDailyStudentReport(students, records, dateKey, classFilter).filter((r) =>
      !q
        ? true
        : r.name.toLowerCase().includes(q) ||
          r.rollNo.toLowerCase().includes(q) ||
          r.classKey.toLowerCase().includes(q)
    );
  }, [students, records, dateKey, classFilter, searchQuery]);

  const monthlyStudentRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return buildMonthlyStudentReport(students, records, yearMonth, config, classFilter).filter(
      (r) =>
        !q
          ? true
          : r.name.toLowerCase().includes(q) ||
            r.rollNo.toLowerCase().includes(q) ||
            r.classKey.toLowerCase().includes(q)
    );
  }, [students, records, yearMonth, config, classFilter, searchQuery]);

  const monthlyClassRows = useMemo(
    () =>
      buildMonthlyClassReport(
        buildMonthlyStudentReport(students, records, yearMonth, config, classFilter)
      ),
    [students, records, yearMonth, config, classFilter]
  );

  const handleExportCsv = () => {
    if (reportTab === 'daily_class') {
      const csv = buildCsvDocument(
        ['Class', 'Total', 'Present', 'Late', 'Absent', 'Leave', 'Not Marked', 'Rate %', 'Session'],
        dailyClassRows.map((r) => [
          r.classKey,
          r.totalStudents,
          r.present,
          r.late,
          r.absent,
          r.leave,
          r.notMarked,
          r.attendanceRatePct,
          r.sessionStatus,
        ])
      );
      triggerCsvDownload(`attendance_daily_classes_${dateKey}.csv`, csv);
    } else if (reportTab === 'daily_student') {
      const csv = buildCsvDocument(
        ['Roll', 'Student Name', 'Class', 'Status', 'Time', 'Source', 'Corrected', 'Note'],
        dailyStudentRows.map((r) => [
          r.rollNo,
          r.name,
          r.classKey,
          r.status,
          r.markedTimeLocal,
          r.source,
          r.isCorrected ? 'Yes' : 'No',
          r.note,
        ])
      );
      triggerCsvDownload(`attendance_daily_students_${dateKey}.csv`, csv);
    } else if (reportTab === 'monthly_student') {
      const csv = buildCsvDocument(
        ['Roll', 'Student Name', 'Class', 'Working Days', 'Present', 'Late', 'Absent', 'Leave', 'Not Marked', 'Rate %'],
        monthlyStudentRows.map((r) => [
          r.rollNo,
          r.name,
          r.classKey,
          r.workingDaysCount,
          r.present,
          r.late,
          r.absent,
          r.leave,
          r.notMarked,
          r.attendanceRatePct,
        ])
      );
      triggerCsvDownload(`attendance_monthly_students_${yearMonth}.csv`, csv);
    } else {
      const csv = buildCsvDocument(
        ['Class', 'Students', 'Working Days', 'Present Total', 'Late Total', 'Absent Total', 'Leave Total', 'Avg Rate %'],
        monthlyClassRows.map((r) => [
          r.classKey,
          r.studentCount,
          r.workingDaysCount,
          r.presentTotal,
          r.lateTotal,
          r.absentTotal,
          r.leaveTotal,
          r.averageAttendancePct,
        ])
      );
      triggerCsvDownload(`attendance_monthly_classes_${yearMonth}.csv`, csv);
    }
  };

  const handlePrint = () => {
    document.body.classList.add('print-attendance-report');
    const existing = document.querySelector('style[data-attendance-print-page]');
    existing?.remove();
    const pageStyle = document.createElement('style');
    pageStyle.setAttribute('data-attendance-print-page', '1');
    pageStyle.textContent = '@media print { @page { size: A4 landscape; margin: 8mm; } }';
    document.head.appendChild(pageStyle);
    const cleanup = () => {
      document.body.classList.remove('print-attendance-report');
      pageStyle.remove();
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.focus();
    window.print();
    window.setTimeout(cleanup, 1500);
  };

  const handleDownloadAttendanceMatrix = () => {
    const matrix = buildMonthlyAttendanceMatrix({
      students,
      records,
      config,
      yearMonth,
      classKeyFilter: classFilter,
      schoolName,
      todayKey,
    });
    const html = renderAttendanceMatrixHtml(matrix);
    const jobName = `Attendance Matrix ${formatAttendanceMatrixMonthLabel(yearMonth)}${classFilter !== 'ALL' ? ` ${classFilter}` : ''}`;
    setMatrixHtml(html);
    printAttendanceMatrixHtml(html, jobName);
  };

  const isMonthly = reportTab === 'monthly_student' || reportTab === 'monthly_class';
  const byStudent = reportTab === 'daily_student' || reportTab === 'monthly_student';
  const summary = dailyClassRows[0];
  const presentShare = summary && summary.totalStudents ? (summary.present / summary.totalStudents) * 100 : 0;
  const lateShare = summary && summary.totalStudents ? (summary.late / summary.totalStudents) * 100 : 0;
  const absentShare = summary && summary.totalStudents ? ((summary.absent + summary.notMarked) / summary.totalStudents) * 100 : 0;
  const openStudentDetail = (studentId: string) => {
    const match = students.find((student) => student.id === studentId) || null;
    setSelectedStudent(match);
  };

  return (
    <div className={'attendance-reports min-w-0 space-y-4' + (teacherLayout ? ' teacher-reports' : '')}>
      {/* Sub-tabs & Export Bar */}
      <div className="no-print bg-white border border-[#E3E7EB] rounded-[12px] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {teacherLayout ? (
            <div className="grid gap-2 w-full">
              <div className="teacher-report-segment" role="group" aria-label="Report period">
                <button type="button" aria-pressed={!isMonthly} onClick={() => setReportTab(byStudent ? 'daily_student' : 'daily_class')}>Daily</button>
                <button type="button" aria-pressed={isMonthly} onClick={() => setReportTab(byStudent ? 'monthly_student' : 'monthly_class')}>Monthly</button>
              </div>
              <div className="teacher-report-segment" role="group" aria-label="Report grouping">
                <button type="button" aria-pressed={!byStudent} onClick={() => setReportTab(isMonthly ? 'monthly_class' : 'daily_class')}>By Class</button>
                <button type="button" aria-pressed={byStudent} aria-label="Daily Student" onClick={() => setReportTab(isMonthly ? 'monthly_student' : 'daily_student')}>By Student</button>
              </div>
            </div>
          ) : (
          <div className="grid grid-cols-2 w-full sm:w-auto sm:flex sm:flex-wrap items-center gap-1 border-b sm:border-b-0 border-[#E3E7EB] pb-2 sm:pb-0">
            {(
              [
                ['daily_class', 'Daily Class'],
                ['daily_student', 'Daily Student'],
                ['monthly_student', 'Monthly Student'],
                ['monthly_class', 'Monthly Class'],
              ] as [ReportTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setReportTab(id)}
                aria-pressed={reportTab === id}
                className={`h-8 px-3 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                  reportTab === id
                    ? 'bg-[#24364B] text-white'
                    : 'text-[#536477] hover:bg-[#F0F2F4] hover:text-[#202B38]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          )}

          <div className={'attendance-report-exports grid w-full sm:w-auto sm:flex items-center gap-2 min-w-0 ' + (TEACHER_ANDROID ? 'grid-cols-1' : 'grid-cols-2')}>
            {!TEACHER_ANDROID && (
              <>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-[#24364B] bg-white border border-[#E3E7EB] hover:bg-[#F5F6F7] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrint}
                  className="inline-flex items-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>Print Report</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={handleDownloadAttendanceMatrix}
              className="inline-flex items-center justify-center gap-1.5 h-8 px-3 text-xs font-semibold text-white bg-[#1E293B] hover:bg-[#334155] rounded-lg transition-colors whitespace-nowrap shrink-0 col-span-2 sm:col-span-1"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Download Attendance Matrix</span>
            </button>
          </div>
        </div>

        <div className="attendance-filters flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#E3E7EB]">
          {isMonthly ? (
            <input
              type="month"
              value={yearMonth}
              onChange={(e) => setYearMonth(e.target.value)}
              aria-label="Report month"
              className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
            />
          ) : (
            <>
              <input
                type="date"
                value={dateKey}
                onChange={(e) => {
                  setDateKey(e.target.value);
                  if (/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) setYearMonth(e.target.value.slice(0, 7));
                }}
                aria-label="Report date"
                className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
              />
              <input
                type="month"
                value={yearMonth}
                onChange={(e) => setYearMonth(e.target.value)}
                aria-label="Attendance matrix month"
                className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
              />
            </>
          )}

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter report by class"
            className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
          >
            <option value="ALL">All Classes ({classOptions.length})</option>
            {classOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          {(reportTab === 'daily_student' || reportTab === 'monthly_student') && (
            <div className="relative flex-1 sm:flex-none sm:w-52 min-w-[160px]">
              <Search className="w-3.5 h-3.5 text-[#75808C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search student or roll..."
                aria-label="Search student or roll"
                className="w-full h-9 pl-8 pr-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:bg-white focus:border-[#24364B]"
              />
            </div>
          )}
        </div>
      </div>

      {/* Printable Report Surface */}
      <div className="attendance-report-print attendance-report-landscape bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
        {teacherLayout && reportTab === 'daily_class' && summary && (
          <div className="px-5 pt-4">
            <div className="grid grid-cols-4 gap-2 text-center">
              <div><strong className="block text-lg">{summary.totalStudents}</strong><span className="text-[11px] text-[#8E8E93]">Total</span></div>
              <div><strong className="block text-lg">{summary.present}</strong><span className="text-[11px] text-[#8E8E93]">Present</span></div>
              <div><strong className="block text-lg">{summary.late}</strong><span className="text-[11px] text-[#8E8E93]">Late</span></div>
              <div><strong className="block text-lg">{summary.absent}</strong><span className="text-[11px] text-[#8E8E93]">Absent</span></div>
            </div>
            <div className="teacher-report-bar" aria-hidden="true">
              <span style={{ width: presentShare + '%' }} />
              <span style={{ width: lateShare + '%' }} />
              <span style={{ width: absentShare + '%' }} />
            </div>
          </div>
        )}
        <div className="px-5 py-4 border-b border-[#E3E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-[#202B38]">
              {schoolName} —{' '}
              {reportTab === 'daily_class'
                ? 'Daily Class Summary'
                : reportTab === 'daily_student'
                ? 'Daily Student Attendance Log'
                : reportTab === 'monthly_student'
                ? 'Monthly Student Report'
                : 'Monthly Class Summary'}
            </h3>
            <p className="text-[11px] text-[#75808C] tabular-nums">
              Period: {isMonthly ? yearMonth : dateKey} · Timezone: {config.timezone} · Class:{' '}
              {classFilter}
            </p>
          </div>
          <span className="text-[11px] text-[#75808C]">
            Leave excluded from monthly denominator
          </span>
        </div>

        {teacherLayout && (
          <div className="teacher-report-table-wrap no-print">
            {byStudent ? (
              <TeacherStudentReportCards
                dailyRows={dailyStudentRows}
                monthlyRows={monthlyStudentRows}
                monthly={isMonthly}
                onSelectStudent={openStudentDetail}
              />
            ) : (
              <TeacherClassReportCards
                dailyRows={dailyClassRows}
                monthlyRows={monthlyClassRows}
                monthly={isMonthly}
              />
            )}
          </div>
        )}
        {!teacherLayout && <p className="attendance-scroll-hint no-print">Swipe horizontally to see all report columns.</p>}
        <div className={'overflow-x-auto' + (teacherLayout ? ' teacher-report-print-table' : '')} tabIndex={0} role="region" aria-label="Attendance report table">
          {reportTab === 'daily_class' && (
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#E3E7EB] bg-[#F5F6F7] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4 text-right">Total</th>
                  <th className="py-2.5 px-4 text-right">Present</th>
                  <th className="py-2.5 px-4 text-right">Late</th>
                  <th className="py-2.5 px-4 text-right">Absent</th>
                  <th className="py-2.5 px-4 text-right">Leave</th>
                  <th className="py-2.5 px-4 text-right">Not Marked</th>
                  <th className="py-2.5 px-4 text-right">Rate</th>
                  <th className="py-2.5 px-4 text-right">Session</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB] text-xs tabular-nums">
                {dailyClassRows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-[#75808C] font-sans">
                      No class records found.
                    </td>
                  </tr>
                ) : (
                  dailyClassRows.map((r) => (
                    <tr key={r.classKey}>
                      <td className="py-2.5 px-4 font-sans font-semibold text-[#202B38]">
                        {r.classKey}
                      </td>
                      <td className="py-2.5 px-4 text-right">{r.totalStudents}</td>
                      <td className="py-2.5 px-4 text-right text-[#25845A] font-semibold">{r.present}</td>
                      <td className="py-2.5 px-4 text-right text-[#C18A38]">{r.late}</td>
                      <td className="py-2.5 px-4 text-right text-[#C44949]">{r.absent}</td>
                      <td className="py-2.5 px-4 text-right text-[#536477]">{r.leave}</td>
                      <td className="py-2.5 px-4 text-right text-[#75808C]">{r.notMarked}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{r.attendanceRatePct}%</td>
                      <td className="py-2.5 px-4 text-right font-sans uppercase text-[11px] text-[#536477]">
                        {r.sessionStatus}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportTab === 'daily_student' && (
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#E3E7EB] bg-[#F5F6F7] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                  <th className="py-2.5 px-4">Roll</th>
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Time</th>
                  <th className="py-2.5 px-4">Source</th>
                  <th className="py-2.5 px-4">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB] text-xs">
                {dailyStudentRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#75808C]">
                      No students found for this filter.
                    </td>
                  </tr>
                ) : (
                  dailyStudentRows.map((r) => (
                    <tr key={r.studentId}>
                      <td className="py-2.5 px-4 tabular-nums text-[#536477]">
                        {r.rollNo || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-semibold text-[#202B38]">{r.name}</td>
                      <td className="py-2.5 px-4 text-[#536477]">{r.classKey}</td>
                      <td className="py-2.5 px-4 uppercase text-[11px] font-semibold text-[#202B38]">
                        {r.status.replace('_', ' ')}
                      </td>
                      <td className="py-2.5 px-4 tabular-nums text-[#536477]">
                        {r.markedTimeLocal || '—'}
                      </td>
                      <td className="py-2.5 px-4 uppercase text-[11px] text-[#75808C]">
                        {r.source === 'forgot_id' ? 'Forgot ID Card' : r.source ? r.source.replace(/_/g, ' ') : '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#75808C]">{r.note || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportTab === 'monthly_student' && (
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="border-b border-[#E3E7EB] bg-[#F5F6F7] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                  <th className="py-2.5 px-4">Roll</th>
                  <th className="py-2.5 px-4">Student</th>
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4 text-right">Work Days</th>
                  <th className="py-2.5 px-4 text-right">Present</th>
                  <th className="py-2.5 px-4 text-right">Late</th>
                  <th className="py-2.5 px-4 text-right">Absent</th>
                  <th className="py-2.5 px-4 text-right">Leave</th>
                  <th className="py-2.5 px-4 text-right">Unmarked</th>
                  <th className="py-2.5 px-4 text-right">Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB] text-xs tabular-nums">
                {monthlyStudentRows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-10 text-center text-[#75808C] font-sans">
                      No monthly student records found.
                    </td>
                  </tr>
                ) : (
                  monthlyStudentRows.map((r) => (
                    <tr key={r.studentId}>
                      <td className="py-2.5 px-4 text-[#536477]">{r.rollNo || '—'}</td>
                      <td className="py-2.5 px-4 font-sans font-semibold text-[#202B38]">{r.name}</td>
                      <td className="py-2.5 px-4 font-sans text-[#536477]">{r.classKey}</td>
                      <td className="py-2.5 px-4 text-right">{r.workingDaysCount}</td>
                      <td className="py-2.5 px-4 text-right text-[#25845A] font-semibold">{r.present}</td>
                      <td className="py-2.5 px-4 text-right text-[#C18A38]">{r.late}</td>
                      <td className="py-2.5 px-4 text-right text-[#C44949]">{r.absent}</td>
                      <td className="py-2.5 px-4 text-right text-[#536477]">{r.leave}</td>
                      <td className="py-2.5 px-4 text-right text-[#75808C]">{r.notMarked}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{r.attendanceRatePct}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportTab === 'monthly_class' && (
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#E3E7EB] bg-[#F5F6F7] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                  <th className="py-2.5 px-4">Class</th>
                  <th className="py-2.5 px-4 text-right">Students</th>
                  <th className="py-2.5 px-4 text-right">Work Days</th>
                  <th className="py-2.5 px-4 text-right">Present Sum</th>
                  <th className="py-2.5 px-4 text-right">Late Sum</th>
                  <th className="py-2.5 px-4 text-right">Absent Sum</th>
                  <th className="py-2.5 px-4 text-right">Leave Sum</th>
                  <th className="py-2.5 px-4 text-right">Avg Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB] text-xs tabular-nums">
                {monthlyClassRows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#75808C] font-sans">
                      No monthly class summaries found.
                    </td>
                  </tr>
                ) : (
                  monthlyClassRows.map((r) => (
                    <tr key={r.classKey}>
                      <td className="py-2.5 px-4 font-sans font-semibold text-[#202B38]">
                        {r.classKey}
                      </td>
                      <td className="py-2.5 px-4 text-right">{r.studentCount}</td>
                      <td className="py-2.5 px-4 text-right">{r.workingDaysCount}</td>
                      <td className="py-2.5 px-4 text-right text-[#25845A] font-semibold">{r.presentTotal}</td>
                      <td className="py-2.5 px-4 text-right text-[#C18A38]">{r.lateTotal}</td>
                      <td className="py-2.5 px-4 text-right text-[#C44949]">{r.absentTotal}</td>
                      <td className="py-2.5 px-4 text-right text-[#536477]">{r.leaveTotal}</td>
                      <td className="py-2.5 px-4 text-right font-semibold">{r.averageAttendancePct}%</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
      {teacherLayout && selectedStudent && (
        <TeacherStudentDetailModal
          student={selectedStudent}
          records={records}
          today={todayKey}
          onClose={() => setSelectedStudent(null)}
        />
      )}
      {matrixHtml && (
        <div className="attendance-matrix-preview no-print" role="dialog" aria-modal="true" aria-label="Attendance Matrix preview">
          <div className="attendance-matrix-preview-bar">
            <strong>Attendance Matrix (PDF / Print)</strong>
            <div className="attendance-matrix-preview-actions">
              <button type="button" onClick={() => printAttendanceMatrixHtml(matrixHtml, `Attendance Matrix ${formatAttendanceMatrixMonthLabel(yearMonth)}`)}>
                Print / Save PDF
              </button>
              <button type="button" onClick={() => setMatrixHtml('')}>
                Close
              </button>
            </div>
          </div>
          <iframe title="Attendance Matrix preview" className="attendance-matrix-preview-frame" srcDoc={matrixHtml} />
        </div>
      )}
    </div>
  );
};
