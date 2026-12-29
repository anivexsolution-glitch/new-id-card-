import React, { useMemo, useState } from 'react';
import { CheckCircle2, Edit3, Lock, Search, ShieldCheck, X } from 'lucide-react';
import type { Student } from '../../types';
import type {
  AttendanceConfig,
  AttendanceCorrectionInput,
  AttendanceDisplayStatus,
  AttendanceFinalizeInput,
  AttendanceRecord,
  AttendanceRole,
  AttendanceSession,
  AttendanceStatus,
} from '../../types/attendance';
import {
  canCorrectFinalized,
  canFinalizeSession,
  canMarkAttendance,
  getLocalDateKey,
  isWorkingDay,
  makeSessionId,
  parseClassSection,
} from '../../utils/attendanceCore';

interface AttendanceRosterPanelProps {
  students: Student[];
  records: AttendanceRecord[];
  sessions: AttendanceSession[];
  config: AttendanceConfig;
  operatorRole: AttendanceRole;
  assignedClasses?: string[];
  onMarkManual: (params: {
    studentId: string;
    dateKey: string;
    status: AttendanceStatus;
    note?: string;
  }) => Promise<boolean>;
  onFinalizeSession: (input: AttendanceFinalizeInput) => Promise<boolean>;
  onCorrectAttendance: (input: AttendanceCorrectionInput) => Promise<boolean>;
}

const STATUS_LABELS: Record<AttendanceDisplayStatus, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  leave: 'Leave',
  not_marked: 'Not Marked',
};

const STATUS_TEXT_CLASS: Record<AttendanceDisplayStatus, string> = {
  present: 'text-[#25845A]',
  late: 'text-[#C18A38]',
  absent: 'text-[#C44949]',
  leave: 'text-[#536477]',
  not_marked: 'text-[#75808C]',
};

