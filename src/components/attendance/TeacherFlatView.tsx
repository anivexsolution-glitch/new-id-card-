import { TEACHER_ANDROID } from '../../teacherAndroid';
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, ChevronRight, FileBarChart2, Lock, Search, Users, X } from 'lucide-react';
import type { Student } from '../../types';
import type { AttendanceConfig, AttendanceRecord, AttendanceDisplayStatus } from '../../types/attendance';
import { getLocalDateKey, isWorkingDay, parseClassSection } from '../../utils/attendanceCore';
import { hasValidStudentPhoto } from '../../utils/photoUtils';
import type { AttendanceSection } from './AttendanceWorkspaceView';

interface TeacherFlatProps {
  students: Student[];
  records: AttendanceRecord[];
  config: AttendanceConfig;
  assignedClasses: string[];
  activeSection: AttendanceSection;
  onSelectSection: (section: AttendanceSection) => void;
  schoolName?: string;
  userName?: string;
  onLogout?: () => void;
  children?: React.ReactNode;
}

type TeacherRow = { student: Student; record?: AttendanceRecord; status: AttendanceDisplayStatus };
const labels: Record<AttendanceDisplayStatus, string> = {
  present: 'Present', late: 'Late', absent: 'Absent', leave: 'Leave', not_marked: 'Pending',
};

function className(value: string): string {
  const normalized = value.replace(/\s*-\s*/g, '-');
  return /^class\b/i.test(normalized) ? normalized : 'Class ' + normalized;
}

function initialsFrom(name: string): string {
  const parts = name.split(/[\s._@-]+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part.charAt(0)).join('');
  return (letters || 'T').toUpperCase();
}

function attended(status: AttendanceDisplayStatus): boolean {
  return status === 'present' || status === 'late';
}

const FONT_SCALE_KEY = 'scholarcard-teacher-font-scale';
const FONT_SCALE_MIN = 0.85;
const FONT_SCALE_MAX = 1.3;
const FONT_SCALE_STEP = 0.075;

function clampFontScale(value: number): number {
  return Math.min(FONT_SCALE_MAX, Math.max(FONT_SCALE_MIN, Math.round(value * 1000) / 1000));
}

function readStoredFontScale(): number {
  try {
    const raw = localStorage.getItem(FONT_SCALE_KEY);
    const parsed = raw == null ? 1 : Number(raw);
    return Number.isFinite(parsed) ? clampFontScale(parsed) : 1;
  } catch {
    return 1;
  }
}

function persistFontScale(scale: number) {
  try {
    localStorage.setItem(FONT_SCALE_KEY, String(scale));
  } catch {
    // Persistence is best-effort in private WebView storage.
  }
}

function HeaderActions({
  initials,
  fontScale,
  onToggleAccount,
  onDecreaseText,
  onIncreaseText,
}: {
  initials: string;
  fontScale: number;
  onToggleAccount: () => void;
  onDecreaseText: () => void;
  onIncreaseText: () => void;
}) {
  return (
    <div className="teacher-flat-header-actions">
      <div className="teacher-flat-textsize" role="group" aria-label="Text size">
        <button type="button" aria-label="Decrease text size" disabled={fontScale <= FONT_SCALE_MIN} onClick={onDecreaseText}>A-</button>
        <button type="button" aria-label="Increase text size" disabled={fontScale >= FONT_SCALE_MAX} onClick={onIncreaseText}>A+</button>
      </div>
      <button type="button" className="teacher-flat-avatar" aria-label="User Profile Menu" onClick={onToggleAccount}>{initials}</button>
    </div>
  );
}

function makeRows(students: Student[], records: AttendanceRecord[], date: string): TeacherRow[] {
  const byStudent = new Map(records.filter(r => r.dateKey === date).map(r => [r.studentId, r]));
  return students.map<TeacherRow>(student => {
    const record = byStudent.get(student.id);
    return { student, record, status: record?.status || 'not_marked' };
  }).sort((a,b) => (a.student.classGrade || '').localeCompare(b.student.classGrade || '')
    || (a.student.rollNo || a.student.name).localeCompare(b.student.rollNo || b.student.name, undefined, { numeric: true }));
}

