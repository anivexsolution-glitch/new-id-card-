import React from 'react';
import type {
  DailyClassReportRow,
  DailyStudentReportRow,
  MonthlyClassReportRow,
  MonthlyStudentReportRow,
} from '../../types/attendance';
import { formatCheckInTime } from './TeacherStudentDetailModal';

function classTitle(classKey: string): string {
  const normalized = classKey.replace(/\s*-\s*/g, '-');
  return /^class\b/i.test(normalized) ? normalized : 'Class ' + normalized;
}

function classPill(classKey: string): string {
  return classKey.replace(/\s*-\s*/g, '-');
}

function rollBadge(rollNo: string): string {
  const raw = String(rollNo || '').trim();
  if (!raw) return '#—';
  return '#' + raw.replace(/^0+(?=\d)/, '');
}

function rateTone(rate: number): 'good' | 'mid' | 'low' {
  if (rate >= 90) return 'good';
  if (rate >= 75) return 'mid';
  return 'low';
}

function RatePill({ rate }: { rate: number }) {
  const tone = rateTone(rate);
  return (
    <span className={'teacher-report-rate teacher-report-rate-' + tone}>
      {rate}%
    </span>
  );
}

function RateBar({ rate }: { rate: number }) {
  const tone = rateTone(rate);
  const width = Math.max(0, Math.min(100, rate));
  return (
    <div className="teacher-report-ratebar" aria-hidden="true">
      <span className={'teacher-report-ratebar-fill teacher-report-rate-' + tone} style={{ width: width + '%' }} />
    </div>
  );
}

function StatCell({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone?: 'present' | 'late' | 'absent' | 'leave' | 'muted';
}) {
  return (
    <div className={'teacher-report-stat' + (tone ? ' teacher-report-stat-' + tone : '')}>
      <strong>{value}</strong>
      <span>{label}</span>
    </div>
  );
}

function dailyCounts(status: DailyStudentReportRow['status']) {
  return {
    present: status === 'present' ? 1 : 0,
    late: status === 'late' ? 1 : 0,
    absent: status === 'absent' ? 1 : 0,
    leave: status === 'leave' ? 1 : 0,
    rate: status === 'present' || status === 'late' ? 100 : 0,
  };
}

function dailyFooter(row: DailyStudentReportRow): string {
  const status =
    row.status === 'not_marked' ? 'Not marked' : row.status.charAt(0).toUpperCase() + row.status.slice(1);
  const time = formatCheckInTime(row.markedTimeLocal);
  return time ? `${status} · ${time}` : status;
}

