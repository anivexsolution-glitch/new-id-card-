import React, { useEffect, useState } from 'react';
import { BellOff, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import type {
  AttendanceAuditLog,
  AttendanceConfig,
  AttendanceNotificationOutboxItem,
  AttendanceNotificationPref,
  AttendanceOperator,
  AttendanceRole,
} from '../../types/attendance';
import { canManageConfig, DEFAULT_ATTENDANCE_TIMEZONE } from '../../utils/attendanceCore';

interface AttendanceSettingsPanelProps {
  config: AttendanceConfig;
  operators: AttendanceOperator[];
  notifications: AttendanceNotificationOutboxItem[];
  auditLogs: AttendanceAuditLog[];
  operatorRole: AttendanceRole;
  ownerUid: string;
  onSaveConfig: (next: AttendanceConfig, reason: string) => Promise<void>;
  onUpsertOperator: (op: AttendanceOperator) => Promise<void>;
  onDeleteOperator: (operatorUid: string) => Promise<void>;
}

const WEEKDAYS = [
  { id: 0, label: 'Sun' },
  { id: 1, label: 'Mon' },
  { id: 2, label: 'Tue' },
  { id: 3, label: 'Wed' },
  { id: 4, label: 'Thu' },
  { id: 5, label: 'Fri' },
  { id: 6, label: 'Sat' },
];

export const AttendanceSettingsPanel: React.FC<AttendanceSettingsPanelProps> = ({
  config,
  operators,
  notifications,
  auditLogs,
  operatorRole,
  ownerUid,
  onSaveConfig,
  onUpsertOperator,
  onDeleteOperator,
}) => {
  const isAdmin = canManageConfig(operatorRole);
  const [draft, setDraft] = useState<AttendanceConfig>(config);
  const [newHolidayDate, setNewHolidayDate] = useState<string>('');
  const [newHolidayLabel, setNewHolidayLabel] = useState<string>('');
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const [newOpUid, setNewOpUid] = useState<string>('');
  const [newOpName, setNewOpName] = useState<string>('');
  const [newOpEmail, setNewOpEmail] = useState<string>('');
  const [newOpRole, setNewOpRole] = useState<AttendanceRole>('teacher');

  useEffect(() => {
    setDraft(config);
  }, [config]);

  const toggleWorkingDay = (day: number) => {
    setDraft((prev) => {
      const exists = prev.workingDays.includes(day);
      const next = exists
        ? prev.workingDays.filter((d) => d !== day)
        : [...prev.workingDays, day].sort();
      return { ...prev, workingDays: next };
    });
  };

  const handleAddHoliday = () => {
    const label = newHolidayLabel.trim();
    if (!newHolidayDate || !label) return;
    if (draft.holidays.some((h) => h.dateKey === newHolidayDate)) return;
    setDraft((prev) => ({
      ...prev,
      holidays: [...prev.holidays, { dateKey: newHolidayDate, label }].sort((a, b) =>
        a.dateKey.localeCompare(b.dateKey)
      ),
    }));
    setNewHolidayDate('');
    setNewHolidayLabel('');
  };

  const handleRemoveHoliday = (dateKey: string) => {
    setDraft((prev) => ({
      ...prev,
      holidays: prev.holidays.filter((h) => h.dateKey !== dateKey),
    }));
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      await onSaveConfig(draft, 'Updated school attendance schedule and notification preferences');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOpEmail.trim()) return;
    const uid =
      newOpUid.trim() ||
      `op_${newOpEmail.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 32)}`;
    await onUpsertOperator({
      uid,
      ownerId: ownerUid,
      email: newOpEmail.trim(),
      displayName: newOpName.trim() || newOpEmail.trim().split('@')[0],
      role: newOpRole,
      active: true,
      addedAtIso: new Date().toISOString(),
    });
    setNewOpUid('');
    setNewOpName('');
    setNewOpEmail('');
  };

  return (
    <div className="space-y-5">
      {/* Schedule, Timezone & Working Days */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#E3E7EB] pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#202B38]">
              Schedule, Timezone &amp; Late Cutoff Rules
            </h3>
            <p className="text-[11px] text-[#75808C]">
              Scans at or before Late Cutoff are marked Present; scans after are marked Late.
            </p>
          </div>
          <button
            type="button"
            disabled={!isAdmin || isSaving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] disabled:opacity-45 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{isSaving ? 'Saving...' : 'Save Settings'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-[#202B38] mb-1">Timezone</label>
            <select
              disabled={!isAdmin}
              value={draft.timezone}
              onChange={(e) => setDraft({ ...draft, timezone: e.target.value })}
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            >
              <option value={DEFAULT_ATTENDANCE_TIMEZONE}>Asia/Kolkata (IST)</option>
              <option value="UTC">UTC</option>
              <option value="Asia/Dubai">Asia/Dubai (GST)</option>
              <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold text-[#202B38] mb-1">Entry Start Time</label>
            <input
              type="time"
              disabled={!isAdmin}
              value={draft.entryStartTime}
              onChange={(e) => setDraft({ ...draft, entryStartTime: e.target.value })}
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs font-mono text-[#202B38]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#202B38] mb-1">Late Cutoff Time</label>
            <input
              type="time"
              disabled={!isAdmin}
              value={draft.lateCutoffTime}
              onChange={(e) => setDraft({ ...draft, lateCutoffTime: e.target.value })}
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs font-mono text-[#202B38]"
            />
          </div>
        </div>

        <div className="pt-2">
          <p className="text-xs font-semibold text-[#202B38] mb-2">Working Days</p>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((day) => {
              const checked = draft.workingDays.includes(day.id);
              return (
                <button
                  key={day.id}
                  type="button"
                  disabled={!isAdmin}
                  onClick={() => toggleWorkingDay(day.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold border transition-colors ${
                    checked
                      ? 'bg-[#24364B] text-white border-[#24364B]'
                      : 'bg-white text-[#536477] border-[#E3E7EB] hover:bg-[#F5F6F7]'
                  }`}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Holidays Manager */}
        <div className="pt-3 border-t border-[#E3E7EB] space-y-2.5">
          <p className="text-xs font-semibold text-[#202B38]">
            Declared Holidays ({draft.holidays.length})
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="date"
              disabled={!isAdmin}
              value={newHolidayDate}
              onChange={(e) => setNewHolidayDate(e.target.value)}
              className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs font-mono text-[#202B38]"
            />
            <input
              type="text"
              disabled={!isAdmin}
              value={newHolidayLabel}
              onChange={(e) => setNewHolidayLabel(e.target.value)}
              placeholder="Holiday name (e.g. Republic Day)"
              className="flex-1 min-w-[180px] h-9 px-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
            <button
              type="button"
              disabled={!isAdmin || !newHolidayDate || !newHolidayLabel.trim()}
              onClick={handleAddHoliday}
              className="inline-flex items-center gap-1 h-9 px-3 text-xs font-semibold text-[#24364B] bg-white border border-[#E3E7EB] hover:bg-[#F5F6F7] disabled:opacity-45 rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
          {draft.holidays.length > 0 && (
            <ul className="divide-y divide-[#E3E7EB] border border-[#E3E7EB] rounded-lg max-h-44 overflow-y-auto">
              {draft.holidays.map((h) => (
                <li key={h.dateKey} className="px-3 py-2 flex items-center justify-between text-xs">
                  <span>
                    <span className="font-mono tabular-nums font-semibold text-[#202B38] mr-2">
                      {h.dateKey}
                    </span>
                    <span className="text-[#536477]">{h.label}</span>
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleRemoveHoliday(h.dateKey)}
                      className="text-[#75808C] hover:text-[#C44949]"
                      aria-label={`Remove holiday ${h.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Notification Preferences — EXPLICITLY SIMULATED / NOT CONNECTED */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-[#E3E7EB] pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#202B38] flex items-center gap-2">
              <BellOff className="w-4 h-4 text-[#A77C50]" />
              <span>Parent Notification Preferences (Simulated Only)</span>
            </h3>
            <p className="text-[11px] text-[#75808C] mt-0.5">
              Future provider-neutral messaging boundary. Stores masked recipients only.
            </p>
          </div>
          <span className="text-[11px] font-bold text-[#C44949] bg-[#FDF2F2] border border-[#F5C6C6] px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 self-start">
            NOT CONNECTED / SIMULATED ONLY
          </span>
        </div>

        <div className="bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg px-3.5 py-2.5 text-xs text-[#536477]">
          Meta / WhatsApp integration is explicitly deferred. No Meta app, API token, webhook, SMS
          provider, or real outbound message is active. Events below write solely to the simulated
          local delivery report for testing consent and masking.
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-[#202B38] mb-1.5">
              Simulated Event Trigger
            </label>
            <select
              disabled={!isAdmin}
              value={draft.notificationPref}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  notificationPref: e.target.value as AttendanceNotificationPref,
                })
              }
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            >
              <option value="off">Off (No simulated entries)</option>
              <option value="present">Present / Late scans only</option>
              <option value="absent">Absent marks on finalize only</option>
              <option value="both">Both Present/Late and Absent</option>
            </select>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-[#202B38] font-medium cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draft.guardianConsentRequired}
                onChange={(e) =>
                  setDraft({ ...draft, guardianConsentRequired: e.target.checked })
                }
              />
              <span>Require verified guardian consent before queuing</span>
            </label>
            <label className="flex items-center gap-2 text-[#536477] cursor-pointer">
              <input
                type="checkbox"
                disabled={!isAdmin}
                checked={draft.defaultGuardianConsent}
                onChange={(e) =>
                  setDraft({ ...draft, defaultGuardianConsent: e.target.checked })
                }
              />
              <span>Mark synthetic test consent flag verified (for simulation only)</span>
            </label>
          </div>
        </div>

        {/* Simulated Outbox & Delivery Report */}
        <div className="pt-2 border-t border-[#E3E7EB]">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-[#202B38]">
              Simulated Outbox &amp; Delivery Report ({notifications.length})
            </p>
            <span className="text-[11px] text-[#75808C]">Latest 200 entries</span>
          </div>
          <div className="overflow-x-auto border border-[#E3E7EB] rounded-lg">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="bg-[#F5F6F7] border-b border-[#E3E7EB] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Student</th>
                  <th className="py-2 px-3">Event</th>
                  <th className="py-2 px-3">Masked Recipient</th>
                  <th className="py-2 px-3">Consent</th>
                  <th className="py-2 px-3">Simulated Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB] text-xs">
                {notifications.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-6 text-center text-[#75808C]">
                      No simulated notification events recorded yet.
                    </td>
                  </tr>
                ) : (
                  notifications.slice(0, 50).map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 px-3 font-mono tabular-nums text-[#536477]">
                        {item.dateKey}
                      </td>
                      <td className="py-2 px-3 font-semibold text-[#202B38]">{item.studentName}</td>
                      <td className="py-2 px-3 uppercase text-[11px] text-[#536477]">
                        {item.eventType}
                      </td>
                      <td className="py-2 px-3 font-mono text-[#536477]">{item.maskedRecipient}</td>
                      <td className="py-2 px-3">{item.consentVerified ? 'Verified' : 'Missing'}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#536477]">
                        {item.deliveryStatus} · {item.providerStatus}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Operator Role Directory */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] p-5 space-y-4">
        <div className="border-b border-[#E3E7EB] pb-3">
          <h3 className="text-sm font-bold text-[#202B38] flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#24364B]" />
            <span>Attendance Operator Roles</span>
          </h3>
          <p className="text-[11px] text-[#75808C]">
            Admins finalize &amp; perform audited corrections. Teachers mark &amp; finalize.
            Operators mark via scanner/roster only.
          </p>
        </div>

        {isAdmin && (
          <form onSubmit={(e) => void handleAddOperator(e)} className="flex flex-wrap gap-2">
            <input
              type="text"
              value={newOpName}
              onChange={(e) => setNewOpName(e.target.value)}
              placeholder="Staff name"
              className="h-9 px-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] flex-1 min-w-[140px]"
            />
            <input
              type="email"
              value={newOpEmail}
              onChange={(e) => setNewOpEmail(e.target.value)}
              placeholder="staff@school.edu"
              className="h-9 px-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38] flex-1 min-w-[160px]"
            />
            <select
              value={newOpRole}
              onChange={(e) => setNewOpRole(e.target.value as AttendanceRole)}
              className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            >
              <option value="operator">Operator</option>
              <option value="teacher">Teacher</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="submit"
              className="h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg whitespace-nowrap shrink-0"
            >
              Add Entry
            </button>
          </form>
        )}

        <div className="overflow-x-auto border border-[#E3E7EB] rounded-lg">
          <table className="w-full text-left border-collapse min-w-[540px]">
            <thead>
              <tr className="bg-[#F5F6F7] border-b border-[#E3E7EB] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                <th className="py-2 px-3">Name</th>
                <th className="py-2 px-3">Email</th>
                <th className="py-2 px-3">Role</th>
                <th className="py-2 px-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E7EB] text-xs">
              {operators.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-5 text-center text-[#75808C]">
                    School owner account acts as Admin by default.
                  </td>
                </tr>
              ) : (
                operators.map((op) => (
                  <tr key={op.uid}>
                    <td className="py-2 px-3 font-semibold text-[#202B38]">{op.displayName}</td>
                    <td className="py-2 px-3 text-[#536477]">{op.email}</td>
                    <td className="py-2 px-3 capitalize font-medium text-[#202B38]">{op.role}</td>
                    <td className="py-2 px-3 text-right">
                      {isAdmin && op.uid !== ownerUid ? (
                        <button
                          type="button"
                          onClick={() => void onDeleteOperator(op.uid)}
                          className="text-[#75808C] hover:text-[#C44949]"
                          aria-label={`Remove ${op.displayName}`}
                        >
                          <Trash2 className="w-3.5 h-3.5 inline" />
                        </button>
                      ) : (
                        <span className="text-[11px] text-[#75808C]">Owner</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Audit Trail */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E3E7EB] flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#202B38]">Immutable Attendance Audit Trail</h3>
            <p className="text-[11px] text-[#75808C]">
              Append-only log of QR marks, manual marks, finalizations, and audited edits.
            </p>
          </div>
          <span className="text-[11px] font-mono tabular-nums text-[#75808C]">
            {auditLogs.length} events
          </span>
        </div>
        <div className="overflow-x-auto max-h-[320px] overflow-y-auto">
          <table className="w-full text-left border-collapse min-w-[740px]">
            <thead className="sticky top-0 bg-[#F5F6F7]">
              <tr className="border-b border-[#E3E7EB] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                <th className="py-2 px-4">Timestamp</th>
                <th className="py-2 px-4">Action</th>
                <th className="py-2 px-4">Transition</th>
                <th className="py-2 px-4">Actor</th>
                <th className="py-2 px-4">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E7EB] text-xs">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-[#75808C]">
                    No audit records yet.
                  </td>
                </tr>
              ) : (
                auditLogs.slice(0, 100).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-4 font-mono tabular-nums text-[11px] text-[#536477]">
                      {log.occurredAtIso.replace('T', ' ').slice(0, 19)}
                    </td>
                    <td className="py-2 px-4 uppercase text-[11px] font-semibold text-[#202B38]">
                      {log.action.replace(/_/g, ' ')}
                    </td>
                    <td className="py-2 px-4 font-mono text-[11px] text-[#536477]">
                      {log.previousStatus} → {log.newStatus}
                    </td>
                    <td className="py-2 px-4 text-[#536477]">
                      {log.actorEmail} ({log.actorRole})
                    </td>
                    <td className="py-2 px-4 text-[#536477]">{log.reason}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
