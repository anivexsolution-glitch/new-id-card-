import React from 'react';
import { MessageCircle, Phone, X } from 'lucide-react';
import type { Student } from '../../types';
import type { AttendanceDisplayStatus, AttendanceRecord } from '../../types/attendance';
import { parseClassSection } from '../../utils/attendanceCore';
import { hasValidStudentPhoto } from '../../utils/photoUtils';
import { whatsappChatHref } from '../../utils/whatsappCore';

const labels: Record<AttendanceDisplayStatus, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  leave: 'Leave',
  not_marked: 'Pending',
};

function className(value: string): string {
  const normalized = value.replace(/\s*-\s*/g, '-');
  return /^class\b/i.test(normalized) ? normalized : 'Class ' + normalized;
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

export function TeacherStudentDetailModal({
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

export { formatCheckInTime };
