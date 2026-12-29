import type { Student } from '../types';
import type { AttendanceConfig, AttendanceRecord, AttendanceStatus } from '../types/attendance';
import {
  getLocalDateKey,
  isWorkingDay,
  listDateKeysInMonth,
  listWorkingDateKeysInMonth,
  parseClassSection,
} from './attendanceCore';

export type AttendanceMatrixCellKind = 'P' | 'L' | 'A' | 'Lv' | 'S' | 'H' | '-';

export interface AttendanceMatrixDay {
  day: number;
  dateKey: string;
  kind: 'working' | 'off' | 'holiday';
}

export interface AttendanceMatrixStudentRow {
  studentId: string;
  rollNo: string;
  name: string;
  classKey: string;
  cells: AttendanceMatrixCellKind[];
  present: number;
  late: number;
  absent: number;
  leave: number;
  attendanceRatePct: number;
}

export interface AttendanceMatrixClassSheet {
  classKey: string;
  className: string;
  yearMonth: string;
  monthLabel: string;
  schoolName: string;
  totalStudents: number;
  workingDays: number;
  days: AttendanceMatrixDay[];
  students: AttendanceMatrixStudentRow[];
  dailyPresentCounts: number[];
  presentTotal: number;
  lateTotal: number;
  absentTotal: number;
  leaveTotal: number;
}

export interface AttendanceMatrixDocument {
  schoolName: string;
  yearMonth: string;
  monthLabel: string;
  generatedAtLabel: string;
  sheets: AttendanceMatrixClassSheet[];
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function formatAttendanceMatrixMonthLabel(yearMonth: string): string {
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) return yearMonth;
  const [year, month] = yearMonth.split('-').map(Number);
  const name = MONTH_NAMES[month - 1];
  return name ? `${name} ${year}` : yearMonth;
}

export function formatAttendanceMatrixGeneratedAt(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value || '';
  const day = value('day').padStart(2, '0');
  const month = value('month');
  const year = value('year');
  const hour = value('hour').padStart(2, '0');
  const minute = value('minute').padStart(2, '0');
  const period = value('dayPeriod').toUpperCase().replace(/\./g, '');
  return `${day} ${month} ${year}, ${hour}:${minute} ${period} IST`;
}

function statusToCell(status: AttendanceStatus): AttendanceMatrixCellKind {
  if (status === 'present') return 'P';
  if (status === 'late') return 'L';
  if (status === 'absent') return 'A';
  return 'Lv';
}

function classifyDay(dateKey: string, config: AttendanceConfig): AttendanceMatrixDay['kind'] {
  const info = isWorkingDay(dateKey, config);
  if (info.isHoliday) return 'holiday';
  if (!info.isWorking) return 'off';
  return 'working';
}

function sortStudents(students: Student[]): Student[] {
  return [...students].sort((a, b) => {
    const classCmp = parseClassSection(a.classGrade).classKey.localeCompare(parseClassSection(b.classGrade).classKey);
    if (classCmp !== 0) return classCmp;
    return (a.rollNo || a.name).localeCompare(b.rollNo || b.name, undefined, { numeric: true });
  });
}

