import React, { useMemo } from 'react';
import {
  ArrowRight,
  CalendarCheck,
  CreditCard,
  KeyRound,
} from 'lucide-react';
import type { ActiveNavTab, AuthenticatedUser, SchoolSettings, Student } from '../../types';
import type {
  AttendanceConfig,
  AttendanceNotificationOutboxItem,
  AttendanceRecord,
  AttendanceRole,
  AttendanceSession,
} from '../../types/attendance';
import { getLocalDateKey, isWorkingDay, parseClassSection } from '../../utils/attendanceCore';
import { hasValidStudentPhoto } from '../../utils/photoUtils';
import { isValidAttendanceToken } from '../../utils/attendanceQr';

interface AttendanceHubViewProps {
  students: Student[];
  schoolSettings: SchoolSettings;
  currentUser: AuthenticatedUser | null;
  attendanceConfig: AttendanceConfig;
  attendanceRecords: AttendanceRecord[];
  attendanceSessions: AttendanceSession[];
  attendanceNotifications: AttendanceNotificationOutboxItem[];
  operatorRole: AttendanceRole;
  isDemoMode: boolean;
  onNavigate: (tab: ActiveNavTab) => void;
  onOpenAttendanceSection: (section: 'overview' | 'scanner' | 'roster' | 'teachers' | 'reports' | 'settings') => void;
  onNavigateToStudents: (filter: 'all' | 'generated' | 'pending' | 'missing_photo') => void;
  onOpenTeacherJoin?: () => void;
}

