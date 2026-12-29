import { TEACHER_ANDROID } from '../../teacherAndroid';
import React, { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, ChevronRight, FileBarChart2, Lock, MessageCircle, Phone, Search, Users, X } from 'lucide-react';
import type { Student } from '../../types';
import type { AttendanceConfig, AttendanceFinalizeInput, AttendanceRecord, AttendanceDisplayStatus, AttendanceSession } from '../../types/attendance';
import { attendanceDayStatusLabel, getLocalDateKey, isWorkingDay, makeSessionId, parseClassSection } from '../../utils/attendanceCore';
import { hasValidStudentPhoto } from '../../utils/photoUtils';
import { whatsappChatHref } from '../../utils/whatsappCore';
import type { AttendanceSection } from './AttendanceWorkspaceView';

interface TeacherFlatProps {
  students: Student[];
  records: AttendanceRecord[];
  config: AttendanceConfig;
  assignedClasses: string[];
  sessions: AttendanceSession[];
  activeSection: AttendanceSection;
  onSelectSection: (section: AttendanceSection) => void;
  onFinalizeSession: (input: AttendanceFinalizeInput) => Promise<boolean>;
  onForgotIdMark?: (studentId: string) => Promise<boolean>;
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

function formatCheckInTime(value?: string): string {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const match = raw.match(/^(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (!match) return raw;
  const hours = Number(match[1]);
  const minutes = match[2];
  const suffix = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return `${hour12}:${minutes} ${suffix}`;
}

function studentAttendanceStats(studentId: string, records: AttendanceRecord[], today: string, monthPrefix: string) {
  const mine = records.filter((record) => record.studentId === studentId);
  const monthRows = mine.filter((record) => record.dateKey.startsWith(monthPrefix));
  const present = monthRows.filter((record) => record.status === 'present').length;
  const late = monthRows.filter((record) => record.status === 'late').length;
  const absent = monthRows.filter((record) => record.status === 'absent').length;
  const leave = monthRows.filter((record) => record.status === 'leave').length;
  const marked = present + late + absent + leave;
  const attendedCount = present + late;
  const percent = marked > 0 ? Math.round((attendedCount / marked) * 100) : 0;
  const todayRecord = mine.find((record) => record.dateKey === today);
  return { present, late, absent, leave, percent, todayRecord };
}

function StudentDetailModal({
  student,
  records,
  today,
  onClose,
}: {
  student: Student;
  records: AttendanceRecord[];
  today: string;
  onClose: () => void;
}) {
  const classLabel = className(parseClassSection(student.classGrade).classKey);
  const stats = studentAttendanceStats(student.id, records, today, today.slice(0, 7));
  const todayStatus = stats.todayRecord
    ? `${labels[stats.todayRecord.status]}${stats.todayRecord.markedTimeLocal ? ` at ${formatCheckInTime(stats.todayRecord.markedTimeLocal)}` : ''}`
    : 'Not scanned';
  const detailRows = [
    ['Roll number', student.rollNo, '', ''],
    ['Student ID', student.idCardNumber || student.id, '', ''],
    ['Class / section', classLabel, '', ''],
    ['Father\'s name', student.fatherName, '', ''],
    ['Mother\'s name', student.motherName, '', ''],
    ['Mobile number', student.contactNumber, student.contactNumber ? `tel:${student.contactNumber.replace(/[^\d+]/g, '')}` : '', whatsappChatHref(student.contactNumber) || ''],
    ['Date of birth', student.dob, '', ''],
    ['Blood group', student.bloodGroup, '', ''],
    ['Address', student.address, '', ''],
    ['Admission no.', student.idCardNumber, '', ''],
    ['Emergency contact', student.emergencyContact, student.emergencyContact ? `tel:${student.emergencyContact.replace(/[^\d+]/g, '')}` : '', whatsappChatHref(student.emergencyContact || '') || ''],
    ['Session', student.session, '', ''],
  ].filter((row) => String(row[1] || '').trim());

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
        <div className="teacher-flat-modal-body">
          <div className="teacher-flat-detail-photo">
            {hasValidStudentPhoto(student.photoUrl) ? (
              <img src={student.photoUrl} alt="" />
            ) : (
              <div className="teacher-flat-detail-photo-fallback" aria-hidden="true">No photo</div>
            )}
          </div>
          <section className="teacher-flat-detail-stats" aria-label="Attendance summary">
            <div className="teacher-flat-detail-stats-head">
              <strong>Attendance summary</strong>
              <span className="teacher-flat-detail-percent">{stats.percent}%</span>
            </div>
            <dl>
              <div><dt>Present</dt><dd>{stats.present}</dd></div>
              <div><dt>Late</dt><dd>{stats.late}</dd></div>
              <div><dt>Absent</dt><dd>{stats.absent}</dd></div>
              {stats.leave > 0 && <div><dt>Leave</dt><dd>{stats.leave}</dd></div>}
            </dl>
            <p>Today · {todayStatus}</p>
          </section>
          <dl className="teacher-flat-detail-fields">
            {detailRows.map(([label, value, telHref, waHref]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>
                  {telHref ? <a href={telHref}>{value}</a> : value}
                  {(telHref || waHref) && (
                    <span className="teacher-flat-contact-actions">
                      {telHref && (
                        <a className="teacher-flat-contact-btn" href={telHref} aria-label={`Call ${label}`}>
                          <Phone size={14} aria-hidden="true" /> Call
                        </a>
                      )}
                      {waHref && (
                        <a className="teacher-flat-contact-btn teacher-flat-contact-wa" href={waHref} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp Chat ${label}`}>
                          <MessageCircle size={14} aria-hidden="true" /> WhatsApp Chat
                        </a>
                      )}
                    </span>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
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
  sessions,
  activeSection,
  onSelectSection,
  onFinalizeSession,
  onForgotIdMark,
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
  const [reviewOpen, setReviewOpen] = useState(false);
  const [finalizeBusy, setFinalizeBusy] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotQuery, setForgotQuery] = useState('');
  const [forgotStudentId, setForgotStudentId] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const [forgotError, setForgotError] = useState('');
  const classLabel = assignedClasses.map(className).join(', ') || 'No assigned class';
  const currentRows = useMemo(() => makeRows(students, records, today), [students, records, today]);
  const historyRows = useMemo(() => makeRows(students, records, date).filter(({student}) =>
    classFilter === 'all' || parseClassSection(student.classGrade).classKey === classFilter), [students, records, date, classFilter]);
  const presentCount = currentRows.filter(row => attended(row.status)).length;
  const pendingCount = currentRows.filter(row => !attended(row.status)).length;
  const presentOnlyCount = currentRows.filter(row => row.status === 'present').length;
  const lateCount = currentRows.filter(row => row.status === 'late').length;
  const unmarkedRows = currentRows.filter(row => row.status === 'not_marked');
  const todaySessions = sessions.filter(session => session.dateKey === today);
  const assignedClassKeys = assignedClasses.map(value => parseClassSection(value).classKey);
  const finalizedToday = assignedClassKeys.length > 0 && assignedClassKeys.every(classKey =>
    todaySessions.some(session => parseClassSection(session.classKey).classKey === classKey && session.status === 'finalized')
    || todaySessions.some(session => session.id === makeSessionId(today, classKey) && session.status === 'finalized')
  );
  const canSubmitFinalize = dayInfo.isWorking && students.length > 0 && !finalizedToday;
  const canForgotId = Boolean(onForgotIdMark) && dayInfo.isWorking && !finalizedToday && unmarkedRows.length > 0;
  const forgotMatches = unmarkedRows.filter(({ student }) => {
    const q = forgotQuery.trim().toLowerCase();
    return !q || student.name.toLowerCase().includes(q) || (student.rollNo || '').toLowerCase().includes(q);
  });
  const selectedForgot = unmarkedRows.find((row) => row.student.id === forgotStudentId)?.student || null;
  const openForgotId = (studentId = '') => {
    setForgotQuery('');
    setForgotStudentId(studentId);
    setForgotError('');
    setForgotOpen(true);
  };
  const submitForgotId = async () => {
    if (!onForgotIdMark || !selectedForgot || forgotBusy) return;
    setForgotBusy(true);
    setForgotError('');
    try {
      const ok = await onForgotIdMark(selectedForgot.id);
      if (ok) {
        setForgotOpen(false);
        setForgotStudentId('');
      } else {
        setForgotError('Could not mark this student. They may already be marked, or the class session is closed.');
      }
    } finally {
      setForgotBusy(false);
    }
  };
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
                  <span className={'teacher-flat-day ' + (dayInfo.isWorking && !dayInfo.calendarType ? 'working' : '')}>{attendanceDayStatusLabel(dayInfo)}</span>
                  {dayInfo.isHoliday && <p className="teacher-flat-calendar-banner" role="status">Holiday · {dayInfo.calendarLabel || dayInfo.reason}. Attendance is closed today.</p>}
                  {(dayInfo.calendarType === 'exam' || dayInfo.calendarType === 'half_day') && (
                    <p className="teacher-flat-calendar-banner exam" role="status">{dayInfo.calendarType === 'exam' ? 'Exam' : 'Half-Day'} · {dayInfo.calendarLabel}</p>
                  )}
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
            {canForgotId && (
              <button type="button" className="teacher-flat-forgot" onClick={() => openForgotId()}>Forgot ID Card</button>
            )}
            {finalizedToday ? (
              <p className="teacher-flat-finalized" role="status">Finalized</p>
            ) : canSubmitFinalize ? (
              <button type="button" className="teacher-flat-finalize" onClick={() => setReviewOpen(true)}>Submit / Finalize</button>
            ) : null}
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
      {selectedStudent && <StudentDetailModal student={selectedStudent} records={records} today={today} onClose={() => setSelectedStudent(null)} />}
      {forgotOpen && (
        <div className="teacher-flat-modal" role="dialog" aria-modal="true" aria-labelledby="teacher-forgot-id-title">
          <button type="button" className="teacher-flat-modal-backdrop" aria-label="Close Forgot ID Card" disabled={forgotBusy} onClick={() => { if (!forgotBusy) setForgotOpen(false); }} />
          <div className="teacher-flat-modal-card">
            <div className="teacher-flat-modal-head">
              <h2 id="teacher-forgot-id-title">Forgot ID Card</h2>
              <button type="button" className="teacher-flat-modal-close" aria-label="Close" disabled={forgotBusy} onClick={() => setForgotOpen(false)}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="teacher-flat-modal-body">
              <p className="teacher-flat-review-copy">Search unmarked students in your assigned class. Present or Late is chosen from the school late cutoff, same as a QR scan.</p>
              <div className="teacher-flat-search">
                <Search size={18} aria-hidden="true" />
                <input type="search" placeholder="Search name or roll no." aria-label="Search unmarked students" value={forgotQuery} onChange={(e) => setForgotQuery(e.target.value)} />
              </div>
              <ul className="teacher-flat-unmarked" aria-label="Unmarked students for Forgot ID Card">
                {forgotMatches.length === 0 ? (
                  <li className="teacher-flat-empty">No unmarked students match this search.</li>
                ) : forgotMatches.map(({ student }) => (
                  <li key={student.id}>
                    <button type="button" className={'teacher-flat-forgot-pick' + (forgotStudentId === student.id ? ' selected' : '')} onClick={() => setForgotStudentId(student.id)}>
                      <strong>{student.name}</strong>
                      <span>Roll {student.rollNo || '—'}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {forgotError && <p className="teacher-flat-forgot-error" role="alert">{forgotError}</p>}
            </div>
            <button
              type="button"
              className="teacher-flat-finalize teacher-flat-finalize-confirm"
              disabled={!selectedForgot || forgotBusy}
              onClick={() => { void submitForgotId(); }}
            >
              {forgotBusy ? 'Marking…' : 'Mark Present (Forgot ID Card)'}
            </button>
          </div>
        </div>
      )}
      {reviewOpen && (
        <div className="teacher-flat-modal" role="dialog" aria-modal="true" aria-labelledby="teacher-finalize-title">
          <button type="button" className="teacher-flat-modal-backdrop" aria-label="Close attendance review" disabled={finalizeBusy} onClick={() => { if (!finalizeBusy) setReviewOpen(false); }} />
          <div className="teacher-flat-modal-card">
            <div className="teacher-flat-modal-head">
              <h2 id="teacher-finalize-title">Review attendance</h2>
              <button type="button" className="teacher-flat-modal-close" aria-label="Close" disabled={finalizeBusy} onClick={() => setReviewOpen(false)}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            <div className="teacher-flat-modal-body">
              <dl className="teacher-flat-review-counts">
                <div><dt>Present</dt><dd>{presentOnlyCount}</dd></div>
                <div><dt>Late</dt><dd>{lateCount}</dd></div>
                <div><dt>Unmarked</dt><dd>{unmarkedRows.length}</dd></div>
                <div><dt>Total</dt><dd>{students.length}</dd></div>
              </dl>
              <p className="teacher-flat-review-copy">Unmarked students will be marked Absent after you confirm. Use Forgot ID Card for anyone present without a card.</p>
              {canForgotId && (
                <button type="button" className="teacher-flat-forgot" onClick={() => { setReviewOpen(false); openForgotId(); }}>Forgot ID Card</button>
              )}
              <ul className="teacher-flat-unmarked" aria-label="Unmarked students">
                {unmarkedRows.length === 0 ? (
                  <li className="teacher-flat-empty">Every student is already marked.</li>
                ) : unmarkedRows.map(({ student }) => (
                  <li key={student.id}>
                    <strong>{student.name}</strong>
                    <span>Roll {student.rollNo || '—'}</span>
                    {canForgotId && (
                      <button type="button" className="teacher-flat-forgot-inline" onClick={() => { setReviewOpen(false); openForgotId(student.id); }}>Forgot ID Card</button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
            <button
              type="button"
              className="teacher-flat-finalize teacher-flat-finalize-confirm"
              disabled={finalizeBusy}
              onClick={() => {
                void (async () => {
                  setFinalizeBusy(true);
                  try {
                    let ok = true;
                    for (const classKey of assignedClassKeys) {
                      const already = todaySessions.some(session =>
                        (parseClassSection(session.classKey).classKey === classKey || session.id === makeSessionId(today, classKey))
                        && session.status === 'finalized'
                      );
                      if (already) continue;
                      const result = await onFinalizeSession({
                        dateKey: today,
                        classKey,
                        unmarkedAction: 'mark_absent',
                        reason: 'Teacher finalized class attendance',
                      });
                      if (!result) ok = false;
                    }
                    if (ok) setReviewOpen(false);
                  } finally {
                    setFinalizeBusy(false);
                  }
                })();
              }}
            >
              {finalizeBusy ? 'Finalizing…' : 'Finalize & Mark Remaining Absent'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
