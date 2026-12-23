import React, { useMemo } from 'react';
import {
  CalendarCheck,
  FileBarChart2,
  LayoutDashboard,
  QrCode,
  Settings,
  UserCheck,
  Users,
} from 'lucide-react';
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
import { getLocalDateKey, isWorkingDay } from '../../utils/attendanceCore';
import { AttendanceOverviewPanel } from './AttendanceOverviewPanel';
import { AttendanceScannerPanel } from './AttendanceScannerPanel';
import { AttendanceRosterPanel } from './AttendanceRosterPanel';
import { TeacherAssignmentsPanel } from './TeacherAssignmentsPanel';
import { AttendanceReportsPanel } from './AttendanceReportsPanel';
import { AttendanceSettingsPanel } from './AttendanceSettingsPanel';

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
  onCorrectAttendance: (input: AttendanceCorrectionInput) => Promise<boolean>;
  onSaveConfig: (next: AttendanceConfig, reason: string) => Promise<void>;
  onUpsertOperator: (op: AttendanceOperator) => Promise<void>;
  onDeleteOperator: (operatorUid: string) => Promise<void>;
}

export const AttendanceWorkspaceView: React.FC<AttendanceWorkspaceViewProps> = ({
  activeSection,
  onSelectSection,
  students,
  schoolName,
  ownerUid,
  operator,
  config,
  sessions,
  records,
  auditLogs,
  notifications,
  operators,
  isTeacherPortal = false,
  teacherMemberships = [],
  classAssignments = [],
  sessionInvites = [],
  onInviteCreated,
  onInviteUpdated,
  onToast,
  onScanPayload,
  onMarkManual,
  onFinalizeSession,
  onCorrectAttendance,
  onSaveConfig,
  onUpsertOperator,
  onDeleteOperator,
}) => {
  const isAdmin = !isTeacherPortal && operator.role === 'admin';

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

  const tabs: { id: AttendanceSection; label: string; icon: React.ElementType }[] = isAdmin
    ? [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'scanner', label: 'QR Scanner', icon: QrCode },
        { id: 'roster', label: 'Class Register', icon: Users },
        { id: 'teachers', label: 'Teachers & Classes', icon: UserCheck },
        { id: 'reports', label: 'Reports & CSV', icon: FileBarChart2 },
        { id: 'settings', label: 'Settings', icon: Settings },
      ]
    : [
        { id: 'overview', label: 'Overview', icon: LayoutDashboard },
        { id: 'scanner', label: 'QR Scanner', icon: QrCode },
        { id: 'roster', label: 'Class Register', icon: Users },
        { id: 'reports', label: 'Reports & CSV', icon: FileBarChart2 },
      ];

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

  return (
    <div className="p-4 sm:p-6 max-w-[1360px] mx-auto space-y-5">
      {/* Header Strip */}
      <div className="no-print flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-[#E3E7EB] pb-4">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#A77C50] flex items-center gap-1.5">
            <CalendarCheck className="w-3.5 h-3.5" />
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
          <p className="text-xs text-[#536477] mt-1 font-mono tabular-nums">
            {todayKey} · {config.timezone} · {dayInfo.isWorking ? 'Working day' : dayInfo.reason}
            {isTeacherPortal && assignedLabel ? ` · Assigned: ${assignedLabel}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums shrink-0">
          <div>
            <span className="text-[#75808C] mr-1">P</span>
            <span className="font-bold text-[#25845A]">{todayStats.present}</span>
          </div>
          <div>
            <span className="text-[#75808C] mr-1">L</span>
            <span className="font-bold text-[#C18A38]">{todayStats.late}</span>
          </div>
          <div>
            <span className="text-[#75808C] mr-1">A</span>
            <span className="font-bold text-[#C44949]">{todayStats.absent}</span>
          </div>
          <div>
            <span className="text-[#75808C] mr-1">LV</span>
            <span className="font-bold text-[#536477]">{todayStats.leave}</span>
          </div>
          <div>
            <span className="text-[#75808C] mr-1">NM</span>
            <span className="font-bold text-[#202B38]">{todayStats.notMarked}</span>
          </div>
        </div>
      </div>

      {/* Section Tabs */}
      <nav
        aria-label="Attendance Module Tabs"
        className="no-print flex items-center gap-1.5 overflow-x-auto pb-1"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = effectiveSection === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectSection(tab.id)}
              className={`inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#24364B] text-white'
                  : 'bg-white border border-[#E3E7EB] text-[#536477] hover:bg-[#F5F6F7] hover:text-[#202B38]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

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
          onNavigateSection={(sec) => {
            if (!isAdmin && (sec === 'teachers' || sec === 'settings')) return;
            onSelectSection(sec);
          }}
        />
      )}

      {effectiveSection === 'scanner' && (
        <AttendanceScannerPanel
          students={students}
          records={records}
          config={config}
          operator={operator}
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
          onSaveConfig={onSaveConfig}
          onUpsertOperator={onUpsertOperator}
          onDeleteOperator={onDeleteOperator}
        />
      )}
    </div>
  );
};