export const AttendanceHubView: React.FC<AttendanceHubViewProps> = ({
  students,
  schoolSettings,
  currentUser,
  attendanceConfig,
  attendanceRecords,
  attendanceSessions,
  operatorRole,
  onNavigate,
  onOpenAttendanceSection,
  onOpenTeacherJoin,
}) => {
  const todayKey = useMemo(
    () => getLocalDateKey(new Date(), attendanceConfig.timezone),
    [attendanceConfig.timezone]
  );

  const dayStatus = useMemo(
    () => isWorkingDay(todayKey, attendanceConfig),
    [todayKey, attendanceConfig]
  );

  const metrics = useMemo(() => {
    const totalStudents = students.length;
    const todayRecords = attendanceRecords.filter((r) => r.dateKey === todayKey);
    const presentToday = todayRecords.filter((r) => r.status === 'present').length;
    const lateToday = todayRecords.filter((r) => r.status === 'late').length;
    const notMarkedToday = Math.max(0, totalStudents - todayRecords.length);
    const classSet = new Set(students.map((s) => parseClassSection(s.classGrade).classKey));
    const finalizedToday = attendanceSessions.filter(
      (s) => s.dateKey === todayKey && s.status === 'finalized'
    ).length;
    const generatedCards = students.filter((s) => s.isCardGenerated).length;
    const missingPhotos = students.filter((s) => !hasValidStudentPhoto(s.photoUrl)).length;
    const activeQrTokens = students.filter((s) => isValidAttendanceToken(s.attendanceToken)).length;

    return {
      totalStudents,
      presentOrLateToday: presentToday + lateToday,
      presentToday,
      lateToday,
      notMarkedToday,
      totalClasses: classSet.size,
      finalizedToday,
      generatedCards,
      missingPhotos,
      activeQrTokens,
    };
  }, [students, attendanceRecords, attendanceSessions, todayKey]);

  const greetingName =
    currentUser?.displayName?.split(' ')[0] ||
    currentUser?.email?.split('@')[0] ||
    'Administrator';

  return (
    <div className="attendance-hub min-w-0 w-full px-3 py-4 sm:p-6 lg:p-10 max-w-[1160px] mx-auto space-y-5 sm:space-y-8">
      {/* Minimal Header — No duplicate CTA clutter */}
      <header className="space-y-1">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#75808C]">
          {schoolSettings.schoolName} · {schoolSettings.academicSession}
        </p>
        <h1 className="text-2xl sm:text-[28px] font-bold text-[#202B38] tracking-tight">
          Choose a workspace, {greetingName}
        </h1>
        <p className="text-[13px] text-[#536477]">
          ScholarCard Pro · <span className="tabular-nums">{todayKey}</span> ·{' '}
          {dayStatus.isHoliday ? dayStatus.reason : dayStatus.calendarType === 'exam' ? `Exam · ${dayStatus.calendarLabel}` : dayStatus.calendarType === 'half_day' ? `Half-Day · ${dayStatus.calendarLabel}` : dayStatus.isWorking ? 'Working day' : dayStatus.reason} ·{' '}
          <span className="capitalize">{operatorRole}</span>
        </p>
      </header>

      {/* Primary Two-Card Module Selector — IMMEDIATELY VISIBLE BEFORE STATS */}
      <section aria-label="Primary modules" className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {/* FIRST (Left on desktop, Top on mobile): The ID Maker / ID Card Design */}
        <button
          type="button"
          onClick={() => onNavigate('dashboard')}
          className="group text-left bg-white border border-[#E3E7EB] hover:border-[#24364B] focus:outline-none focus:ring-2 focus:ring-[#24364B]/40 rounded-[16px] p-6 sm:p-8 flex flex-col justify-between gap-8 min-h-[220px] sm:min-h-[250px] transition-colors"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="w-12 h-12 rounded-[12px] bg-[#A77C50] text-white flex items-center justify-center shrink-0">
                <CreditCard className="w-6 h-6" />
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#75808C]">
                30 Templates
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl sm:text-2xl font-bold text-[#202B38] tracking-tight">
                The ID Maker
              </h2>
              <p className="text-[13px] text-[#536477] leading-relaxed">
                ID Card Design, master student directory, portraits, bulk import, and CR80 / A4 duplex print sheets.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#E3E7EB]">
            <span className="text-xs tabular-nums text-[#75808C]">
              {metrics.generatedCards} / {metrics.totalStudents} cards ready
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#24364B]">
              <span>Open ID Maker</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
        </button>

        {/* SECOND (Right on desktop, Bottom on mobile): Student Attendance */}
        <button
          type="button"
          onClick={() => onOpenAttendanceSection('overview')}
          className="group text-left bg-white border border-[#E3E7EB] hover:border-[#24364B] focus:outline-none focus:ring-2 focus:ring-[#24364B]/40 rounded-[16px] p-6 sm:p-8 flex flex-col justify-between gap-8 min-h-[220px] sm:min-h-[250px] transition-colors"
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="w-12 h-12 rounded-[12px] bg-[#24364B] text-white flex items-center justify-center shrink-0">
                <CalendarCheck className="w-6 h-6" />
              </div>
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#75808C]">
                {attendanceConfig.timezone}
              </span>
            </div>

            <div className="space-y-1.5">
              <h2 className="text-xl sm:text-2xl font-bold text-[#202B38] tracking-tight">
                Student Attendance
              </h2>
              <p className="text-[13px] text-[#536477] leading-relaxed">
                QR gate scanner, class register, teacher assignments, finalize workflow, and daily or monthly reports.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-4 border-t border-[#E3E7EB]">
            <span className="text-xs tabular-nums text-[#75808C]">
              {metrics.presentOrLateToday} marked today
            </span>
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#24364B]">
              <span>Open Attendance</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </span>
          </div>
        </button>
      </section>

      {/* Compact Live Metrics BELOW the two module cards */}
      <section aria-label="Today's quick summary" className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E3E7EB] rounded-[12px] px-4 py-3.5">
          <p className="text-[11px] font-medium text-[#75808C]">Students</p>
          <p className="text-xl font-bold text-[#202B38] tabular-nums mt-0.5">
            {metrics.totalStudents}
          </p>
          <p className="text-[11px] text-[#75808C] tabular-nums">
            {metrics.totalClasses} classes
          </p>
        </div>

        <div className="bg-white border border-[#E3E7EB] rounded-[12px] px-4 py-3.5">
          <p className="text-[11px] font-medium text-[#75808C]">Present / Late Today</p>
          <p className="text-xl font-bold text-[#25845A] tabular-nums mt-0.5">
            {metrics.presentOrLateToday}
          </p>
          <p className="text-[11px] text-[#75808C] tabular-nums">
            {metrics.presentToday} P · {metrics.lateToday} L
          </p>
        </div>

        <div className="bg-white border border-[#E3E7EB] rounded-[12px] px-4 py-3.5">
          <p className="text-[11px] font-medium text-[#75808C]">Not Marked</p>
          <p className="text-xl font-bold text-[#202B38] tabular-nums mt-0.5">
            {metrics.notMarkedToday}
          </p>
          <p className="text-[11px] text-[#75808C] tabular-nums">
            {metrics.finalizedToday}/{metrics.totalClasses} finalized
          </p>
        </div>

        <div className="bg-white border border-[#E3E7EB] rounded-[12px] px-4 py-3.5">
          <p className="text-[11px] font-medium text-[#75808C]">QR Tokens Ready</p>
          <p className="text-xl font-bold text-[#202B38] tabular-nums mt-0.5">
            {metrics.activeQrTokens}
          </p>
          <p className="text-[11px] text-[#75808C] tabular-nums">
            {metrics.missingPhotos} missing {metrics.missingPhotos === 1 ? 'photo' : 'photos'}
          </p>
        </div>
      </section>

      {onOpenTeacherJoin && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onOpenTeacherJoin}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#536477] hover:text-[#24364B] transition-colors"
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>Have a teacher invite code? Join a school</span>
          </button>
        </div>
      )}
    </div>
  );
};
