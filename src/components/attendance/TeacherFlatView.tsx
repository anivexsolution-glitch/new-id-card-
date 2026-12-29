import { TEACHER_ANDROID } from '../../teacherAndroid';
import React, { useMemo, useState } from 'react';
import { ArrowRight, CalendarCheck, ChevronRight, FileBarChart2, Lock, QrCode, Search, SlidersHorizontal, Users, X } from 'lucide-react';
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
  children?: React.ReactNode;
}

type TeacherRow = { student: Student; record?: AttendanceRecord; status: AttendanceDisplayStatus };
const labels: Record<AttendanceDisplayStatus, string> = {
  present: 'Present', late: 'Late', absent: 'Absent', leave: 'Leave', not_marked: 'Not scanned',
};

function className(value: string): string {
  const normalized = value.replace(/\s*-\s*/g, '-');
  return /^class\b/i.test(normalized) ? normalized : 'Class ' + normalized;
}

function makeRows(students: Student[], records: AttendanceRecord[], date: string): TeacherRow[] {
  const byStudent = new Map(records.filter(r => r.dateKey === date).map(r => [r.studentId, r]));
  return students.map<TeacherRow>(student => {
    const record = byStudent.get(student.id);
    return { student, record, status: record?.status || 'not_marked' };
  }).sort((a,b) => (a.student.classGrade || '').localeCompare(b.student.classGrade || '')
    || (a.student.rollNo || a.student.name).localeCompare(b.student.rollNo || b.student.name, undefined, { numeric: true }));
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
  dateLabel = 'Status',
  multipleClasses,
  emptyText,
  onSelectStudent,
}: {
  rows: TeacherRow[];
  dateLabel?: string;
  multipleClasses?: boolean;
  emptyText: string;
  onSelectStudent: (student: Student) => void;
}) {
  return (
    <table className="teacher-flat-roster">
      <thead><tr><th scope="col">Roll</th><th scope="col">Student</th><th scope="col">{dateLabel}</th></tr></thead>
      <tbody>
        {rows.length === 0 ? <tr><td colSpan={3} className="teacher-flat-empty">{emptyText}</td></tr> : rows.map(({ student, record, status }) => (
          <tr key={student.id}>
            <td>{student.rollNo || '-'}</td>
            <td>
              <button type="button" className="teacher-flat-student-btn" onClick={() => onSelectStudent(student)}>
                <strong>{student.name}</strong>
                {multipleClasses && <small>{className(parseClassSection(student.classGrade).classKey)}</small>}
              </button>
            </td>
            <td><div className={'teacher-flat-status teacher-flat-status-' + status}><i aria-hidden="true" /><span>{labels[status]}</span></div>
              {record?.markedTimeLocal && <small className="teacher-flat-time">{record.markedTimeLocal}</small>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function TeacherFlatView({ students, records, config, assignedClasses, activeSection, onSelectSection, children }: TeacherFlatProps) {
  const today = getLocalDateKey(new Date(), config.timezone);
  const dateText = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: config.timezone }).format(new Date());
  const dayInfo = isWorkingDay(today, config);
  const [date, setDate] = useState(today);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'all' | 'attended' | AttendanceDisplayStatus>('all');
  const [classFilter, setClassFilter] = useState('all');
  const [showFilters, setShowFilters] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<Student | null>(null);
  const classLabel = assignedClasses.map(className).join(', ') || 'No assigned class';
  const currentRows = useMemo(() => makeRows(students, records, today), [students, records, today]);
  const historyRows = useMemo(() => makeRows(students, records, date).filter(({student}) =>
    classFilter === 'all' || parseClassSection(student.classGrade).classKey === classFilter), [students, records, date, classFilter]);
  const presentCount = currentRows.filter(row => row.status === 'present' || row.status === 'late').length;
  const notScannedCount = currentRows.filter(row => row.status === 'not_marked').length;
  const scanCount = currentRows.filter(row => row.record?.source.startsWith('qr_')).length;
  const historyPresent = historyRows.filter(row => row.status === 'present' || row.status === 'late').length;
  const historyMissing = historyRows.filter(row => row.status === 'not_marked').length;
  const filtered = historyRows.filter(row => {
    const q = search.trim().toLowerCase();
    return (!q || row.student.name.toLowerCase().includes(q) || (row.student.rollNo || '').toLowerCase().includes(q))
      && (status === 'all' || (status === 'attended' ? row.status === 'present' || row.status === 'late' : row.status === status));
  });
  const nav = [
    { id: 'overview' as const, label: 'Attendance', aria: 'Overview', Icon: CalendarCheck },
    { id: 'roster' as const, label: 'Students', aria: 'Class Register', Icon: Users },
    { id: 'reports' as const, label: 'Reports', aria: TEACHER_ANDROID ? 'Reports' : 'Reports & CSV', Icon: FileBarChart2 },
  ];

  return (
    <div className="teacher-flat-shell attendance-workspace">
      <div className="teacher-flat-content">
        {activeSection === 'overview' ? (
          <>
            <header className="teacher-flat-title"><h1 aria-label="Attendance Overview">Attendance</h1><p>{dateText}</p></header>
            <section className="teacher-flat-section teacher-flat-class">
              <div><p>Assigned class</p><h2>{classLabel}</h2><p>{students.length} {students.length === 1 ? 'student' : 'students'}</p></div>
              <span className={'teacher-flat-day ' + (dayInfo.isWorking ? 'working' : '')}><i aria-hidden="true" />{dayInfo.isWorking ? 'Working day' : dayInfo.reason}</span>
            </section>
            <section className="teacher-flat-section teacher-flat-today">
              <h2>Today&apos;s register</h2>
              <dl className="teacher-flat-metrics">
                <div><dd className="teacher-flat-green">{presentCount}</dd><dt>Present</dt></div>
                <div><dd>{notScannedCount}</dd><dt>Not scanned</dt></div>
                <div><dd>{students.length}</dd><dt>Total</dt></div>
              </dl>
              <div className="teacher-flat-progress" role="progressbar" aria-label="Students scanned" aria-valuemin={0} aria-valuemax={Math.max(students.length,1)} aria-valuenow={scanCount}><span style={{ width: (students.length ? Math.min(100,scanCount/students.length*100) : 0) + '%' }} /></div>
              <p>{scanCount} of {students.length} {students.length === 1 ? 'student' : 'students'} scanned</p>
              <button type="button" className="teacher-flat-cta" aria-label="QR Scanner" onClick={() => onSelectSection('scanner')}><QrCode aria-hidden="true" size={22}/><strong>Scan student QR</strong><ArrowRight aria-hidden="true" size={20}/></button>
              <p>Scan the QR on the back of the student ID card.</p>
            </section>
            <section className="teacher-flat-section">
              <div className="teacher-flat-heading-row"><h2>Class register</h2><button type="button" onClick={() => onSelectSection('roster')}>View all <ChevronRight size={17} aria-hidden="true"/></button></div>
              <p>Tap a student to view class and parent contact details.</p>
              <FlatRoster rows={currentRows.slice(0,3)} multipleClasses={assignedClasses.length>1} emptyText="No students available for your assigned class yet. Ask your school administrator to check the roster." onSelectStudent={setSelectedStudent} />
              <p className="teacher-flat-readonly"><Lock size={18} aria-hidden="true"/> Only the school admin can make manual changes.</p>
            </section>
          </>
        ) : activeSection === 'roster' ? (
          <>
            <header className="teacher-flat-title"><h1 aria-label="Class / Section Register">Students</h1><p>{classLabel} · {students.length} {students.length === 1 ? 'student' : 'students'}{date !== today ? ' · ' + date : ''}</p></header>
            <div className="teacher-flat-search">
              <Search size={21} aria-hidden="true"/>
              <input type="search" placeholder="Search student name or roll no." aria-label="Search name or roll" value={search} onChange={e=>setSearch(e.target.value)} />
              <button type="button" aria-label="Attendance filters" aria-expanded={showFilters} onClick={()=>setShowFilters(!showFilters)}><SlidersHorizontal size={21} aria-hidden="true"/></button>
            </div>
            {showFilters && <div className="teacher-flat-filters">
              <label>Attendance date<input type="date" aria-label="Attendance date" value={date} max={today} onChange={e=>setDate(e.target.value || today)}/></label>
              <label>Status<select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value as typeof status)}><option value="all">All</option><option value="attended">Present including late</option><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="leave">Leave</option><option value="not_marked">Not scanned</option></select></label>
              {assignedClasses.length > 1 && <label>Class<select aria-label="Filter by class and section" value={classFilter} onChange={e=>setClassFilter(e.target.value)}><option value="all">My assigned classes</option>{assignedClasses.map(c=><option key={c} value={c}>{className(c)}</option>)}</select></label>}
            </div>}
            <div className="teacher-flat-chips" aria-label="Attendance status filters">
              {([{id:'all',label:'All',count:historyRows.length},{id:'attended',label:'Present',count:historyPresent},{id:'not_marked',label:'Not scanned',count:historyMissing}] as const).map(item=>
                <button type="button" key={item.id} aria-pressed={status===item.id} onClick={()=>setStatus(item.id)}>{item.label} · {item.count}</button>
              )}
            </div>
            <p className="teacher-flat-banner"><Lock size={18} aria-hidden="true"/> Read-only · Corrections by school admin</p>
            <FlatRoster rows={filtered} dateLabel={date===today ? "Today's status" : 'Status'} multipleClasses={assignedClasses.length>1} emptyText={students.length ? 'No students match your filters.' : 'No students available for your assigned class yet. Ask your school administrator to check the roster.'} onSelectStudent={setSelectedStudent} />
            <p className="teacher-flat-total">Showing {filtered.length} of {historyRows.length} {historyRows.length === 1 ? 'student' : 'students'}</p>
          </>
        ) : (
          <>
            <header className="teacher-flat-title">
              <h1>{activeSection==='scanner' ? 'QR Gate Scanner' : 'Attendance Reports'}</h1>
              <p>{classLabel} · {activeSection==='scanner' ? dateText : 'Assigned class data only'}</p>
            </header>
            {children}
          </>
        )}
      </div>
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