export function buildMonthlyAttendanceMatrix(params: {
  students: ReadonlyArray<Student>;
  records: ReadonlyArray<AttendanceRecord>;
  config: AttendanceConfig;
  yearMonth: string;
  classKeyFilter?: string;
  schoolName: string;
  todayKey?: string;
  now?: Date;
}): AttendanceMatrixDocument {
  const yearMonth = /^\d{4}-\d{2}$/.test(params.yearMonth) ? params.yearMonth : getLocalDateKey(params.now || new Date(), params.config.timezone).slice(0, 7);
  const todayKey = params.todayKey || getLocalDateKey(params.now || new Date(), params.config.timezone);
  const monthLabel = formatAttendanceMatrixMonthLabel(yearMonth);
  const dateKeys = listDateKeysInMonth(yearMonth);
  const workingDays = listWorkingDateKeysInMonth(yearMonth, params.config);
  const workingSet = new Set(workingDays);
  const days: AttendanceMatrixDay[] = dateKeys.map((dateKey) => ({
    day: Number(dateKey.slice(8, 10)),
    dateKey,
    kind: classifyDay(dateKey, params.config),
  }));

  const classFilter = params.classKeyFilter && params.classKeyFilter !== 'ALL' ? params.classKeyFilter : '';
  const scopedStudents = sortStudents(
    params.students.filter((student) => {
      const classKey = parseClassSection(student.classGrade).classKey;
      return !classFilter || classKey === classFilter;
    })
  );

  const recordByStudentDay = new Map<string, AttendanceRecord>();
  for (const record of params.records) {
    if (record.dateKey.startsWith(yearMonth)) {
      recordByStudentDay.set(`${record.studentId}::${record.dateKey}`, record);
    }
  }

  const byClass = new Map<string, Student[]>();
  for (const student of scopedStudents) {
    const classKey = parseClassSection(student.classGrade).classKey;
    const list = byClass.get(classKey) || [];
    list.push(student);
    byClass.set(classKey, list);
  }

  const sheets: AttendanceMatrixClassSheet[] = [];
  for (const [classKey, classStudents] of Array.from(byClass.entries()).sort((a, b) => a[0].localeCompare(b[0]))) {
    const studentRows: AttendanceMatrixStudentRow[] = classStudents.map((student) => {
      let present = 0;
      let late = 0;
      let absent = 0;
      let leave = 0;
      const cells = days.map((day) => {
        if (day.kind === 'holiday') return 'H';
        if (day.kind === 'off') return 'S';
        if (day.dateKey > todayKey) return '-';
        const record = recordByStudentDay.get(`${student.id}::${day.dateKey}`);
        if (!record) return '-';
        if (workingSet.has(day.dateKey)) {
          if (record.status === 'present') present += 1;
          else if (record.status === 'late') late += 1;
          else if (record.status === 'absent') absent += 1;
          else if (record.status === 'leave') leave += 1;
        }
        return statusToCell(record.status);
      });
      const denom = Math.max(0, workingDays.length - leave);
      const attendanceRatePct = denom > 0 ? Math.round(((present + late) / denom) * 1000) / 10 : 0;
      return {
        studentId: student.id,
        rollNo: student.rollNo || '',
        name: student.name,
        classKey,
        cells,
        present,
        late,
        absent,
        leave,
        attendanceRatePct,
      };
    });

    const dailyPresentCounts = days.map((day, index) => {
      if (day.kind !== 'working') return 0;
      return studentRows.reduce((sum, row) => {
        const cell = row.cells[index];
        return sum + (cell === 'P' || cell === 'L' ? 1 : 0);
      }, 0);
    });

    sheets.push({
      classKey,
      className: classKey,
      yearMonth,
      monthLabel,
      schoolName: params.schoolName,
      totalStudents: studentRows.length,
      workingDays: workingDays.length,
      days,
      students: studentRows,
      dailyPresentCounts,
      presentTotal: studentRows.reduce((sum, row) => sum + row.present, 0),
      lateTotal: studentRows.reduce((sum, row) => sum + row.late, 0),
      absentTotal: studentRows.reduce((sum, row) => sum + row.absent, 0),
      leaveTotal: studentRows.reduce((sum, row) => sum + row.leave, 0),
    });
  }

  return {
    schoolName: params.schoolName,
    yearMonth,
    monthLabel,
    generatedAtLabel: formatAttendanceMatrixGeneratedAt(params.now || new Date()),
    sheets,
  };
}

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cellClass(kind: AttendanceMatrixCellKind, dayKind: AttendanceMatrixDay['kind']): string {
  if (dayKind === 'holiday' || kind === 'H') return 'cell-h';
  if (dayKind === 'off' || kind === 'S') return 'cell-s';
  if (kind === 'P') return 'cell-p';
  if (kind === 'L') return 'cell-l';
  if (kind === 'A') return 'cell-a';
  if (kind === 'Lv') return 'cell-lv';
  return 'cell-empty';
}

