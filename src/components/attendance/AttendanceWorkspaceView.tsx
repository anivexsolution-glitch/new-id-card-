import React, { useMemo } from 'react';
import { CalendarCheck } from 'lucide-react';
import type { Student } from '../../types';
import type {
  AttendanceAuditLog,
  AttendanceConfig,
  AttendanceCorrectionInput,
  AttendanceFinalizeInput,
  AttendanceNotificationOutboxItem,
  AttendanceOperator,
  AttendanceOperatorContext,
  AttendanceRecord,
  AttendanceScanResult,
  AttendanceSession,
  AttendanceStatus,
  ClassTeacherAssignment,
  TeacherInvite,
  TeacherMembership,
} from '../../types/attendance';
import { attendanceDayStatusLabel, getLocalDateKey, isWorkingDay, normalizeClassSlug, parseClassSection } from '../../utils/attendanceCore';
import { AttendanceOverviewPanel } from './AttendanceOverviewPanel';
import { AttendanceScannerPanel } from './AttendanceScannerPanel';
import { AttendanceRosterPanel } from './AttendanceRosterPanel';
import { TeacherAssignmentsPanel } from './TeacherAssignmentsPanel';
import { AttendanceReportsPanel } from './AttendanceReportsPanel';
import { AttendanceSettingsPanel } from './AttendanceSettingsPanel';
import './attendance-ui.css';
import { TeacherFlatView } from './TeacherFlatView';
import './teacher-flat.css';

export type AttendanceSection =
  | 'overview'
  | 'scanner'
  | 'roster'
  | 'teachers'
  | 'reports'
  | 'settings';

interface AttendanceWorkspaceViewProps {
  activeSection: AttendanceSection;
  onSelectSection: (section: AttendanceSection) => void;
  students: Student[];
  schoolName: string;
  ownerUid: string;
  operator: AttendanceOperatorContext;
  config: AttendanceConfig;
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  auditLogs: AttendanceAuditLog[];
  notifications: AttendanceNotificationOutboxItem[];
  operators: AttendanceOperator[];
  isTeacherPortal?: boolean;
  teacherUserName?: string;
  teacherUserEmail?: string;
  onTeacherLogout?: () => void;
  teacherMemberships?: TeacherMembership[];
  classAssignments?: ClassTeacherAssignment[];
  sessionInvites?: TeacherInvite[];
  onInviteCreated?: (invite: TeacherInvite) => void;
  onInviteUpdated?: (inviteCode: string, status: 'pending' | 'accepted' | 'revoked') => void;
  onToast?: (message: string, tone?: 'success' | 'error') => void;
  onScanPayload: (params: {
    rawPayload: string;
    source: 'qr_camera' | 'qr_usb' | 'qr_image' | 'qr_manual';
    dateKey: string;
    allowHolidayOverride: boolean;
  }) => Promise<AttendanceScanResult>;
  onMarkManual: (params: {
    studentId: string;
    dateKey: string;
    status: AttendanceStatus;
    note?: string;
  }) => Promise<boolean>;
  onFinalizeSession: (input: AttendanceFinalizeInput) => Promise<boolean>;
  onForgotIdMark?: (studentId: string) => Promise<boolean>;
  allowManualAttendance?: boolean;
  onCorrectAttendance: (input: AttendanceCorrectionInput) => Promise<boolean>;
  onSaveConfig: (next: AttendanceConfig, reason: string) => Promise<void>;
  onUpsertOperator: (op: AttendanceOperator) => Promise<void>;
  onDeleteOperator: (operatorUid: string) => Promise<void>;
}

