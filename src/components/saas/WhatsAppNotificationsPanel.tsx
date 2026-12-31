import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import type { SchoolSummaryDoc } from '../../types/saas';
import type {
  WhatsAppNotificationLog,
  WhatsAppSchoolSettings,
} from '../../types/whatsapp';

interface WhatsAppNotificationsPanelProps {
  schools: SchoolSummaryDoc[];
  settings: WhatsAppSchoolSettings[];
  logs: WhatsAppNotificationLog[];
}

function modeLabel(mode: string): string {
  if (mode === 'present_only') return 'Present only';
  if (mode === 'absent_only') return 'Absent only';
  return 'Both';
}

function formatStamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.replace('T', ' ').slice(0, 19);
  return d.toLocaleString();
}

export const WhatsAppNotificationsPanel: React.FC<WhatsAppNotificationsPanelProps> = ({
  schools,
  settings,
  logs,
}) => {
  const [schoolFilter, setSchoolFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'present' | 'absent'>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'sent' | 'failed'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [search, setSearch] = useState('');

  const settingsBySchool = useMemo(() => {
    const map = new Map<string, WhatsAppSchoolSettings>();
    for (const item of settings) map.set(item.schoolId, item);
    return map;
  }, [settings]);

  const monthLogs = useMemo(() => {
    if (!monthFilter) return logs;
    return logs.filter((log) => (log.attendanceDate || log.createdAtIso || '').startsWith(monthFilter));
  }, [logs, monthFilter]);

  const kpis = useMemo(() => {
    let sent = 0;
    let present = 0;
    let absent = 0;
    let failed = 0;
    for (const log of monthLogs) {
      if (log.deliveryStatus === 'sent') {
        sent += 1;
        if (log.notificationType === 'present') present += 1;
        if (log.notificationType === 'absent') absent += 1;
      } else {
        failed += 1;
      }
    }
    return { sent, present, absent, failed };
  }, [monthLogs]);

  const schoolRows = useMemo(() => {
    return schools.map((school) => {
      const schoolLogs = monthLogs.filter((log) => log.schoolId === school.schoolId);
      const setting = settingsBySchool.get(school.schoolId);
      const sentLogs = schoolLogs.filter((log) => log.deliveryStatus === 'sent');
      const lastSent = sentLogs
        .map((log) => log.createdAtIso)
        .sort()
        .at(-1) || '';
      return {
        school,
        enabled: Boolean(setting?.enabled),
        mode: setting?.mode || 'both',
        sent: sentLogs.length,
        present: sentLogs.filter((log) => log.notificationType === 'present').length,
        absent: sentLogs.filter((log) => log.notificationType === 'absent').length,
        failed: schoolLogs.filter((log) => log.deliveryStatus !== 'sent').length,
        lastSent,
      };
    });
  }, [schools, monthLogs, settingsBySchool]);

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return monthLogs.filter((log) => {
      if (schoolFilter !== 'all' && log.schoolId !== schoolFilter) return false;
      if (typeFilter !== 'all' && log.notificationType !== typeFilter) return false;
      if (statusFilter === 'sent' && log.deliveryStatus !== 'sent') return false;
      if (statusFilter === 'failed' && log.deliveryStatus === 'sent') return false;
      if (dateFilter && log.attendanceDate !== dateFilter) return false;
      if (!q) return true;
      return (
        log.studentName.toLowerCase().includes(q) ||
        log.parentPhone.toLowerCase().includes(q) ||
        log.schoolName.toLowerCase().includes(q)
      );
    });
  }, [monthLogs, schoolFilter, typeFilter, statusFilter, dateFilter, search]);

  return (
    <section className="space-y-4" aria-label="WhatsApp Notifications">
      <div>
        <h2 className="text-sm font-bold text-[#202B38]">WhatsApp Notifications</h2>
        <p className="text-xs text-[#75808C] mt-0.5">
          Platform-wide parent WhatsApp delivery counts, per-school ON/OFF status, and the student
          message log.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'Total Messages Sent', value: kpis.sent, tone: 'text-[#202B38]' },
          { label: 'Present Alerts', value: kpis.present, tone: 'text-[#25845A]' },
          { label: 'Absent Alerts', value: kpis.absent, tone: 'text-[#A77C50]' },
          { label: 'Failed / Pending', value: kpis.failed, tone: 'text-[#C44949]' },
        ].map((stat) => (
          <div key={stat.label} className="bg-white rounded-[12px] border border-[#E3E7EB] px-5 py-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#75808C]">
              {stat.label}
            </p>
            <p className={`text-2xl font-extrabold tabular-nums mt-1 ${stat.tone}`}>{stat.value}</p>
          </div>
        ))}
      </div>

      <div className="bg-white rounded-[12px] border border-[#E3E7EB] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E7EB]">
          <h3 className="text-sm font-bold text-[#202B38]">Per-School Breakdown</h3>
          <p className="text-xs text-[#75808C] mt-0.5">
            Click a school to filter the student message log below. Filter by month to see how many messages each school sent.
          </p>
          <label className="mt-3 block text-xs font-semibold text-[#536477]">
            Month
            <input
              type="month"
              aria-label="Filter WhatsApp counts by month"
              className="mt-1 block min-h-[40px] rounded-lg border border-[#E3E7EB] px-3 py-2 text-sm"
              value={monthFilter}
              onChange={(e) => setMonthFilter(e.target.value)}
            />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#E3E7EB] bg-[#F5F6F7] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#75808C]">
                <th className="py-3 px-4">School</th>
                <th className="py-3 px-4">WhatsApp</th>
                <th className="py-3 px-4">Mode</th>
                <th className="py-3 px-4 text-right">Sent</th>
                <th className="py-3 px-4 text-right">Present</th>
                <th className="py-3 px-4 text-right">Absent</th>
                <th className="py-3 px-4 text-right">Failed</th>
                <th className="py-3 px-4">Last Sent</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E7EB]">
              {schoolRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-[#75808C]">
                    No schools in the platform directory yet.
                  </td>
                </tr>
              ) : (
                schoolRows.map((row) => (
                  <tr
                    key={row.school.schoolId}
                    className={`cursor-pointer hover:bg-[#F5F6F7]/70 ${
                      schoolFilter === row.school.schoolId ? 'bg-[#F5F6F7]' : ''
                    }`}
                    onClick={() =>
                      setSchoolFilter((prev) =>
                        prev === row.school.schoolId ? 'all' : row.school.schoolId
                      )
                    }
                  >
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#202B38]">{row.school.schoolName}</div>
                      <div className="text-[11px] font-mono text-[#75808C]">{row.school.schoolCode}</div>
                    </td>
                    <td className="py-3 px-4 font-semibold">
                      <span className={row.enabled ? 'text-[#25845A]' : 'text-[#75808C]'}>
                        {row.enabled ? 'ON' : 'OFF'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#536477]">{modeLabel(row.mode)}</td>
                    <td className="py-3 px-4 text-right tabular-nums font-semibold">{row.sent}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{row.present}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{row.absent}</td>
                    <td className="py-3 px-4 text-right tabular-nums">{row.failed}</td>
                    <td className="py-3 px-4 text-[#75808C] whitespace-nowrap">
                      {formatStamp(row.lastSent)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white rounded-[12px] border border-[#E3E7EB] overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E7EB] space-y-3">
          <div>
            <h3 className="text-sm font-bold text-[#202B38]">Student Message Log</h3>
            <p className="text-xs text-[#75808C] mt-0.5">
              Exact message preview, parent phone, delivery status, and timestamp for every attempt.
            </p>
          </div>
          <div className="flex flex-col lg:flex-row gap-2">
            <select
              aria-label="Filter WhatsApp logs by school"
              value={schoolFilter}
              onChange={(e) => setSchoolFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-[#E3E7EB] bg-[#F5F6F7] text-xs"
            >
              <option value="all">All schools</option>
              {schools.map((school) => (
                <option key={school.schoolId} value={school.schoolId}>
                  {school.schoolName}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter WhatsApp logs by type"
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as 'all' | 'present' | 'absent')}
              className="h-9 px-2.5 rounded-lg border border-[#E3E7EB] bg-[#F5F6F7] text-xs"
            >
              <option value="all">All types</option>
              <option value="present">Present</option>
              <option value="absent">Absent</option>
            </select>
            <select
              aria-label="Filter WhatsApp logs by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'sent' | 'failed')}
              className="h-9 px-2.5 rounded-lg border border-[#E3E7EB] bg-[#F5F6F7] text-xs"
            >
              <option value="all">All statuses</option>
              <option value="sent">Sent</option>
              <option value="failed">Failed</option>
            </select>
            <input
              type="date"
              aria-label="Filter WhatsApp logs by date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-[#E3E7EB] bg-[#F5F6F7] text-xs"
            />
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search student or phone"
                aria-label="Search WhatsApp logs by student or phone"
                className="w-full h-9 pl-9 pr-3 text-xs rounded-lg border border-[#E3E7EB] bg-[#F5F6F7]"
              />
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs min-w-[980px]">
            <thead>
              <tr className="border-b border-[#E3E7EB] bg-[#F5F6F7] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#75808C]">
                <th className="py-3 px-4">School</th>
                <th className="py-3 px-4">Student</th>
                <th className="py-3 px-4">Parent Phone</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">Message Preview</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E7EB]">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-[#75808C]">
                    No WhatsApp notification logs match the current filters.
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-3 px-4 font-semibold text-[#202B38]">{log.schoolName}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#202B38]">{log.studentName}</div>
                      <div className="text-[11px] text-[#75808C]">
                        {log.className}
                        {log.rollNumber ? ` · Roll ${log.rollNumber}` : ''}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#536477]">{log.parentPhone}</td>
                    <td className="py-3 px-4 uppercase text-[11px] font-semibold text-[#536477]">
                      {log.notificationType}
                    </td>
                    <td className="py-3 px-4 text-[#536477] max-w-[280px]">{log.messageText}</td>
                    <td className="py-3 px-4 font-semibold">
                      <span className={log.deliveryStatus === 'sent' ? 'text-[#25845A]' : 'text-[#C44949]'}>
                        {log.deliveryStatus === 'sent' ? 'Sent' : 'Failed'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-[#75808C] whitespace-nowrap">
                      {formatStamp(log.createdAtIso)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