function renderSheet(sheet: AttendanceMatrixClassSheet, generatedAtLabel: string, pageBreak: boolean): string {
  const dayHeaders = sheet.days
    .map((day) => {
      const shade = day.kind === 'holiday' ? ' class="cell-h"' : day.kind === 'off' ? ' class="cell-s"' : '';
      return `<th${shade}>${day.day}</th>`;
    })
    .join('');

  const studentRows = sheet.students
    .map((row) => {
      const cells = row.cells
        .map((kind, index) => `<td class="${cellClass(kind, sheet.days[index].kind)}">${escapeHtml(kind)}</td>`)
        .join('');
      return `<tr>
        <td class="col-roll">${escapeHtml(row.rollNo || '—')}</td>
        <td class="col-name">${escapeHtml(row.name)}</td>
        ${cells}
        <td class="sum-p">${row.present}</td>
        <td class="sum-l">${row.late}</td>
        <td class="sum-a">${row.absent}</td>
        <td class="sum-lv">${row.leave}</td>
        <td class="sum-pct">${row.attendanceRatePct}%</td>
      </tr>`;
    })
    .join('');

  const dailyCells = sheet.days
    .map((day, index) => {
      const shade = day.kind === 'holiday' ? 'cell-h' : day.kind === 'off' ? 'cell-s' : '';
      const value = day.kind === 'working' ? String(sheet.dailyPresentCounts[index]) : day.kind === 'holiday' ? 'H' : 'S';
      return `<td class="${shade}">${value}</td>`;
    })
    .join('');

  const emptyBody =
    sheet.students.length === 0
      ? `<tr><td class="empty" colspan="${sheet.days.length + 7}">No students found for this class.</td></tr>`
      : studentRows;

  return `<section class="matrix-page${pageBreak ? ' page-break' : ''}">
    <header class="banner">
      <div>
        <div class="school">${escapeHtml(sheet.schoolName)}</div>
        <div class="meta">Class: ${escapeHtml(sheet.className)} | Month: ${escapeHtml(sheet.monthLabel)} | Total Students: ${sheet.totalStudents} | Working Days: ${sheet.workingDays}</div>
      </div>
      <div class="brand">ScholarCard Pro · Official Attendance Register</div>
    </header>
    <div class="title-bar">MONTHLY ATTENDANCE MATRIX — ${escapeHtml(sheet.monthLabel.toUpperCase())}</div>
    <table>
      <thead>
        <tr>
          <th class="col-roll">Roll</th>
          <th class="col-name">Student Name</th>
          ${dayHeaders}
          <th>P</th>
          <th>L</th>
          <th>A</th>
          <th>Lv</th>
          <th>%</th>
        </tr>
      </thead>
      <tbody>
        ${emptyBody}
        <tr class="daily-row">
          <td class="col-roll" colspan="2">Daily Present Count</td>
          ${dailyCells}
          <td class="sum-p">${sheet.presentTotal}</td>
          <td class="sum-l">${sheet.lateTotal}</td>
          <td class="sum-a">${sheet.absentTotal}</td>
          <td class="sum-lv">${sheet.leaveTotal}</td>
          <td class="sum-pct"></td>
        </tr>
      </tbody>
    </table>
    <footer class="footer">
      <div class="legend">P = Present · L = Late · A = Absent · Lv = Leave · S = Sunday/Off · H = Holiday</div>
      <div class="footer-row">
        <div>Generated: ${escapeHtml(generatedAtLabel)}</div>
        <div class="signs">
          <div><span></span>Class Teacher Signature</div>
          <div><span></span>Principal Signature &amp; Seal</div>
        </div>
      </div>
    </footer>
  </section>`;
}

