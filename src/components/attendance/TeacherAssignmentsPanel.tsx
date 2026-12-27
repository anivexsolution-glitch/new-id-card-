import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import type { Student } from '../../types';
import type {
  AttendanceConfig,
  AttendanceOperatorContext,
  ClassTeacherAssignment,
  TeacherInvite,
  TeacherMembership,
} from '../../types/attendance';
import { normalizeClassSlug, parseClassSection } from '../../utils/attendanceCore';
import {
  approveTeacherAndAssignClassesCloud,
  assignClassTeacherCloud,
  createTeacherInviteCloud,
  rejectTeacherRequestCloud,
  revokeClassAssignmentCloud,
  revokeTeacherInviteCloud,
  revokeTeacherMembershipCloud,
  syncTeacherProjectionsCloud,
} from '../../utils/attendanceFirestore';

function getRosterProjectionSignature(students: Student[], includePhotos: boolean): string {
  const projectionRows = students
    .map((student) => [
      student.id,
      student.name || '',
      student.classGrade || '',
      student.rollNo || '',
      student.idCardNumber || student.id || '',
      student.cardStatus || 'active',
      includePhotos ? student.photoUrl || '' : '',
      student.attendanceToken || '',
    ])
    .sort((left, right) => String(left[0]).localeCompare(String(right[0])));
  const serialized = JSON.stringify(projectionRows);
  let hash = 2166136261;
  for (let index = 0; index < serialized.length; index += 1) {
    hash ^= serialized.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `${students.length}:${(hash >>> 0).toString(16)}`;
}

interface TeacherAssignmentsPanelProps {
  ownerId: string;
  schoolName: string;
  students: Student[];
  config: AttendanceConfig;
  operator: AttendanceOperatorContext;
  memberships: TeacherMembership[];
  assignments: ClassTeacherAssignment[];
  sessionInvites: TeacherInvite[];
  onInviteCreated: (invite: TeacherInvite) => void;
  onInviteUpdated: (inviteCode: string, status: 'pending' | 'accepted' | 'revoked') => void;
  onSaveConfig: (next: AttendanceConfig, reason: string) => Promise<void>;
  onToast: (message: string, tone?: 'success' | 'error') => void;
}

export const TeacherAssignmentsPanel: React.FC<TeacherAssignmentsPanelProps> = ({
  ownerId,
  schoolName,
  students,
  config,
  operator,
  memberships,
  assignments,
  sessionInvites,
  onInviteCreated,
  onInviteUpdated,
  onSaveConfig,
  onToast,
}) => {
  // Invite Teacher form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [selectedClasses, setSelectedClasses] = useState<string[]>([]);
  const [isInviting, setIsInviting] = useState(false);
  const [lastInvite, setLastInvite] = useState<TeacherInvite | null>(null);
  const [copiedKey, setCopiedKey] = useState<string>('');

  // Conflict replacement confirmation state
  const [conflictPrompt, setConflictPrompt] = useState<{
    message: string;
    onConfirm: () => Promise<void>;
  } | null>(null);

  // Assign existing teacher to class form
  const [assignClassKey, setAssignClassKey] = useState<string>('');
  const [assignMemberUid, setAssignMemberUid] = useState<string>('');
  const [isAssigning, setIsAssigning] = useState(false);

  // Projection sync state
  const [isSyncingProj, setIsSyncingProj] = useState(false);
  const [lastSyncInfo, setLastSyncInfo] = useState<string>('');

  // Pending teacher approval queue state
  const [pendingSelectionMap, setPendingSelectionMap] = useState<Record<string, string[]>>({});
  const [rejectNoteMap, setRejectNoteMap] = useState<Record<string, string>>({});
  const [processingUid, setProcessingUid] = useState<string | null>(null);
  const completedProjectionSyncKeysRef = useRef<Set<string>>(new Set());
  const projectionSyncPromiseRef = useRef<{
    key: string;
    promise: ReturnType<typeof syncTeacherProjectionsCloud>;
  } | null>(null);

  const availableClasses = useMemo(() => {
    const map = new Map<string, { classKey: string; classSlug: string; count: number }>();
    for (const s of students) {
      const { classKey } = parseClassSection(s.classGrade);
      const slug = normalizeClassSlug(classKey);
      const existing = map.get(slug);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(slug, { classKey, classSlug: slug, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.classKey.localeCompare(b.classKey));
  }, [students]);

  const assignmentBySlug = useMemo(() => {
    const map = new Map<string, ClassTeacherAssignment>();
    for (const a of assignments) {
      map.set(a.classSlug, a);
    }
    return map;
  }, [assignments]);

  const activeMembers = useMemo(
    () => memberships.filter((m) => m.status === 'active'),
    [memberships]
  );

  const pendingMembers = useMemo(
    () => memberships.filter((m) => m.status === 'pending'),
    [memberships]
  );

  const activeClassSignature = assignments
    .filter((assignment) => assignment.status === 'active')
    .map((assignment) => `${assignment.classSlug}:${assignment.teacherUid}`)
    .sort()
    .join('|');
  const activeAssignmentSyncKey = activeClassSignature
    ? `${ownerId}:${activeClassSignature}:photos=${config.includeTeacherPhotos !== false}`
    : '';
  const rosterProjectionSignature = getRosterProjectionSignature(
    students,
    config.includeTeacherPhotos !== false
  );
  const projectionSyncKey = JSON.stringify({
    ownerId,
    schoolName,
    activeClassSignature,
    rosterProjectionSignature,
    timezone: config.timezone,
    workingDays: config.workingDays,
    holidays: config.holidays,
    entryStartTime: config.entryStartTime,
    lateCutoffTime: config.lateCutoffTime,
    includeTeacherPhotos: config.includeTeacherPhotos !== false,
  });

  const syncTeacherRosterProjections = useCallback(async () => {
    const pending = projectionSyncPromiseRef.current;
    if (pending?.key === projectionSyncKey) return pending.promise;

    setIsSyncingProj(true);
    const request = {
      key: projectionSyncKey,
      promise: (async () => {
        if (pending) {
          try {
            await pending.promise;
          } catch {
            // A failed older request must not block the current server snapshot.
          }
        }
        return syncTeacherProjectionsCloud({ ownerId, schoolName, students, config, actor: operator });
      })(),
    };
    projectionSyncPromiseRef.current = request;

    try {
      const result = await request.promise;
      completedProjectionSyncKeysRef.current.add(projectionSyncKey);
      setLastSyncInfo(
        `${result.rosterCount} non-PII roster rows · ${result.qrMirrorCount} QR tokens synced · ${result.removedRosterCount} stale rows removed`
      );
      return result;
    } finally {
      if (projectionSyncPromiseRef.current === request) {
        projectionSyncPromiseRef.current = null;
        setIsSyncingProj(false);
      }
    }
  }, [config, operator, ownerId, projectionSyncKey, schoolName, students]);

  useEffect(() => {
    if (!activeAssignmentSyncKey || students.length === 0) return;
    if (completedProjectionSyncKeysRef.current.has(projectionSyncKey)) return;
    void syncTeacherRosterProjections().catch((err) => {
      onToast(err instanceof Error ? err.message : 'Failed to sync teacher roster projections.', 'error');
    });
  }, [activeAssignmentSyncKey, onToast, projectionSyncKey, students.length, syncTeacherRosterProjections]);

  const getSelectedClassesForPending = (member: TeacherMembership): string[] => {
    if (pendingSelectionMap[member.uid]) {
      return pendingSelectionMap[member.uid];
    }
    const requested = Array.isArray(member.requestedClassSlugs) ? member.requestedClassSlugs : [];
    return availableClasses
      .filter((cls) => requested.includes(cls.classSlug))
      .map((cls) => cls.classKey);
  };

  const togglePendingClass = (member: TeacherMembership, classKey: string) => {
    const current = getSelectedClassesForPending(member);
    const next = current.includes(classKey)
      ? current.filter((c) => c !== classKey)
      : [...current, classKey];
    setPendingSelectionMap((prev) => ({ ...prev, [member.uid]: next }));
  };

  const submitApprovePending = async (member: TeacherMembership, replaceExisting: boolean) => {
    const chosen = getSelectedClassesForPending(member);
    if (chosen.length === 0) {
      onToast('Select at least one class/section before approving this teacher.', 'error');
      return;
    }
    setProcessingUid(member.uid);
    try {
      await syncTeacherRosterProjections();
      const res = await approveTeacherAndAssignClassesCloud({
        ownerId,
        teacherUid: member.uid,
        classKeys: chosen,
        actor: operator,
        replaceExisting,
      });
      setConflictPrompt(null);
      setPendingSelectionMap((prev) => {
        const next = { ...prev };
        delete next[member.uid];
        return next;
      });
      onToast(`Approved ${member.displayName} and assigned ${res.assignedClasses.join(', ')}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Approval failed.';
      if (msg.startsWith('CONFLICT:')) {
        setConflictPrompt({
          message: msg.replace(/^CONFLICT:\s*/, ''),
          onConfirm: async () => {
            await submitApprovePending(member, true);
          },
        });
      } else {
        onToast(msg, 'error');
      }
    } finally {
      setProcessingUid(null);
    }
  };

  const handleRejectPending = async (member: TeacherMembership) => {
    if (
      !confirm(
        `Reject teacher request from ${member.displayName} (${member.emailLower})? They will have zero access.`
      )
    ) {
      return;
    }
    setProcessingUid(member.uid);
    try {
      const note = rejectNoteMap[member.uid]?.trim() || 'Request rejected by school administrator';
      await rejectTeacherRequestCloud(ownerId, member.uid, assignments, operator, note);
      setRejectNoteMap((prev) => {
        const next = { ...prev };
        delete next[member.uid];
        return next;
      });
      onToast(`Rejected request from ${member.displayName}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not reject request.', 'error');
    } finally {
      setProcessingUid(null);
    }
  };

  const toggleInviteClass = (classKey: string) => {
    setSelectedClasses((prev) =>
      prev.includes(classKey) ? prev.filter((c) => c !== classKey) : [...prev, classKey]
    );
  };

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(''), 2000);
      onToast('Copied to clipboard.');
    } catch {
      onToast('Could not copy automatically. Please select and copy manually.', 'error');
    }
  };

  const buildInviteUrl = (code: string) => {
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    return `${base}/?invite=${encodeURIComponent(code)}`;
  };

  const submitInvite = async (replaceExisting: boolean) => {
    setIsInviting(true);
    try {
      const { invite } = await createTeacherInviteCloud({
        ownerId,
        schoolName,
        email: inviteEmail,
        displayName: inviteName,
        intendedClassKeys: selectedClasses,
        actor: operator,
        replaceExisting,
      });
      onInviteCreated(invite);
      setLastInvite(invite);
      setInviteEmail('');
      setInviteName('');
      setSelectedClasses([]);
      setConflictPrompt(null);
      onToast(`Created single-use invite for ${invite.emailLower}. Copy and share it manually.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create invite.';
      if (msg.startsWith('CONFLICT:')) {
        setConflictPrompt({
          message: msg.replace(/^CONFLICT:\s*/, ''),
          onConfirm: async () => {
            await submitInvite(true);
          },
        });
      } else {
        onToast(msg, 'error');
      }
    } finally {
      setIsInviting(false);
    }
  };

  const handleInviteSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteEmail.trim()) {
      onToast('Enter the teacher email address.', 'error');
      return;
    }
    void submitInvite(false);
  };

  const submitAssignExisting = async (replaceExisting: boolean) => {
    const member = activeMembers.find((m) => m.uid === assignMemberUid);
    if (!member || !assignClassKey) return;
    setIsAssigning(true);
    try {
      await syncTeacherRosterProjections();
      await assignClassTeacherCloud({
        ownerId,
        classKey: assignClassKey,
        teacherUid: member.uid,
        teacherEmail: member.emailLower,
        teacherName: member.displayName,
        inviteCode: member.inviteCode,
        status: 'active',
        actor: operator,
        replaceExisting,
      });
      setAssignClassKey('');
      setConflictPrompt(null);
      onToast(`Assigned ${assignClassKey} to ${member.displayName}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Assignment failed.';
      if (msg.startsWith('CONFLICT:')) {
        setConflictPrompt({
          message: msg.replace(/^CONFLICT:\s*/, ''),
          onConfirm: async () => {
            await submitAssignExisting(true);
          },
        });
      } else {
        onToast(msg, 'error');
      }
    } finally {
      setIsAssigning(false);
    }
  };

  const handleRevokeAssignment = async (assignment: ClassTeacherAssignment) => {
    if (!confirm(`Revoke ${assignment.teacherName} from ${assignment.classKey}? Access ends immediately.`)) {
      return;
    }
    try {
      await revokeClassAssignmentCloud(ownerId, assignment.classSlug, operator);
      onToast(`Revoked assignment for ${assignment.classKey}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not revoke assignment.', 'error');
    }
  };

  const handleRevokeTeacher = async (member: TeacherMembership) => {
    if (
      !confirm(
        `Revoke all access for ${member.displayName} (${member.emailLower})? This immediately clears their active class assignments.`
      )
    ) {
      return;
    }
    try {
      await revokeTeacherMembershipCloud(ownerId, member.uid, assignments, operator);
      onToast(`Revoked teacher access for ${member.displayName}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not revoke teacher.', 'error');
    }
  };

  const handleRevokeInvite = async (invite: TeacherInvite) => {
    try {
      await revokeTeacherInviteCloud(ownerId, invite.inviteCode, invite.intendedClassSlugs, operator);
      onInviteUpdated(invite.inviteCode, 'revoked');
      if (lastInvite?.inviteCode === invite.inviteCode) {
        setLastInvite(null);
      }
      onToast(`Revoked pending invite for ${invite.emailLower}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not revoke invite.', 'error');
    }
  };

  const handleSyncProjections = async () => {
    try {
      const res = await syncTeacherRosterProjections();
      onToast(`Synced ${res.rosterCount} roster records and removed ${res.removedRosterCount} stale rows.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to sync teacher projections.', 'error');
    }
  };

  const handleToggleTeacherPhotos = async () => {
    const nextVal = config.includeTeacherPhotos === false;
    await onSaveConfig(
      { ...config, includeTeacherPhotos: nextVal },
      `${nextVal ? 'Enabled' : 'Disabled'} student photos in teacher roster projections`
    );
  };

  if (operator.role !== 'admin') {
    return (
      <div className="bg-white border border-[#E3E7EB] rounded-[12px] p-6 text-center text-xs text-[#75808C]">
        Teacher &amp; class assignments can only be managed by the school administrator.
      </div>
    );
  }

  return (
    <div className="attendance-assignments min-w-0 space-y-4">
      {/* Conflict Reassignment Modal */}
      {conflictPrompt && (
        <div
          className="fixed inset-0 z-50 bg-[#202B38]/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm class teacher reassignment"
        >
          <div className="bg-white border border-[#E3E7EB] rounded-[12px] max-w-md w-full p-5 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#C18A38] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#202B38]">Exclusive Assignment Conflict</h3>
                <p className="text-xs text-[#536477] leading-relaxed">{conflictPrompt.message}</p>
                <p className="text-[11px] text-[#75808C]">
                  Each class+section allows only one assigned class teacher. Replacing removes the previous teacher&apos;s access immediately and logs an audit entry.
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConflictPrompt(null)}
                className="h-9 px-3.5 text-xs font-semibold text-[#536477] bg-white border border-[#E3E7EB] rounded-lg hover:bg-[#F5F6F7]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void conflictPrompt.onConfirm()}
                disabled={isInviting || isAssigning}
                className="h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg disabled:opacity-60"
              >
                Replace Class Teacher
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Privacy Projection Sync Bar */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <ShieldCheck className="w-5 h-5 text-[#25845A] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[#202B38]">Least-Privilege Teacher Roster Projection</h2>
            <p className="text-xs text-[#536477] mt-0.5">
              Teachers read only their assigned class&apos;s minimal roster (name, roll no, class, card status, optional portrait) and existing opaque QR tokens. Guardian phone, parents&apos; names, address, DOB, ID Maker, and settings stay strictly admin-only.
            </p>
            {lastSyncInfo && (
              <p className="text-[11px] tabular-nums text-[#25845A] mt-1">{lastSyncInfo}</p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-2 h-9 px-3 text-xs text-[#536477] bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={config.includeTeacherPhotos !== false}
              onChange={() => void handleToggleTeacherPhotos()}
              className="rounded border-[#C6CDD5]"
            />
            <span>Share student photos</span>
          </label>
          <button
            type="button"
            onClick={() => void handleSyncProjections()}
            disabled={isSyncingProj}
            className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingProj ? 'animate-spin' : ''}`} />
            <span>{isSyncingProj ? 'Syncing...' : 'Sync Teacher Roster'}</span>
          </button>
        </div>
      </section>

      {/* Pending Verified Teacher Approval Requests */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E3E7EB] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 text-[#A77C50] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#202B38]">
                Pending Teacher Requests ({pendingMembers.length})
              </h2>
              <p className="text-[11px] text-[#75808C]">
                Verified teachers wait here with zero access until you explicitly approve and assign at least one class/section.
              </p>
            </div>
          </div>
        </div>

        {pendingMembers.length === 0 ? (
          <p className="p-5 text-xs text-[#75808C] text-center">
            No pending verified teacher requests right now.
          </p>
        ) : (
          <div className="divide-y divide-[#E3E7EB]">
            {pendingMembers.map((member) => {
              const selectedForMember = getSelectedClassesForPending(member);
              const isBusy = processingUid === member.uid;
              return (
                <div key={member.uid} className="p-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-bold text-[#202B38] truncate">
                        {member.displayName}
                      </p>
                      <p className="text-xs text-[#536477] break-all">
                        {member.emailLower}
                      </p>
                      {(member.subject || member.schoolCodeLower || member.joinMethod) && (
                        <p className="text-[11px] text-[#75808C] flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-0.5">
                          {member.subject && (
                            <span>
                              Subject: <strong className="text-[#202B38] font-medium">{member.subject}</strong>
                            </span>
                          )}
                          {member.schoolCodeLower && (
                            <span className="font-mono">
                              Code: {member.schoolCodeLower.toUpperCase()}
                            </span>
                          )}
                          <span>
                            {member.joinMethod === 'school_code' ? 'School Code Request' : 'Invite Request'}
                          </span>
                        </p>
                      )}
                    </div>
                    <span className="text-[11px] font-semibold text-[#A77C50] whitespace-nowrap">
                      Email Verified · Pending Approval
                    </span>
                  </div>

                  <div>
                    <p className="text-[11px] font-semibold text-[#536477] mb-1.5">
                      Assign Class / Section (required before approval)
                    </p>
                    {availableClasses.length === 0 ? (
                      <p className="text-xs text-[#C44949]">
                        Add students to create classes before approving teachers.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-2 border border-[#E3E7EB] rounded-lg bg-[#F5F6F7]/60">
                        {availableClasses.map((cls) => {
                          const checked = selectedForMember.includes(cls.classKey);
                          const existing = assignmentBySlug.get(cls.classSlug);
                          const occupied =
                            existing &&
                            (existing.status === 'active' || existing.status === 'pending') &&
                            existing.teacherUid !== member.uid &&
                            existing.teacherEmailLower !== member.emailLower;
                          return (
                            <button
                              key={cls.classSlug}
                              type="button"
                              onClick={() => togglePendingClass(member, cls.classKey)}
                              disabled={isBusy}
                              className={`h-8 px-2.5 text-xs rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                                checked
                                  ? 'bg-[#24364B] text-white border-[#24364B] font-semibold'
                                  : 'bg-white text-[#202B38] border-[#E3E7EB] hover:bg-[#F5F6F7]'
                              }`}
                            >
                              {cls.classKey}
                              {occupied && !checked ? ' •' : ''}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <input
                      type="text"
                      value={rejectNoteMap[member.uid] || ''}
                      onChange={(e) =>
                        setRejectNoteMap((prev) => ({
                          ...prev,
                          [member.uid]: e.target.value,
                        }))
                      }
                      placeholder="Optional note (shown if rejected)"
                      className="flex-1 min-w-0 h-9 px-3 text-xs border border-[#E3E7EB] rounded-lg bg-white text-[#202B38] focus:outline-none focus:border-[#24364B]"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleRejectPending(member)}
                        disabled={isBusy}
                        className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[#C44949] bg-white border border-[#E3E7EB] hover:bg-[#F5F6F7] rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Reject</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void submitApprovePending(member, false)}
                        disabled={isBusy || selectedForMember.length === 0}
                        className="inline-flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#25845A] hover:bg-[#1F6E4B] rounded-lg disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isBusy ? 'Approving...' : 'Approve & Assign'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Invite Teacher Form */}
        <section className="bg-white border border-[#E3E7EB] rounded-[12px] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <UserPlus className="w-4 h-4 text-[#24364B]" />
            <h2 className="text-sm font-bold text-[#202B38]">Invite Class Teacher</h2>
          </div>
          <p className="text-xs text-[#536477]">
            Creates a single-use invite bound to the teacher&apos;s verified email. Redeeming the invite submits a Pending Request — no access is granted until you explicitly approve and assign a class above.
          </p>

          <form onSubmit={handleInviteSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="invite-name" className="block text-[11px] font-semibold text-[#536477] mb-1">
                  Teacher Name
                </label>
                <input
                  id="invite-name"
                  type="text"
                  value={inviteName}
                  onChange={(e) => setInviteName(e.target.value)}
                  placeholder="e.g., Priya Sharma"
                  className="w-full h-9 px-3 text-xs border border-[#E3E7EB] rounded-lg text-[#202B38] focus:outline-none focus:border-[#24364B]"
                />
              </div>
              <div>
                <label htmlFor="invite-email" className="block text-[11px] font-semibold text-[#536477] mb-1">
                  Verified Email
                </label>
                <input
                  id="invite-email"
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="teacher@school.edu"
                  className="w-full h-9 px-3 text-xs border border-[#E3E7EB] rounded-lg text-[#202B38] focus:outline-none focus:border-[#24364B]"
                />
              </div>
            </div>

            <div>
              <p className="text-[11px] font-semibold text-[#536477] mb-1.5">
                Assign Class / Section (optional — can assign later)
              </p>
              {availableClasses.length === 0 ? (
                <p className="text-xs text-[#75808C]">Add students first to list classes here.</p>
              ) : (
                <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-2 border border-[#E3E7EB] rounded-lg bg-[#F5F6F7]/60">
                  {availableClasses.map((cls) => {
                    const checked = selectedClasses.includes(cls.classKey);
                    const existing = assignmentBySlug.get(cls.classSlug);
                    const occupied = existing && (existing.status === 'active' || existing.status === 'pending');
                    return (
                      <button
                        key={cls.classSlug}
                        type="button"
                        onClick={() => toggleInviteClass(cls.classKey)}
                        className={`h-8 px-2.5 text-xs rounded-lg border transition-colors whitespace-nowrap ${
                          checked
                            ? 'bg-[#24364B] text-white border-[#24364B] font-semibold'
                            : 'bg-white text-[#202B38] border-[#E3E7EB] hover:bg-[#F5F6F7]'
                        }`}
                      >
                        {cls.classKey}
                        {occupied && !checked ? ' •' : ''}
                      </button>
                    );
                  })}
                </div>
              )}
              <p className="text-[11px] text-[#75808C] mt-1">
                One class teacher per class+section. A teacher may manage multiple classes.
              </p>
            </div>

            <button
              type="submit"
              disabled={isInviting}
              className="h-9 px-4 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg disabled:opacity-60 whitespace-nowrap"
            >
              {isInviting ? 'Creating Invite...' : 'Generate Single-Use Invite'}
            </button>
          </form>

          {lastInvite && (
            <div className="border border-[#E3E7EB] bg-[#F5F6F7] rounded-[10px] p-3.5 space-y-2">
              <p className="text-xs font-bold text-[#202B38]">
                Invite Ready for {lastInvite.emailLower}
              </p>
              <p className="text-[11px] text-[#536477]">
                Single-use · expires {lastInvite.expiresAtIso.slice(0, 10)}. Share only with this teacher:
              </p>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={buildInviteUrl(lastInvite.inviteCode)}
                  aria-label="Teacher invite link"
                  className="flex-1 min-w-0 h-8 px-2.5 text-[11px] font-mono bg-white border border-[#E3E7EB] rounded-lg text-[#202B38]"
                />
                <button
                  type="button"
                  onClick={() => void handleCopy(buildInviteUrl(lastInvite.inviteCode), 'url')}
                  className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-semibold bg-white border border-[#E3E7EB] rounded-lg hover:bg-[#E3E7EB]/40 whitespace-nowrap"
                >
                  {copiedKey === 'url' ? <Check className="w-3.5 h-3.5 text-[#25845A]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Link</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopy(lastInvite.inviteCode, 'code')}
                  className="inline-flex items-center gap-1 h-8 px-2.5 text-[11px] font-semibold bg-white border border-[#E3E7EB] rounded-lg hover:bg-[#E3E7EB]/40 whitespace-nowrap"
                >
                  {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-[#25845A]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>Code</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Assign Active Teacher to Class */}
        <section className="bg-white border border-[#E3E7EB] rounded-[12px] p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#24364B]" />
            <h2 className="text-sm font-bold text-[#202B38]">Assign Active Teacher to Class</h2>
          </div>
          <p className="text-xs text-[#536477]">
            Assign or reassign an already joined verified teacher to additional classes or sections. Conflicting assignments prompt for confirmation before replacing.
          </p>

          <div className="space-y-3">
            <div>
              <label htmlFor="assign-teacher" className="block text-[11px] font-semibold text-[#536477] mb-1">
                Active Teacher
              </label>
              <select
                id="assign-teacher"
                value={assignMemberUid}
                onChange={(e) => setAssignMemberUid(e.target.value)}
                className="w-full h-9 px-3 text-xs border border-[#E3E7EB] rounded-lg bg-white text-[#202B38] focus:outline-none focus:border-[#24364B]"
              >
                <option value="">Select active teacher...</option>
                {activeMembers.map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.displayName} ({m.emailLower})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="assign-class" className="block text-[11px] font-semibold text-[#536477] mb-1">
                Class / Section
              </label>
              <select
                id="assign-class"
                value={assignClassKey}
                onChange={(e) => setAssignClassKey(e.target.value)}
                className="w-full h-9 px-3 text-xs border border-[#E3E7EB] rounded-lg bg-white text-[#202B38] focus:outline-none focus:border-[#24364B]"
              >
                <option value="">Select class / section...</option>
                {availableClasses.map((cls) => (
                  <option key={cls.classSlug} value={cls.classKey}>
                    {cls.classKey} ({cls.count} students)
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void submitAssignExisting(false)}
              disabled={!assignMemberUid || !assignClassKey || isAssigning}
              className="h-9 px-4 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {isAssigning ? 'Assigning...' : 'Assign Class Teacher'}
            </button>
          </div>

          {sessionInvites.length > 0 && (
            <div className="pt-3 border-t border-[#E3E7EB] space-y-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.04em] text-[#75808C]">
                Invites Created This Session
              </p>
              <div className="divide-y divide-[#E3E7EB]">
                {sessionInvites.map((inv) => (
                  <div key={inv.inviteCode} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="font-semibold text-[#202B38] truncate">{inv.emailLower}</p>
                      <p className="text-[11px] text-[#75808C] capitalize">{inv.status}</p>
                    </div>
                    {inv.status === 'pending' && (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopy(buildInviteUrl(inv.inviteCode), inv.inviteCode)}
                          className="h-7 px-2 text-[11px] font-semibold bg-white border border-[#E3E7EB] rounded hover:bg-[#F5F6F7]"
                        >
                          Copy Link
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRevokeInvite(inv)}
                          className="h-7 px-2 text-[11px] font-semibold text-[#C44949] bg-white border border-[#E3E7EB] rounded hover:bg-[#F5F6F7]"
                        >
                          Revoke
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Class Assignments Table */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E3E7EB]">
          <h2 className="text-sm font-bold text-[#202B38]">Exclusive Class / Section Assignments</h2>
          <p className="text-[11px] text-[#75808C]">
            At most one teacher can own each class+section. Revoking takes effect immediately in Firestore security rules.
          </p>
        </div>
        {assignments.length === 0 ? (
          <p className="p-6 text-xs text-[#75808C] text-center">
            No class teachers assigned yet. Invite a teacher above to get started.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F5F6F7] border-b border-[#E3E7EB] text-[10px] font-bold uppercase tracking-[0.04em] text-[#75808C]">
                  <th className="py-2.5 px-4">Class / Section</th>
                  <th className="py-2.5 px-3">Teacher</th>
                  <th className="py-2.5 px-3">Email</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB]">
                {assignments.map((a) => (
                  <tr key={a.classSlug} className="hover:bg-[#F5F6F7]/60">
                    <td className="py-2.5 px-4 font-semibold text-[#202B38] whitespace-nowrap">{a.classKey}</td>
                    <td className="py-2.5 px-3 text-[#202B38] whitespace-nowrap">{a.teacherName}</td>
                    <td className="py-2.5 px-3 text-[#536477] text-xs whitespace-nowrap">{a.teacherEmailLower}</td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span
                        className={`text-[11px] font-semibold capitalize ${
                          a.status === 'active'
                            ? 'text-[#25845A]'
                            : a.status === 'pending'
                            ? 'text-[#C18A38]'
                            : 'text-[#C44949]'
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {a.status !== 'revoked' && (
                        <button
                          type="button"
                          onClick={() => void handleRevokeAssignment(a)}
                          className="inline-flex items-center gap-1 h-7 px-2.5 text-[11px] font-semibold text-[#C44949] bg-white border border-[#E3E7EB] rounded-lg hover:bg-[#F5F6F7]"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Revoke</span>
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Teacher Memberships Directory */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E3E7EB]">
          <h2 className="text-sm font-bold text-[#202B38]">Teacher Accounts ({memberships.length})</h2>
        </div>
        {memberships.length === 0 ? (
          <p className="p-6 text-xs text-[#75808C] text-center">
            No teachers have accepted an invite yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#F5F6F7] border-b border-[#E3E7EB] text-[10px] font-bold uppercase tracking-[0.04em] text-[#75808C]">
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-3">Verified Email</th>
                  <th className="py-2.5 px-3">Assigned Classes</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB]">
                {memberships.map((m) => {
                  const classCount = assignments.filter(
                    (a) => a.teacherUid === m.uid && a.status === 'active'
                  ).length;
                  return (
                    <tr key={m.uid} className="hover:bg-[#F5F6F7]/60">
                      <td className="py-2.5 px-4 font-semibold text-[#202B38] whitespace-nowrap">{m.displayName}</td>
                      <td className="py-2.5 px-3 text-xs text-[#536477] whitespace-nowrap">{m.emailLower}</td>
                      <td className="py-2.5 px-3 tabular-nums text-[#202B38]">{classCount}</td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={`text-[11px] font-semibold capitalize ${
                            m.status === 'active'
                              ? 'text-[#25845A]'
                              : m.status === 'pending'
                                ? 'text-[#A77C50]'
                                : 'text-[#C44949]'
                          }`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {m.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => void handleRevokeTeacher(m)}
                            className="h-7 px-2.5 text-[11px] font-semibold text-[#C44949] bg-white border border-[#E3E7EB] rounded-lg hover:bg-[#F5F6F7]"
                          >
                            Revoke Access
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