function ProgressRing({ value, total }: { value: number; total: number }) {
  const size = 86;
  const stroke = 8;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const ratio = total > 0 ? Math.min(1, value / total) : 0;
  return (
    <div className="teacher-flat-ring" role="progressbar" aria-label="Students scanned" aria-valuemin={0} aria-valuemax={Math.max(total, 1)} aria-valuenow={value}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="rgba(148,163,184,0.35)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#007AFF"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - ratio)}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <div className="teacher-flat-ring-label">
        <strong>{value} / {total}</strong>
        <span>scanned</span>
      </div>
    </div>
  );
}

function StudentDetailModal({ student, onClose }: { student: Student; onClose: () => void }) {
  const classLabel = className(parseClassSection(student.classGrade).classKey);
  return (
    <div className="teacher-flat-modal" role="dialog" aria-modal="true" aria-labelledby="teacher-student-detail-title">
      <button type="button" className="teacher-flat-modal-backdrop" aria-label="Close student details" onClick={onClose} />
      <div className="teacher-flat-modal-card">
        <div className="teacher-flat-modal-head">
          <h2 id="teacher-student-detail-title">{student.name}</h2>
          <button type="button" className="teacher-flat-modal-close" aria-label="Close" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="teacher-flat-detail-photo">
          {hasValidStudentPhoto(student.photoUrl) ? (
            <img src={student.photoUrl} alt="" />
          ) : (
            <div className="teacher-flat-detail-photo-fallback" aria-hidden="true">No photo</div>
          )}
        </div>
        <dl className="teacher-flat-detail-fields">
          <div>
            <dt>Class</dt>
            <dd>{classLabel}</dd>
          </div>
          <div>
            <dt>Father&apos;s name</dt>
            <dd>{student.fatherName || '—'}</dd>
          </div>
          <div>
            <dt>Mother&apos;s name</dt>
            <dd>{student.motherName || '—'}</dd>
          </div>
          <div>
            <dt>Mobile number</dt>
            <dd>{student.contactNumber || '—'}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

function FlatRoster({
  rows,
  multipleClasses,
  emptyText,
  onSelectStudent,
}: {
  rows: TeacherRow[];
  multipleClasses?: boolean;
  emptyText: string;
  onSelectStudent: (student: Student) => void;
}) {
  return (
    <ul className="teacher-flat-cards" aria-label="Class register">
      {rows.length === 0 ? <li className="teacher-flat-empty">{emptyText}</li> : rows.map(({ student, record, status }) => (
        <li key={student.id}>
          <button type="button" className="teacher-flat-card" onClick={() => onSelectStudent(student)}>
            <span className="teacher-flat-card-roll">{student.rollNo || '—'}</span>
            <span className="teacher-flat-card-body">
              <strong>{student.name}</strong>
              <small>{multipleClasses ? className(parseClassSection(student.classGrade).classKey) : (record?.markedTimeLocal || labels[status])}</small>
            </span>
            <span className={'teacher-flat-status teacher-flat-status-' + status}>
              <i aria-hidden="true" />
              <span>{labels[status]}</span>
            </span>
            <ChevronRight className="teacher-flat-chevron" size={18} aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export function TeacherFlatView({
  students,
  records,
  config,
  assignedClasses,
  activeSection,
  onSelectSection,
  schoolName = 'School',
  userName = 'Teacher',
  onLogout,
  children,
}: TeacherFlatProps) {
  const today = getLocalDateKey(new Date(), config.timezone);
  const dateText = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: config.timezone }).format(new Date());
  const dayInfo = isWorkingDay(today, config);
  const [date, setDate] = useState(today);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'attended' | AttendanceDisplayStatus>('all');
  const [classFilter, setClassFilter] = useState('all');
  const [showFilters, setShowFilters] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const [fontScale, setFontScale] = useState(readStoredFontScale);
  const classLabel = assignedClasses.map(className).join(', ') || 'No assigned class';
  const currentRows = useMemo(() => makeRows(students, records, today), [students, records, today]);
  const historyRows = useMemo(() => makeRows(students, records, date).filter(({student}) =>
    classFilter === 'all' || parseClassSection(student.classGrade).classKey === classFilter), [students, records, date, classFilter]);
  const presentCount = currentRows.filter(row => attended(row.status)).length;
  const pendingCount = currentRows.filter(row => !attended(row.status)).length;
  const historyPresent = historyRows.filter(row => attended(row.status)).length;
  const historyPending = historyRows.filter(row => !attended(row.status)).length;
  const filtered = historyRows.filter(row => {
    const q = search.trim().toLowerCase();
    return (!q || row.student.name.toLowerCase().includes(q) || (row.student.rollNo || '').toLowerCase().includes(q))
      && (status === 'all' || (status === 'attended' ? attended(row.status) : status === 'not_marked' ? !attended(row.status) : row.status === status));
  });
  const nav = [
    { id: 'overview' as const, label: 'Attendance', aria: 'Overview', Icon: CalendarCheck },
    { id: 'roster' as const, label: 'Students', aria: 'Class Register', Icon: Users },
    { id: 'reports' as const, label: 'Reports', aria: TEACHER_ANDROID ? 'Reports' : 'Reports & CSV', Icon: FileBarChart2 },
  ];
  const scannerOpen = activeSection === 'scanner';
  const initials = initialsFrom(userName);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.add('teacher-text-scale');
    root.style.setProperty('--teacher-font-scale', String(fontScale));
    persistFontScale(fontScale);
    return () => {
      root.classList.remove('teacher-text-scale');
      root.style.removeProperty('--teacher-font-scale');
    };
  }, [fontScale]);

  const decreaseText = () => setFontScale((current) => clampFontScale(current - FONT_SCALE_STEP));
  const increaseText = () => setFontScale((current) => clampFontScale(current + FONT_SCALE_STEP));
  const headerActions = (
    <HeaderActions
      initials={initials}
      fontScale={fontScale}
      onToggleAccount={() => setShowAccount(v => !v)}
      onDecreaseText={decreaseText}
      onIncreaseText={increaseText}
    />
  );

  return (
    <div className={'teacher-flat-shell attendance-workspace' + (scannerOpen ? ' teacher-flat-shell-scanner' : '')}>
      <div className="teacher-flat-content">
        {activeSection === 'overview' ? (
          <>
            <header className="teacher-flat-title">
              <div>
                <h1 aria-label="Attendance Overview">Attendance</h1>
                <p>{dateText}</p>
              </div>
              {headerActions}
            </header>
            <section className="teacher-flat-hero">
              <div className="teacher-flat-hero-top">
                <div>
                  <p className="teacher-flat-kicker">{classLabel}</p>
                  <h2>{students.length} {students.length === 1 ? 'student' : 'students'}</h2>
                  <span className={'teacher-flat-day ' + (dayInfo.isWorking ? 'working' : '')}>{dayInfo.isWorking ? 'Working day' : dayInfo.reason}</span>
                </div>
                <ProgressRing value={presentCount} total={students.length} />
              </div>
              <dl className="teacher-flat-metrics">
                <div><dd>{presentCount}</dd><dt>Present</dt></div>
                <div><dd>{pendingCount}</dd><dt>Pending</dt></div>
                <div><dd>{students.length}</dd><dt>Total</dt></div>
              </dl>
              <p className="teacher-flat-scan-caption">{presentCount} of {students.length} {students.length === 1 ? 'student' : 'students'} scanned</p>
            </section>
            <button type="button" className="teacher-flat-cta" aria-label="QR Scanner" onClick={() => onSelectSection('scanner')}>Scan Student QR →</button>
            <section className="teacher-flat-section">
              <div className="teacher-flat-heading-row">
                <h2>Class Register</h2>
                <button type="button" onClick={() => onSelectSection('roster')}>See All</button>
              </div>
              <FlatRoster rows={currentRows.slice(0, 6)} multipleClasses={assignedClasses.length>1} emptyText="No students available for your assigned class yet. Ask your school administrator to check the roster." onSelectStudent={setSelectedStudent} />
            </section>
          </>
        ) : activeSection === 'roster' ? (
          <>
            <header className="teacher-flat-title">
              <div>
                <h1 aria-label="Class / Section Register">Students</h1>
                <p>{classLabel} · {students.length} {students.length === 1 ? 'student' : 'students'}{date !== today ? ' · ' + date : ''}</p>
              </div>
              {headerActions}
            </header>
            <div className="teacher-flat-search">
              <Search size={18} aria-hidden="true"/>
              <input type="search" placeholder="Search name or roll no." aria-label="Search name or roll" value={search} onChange={e=>setSearch(e.target.value)} />
              <button type="button" aria-label="Attendance filters" aria-expanded={showFilters} onClick={()=>setShowFilters(!showFilters)}>Filter</button>
            </div>
            {showFilters && <div className="teacher-flat-filters">
              <label>Attendance date<input type="date" aria-label="Attendance date" value={date} max={today} onChange={e=>setDate(e.target.value || today)}/></label>
              <label>Status<select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value as typeof status)}><option value="all">All</option><option value="attended">Present including late</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="leave">Leave</option><option value="not_marked">Pending</option></select></label>
              {assignedClasses.length > 1 && <label>Class<select aria-label="Filter by class and section" value={classFilter} onChange={e=>setClassFilter(e.target.value)}><option value="all">My assigned classes</option>{assignedClasses.map(c=><option key={c} value={c}>{className(c)}</option>)}</select></label>}
            </div>}
            <div className="teacher-flat-segment" aria-label="Attendance status filters">
              {([{id:'all',label:'All',count:historyRows.length},{id:'attended',label:'Present',count:historyPresent},{id:'not_marked',label:'Pending',count:historyPending}] as const).map(item=>
                <button type="button" key={item.id} aria-pressed={status===item.id} onClick={()=>setStatus(item.id)}>{item.label} {item.count}</button>
              )}
            </div>
            <p className="teacher-flat-banner"><Lock size={14} aria-hidden="true"/> Read-only · Managed by school admin</p>
            <FlatRoster rows={filtered} multipleClasses={assignedClasses.length>1} emptyText={students.length ? 'No students match your filters.' : 'No students available for your assigned class yet. Ask your school administrator to check the roster.'} onSelectStudent={setSelectedStudent} />
            <p className="teacher-flat-total">Showing {filtered.length} of {historyRows.length} {historyRows.length === 1 ? 'student' : 'students'}</p>
          </>
        ) : (
          <>
            {scannerOpen ? (
              <h1 className="teacher-flat-sr" aria-label="QR Gate Scanner">QR Gate Scanner</h1>
            ) : (
              <header className="teacher-flat-title">
                <div>
                  <h1 aria-label="Attendance Reports">Reports</h1>
                  <p>{classLabel} · {schoolName}</p>
                </div>
                {headerActions}
              </header>
            )}
            {children}
          </>
        )}
      </div>
      {showAccount && (
        <div className="teacher-flat-account no-print">
          <p>{userName}</p>
          {onLogout && <button type="button" onClick={onLogout}>Sign Out</button>}
        </div>
      )}
      <nav className="teacher-flat-nav no-print" aria-label="Attendance Module Tabs">
        {nav.map(({id,label,aria,Icon}) => {
          const selected = activeSection===id || id==='overview' && activeSection==='scanner';
          return <button type="button" key={id} aria-label={aria} aria-current={selected?'page':undefined} onClick={()=>onSelectSection(id)}><span><Icon size={22} aria-hidden="true"/></span>{label}</button>;
        })}
      </nav>
      {selectedStudent && <StudentDetailModal student={selectedStudent} onClose={() => setSelectedStudent(null)} />}
    </div>
  );
}