export function TeacherStudentReportCards({
  dailyRows,
  monthlyRows,
  monthly,
  onSelectStudent,
}: {
  dailyRows: DailyStudentReportRow[];
  monthlyRows: MonthlyStudentReportRow[];
  monthly: boolean;
  onSelectStudent: (studentId: string) => void;
}) {
  if (monthly) {
    if (monthlyRows.length === 0) {
      return <p className="teacher-report-empty">No monthly student records found.</p>;
    }
    return (
      <ul className="teacher-report-cards" aria-label="Monthly student report cards">
        {monthlyRows.map((row) => (
          <li key={row.studentId}>
            <button
              type="button"
              className="teacher-report-card"
              onClick={() => onSelectStudent(row.studentId)}
            >
              <div className="teacher-report-card-top">
                <span className="teacher-report-roll">{rollBadge(row.rollNo)}</span>
                <span className="teacher-report-identity">
                  <strong>{row.name}</strong>
                  <span className="teacher-report-class-pill">{classPill(row.classKey)}</span>
                </span>
                <RatePill rate={row.attendanceRatePct} />
              </div>
              <RateBar rate={row.attendanceRatePct} />
              <div className="teacher-report-stats teacher-report-stats-4">
                <StatCell label="Present" value={row.present} tone="present" />
                <StatCell label="Late" value={row.late} tone="late" />
                <StatCell label="Absent" value={row.absent} tone="absent" />
                <StatCell label="Leave" value={row.leave} tone="leave" />
              </div>
              <p className="teacher-report-footer">
                {row.workingDaysCount} Work Days · {row.notMarked} Unmarked
              </p>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  if (dailyRows.length === 0) {
    return <p className="teacher-report-empty">No students found for this filter.</p>;
  }

  return (
    <ul className="teacher-report-cards" aria-label="Daily student report cards">
      {dailyRows.map((row) => {
        const counts = dailyCounts(row.status);
        return (
          <li key={row.studentId}>
            <button
              type="button"
              className="teacher-report-card"
              onClick={() => onSelectStudent(row.studentId)}
            >
              <div className="teacher-report-card-top">
                <span className="teacher-report-roll">{rollBadge(row.rollNo)}</span>
                <span className="teacher-report-identity">
                  <strong>{row.name}</strong>
                  <span className="teacher-report-class-pill">{classPill(row.classKey)}</span>
                </span>
                <RatePill rate={counts.rate} />
              </div>
              <RateBar rate={counts.rate} />
              <div className="teacher-report-stats teacher-report-stats-4">
                <StatCell label="Present" value={counts.present} tone="present" />
                <StatCell label="Late" value={counts.late} tone="late" />
                <StatCell label="Absent" value={counts.absent} tone="absent" />
                <StatCell label="Leave" value={counts.leave} tone="leave" />
              </div>
              <p className="teacher-report-footer">{dailyFooter(row)}</p>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function TeacherClassReportCards({
  dailyRows,
  monthlyRows,
  monthly,
}: {
  dailyRows: DailyClassReportRow[];
  monthlyRows: MonthlyClassReportRow[];
  monthly: boolean;
}) {
  if (monthly) {
    if (monthlyRows.length === 0) {
      return <p className="teacher-report-empty">No monthly class summaries found.</p>;
    }
    return (
      <ul className="teacher-report-cards" aria-label="Monthly class report cards">
        {monthlyRows.map((row) => {
          const marked = row.presentTotal + row.lateTotal + row.absentTotal + row.leaveTotal;
          const possible = row.studentCount * row.workingDaysCount;
          const notMarked = Math.max(0, possible - marked);
          return (
            <li key={row.classKey}>
              <article className="teacher-report-card teacher-report-class-card">
                <div className="teacher-report-card-top">
                  <span className="teacher-report-identity">
                    <strong>{classTitle(row.classKey)}</strong>
                    <span className="teacher-report-status-pill">{row.workingDaysCount} Work Days</span>
                  </span>
                  <RatePill rate={row.averageAttendancePct} />
                </div>
                <RateBar rate={row.averageAttendancePct} />
                <div className="teacher-report-stats teacher-report-stats-3">
                  <StatCell label="Total" value={row.studentCount} />
                  <StatCell label="Present" value={row.presentTotal} tone="present" />
                  <StatCell label="Late" value={row.lateTotal} tone="late" />
                  <StatCell label="Absent" value={row.absentTotal} tone="absent" />
                  <StatCell label="Leave" value={row.leaveTotal} tone="leave" />
                  <StatCell label="Not Marked" value={notMarked} tone="muted" />
                </div>
                <p className="teacher-report-footer">{row.workingDaysCount} Work Days</p>
              </article>
            </li>
          );
        })}
      </ul>
    );
  }

  if (dailyRows.length === 0) {
    return <p className="teacher-report-empty">No class records found.</p>;
  }

  return (
    <ul className="teacher-report-cards" aria-label="Daily class report cards">
      {dailyRows.map((row) => (
        <li key={row.classKey}>
          <article className="teacher-report-card teacher-report-class-card">
            <div className="teacher-report-card-top">
              <span className="teacher-report-identity">
                <strong>{classTitle(row.classKey)}</strong>
                <span className={'teacher-report-status-pill' + (row.sessionStatus === 'finalized' ? ' is-finalized' : '')}>
                  {row.sessionStatus === 'finalized' ? 'Finalized' : 'Open'}
                </span>
              </span>
              <RatePill rate={row.attendanceRatePct} />
            </div>
            <RateBar rate={row.attendanceRatePct} />
            <div className="teacher-report-stats teacher-report-stats-3">
              <StatCell label="Total" value={row.totalStudents} />
              <StatCell label="Present" value={row.present} tone="present" />
              <StatCell label="Late" value={row.late} tone="late" />
              <StatCell label="Absent" value={row.absent} tone="absent" />
              <StatCell label="Leave" value={row.leave} tone="leave" />
              <StatCell label="Not Marked" value={row.notMarked} tone="muted" />
            </div>
          </article>
        </li>
      ))}
    </ul>
  );
}
