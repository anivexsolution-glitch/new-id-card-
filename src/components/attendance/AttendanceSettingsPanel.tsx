import React, { useEffect, useState } from 'react';
import { Bell, Clock3, Plus, Save, ShieldCheck, Trash2 } from 'lucide-react';
import type {
  AttendanceAuditLog,
  AttendanceCalendarEventType,
  AttendanceConfig,
  AttendanceNotificationOutboxItem,
  AttendanceOperator,
  AttendanceRole,
  WhatsAppNotificationMode,
} from '../../types/attendance';
import type { WhatsAppApiStatus, WhatsAppNotificationLog } from '../../types/whatsapp';
import { canManageConfig, DEFAULT_ATTENDANCE_TIMEZONE, normalizeCalendarEventType } from '../../utils/attendanceCore';
import {
  fetchWhatsAppApiStatus,
  sendWhatsAppTestMessage,
  subscribeSchoolWhatsAppLogs,
} from '../../utils/whatsappNotifications';

interface AttendanceSettingsPanelProps {
  config: AttendanceConfig;
  operators: AttendanceOperator[];
  notifications: AttendanceNotificationOutboxItem[];
  auditLogs: AttendanceAuditLog[];
  operatorRole: AttendanceRole;
  ownerUid: string;
  schoolName: string;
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
  notifications: _notifications,
  auditLogs,
  operatorRole,
  ownerUid,
  schoolName,
  onSaveConfig,
  onUpsertOperator,
  onDeleteOperator,
}) => {
  const isAdmin = canManageConfig(operatorRole);
  const [draft, setDraft] = useState<AttendanceConfig>(config);
  const [newHolidayDate, setNewHolidayDate] = useState<string>('');
  const [newHolidayLabel, setNewHolidayLabel] = useState<string>('');
  const [newHolidayType, setNewHolidayType] = useState<AttendanceCalendarEventType>('holiday');
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [apiStatus, setApiStatus] = useState<WhatsAppApiStatus | null>(null);
  const [testPhone, setTestPhone] = useState('');
  const [testBusy, setTestBusy] = useState(false);
  const [testResult, setTestResult] = useState('');
  const [schoolLogs, setSchoolLogs] = useState<WhatsAppNotificationLog[]>([]);

  const [newOpUid, setNewOpUid] = useState<string>('');
  const [newOpName, setNewOpName] = useState<string>('');
  const [newOpEmail, setNewOpEmail] = useState<string>('');
  const [newOpRole, setNewOpRole] = useState<AttendanceRole>('teacher');

  useEffect(() => {
    setDraft(config);
  }, [config]);

  useEffect(() => {
    if (!isAdmin) return;
    void fetchWhatsAppApiStatus().then(setApiStatus);
    return subscribeSchoolWhatsAppLogs(ownerUid, setSchoolLogs);
  }, [isAdmin, ownerUid]);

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
      holidays: [...prev.holidays, { dateKey: newHolidayDate, label, type: newHolidayType }].sort((a, b) =>
        a.dateKey.localeCompare(b.dateKey)
      ),
    }));
    setNewHolidayDate('');
    setNewHolidayLabel('');
    setNewHolidayType('holiday');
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
      await onSaveConfig(draft, 'Updated school attendance schedule and parent WhatsApp notification settings');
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
    <div className="attendance-settings min-w-0 space-y-4">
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
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#202B38] mb-1">Late Cutoff Time</label>
            <input
              type="time"
              disabled={!isAdmin}
              value={draft.lateCutoffTime}
              onChange={(e) => setDraft({ ...draft, lateCutoffTime: e.target.value })}
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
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

        <div className="pt-3 border-t border-[#E3E7EB] space-y-3">
          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E3E7EB] px-3.5 py-3 cursor-pointer">
            <span>
              <span className="block font-semibold text-[#202B38] text-xs">Allow manual attendance</span>
              <span className="block text-[11px] text-[#75808C] mt-0.5">When ON, assigned teachers can mark Present, Absent, or Late without scanning a QR card.</span>
            </span>
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={Boolean(draft.allowManualAttendance)}
              onChange={(e) => setDraft({ ...draft, allowManualAttendance: e.target.checked })}
              aria-label="Allow manual attendance"
            />
          </label>
        </div>

        <div className="pt-3 border-t border-[#E3E7EB] space-y-3">
          <div className="flex items-start gap-2">
            <Clock3 className="w-4 h-4 text-[#24364B] mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[#202B38]">Auto-Absent Backup</p>
              <p className="text-[11px] text-[#75808C] mt-0.5">
                If a teacher or admin forgets to finalize on a working day, remaining unmarked students are automatically marked Absent after the cutoff time. Holidays and non-working days are skipped.
              </p>
            </div>
          </div>
          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E3E7EB] px-3.5 py-3 cursor-pointer">
            <span>
              <span className="block font-semibold text-[#202B38] text-xs">Enable auto-absent backup</span>
              <span className="block text-[11px] text-[#75808C] mt-0.5">Default is OFF. Turn ON to run the cutoff sweep.</span>
            </span>
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={Boolean(draft.autoAbsentEnabled)}
              onChange={(e) => setDraft({ ...draft, autoAbsentEnabled: e.target.checked })}
              aria-label="Auto-absent backup master switch"
            />
          </label>
          <div>
            <label className="block font-semibold text-[#202B38] mb-1 text-xs" htmlFor="auto-absent-cutoff">
              Auto-absent cutoff time
            </label>
            <input
              id="auto-absent-cutoff"
              type="time"
              disabled={!isAdmin}
              value={draft.autoAbsentCutoffTime || '11:00'}
              onChange={(e) => setDraft({ ...draft, autoAbsentCutoffTime: e.target.value || '11:00' })}
              className="w-full sm:w-48 h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
            <p className="text-[11px] text-[#75808C] mt-1">School timezone, 24-hour clock. Default 11:00.</p>
          </div>
        </div>

        {/* Holiday & Exam Calendar */}
        <div className="pt-3 border-t border-[#E3E7EB] space-y-2.5">
          <p className="text-xs font-semibold text-[#202B38]">
            Holiday &amp; Exam Calendar ({draft.holidays.length})
          </p>
          <p className="text-[11px] text-[#75808C]">
            Holidays close attendance and skip auto-absent backup. Exam and half-day dates stay open and show a schedule badge.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              type="date"
              disabled={!isAdmin}
              value={newHolidayDate}
              onChange={(e) => setNewHolidayDate(e.target.value)}
              aria-label="Calendar date"
              className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
            <input
              type="text"
              disabled={!isAdmin}
              value={newHolidayLabel}
              onChange={(e) => setNewHolidayLabel(e.target.value)}
              placeholder="Title (e.g. Diwali, Half-Yearly Exam)"
              aria-label="Calendar title"
              className="flex-1 min-w-[180px] h-9 px-3 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
            <select
              disabled={!isAdmin}
              value={newHolidayType}
              onChange={(e) => setNewHolidayType(e.target.value as AttendanceCalendarEventType)}
              aria-label="Calendar entry type"
              className="h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            >
              <option value="holiday">Holiday</option>
              <option value="exam">Exam</option>
              <option value="half_day">Half-Day</option>
            </select>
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
              {draft.holidays.map((h) => {
                const type = normalizeCalendarEventType(h.type);
                const typeLabel = type === 'exam' ? 'Exam' : type === 'half_day' ? 'Half-Day' : 'Holiday';
                return (
                <li key={h.dateKey} className="px-3 py-2 flex items-center justify-between text-xs">
                  <span>
                    <span className="tabular-nums font-semibold text-[#202B38] mr-2">
                      {h.dateKey}
                    </span>
                    <span className="text-[#536477]">{h.label}</span>
                    <span className="ml-2 inline-flex rounded-md border border-[#E3E7EB] px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-[#536477]">{typeLabel}</span>
                  </span>
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={() => handleRemoveHoliday(h.dateKey)}
                      className="text-[#75808C] hover:text-[#C44949]"
                      aria-label={`Remove calendar entry ${h.label}`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      {/* Parent WhatsApp Notifications */}
      <section className="bg-white border border-[#E3E7EB] rounded-[12px] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 border-b border-[#E3E7EB] pb-3">
          <div>
            <h3 className="text-sm font-bold text-[#202B38] flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#24364B]" />
              <span>Parent WhatsApp Notifications</span>
            </h3>
            <p className="text-[11px] text-[#75808C] mt-0.5">
              Send Meta WhatsApp Cloud API alerts to registered parent mobile numbers after attendance is saved.
            </p>
          </div>
          <span
            className={`text-[11px] font-bold px-2.5 py-1 rounded-md whitespace-nowrap shrink-0 self-start border ${
              draft.whatsappEnabled
                ? 'text-[#25845A] bg-[#EAF7F0] border-[#B7E0C8]'
                : 'text-[#536477] bg-[#F5F6F7] border-[#E3E7EB]'
            }`}
          >
            {draft.whatsappEnabled ? 'ON' : 'OFF'}
          </span>
        </div>

        <div
          className={`rounded-lg px-3.5 py-2.5 text-xs border ${
            apiStatus?.configured
              ? 'bg-[#EAF7F0] border-[#B7E0C8] text-[#1f6e4b]'
              : 'bg-[#FDF6EE] border-[#E8D3B8] text-[#8A6233]'
          }`}
        >
          {apiStatus?.configured
            ? `Meta Cloud API is configured on the server (${apiStatus.apiVersion}). Present template: ${draft.whatsappTemplatePresent || apiStatus.templatePresent}. Absent template: ${draft.whatsappTemplateAbsent || apiStatus.templateAbsent}.`
            : 'Meta Cloud API environment variables are not configured yet. Attendance marking stays instant; messages are logged as not configured until WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID are set on Netlify.'}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <label className="flex items-center justify-between gap-3 rounded-lg border border-[#E3E7EB] px-3.5 py-3 cursor-pointer">
            <span>
              <span className="block font-semibold text-[#202B38]">Master switch</span>
              <span className="block text-[11px] text-[#75808C] mt-0.5">
                Default is OFF. Turn ON to notify parents for this school.
              </span>
            </span>
            <input
              type="checkbox"
              disabled={!isAdmin}
              checked={Boolean(draft.whatsappEnabled)}
              onChange={(e) => setDraft({ ...draft, whatsappEnabled: e.target.checked })}
              aria-label="Parent WhatsApp notifications master switch"
            />
          </label>

          <div>
            <label className="block font-semibold text-[#202B38] mb-1.5" htmlFor="whatsapp-mode">
              Notification Mode
            </label>
            <select
              id="whatsapp-mode"
              disabled={!isAdmin}
              value={draft.whatsappMode || 'both'}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  whatsappMode: e.target.value as WhatsAppNotificationMode,
                })
              }
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            >
              <option value="present_only">Present message only</option>
              <option value="absent_only">Absent message only</option>
              <option value="both">Both Present &amp; Absent</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div>
            <label className="block font-semibold text-[#202B38] mb-1">Sender label</label>
            <input
              type="text"
              disabled={!isAdmin}
              maxLength={80}
              value={draft.whatsappSenderLabel || ''}
              onChange={(e) => setDraft({ ...draft, whatsappSenderLabel: e.target.value })}
              placeholder={schoolName || 'School name shown in the message'}
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#202B38] mb-1">Present template name</label>
            <input
              type="text"
              disabled={!isAdmin}
              maxLength={80}
              value={draft.whatsappTemplatePresent || ''}
              onChange={(e) => setDraft({ ...draft, whatsappTemplatePresent: e.target.value })}
              placeholder="attendance_present"
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
          </div>
          <div>
            <label className="block font-semibold text-[#202B38] mb-1">Absent template name</label>
            <input
              type="text"
              disabled={!isAdmin}
              maxLength={80}
              value={draft.whatsappTemplateAbsent || ''}
              onChange={(e) => setDraft({ ...draft, whatsappTemplateAbsent: e.target.value })}
              placeholder="attendance_absent"
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
          <div className="flex-1">
            <label className="block font-semibold text-[#202B38] mb-1 text-xs" htmlFor="whatsapp-test-phone">
              Send Test Message
            </label>
            <input
              id="whatsapp-test-phone"
              type="tel"
              disabled={!isAdmin || testBusy}
              value={testPhone}
              onChange={(e) => setTestPhone(e.target.value)}
              placeholder="Meta test number, e.g. 98XXXXXXXX"
              className="w-full h-9 px-2.5 bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-xs text-[#202B38]"
            />
          </div>
          <button
            type="button"
            disabled={!isAdmin || testBusy || !testPhone.trim()}
            onClick={() => {
              setTestBusy(true);
              setTestResult('');
              void sendWhatsAppTestMessage({
                schoolId: ownerUid,
                schoolName,
                parentPhone: testPhone,
                senderLabel: draft.whatsappSenderLabel,
              })
                .then((res) => {
                  setTestResult(
                    res.ok
                      ? 'Test message accepted by Meta WhatsApp Cloud API.'
                      : res.error || 'Test message could not be sent.'
                  );
                })
                .finally(() => setTestBusy(false));
            }}
            className="h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] disabled:opacity-45 rounded-lg whitespace-nowrap"
          >
            {testBusy ? 'Sending...' : 'Send Test Message'}
          </button>
        </div>
        {testResult && <p className="text-[11px] text-[#536477]">{testResult}</p>}

        <div className="pt-2 border-t border-[#E3E7EB]">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-[#202B38]">
              Recent WhatsApp delivery log ({schoolLogs.length})
            </p>
            <span className="text-[11px] text-[#75808C]">This school only</span>
          </div>
          <div className="overflow-x-auto border border-[#E3E7EB] rounded-lg">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="bg-[#F5F6F7] border-b border-[#E3E7EB] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#536477]">
                  <th className="py-2 px-3">Date</th>
                  <th className="py-2 px-3">Student</th>
                  <th className="py-2 px-3">Type</th>
                  <th className="py-2 px-3">Parent Phone</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E7EB] text-xs">
                {schoolLogs.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 text-center text-[#75808C]">
                      No WhatsApp notification attempts recorded yet.
                    </td>
                  </tr>
                ) : (
                  schoolLogs.slice(0, 50).map((item) => (
                    <tr key={item.id}>
                      <td className="py-2 px-3 tabular-nums text-[#536477]">{item.attendanceDate}</td>
                      <td className="py-2 px-3 font-semibold text-[#202B38]">
                        {item.studentName}
                        <span className="block text-[11px] font-normal text-[#75808C]">{item.className}</span>
                      </td>
                      <td className="py-2 px-3 uppercase text-[11px] text-[#536477]">{item.notificationType}</td>
                      <td className="py-2 px-3 font-mono text-[#536477]">{item.parentPhone}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#536477]">{item.deliveryStatus}</td>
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
          <span className="text-[11px] tabular-nums text-[#75808C]">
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
                    <td className="py-2 px-4 tabular-nums text-[11px] text-[#536477]">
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