export function renderAttendanceMatrixHtml(documentModel: AttendanceMatrixDocument): string {
  const sheets =
    documentModel.sheets.length > 0
      ? documentModel.sheets
      : [
          {
            classKey: 'No class',
            className: 'No class',
            yearMonth: documentModel.yearMonth,
            monthLabel: documentModel.monthLabel,
            schoolName: documentModel.schoolName,
            totalStudents: 0,
            workingDays: 0,
            days: listDateKeysInMonth(documentModel.yearMonth).map((dateKey) => ({
              day: Number(dateKey.slice(8, 10)),
              dateKey,
              kind: 'working' as const,
            })),
            students: [],
            dailyPresentCounts: listDateKeysInMonth(documentModel.yearMonth).map(() => 0),
            presentTotal: 0,
            lateTotal: 0,
            absentTotal: 0,
            leaveTotal: 0,
          },
        ];

  const body = sheets
    .map((sheet, index) => renderSheet(sheet, documentModel.generatedAtLabel, index < sheets.length - 1))
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Monthly Attendance Matrix — ${escapeHtml(documentModel.monthLabel)}</title>
  <style>
    @page { size: A4 landscape; margin: 8mm; }
    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: #ffffff;
      color: #0f172a;
      font-family: Arial, Helvetica, sans-serif;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .matrix-page { width: 100%; }
    .page-break { break-after: page; page-break-after: always; }
    .banner {
      display: flex;
      justify-content: space-between;
      gap: 12px;
      align-items: flex-start;
      background: #1E293B;
      color: #ffffff;
      padding: 8px 10px;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .school { font-size: 16px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; }
    .meta { margin-top: 3px; font-size: 10px; color: #e2e8f0; }
    .brand { font-size: 10px; font-weight: 700; white-space: nowrap; padding-top: 2px; }
    .title-bar {
      margin: 6px 0;
      padding: 4px 8px;
      background: #e2e8f0;
      color: #1E293B;
      font-size: 12px;
      font-weight: 800;
      letter-spacing: 0.04em;
      text-align: center;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    th, td {
      border: 0.4pt solid #94a3b8;
      text-align: center;
      padding: 2px 1px;
      font-size: 8px;
      line-height: 1.15;
      vertical-align: middle;
    }
    th { background: #f1f5f9; font-weight: 700; color: #1e293b; }
    .col-roll { width: 28px; }
    .col-name { width: 92px; text-align: left; padding-left: 4px; font-weight: 600; overflow: hidden; }
    .cell-p { color: #15803d; font-weight: 800; }
    .cell-l { color: #c2410c; font-weight: 800; }
    .cell-a { color: #b91c1c; font-weight: 800; }
    .cell-lv { color: #7c3aed; font-weight: 800; }
    .cell-s { background: #e5e7eb; color: #64748b; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .cell-h { background: #dbeafe; color: #1e3a8a; font-weight: 700; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    .cell-empty { color: #94a3b8; }
    .sum-p { color: #15803d; font-weight: 800; }
    .sum-l { color: #c2410c; font-weight: 800; }
    .sum-a { color: #b91c1c; font-weight: 800; }
    .sum-lv { color: #7c3aed; font-weight: 800; }
    .sum-pct { font-weight: 800; }
    .daily-row td { font-weight: 800; background: #f8fafc; }
    .empty { text-align: center; color: #64748b; padding: 16px; }
    .footer { margin-top: 8px; font-size: 9px; color: #334155; }
    .legend { margin-bottom: 8px; font-weight: 600; }
    .footer-row { display: flex; justify-content: space-between; gap: 16px; align-items: flex-end; }
    .signs { display: flex; gap: 28px; }
    .signs div { min-width: 150px; text-align: center; }
    .signs span { display: block; border-bottom: 1px solid #334155; height: 22px; margin-bottom: 4px; }
    @media print {
      html, body { background: #ffffff; }
      .matrix-page { break-inside: auto; }
    }
  </style>
</head>
<body>
${body}
</body>
</html>`;
}