export const AttendanceRosterPanel: React.FC<AttendanceRosterPanelProps> = ({
  students,
  records,
  sessions,
  config,
  operatorRole,
  assignedClasses,
  onMarkManual,
  onFinalizeSession,
  onCorrectAttendance,
}) => {
  const todayKey = useMemo(
    () => getLocalDateKey(new Date(), config.timezone),
    [config.timezone]
  );
  const canEdit = operatorRole === 'admin';
  const [dateKey, setDateKey] = useState<string>(todayKey);
  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [busyStudentId, setBusyStudentId] = useState<string>('');

  // Finalize modal state — never infer absent before explicit user selection
  const [finalizeOpen, setFinalizeOpen] = useState<boolean>(false);
  const [unmarkedAction, setUnmarkedAction] = useState<'keep_not_marked' | 'mark_absent'>(
    'keep_not_marked'
  );
  const [finalizeReason, setFinalizeReason] = useState<string>('');
  const [isFinalizing, setIsFinalizing] = useState<boolean>(false);

  // Audited correction modal state (Admin-only)
  const [correctionTarget, setCorrectionTarget] = useState<{
    student: Student;
    currentStatus: AttendanceDisplayStatus;
    classKey: string;
  } | null>(null);
  const [correctionStatus, setCorrectionStatus] = useState<AttendanceStatus>('present');
  const [correctionReason, setCorrectionReason] = useState<string>('');
  const [correctionError, setCorrectionError] = useState<string>('');
  const [isCorrecting, setIsCorrecting] = useState<boolean>(false);

  const dayInfo = useMemo(() => isWorkingDay(dateKey, config), [dateKey, config]);

  const classOptions = useMemo(() => {
    const set = new Set<string>(assignedClasses || []);
    for (const s of students) {
      set.add(parseClassSection(s.classGrade).classKey);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [students, assignedClasses]);

  const recordByStudent = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const r of records) {
      if (r.dateKey === dateKey) map.set(r.studentId, r);
    }
    return map;
  }, [records, dateKey]);

  const sessionByClass = useMemo(() => {
    const map = new Map<string, AttendanceSession>();
    for (const ses of sessions) {
      if (ses.dateKey === dateKey) map.set(ses.classKey, ses);
    }
    return map;
  }, [sessions, dateKey]);

  const activeClassSession = useMemo(() => {
    if (classFilter === 'ALL') return null;
    return sessionByClass.get(classFilter) || null;
  }, [classFilter, sessionByClass]);

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return students
      .map((student) => {
        const parsed = parseClassSection(student.classGrade);
        const rec = recordByStudent.get(student.id);
        const displayStatus: AttendanceDisplayStatus = rec ? rec.status : 'not_marked';
        const ses = sessionByClass.get(parsed.classKey);
        return {
          student,
          classKey: parsed.classKey,
          record: rec || null,
          displayStatus,
          isFinalized: ses?.status === 'finalized',
        };
      })
      .filter((row) => (classFilter === 'ALL' ? true : row.classKey === classFilter))
      .filter((row) => (statusFilter === 'ALL' ? true : row.displayStatus === statusFilter))
      .filter((row) =>
        !q
          ? true
          : row.student.name.toLowerCase().includes(q) ||
            (row.student.rollNo || '').toLowerCase().includes(q) ||
            row.classKey.toLowerCase().includes(q)
      )
      .sort((a, b) => {
        const c = a.classKey.localeCompare(b.classKey);
        if (c !== 0) return c;
        return (a.student.rollNo || a.student.name).localeCompare(
          b.student.rollNo || b.student.name,
          undefined,
          { numeric: true }
        );
      });
  }, [students, recordByStudent, sessionByClass, classFilter, statusFilter, searchQuery]);

  const classSummary = useMemo(() => {
    const targetRows =
      classFilter === 'ALL'
        ? rows
        : rows.filter((r) => r.classKey === classFilter);
    let present = 0;
    let late = 0;
    let absent = 0;
    let leave = 0;
    let notMarked = 0;
    for (const r of targetRows) {
      if (r.displayStatus === 'present') present += 1;
      else if (r.displayStatus === 'late') late += 1;
      else if (r.displayStatus === 'absent') absent += 1;
      else if (r.displayStatus === 'leave') leave += 1;
      else notMarked += 1;
    }
    return { total: targetRows.length, present, late, absent, leave, notMarked };
  }, [rows, classFilter]);

  const handleQuickMark = async (studentId: string, status: AttendanceStatus) => {
    if (!canEdit) return;
    setBusyStudentId(studentId);
    try {
      await onMarkManual({ studentId, dateKey, status });
    } finally {
      setBusyStudentId('');
    }
  };

  const handleConfirmFinalize = async () => {
    if (!canEdit || classFilter === 'ALL') return;
    setIsFinalizing(true);
    try {
      const ok = await onFinalizeSession({
        dateKey,
        classKey: classFilter,
        unmarkedAction,
        reason: finalizeReason.trim(),
      });
      if (ok) {
        setFinalizeOpen(false);
        setFinalizeReason('');
        setUnmarkedAction('keep_not_marked');
      }
    } finally {
      setIsFinalizing(false);
    }
  };

  const handleSubmitCorrection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || !correctionTarget) return;
    const clean = correctionReason.trim();
    if (clean.length < 4) {
      setCorrectionError('Enter an audit reason of at least 4 characters.');
      return;
    }
    setCorrectionError('');
    setIsCorrecting(true);
    try {
      const ok = await onCorrectAttendance({
        dateKey,
        studentId: correctionTarget.student.id,
        newStatus: correctionStatus,
        reason: clean,
      });
      if (ok) {
        setCorrectionTarget(null);
        setCorrectionReason('');
      }
    } finally {
      setIsCorrecting(false);
    }
  };

  return (
    <div className="attendance-roster space-y-4 min-w-0">
      {/* Filters & Finalize Action Bar */}
      <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-4 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="attendance-filters flex flex-wrap items-center gap-2.5">
          <input
            type="date"
            value={dateKey}
            onChange={(e) => setDateKey(e.target.value)}
            aria-label="Attendance date"
            className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
          />

          <select
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            aria-label="Filter by class and section"
            className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
          >
            <option value="ALL">{assignedClasses ? 'My Assigned Classes' : 'All Classes'} ({classOptions.length})</option>
            {classOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
          >
            <option value="ALL">All Statuses</option>
            <option value="present">Present</option>
            <option value="late">Late</option>
            <option value="absent">Absent</option>
            <option value="leave">Leave</option>
            <option value="not_marked">Not Marked</option>
          </select>

          <div className="relative flex-1 sm:flex-none sm:w-52 min-w-[160px]">
            <Search className="w-3.5 h-3.5 text-[#75808C] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name or roll..."
              aria-label="Search name or roll"
              className="w-full h-9 pl-8 pr-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:bg-white focus:border-[#24364B]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[11px] tabular-nums text-[#536477]">
            Present: {classSummary.present} · Late: {classSummary.late} · Absent: {classSummary.absent} · Leave: {classSummary.leave} · Not marked: {classSummary.notMarked}
          </span>

          {!canEdit ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#536477]"><Lock className="w-3.5 h-3.5" aria-hidden="true" /> Read only · Scan QR to mark attendance</span>
          ) : classFilter !== 'ALL' && activeClassSession?.status === 'finalized' ? (
            <span className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#25845A] bg-[#F2F9F5] border border-[#C6E5D4] rounded-lg whitespace-nowrap shrink-0">
              <Lock className="w-3.5 h-3.5" />
              <span>Session Finalized</span>
            </span>
          ) : (
            <button
              type="button"
              disabled={classFilter === 'ALL' || !canFinalizeSession(operatorRole)}
              onClick={() => setFinalizeOpen(true)}
              title={
                classFilter === 'ALL'
                  ? 'Select a specific class to finalize'
                  : 'Review and finalize this class session'
              }
              className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] disabled:opacity-45 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Finalize Class</span>
            </button>
          )}
        </div>
      </div>

      {!dayInfo.isWorking && (
        <div className="bg-[#FDF8EE] border border-[#EED6A5] rounded-[10px] px-4 py-2.5 text-xs text-[#8A5D1B]">
          <strong>{dayInfo.reason}:</strong> {dateKey} is not a scheduled working day. Unmarked
          students are never inferred as absent automatically.
        </div>
      )}
      {(dayInfo.calendarType === 'exam' || dayInfo.calendarType === 'half_day') && (
        <div className="bg-[#EEF5FF] border border-[#C9DEFF] rounded-[10px] px-4 py-2.5 text-xs text-[#1D4E89]">
          <strong>{dayInfo.calendarType === 'exam' ? 'Exam' : 'Half-Day'} · {dayInfo.calendarLabel}:</strong> Attendance can still be taken normally.
        </div>
      )}

      {/* Roster Table */}
      <div className="bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="attendance-roster-table w-full text-left border-collapse min-w-[720px]">
            <thead>
              <tr className="border-b border-[#E3E7EB] bg-[#F5F6F7] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                <th className="py-2.5 px-4">Roll</th>
                <th className="py-2.5 px-4">Student Name</th>
                <th className="py-2.5 px-4">Class</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4">Time</th>
                <th className="py-2.5 px-4">Source</th>
                {canEdit && <th className="py-2.5 px-4 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E7EB] text-xs">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={canEdit ? 7 : 6} className="py-10 px-4 text-center text-[#75808C]">
                    {assignedClasses && students.length === 0 ? 'No roster students available for your assigned class. Ask your school administrator to check the class roster.' : 'No students match the current date/class/status filters.'}
                  </td>
                </tr>
              ) : (
                rows.map(({ student, classKey, record, displayStatus, isFinalized }) => {
                  const busy = busyStudentId === student.id;
                  return (
                    <tr key={student.id} className="hover:bg-[#F5F6F7]/60 transition-colors">
                      <td data-label="Roll" className="py-2.5 px-4 tabular-nums text-[#536477]">
                        {student.rollNo || '—'}
                      </td>
                      <td data-label="Student" className="py-2.5 px-4 font-semibold text-[#202B38]">
                        {student.name}
                        {record?.isCorrected && (
                          <span className="ml-2 text-[10px] font-normal text-[#A77C50]">
                            (Corrected {record.correctionCount}x)
                          </span>
                        )}
                      </td>
                      <td data-label="Class" className="py-2.5 px-4 text-[#536477]">{classKey}</td>
                      <td data-label="Status" className={`py-2.5 px-4 font-semibold ${STATUS_TEXT_CLASS[displayStatus]}`}>
                        {STATUS_LABELS[displayStatus]}
                      </td>
                      <td data-label="Time" className="py-2.5 px-4 tabular-nums text-[#536477]">
                        {record?.markedTimeLocal || '—'}
                      </td>
                      <td data-label="Source" className="py-2.5 px-4 text-[#75808C] uppercase text-[11px]">
                        {record ? record.source.replace(/_/g, ' ') : '—'}
                      </td>
                      {canEdit && <td data-label="Actions" className="py-2.5 px-4 text-right whitespace-nowrap">
                        {isFinalized ? (
                          canCorrectFinalized(operatorRole) ? (
                            <button
                              type="button"
                              onClick={() => {
                                setCorrectionTarget({
                                  student,
                                  currentStatus: displayStatus,
                                  classKey,
                                });
                                setCorrectionStatus(
                                  displayStatus === 'not_marked' ? 'present' : displayStatus
                                );
                                setCorrectionError('');
                              }}
                              className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-[#24364B] bg-[#F5F6F7] border border-[#E3E7EB] hover:bg-[#E3E7EB]/60 rounded-md transition-colors"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Audited Edit</span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-[#75808C]">
                              <Lock className="w-3 h-3" />
                              Locked
                            </span>
                          )
                        ) : (
                          <div className="attendance-mark-actions inline-flex items-center gap-1">
                            {(['present', 'late', 'absent', 'leave'] as AttendanceStatus[]).map(
                              (st) => {
                                const code =
                                  st === 'present'
                                    ? 'P'
                                    : st === 'late'
                                    ? 'L'
                                    : st === 'absent'
                                    ? 'A'
                                    : 'LV';
                                const active = displayStatus === st;
                                return (
                                  <button
                                    key={st}
                                    type="button"
                                    disabled={busy || !canMarkAttendance(operatorRole)}
                                    onClick={() => void handleQuickMark(student.id, st)}
                                    title={`Mark ${STATUS_LABELS[st]}`}
                                    aria-label={`Mark ${STATUS_LABELS[st]}`}
                                    aria-pressed={active}
                                    className={`h-7 min-w-[28px] px-2 text-[11px] font-bold rounded-md border transition-colors ${
                                      active
                                        ? st === 'present'
                                          ? 'bg-[#25845A] text-white border-[#25845A]'
                                          : st === 'late'
                                          ? 'bg-[#C18A38] text-white border-[#C18A38]'
                                          : st === 'absent'
                                          ? 'bg-[#C44949] text-white border-[#C44949]'
                                          : 'bg-[#536477] text-white border-[#536477]'
                                        : 'bg-white text-[#536477] border-[#E3E7EB] hover:bg-[#F5F6F7]'
                                    } disabled:opacity-45`}
                                  >
                                    <span className="attendance-mark-code">{code}</span><span className="attendance-mark-label">{STATUS_LABELS[st]}</span>
                                  </button>
                                );
                              }
                            )}
                          </div>
                        )}
                      </td>}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Explicit Finalize Class Session Modal */}
      {canEdit && finalizeOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#202B38]/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Finalize Attendance Session"
        >
          <div className="bg-white border border-[#E3E7EB] rounded-[14px] w-full max-w-md shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E3E7EB] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#202B38]">
                Finalize {classFilter} · {dateKey}
              </h3>
              <button
                type="button"
                onClick={() => setFinalizeOpen(false)}
                className="p-1 text-[#75808C] hover:text-[#202B38]"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-xs text-[#536477]">
              <p>
                Session <code className="font-mono text-[#202B38]">{makeSessionId(dateKey, classFilter)}</code>{' '}
                currently has <strong>{classSummary.notMarked}</strong> unmarked student
                {classSummary.notMarked === 1 ? '' : 's'}. Once finalized, only authorized admin
                audited corrections can change records.
              </p>

              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-[#202B38] mb-1">
                  How should remaining Not Marked students be handled?
                </legend>
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#E3E7EB] cursor-pointer hover:bg-[#F5F6F7]">
                  <input
                    type="radio"
                    name="unmarkedAction"
                    checked={unmarkedAction === 'keep_not_marked'}
                    onChange={() => setUnmarkedAction('keep_not_marked')}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-[#202B38] block">Keep remaining Not Marked</strong>
                    Never infer absent. Leave unmarked students unrecorded.
                  </span>
                </label>
                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#E3E7EB] cursor-pointer hover:bg-[#F5F6F7]">
                  <input
                    type="radio"
                    name="unmarkedAction"
                    checked={unmarkedAction === 'mark_absent'}
                    onChange={() => setUnmarkedAction('mark_absent')}
                    className="mt-0.5"
                  />
                  <span>
                    <strong className="text-[#202B38] block">
                      Explicitly mark {classSummary.notMarked} remaining as Absent
                    </strong>
                    Confirm all unmarked students were checked and are absent today.
                  </span>
                </label>
              </fieldset>

              <div>
                <label className="block font-semibold text-[#202B38] mb-1">
                  Optional review note
                </label>
                <input
                  type="text"
                  value={finalizeReason}
                  onChange={(e) => setFinalizeReason(e.target.value)}
                  placeholder="e.g. Morning roll call verified by class teacher"
                  className="w-full h-9 px-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:bg-white focus:border-[#24364B]"
                />
              </div>
            </div>
            <div className="px-5 py-3 bg-[#F5F6F7] border-t border-[#E3E7EB] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFinalizeOpen(false)}
                className="h-9 px-3.5 text-xs font-semibold text-[#536477] bg-white border border-[#E3E7EB] hover:bg-[#F0F2F4] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isFinalizing}
                onClick={() => void handleConfirmFinalize()}
                className="h-9 px-4 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] disabled:opacity-50 rounded-lg"
              >
                {isFinalizing ? 'Finalizing...' : 'Confirm & Lock Session'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audited Correction Modal (Admin-only) */}
      {canEdit && correctionTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#202B38]/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Audited Attendance Correction"
        >
          <form
            onSubmit={(e) => void handleSubmitCorrection(e)}
            className="bg-white border border-[#E3E7EB] rounded-[14px] w-full max-w-md shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E3E7EB] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#202B38] flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#A77C50]" />
                <span>Audited Correction</span>
              </h3>
              <button
                type="button"
                onClick={() => setCorrectionTarget(null)}
                className="p-1 text-[#75808C] hover:text-[#202B38]"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3.5 text-xs">
              <p className="text-[#536477]">
                <strong className="text-[#202B38]">{correctionTarget.student.name}</strong> ·{' '}
                {correctionTarget.classKey} · {dateKey} (current:{' '}
                <strong className="text-[#202B38]">
                  {STATUS_LABELS[correctionTarget.currentStatus]}
                </strong>
                )
              </p>

              <div>
                <label className="block font-semibold text-[#202B38] mb-1">New Status</label>
                <select
                  value={correctionStatus}
                  onChange={(e) => setCorrectionStatus(e.target.value as AttendanceStatus)}
                  className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:border-[#24364B]"
                >
                  <option value="present">Present</option>
                  <option value="late">Late</option>
                  <option value="absent">Absent</option>
                  <option value="leave">Leave</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[#202B38] mb-1">
                  Mandatory Audit Reason (min 4 chars)
                </label>
                <textarea
                  rows={3}
                  value={correctionReason}
                  onChange={(e) => setCorrectionReason(e.target.value)}
                  placeholder="e.g. Medical leave certificate submitted by parent"
                  className="w-full p-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] focus:outline-none focus:bg-white focus:border-[#24364B]"
                />
                {correctionError && (
                  <p className="text-[11px] text-[#C44949] mt-1">{correctionError}</p>
                )}
              </div>
              <p className="text-[11px] text-[#75808C]">
                This action writes an immutable append-only entry in the school audit log with your
                account and timestamp.
              </p>
            </div>
            <div className="px-5 py-3 bg-[#F5F6F7] border-t border-[#E3E7EB] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCorrectionTarget(null)}
                className="h-9 px-3.5 text-xs font-semibold text-[#536477] bg-white border border-[#E3E7EB] hover:bg-[#F0F2F4] rounded-lg"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isCorrecting}
                className="h-9 px-4 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] disabled:opacity-50 rounded-lg"
              >
                {isCorrecting ? 'Saving...' : 'Save Audited Edit'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