export const AttendanceWorkspaceView: React.FC<AttendanceWorkspaceViewProps> = ({
  activeSection,
  onSelectSection,
  students: suppliedStudents,
  schoolName,
  ownerUid,
  operator,
  config,
  sessions: suppliedSessions,
  records: suppliedRecords,
  auditLogs,
  notifications,
  operators,
  isTeacherPortal = false,
  teacherUserName,
  teacherUserEmail,
  onTeacherLogout,
  teacherMemberships = [],
  classAssignments = [],
  sessionInvites = [],
  onInviteCreated,
  onInviteUpdated,
  onToast,
  onScanPayload,
  onMarkManual,
  onFinalizeSession,
  onForgotIdMark,
  allowManualAttendance = false,
  onCorrectAttendance,
  onSaveConfig,
  onUpsertOperator,
  onDeleteOperator,
}) => {
  const isAdmin = !isTeacherPortal && operator.role === 'admin';
  // Teacher subscriptions are permission-scoped by the service; filter rendered data
  // again to avoid displaying stale roster records after a class reassignment.
  const assignedSlugs = useMemo(() => new Set(operator.assignedClassSlugs || []), [operator.assignedClassSlugs]);
  const students = useMemo(() => isTeacherPortal
    ? suppliedStudents.filter((student) => assignedSlugs.has(normalizeClassSlug(parseClassSection(student.classGrade).classKey)))
    : suppliedStudents, [isTeacherPortal, suppliedStudents, assignedSlugs]);
  const visibleStudentIds = useMemo(() => new Set(students.map((student) => student.id)), [students]);
  const records = useMemo(() => isTeacherPortal
    ? suppliedRecords.filter((record) => visibleStudentIds.has(record.studentId) && assignedSlugs.has(normalizeClassSlug(record.classSlug || record.classKey)))
    : suppliedRecords, [isTeacherPortal, suppliedRecords, assignedSlugs, visibleStudentIds]);
  const sessions = useMemo(() => isTeacherPortal
    ? suppliedSessions.filter((session) => assignedSlugs.has(normalizeClassSlug(session.classSlug || session.classKey)))
    : suppliedSessions, [isTeacherPortal, suppliedSessions, assignedSlugs]);


  const todayKey = useMemo(
    () => getLocalDateKey(new Date(), config.timezone),
    [config.timezone]
  );

  const dayInfo = useMemo(() => isWorkingDay(todayKey, config), [todayKey, config]);

  const todayStats = useMemo(() => {
    const todayRecs = records.filter((r) => r.dateKey === todayKey);
    const present = todayRecs.filter((r) => r.status === 'present').length;
    const late = todayRecs.filter((r) => r.status === 'late').length;
    const absent = todayRecs.filter((r) => r.status === 'absent').length;
    const leave = todayRecs.filter((r) => r.status === 'leave').length;
    const notMarked = Math.max(0, students.length - todayRecs.length);
    return { present, late, absent, leave, notMarked };
  }, [records, students.length, todayKey]);

  // Defense-in-depth: never render admin-only sections for teachers even if state stale
  const effectiveSection: AttendanceSection =
    !isAdmin && (activeSection === 'teachers' || activeSection === 'settings')
      ? 'overview'
      : activeSection;

  const assignedLabel = useMemo(() => {
    if (!isTeacherPortal) return '';
    return classAssignments
      .filter((a) => a.status === 'active')
      .map((a) => a.classKey)
      .join(', ');
  }, [isTeacherPortal, classAssignments]);

  if (isTeacherPortal) {
    return (
      <TeacherFlatView
        students={students}
        records={records}
        config={config}
        assignedClasses={classAssignments.filter((a) => a.status === 'active' && assignedSlugs.has(a.classSlug)).map((a) => a.classKey)}
        sessions={sessions}
        activeSection={effectiveSection}
        onSelectSection={onSelectSection}
        onFinalizeSession={onFinalizeSession}
        onForgotIdMark={onForgotIdMark}
        onManualMark={onMarkManual}
        allowManualAttendance={allowManualAttendance || config.allowManualAttendance === true}
        schoolName={schoolName}
        userName={teacherUserName}
        userEmail={teacherUserEmail}
        onLogout={onTeacherLogout}
      >
        {effectiveSection === 'scanner' && (
          <AttendanceScannerPanel
            students={students}
            records={records}
            config={config}
            operator={operator}
            cameraOnly
            schoolName={schoolName}
            onExitCamera={() => onSelectSection('overview')}
            onScanPayload={onScanPayload}
          />
        )}
        {effectiveSection === 'reports' && (
          <AttendanceReportsPanel students={students} records={records} sessions={sessions} config={config} schoolName={schoolName} teacherLayout />
        )}
      </TeacherFlatView>
    );
  }

  return (
    <div className="attendance-workspace min-w-0 w-full px-3 py-4 sm:p-6 max-w-[1360px] mx-auto space-y-4">
      {/* Header Strip */}
      <div className="no-print flex flex-col lg:flex-row lg:items-end justify-between gap-3 border-b border-[#E3E7EB] pb-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[#536477] flex items-start gap-1.5 break-words">
            <CalendarCheck aria-hidden="true" className="w-4 h-4 shrink-0" />
            <span>
              {isTeacherPortal ? 'Teacher Attendance Portal' : 'Student Attendance'} · {schoolName}
            </span>
          </p>
          <h1 className="text-xl sm:text-2xl font-bold text-[#202B38] tracking-tight mt-0.5">
            {effectiveSection === 'overview'
              ? 'Attendance Overview'
              : effectiveSection === 'scanner'
              ? 'QR Gate Scanner'
              : effectiveSection === 'roster'
              ? 'Class / Section Register'
              : effectiveSection === 'teachers'
              ? 'Teachers & Class Assignments'
              : effectiveSection === 'reports'
              ? 'Attendance Reports'
              : 'Attendance Settings'}
          </h1>
          <p className="text-sm text-[#536477] mt-1 tabular-nums break-words">
            {todayKey} · {config.timezone} · {attendanceDayStatusLabel(dayInfo)}
            {isTeacherPortal && assignedLabel ? ` · Assigned: ${assignedLabel}` : ''}
          </p>
        </div>

        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 text-xs tabular-nums lg:shrink-0 attendance-summary">
          <div>
            <span className="text-[#75808C] mr-1">Present</span>
            <span className="font-bold text-[#25845A]">{todayStats.present}</span>
          </div>
          <div>
            <span className="text-[#75808C] mr-1">Late</span>
            <span className="font-bold text-[#C18A38]">{todayStats.late}</span>
          </div>
          <div>
            <span className="text-[#75808C] mr-1">Absent</span>
            <span className="font-bold text-[#C44949]">{todayStats.absent}</span>
          </div>
          <div>
            <span className="text-[#75808C] mr-1">Leave</span>
            <span className="font-bold text-[#536477]">{todayStats.leave}</span>
          </div>
          <div>
            <span className="text-[#75808C] mr-1">Not marked</span>
            <span className="font-bold text-[#202B38]">{todayStats.notMarked}</span>
          </div>
        </div>
      </div>

      {dayInfo.isHoliday && (
        <div className="bg-[#FDF8EE] border border-[#EED6A5] rounded-[10px] px-4 py-2.5 text-xs text-[#8A5D1B]" role="status">
          <strong>Holiday · {dayInfo.calendarLabel || dayInfo.reason}:</strong> {todayKey} is a declared holiday. Auto-absent backup skips this date.
        </div>
      )}
      {(dayInfo.calendarType === 'exam' || dayInfo.calendarType === 'half_day') && (
        <div className="bg-[#EEF5FF] border border-[#C9DEFF] rounded-[10px] px-4 py-2.5 text-xs text-[#1D4E89]" role="status">
          <strong>{dayInfo.calendarType === 'exam' ? 'Exam' : 'Half-Day'} · {dayInfo.calendarLabel}:</strong> Attendance can still be taken normally today.
        </div>
      )}

      {/* Active Section */}
      {effectiveSection === 'overview' && (
        <AttendanceOverviewPanel
          students={students}
          records={records}
          sessions={sessions}
          config={config}
          operatorRole={operator.role}
          assignments={classAssignments}
          schoolName={schoolName}
          isTeacherPortal={isTeacherPortal}
        />
      )}

      {effectiveSection === 'scanner' && (
        <AttendanceScannerPanel
          students={students}
          records={records}
          config={config}
          operator={operator}
          cameraOnly={isTeacherPortal || operator.role === 'teacher'}
          schoolName={schoolName}
          onScanPayload={onScanPayload}
        />
      )}

      {effectiveSection === 'roster' && (
        <AttendanceRosterPanel
          students={students}
          records={records}
          sessions={sessions}
          config={config}
          operatorRole={isTeacherPortal ? 'teacher' : operator.role}
          assignedClasses={isTeacherPortal ? classAssignments.filter((a) => a.status === 'active').map((a) => a.classKey) : undefined}
          onMarkManual={onMarkManual}
          onFinalizeSession={onFinalizeSession}
          onCorrectAttendance={onCorrectAttendance}
        />
      )}

      {isAdmin && effectiveSection === 'teachers' && (
        <TeacherAssignmentsPanel
          ownerId={ownerUid}
          schoolName={schoolName}
          students={students}
          config={config}
          operator={operator}
          memberships={teacherMemberships}
          assignments={classAssignments}
          sessionInvites={sessionInvites}
          onInviteCreated={onInviteCreated || (() => undefined)}
          onInviteUpdated={onInviteUpdated || (() => undefined)}
          onSaveConfig={onSaveConfig}
          onToast={onToast || (() => undefined)}
        />
      )}

      {effectiveSection === 'reports' && (
        <AttendanceReportsPanel
          students={students}
          records={records}
          sessions={sessions}
          config={config}
          schoolName={schoolName}
        />
      )}

      {isAdmin && effectiveSection === 'settings' && (
        <AttendanceSettingsPanel
          config={config}
          operators={operators}
          notifications={notifications}
          auditLogs={auditLogs}
          operatorRole={operator.role}
          ownerUid={ownerUid}
          schoolName={schoolName}
          onSaveConfig={onSaveConfig}
          onUpsertOperator={onUpsertOperator}
          onDeleteOperator={onDeleteOperator}
        />
      )}
    </div>
  );
};
