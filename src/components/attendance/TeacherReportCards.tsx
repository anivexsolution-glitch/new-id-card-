import React from 'react';
import type {
  DailyClassReportRow,
  DailyStudentReportRow,
  MonthlyClassReportRow,
  MonthlyStudentReportRow,
} from '../../types/attendance';

function classPill(classKey: string): string {
  return classKey.replace(/\s*-\s*/g, '-');
}

function rollLabel(rollNo: string): string {
  const raw = String(rollNo || '').trim();
  if (!raw) return '—';
  return raw.replace(/^0+(?=\d)/, '');
}

function dailyCounts(status: DailyStudentReportRow['status']) {
  return {
    present: status === 'present' ? 1 : 0,
    late: status === 'late' ? 1 : 0,
    absent: status === 'absent' ? 1 : 0,
    leave: status === 'leave' ? 1 : 0,
    unmarked: status === 'not_marked' ? 1 : 0,
    rate: status === 'present' || status === 'late' ? 100 : 0,
  };
}

function monthlyClassUnmarked(row: MonthlyClassReportRow): number {
  const marked = row.presentTotal + row.lateTotal + row.absentTotal + row.leaveTotal;
  return Math.max(0, row.studentCount * row.workingDaysCount - marked);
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
  const empty = monthly ? monthlyRows.length === 0 : dailyRows.length === 0;
  if (empty) {
    return <p className="teacher-report-empty">{monthly ? 'No monthly student records found.' : 'No students found for this filter.'}</p>;
  }

  return (
    <div className="teacher-report-scroll" role="region" aria-label={monthly ? 'Monthly student report table' : 'Daily student report table'}>
      <table className="teacher-sticky-table">
        <thead>
          <tr>
            <th className="teacher-sticky-col teacher-sticky-col-roll">Roll</th>
            <th className="teacher-sticky-col teacher-sticky-col-student">Student</th>
            <th>Class</th>
            <th>Days</th>
            <th>P</th>
            <th>L</th>
            <th>A</th>
            <th>Lv</th>
            <th>Unm</th>
            <th>Rate</th>
          </tr>
        </thead>
        <tbody>
          {monthly
            ? monthlyRows.map((row) => (
                <tr key={row.studentId} className="teacher-sticky-row" onClick={() => onSelectStudent(row.studentId)}>
                  <td className="teacher-sticky-col teacher-sticky-col-roll">{rollLabel(row.rollNo)}</td>
                  <td className="teacher-sticky-col teacher-sticky-col-student">
                    <button type="button" className="teacher-sticky-student" onClick={() => onSelectStudent(row.studentId)}>
                      {row.name}
                    </button>
                  </td>
                  <td>{classPill(row.classKey)}</td>
                  <td>{row.workingDaysCount}</td>
                  <td className="teacher-sticky-p">{row.present}</td>
                  <td className="teacher-sticky-l">{row.late}</td>
                  <td className="teacher-sticky-a">{row.absent}</td>
                  <td className="teacher-sticky-lv">{row.leave}</td>
                  <td>{row.notMarked}</td>
                  <td>{row.attendanceRatePct}%</td>
                </tr>
              ))
            : dailyRows.map((row) => {
                const counts = dailyCounts(row.status);
                return (
                  <tr key={row.studentId} className="teacher-sticky-row" onClick={() => onSelectStudent(row.studentId)}>
                    <td className="teacher-sticky-col teacher-sticky-col-roll">{rollLabel(row.rollNo)}</td>
                    <td className="teacher-sticky-col teacher-sticky-col-student">
                      <button type="button" className="teacher-sticky-student" onClick={() => onSelectStudent(row.studentId)}>
                        {row.name}
                      </button>
                    </td>
                    <td>{classPill(row.classKey)}</td>
                    <td>1</td>
                    <td className="teacher-sticky-p">{counts.present}</td>
                    <td className="teacher-sticky-l">{counts.late}</td>
                    <td className="teacher-sticky-a">{counts.absent}</td>
                    <td className="teacher-sticky-lv">{counts.leave}</td>
                    <td>{counts.unmarked}</td>
                    <td>{counts.rate}%</td>
                  </tr>
                );
              })}
        </tbody>
      </table>
    </div>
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
  const empty = monthly ? monthlyRows.length === 0 : dailyRows.length === 0;
  if (empty) {
    return <p className="teacher-report-empty">{monthly ? 'No monthly class summaries found.' : 'No class records found.'}</p>;
  }

  return (
    <div className="teacher-report-scroll" role="region" aria-label={monthly ? 'Monthly class report table' : 'Daily class report table'}>
      <table className="teacher-sticky-table">
        <thead>
          <tr>
            <th className="teacher-sticky-col teacher-sticky-col-class">Class</th>
            <th>Total</th>
            {monthly && <th>Days</th>}
            <th>P</th>
            <th>L</th>
            <th>A</th>
            <th>Lv</th>
            <th>Unm</th>
            <th>Rate</th>
            {!monthly && <th>Session</th>}
          </tr>
        </thead>
        <tbody>
          {monthly
            ? monthlyRows.map((row) => (
                <tr key={row.classKey}>
                  <td className="teacher-sticky-col teacher-sticky-col-class">{classPill(row.classKey)}</td>
                  <td>{row.studentCount}</td>
                  <td>{row.workingDaysCount}</td>
                  <td className="teacher-sticky-p">{row.presentTotal}</td>
                  <td className="teacher-sticky-l">{row.lateTotal}</td>
                  <td className="teacher-sticky-a">{row.absentTotal}</td>
                  <td className="teacher-sticky-lv">{row.leaveTotal}</td>
                  <td>{monthlyClassUnmarked(row)}</td>
                  <td>{row.averageAttendancePct}%</td>
                </tr>
              ))
            : dailyRows.map((row) => (
                <tr key={row.classKey}>
                  <td className="teacher-sticky-col teacher-sticky-col-class">{classPill(row.classKey)}</td>
                  <td>{row.totalStudents}</td>
                  <td className="teacher-sticky-p">{row.present}</td>
                  <td className="teacher-sticky-l">{row.late}</td>
                  <td className="teacher-sticky-a">{row.absent}</td>
                  <td className="teacher-sticky-lv">{row.leave}</td>
                  <td>{row.notMarked}</td>
                  <td>{row.attendanceRatePct}%</td>
                  <td>{row.sessionStatus === 'finalized' ? 'Finalized' : 'Open'}</td>
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
