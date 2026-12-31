import React, { useEffect, useMemo, useState } from 'react';
import { persistTextScale, readStoredTextScale } from '../../adminTheme';
import { PlatformOperationsPanel } from './PlatformOperationsPanel';
import { WhatsAppNotificationsPanel } from './WhatsAppNotificationsPanel';
import type { WhatsAppNotificationLog, WhatsAppSchoolSettings } from '../../types/whatsapp';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  LogOut,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import type { AuthenticatedUser } from '../../types';
import type {
  PlatformAuditLogDoc,
  SchoolEnabledModules,
  SchoolOnboardingStatus,
  SchoolSummaryDoc,
} from '../../types/saas';

interface SuperAdminConsoleViewProps {
  currentUser: AuthenticatedUser;
  summaries: SchoolSummaryDoc[];
  auditLogs: PlatformAuditLogDoc[];
  loading: boolean;
  errorMsg: string;
  onUpdateSchoolStatus: (params: {
    schoolId: string;
    nextStatus: SchoolOnboardingStatus;
    enabledModules: SchoolEnabledModules;
    note: string;
  }) => Promise<void>;
  onLogout: () => void;
  whatsappSettings?: WhatsAppSchoolSettings[];
  whatsappLogs?: WhatsAppNotificationLog[];
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
}

type StatusFilter = 'all' | SchoolOnboardingStatus;

interface ConfirmState {
  school: SchoolSummaryDoc;
  nextStatus: SchoolOnboardingStatus;
  enabledModules: SchoolEnabledModules;
  note: string;
}

function formatDateOrDash(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function statusMeta(status: SchoolOnboardingStatus): { label: string; color: string } {
  switch (status) {
    case 'active':
      return { label: 'Active', color: 'text-[#25845A]' };
    case 'pending_approval':
      return { label: 'Pending Approval', color: 'text-[#A77C50]' };
    case 'suspended':
      return { label: 'Suspended', color: 'text-[#C44949]' };
  }
}

export const SuperAdminConsoleView: React.FC<SuperAdminConsoleViewProps> = ({
  currentUser,
  summaries,
  auditLogs,
  loading,
  errorMsg,
  onUpdateSchoolStatus,
  onLogout,
  whatsappSettings = [],
  whatsappLogs = [],
  theme = 'light',
  onToggleTheme,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState('');
  const [textScale, setTextScale] = useState<number>(() => readStoredTextScale());
  useEffect(() => { persistTextScale(textScale); }, [textScale]);

  const kpis = useMemo(() => {
    let active = 0;
    let pending = 0;
    let suspended = 0;
    for (const s of summaries) {
      if (s.status === 'active') active += 1;
      else if (s.status === 'pending_approval') pending += 1;
      else if (s.status === 'suspended') suspended += 1;
    }
    return { total: summaries.length, active, pending, suspended };
  }, [summaries]);

  const filteredSummaries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return summaries.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.schoolName.toLowerCase().includes(q) ||
        s.schoolCode.toLowerCase().includes(q) ||
        s.schoolId.toLowerCase().includes(q) ||
        s.city.toLowerCase().includes(q)
      );
    });
  }, [summaries, searchTerm, statusFilter]);

  const openConfirm = (school: SchoolSummaryDoc, nextStatus: SchoolOnboardingStatus) => {
    setActionError('');
    setConfirmState({
      school,
      nextStatus,
      enabledModules: { ...school.enabledModules },
      note: '',
    });
  };

  const handleConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmState) return;
    setActionBusy(true);
    setActionError('');
    try {
      await onUpdateSchoolStatus({
        schoolId: confirmState.school.schoolId,
        nextStatus: confirmState.nextStatus,
        enabledModules: confirmState.enabledModules,
        note: confirmState.note,
      });
      setConfirmState(null);
    } catch (err: any) {
      setActionError(err?.message || 'Could not update school status.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="admin-portal min-h-screen">
      <header className="admin-page-header sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[var(--admin-accent)] text-[var(--admin-accent-text)] flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="admin-page-title truncate">
              Super Admin
            </h1>
            <p className="text-[11px] text-[var(--admin-text-secondary)] truncate">
              School directory only
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <div role="group" aria-label="Text size controls" className="inline-flex items-center h-9 rounded-lg bg-[var(--admin-hover)] overflow-hidden">
            <button type="button" onClick={() => setTextScale((s) => Math.max(85, s - 5))} disabled={textScale <= 85} aria-label="Decrease text size" className="h-full min-w-[36px] px-2 text-sm font-semibold text-[var(--admin-text-secondary)] disabled:opacity-40">A-</button>
            <button type="button" onClick={() => setTextScale((s) => Math.min(125, s + 5))} disabled={textScale >= 125} aria-label="Increase text size" className="h-full min-w-[36px] px-2 text-sm font-semibold text-[var(--admin-text-secondary)] disabled:opacity-40">A+</button>
          </div>
          {onToggleTheme && (
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="admin-icon-btn"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          )}
          <span className="hidden sm:inline text-xs font-medium text-[var(--admin-text-secondary)] truncate max-w-[200px]">
            {currentUser.email}
          </span>
          <button
            type="button"
            onClick={onLogout}
            className="h-9 px-3 rounded-lg border border-[#E3E7EB] bg-white hover:bg-[#F5F6F7] text-xs font-semibold text-[#C44949] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-6">
        {/* Privacy Boundary Notice */}
        <div className="admin-card px-4 py-3 text-xs text-[var(--admin-text-secondary)] flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 text-[var(--admin-success)] shrink-0 mt-0.5" />
          <span>Directory uses school summaries only. WhatsApp logs include parent message details.</span>
        </div>

        {/* Summary KPI Strip */}
        <section
          aria-label="Platform school counts"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4"
        >
          {[
            { label: 'Total Schools', value: kpis.total, tone: 'text-[#202B38]' },
            { label: 'Active', value: kpis.active, tone: 'text-[#25845A]' },
            { label: 'Pending Approval', value: kpis.pending, tone: 'text-[#A77C50]' },
            { label: 'Suspended', value: kpis.suspended, tone: 'text-[#C44949]' },
          ].map((stat) => (
            <div
              key={stat.label}
              className="admin-kpi"
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#75808C]">
                {stat.label}
              </p>
              <p className={`text-2xl font-extrabold tabular-nums mt-1 ${stat.tone}`}>
                {loading ? '—' : stat.value}
              </p>
            </div>
          ))}
        </section>

        {errorMsg && (
          <div
            role="alert"
            className="p-4 rounded-[12px] bg-[#C44949]/8 border border-[#C44949]/30 flex items-start gap-2.5 text-xs text-[#C44949]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* School Directory Table */}
        <section className="admin-card overflow-hidden">
          <div className="px-5 py-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[var(--admin-text)]">School Directory &amp; Status</h2>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search name, code, city..."
                  aria-label="Search schools"
                  className="w-full sm:w-56 h-9 pl-9 pr-3 text-xs rounded-lg border border-[#E3E7EB] bg-[#F5F6F7] focus:bg-white focus:border-[#24364B] focus:outline-none"
                />
              </div>

              <div
                role="tablist"
                aria-label="Filter schools by status"
                className="inline-flex rounded-lg border border-[#E3E7EB] bg-[#F5F6F7] p-0.5 text-xs font-semibold"
              >
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'pending_approval', label: 'Pending' },
                    { id: 'active', label: 'Active' },
                    { id: 'suspended', label: 'Suspended' },
                  ] as { id: StatusFilter; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={statusFilter === tab.id}
                    onClick={() => setStatusFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                      statusFilter === tab.id
                        ? 'bg-white text-[#202B38]'
                        : 'text-[#75808C] hover:text-[#202B38]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {loading ? (
            <div className="px-6 py-14 flex flex-col items-center justify-center gap-2 text-xs text-[#75808C]">
              <Loader2 className="w-5 h-5 animate-spin text-[#24364B]" />
              <span>Loading school summaries...</span>
            </div>
          ) : filteredSummaries.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-semibold text-[#202B38]">No matching school records</p>
              <p className="text-xs text-[#75808C] mt-1">
                {summaries.length === 0
                  ? 'New school registrations appear here as Pending.'
                  : 'Try another search or status filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[#E3E7EB] bg-[#F5F6F7] text-[11px] font-semibold uppercase tracking-[0.04em] text-[#75808C]">
                    <th className="py-3 px-4">School</th>
                    <th className="py-3 px-4">Code / ID</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Students</th>
                    <th className="py-3 px-4 text-right">Teachers</th>
                    <th className="py-3 px-4 text-right">Pending Req.</th>
                    <th className="py-3 px-4">Modules</th>
                    <th className="py-3 px-4">Last Activity</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E7EB]">
                  {filteredSummaries.map((school) => {
                    const st = statusMeta(school.status);
                    const modulesText = [
                      school.enabledModules.idMaker ? 'ID Maker' : null,
                      school.enabledModules.attendance ? 'Attendance' : null,
                    ]
                      .filter(Boolean)
                      .join(', ') || 'None';
                    return (
                      <tr key={school.schoolId} className="hover:bg-[#F5F6F7]/70">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#202B38]">{school.schoolName}</div>
                          <div className="text-[11px] text-[#75808C]">
                            {school.city || school.contactEmail || '—'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-mono font-semibold text-[#24364B]">
                            {school.schoolCode}
                          </div>
                          <div className="text-[10px] font-mono text-[#75808C] max-w-[140px] truncate">
                            {school.schoolId}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-semibold whitespace-nowrap">
                          <span className={st.color}>{st.label}</span>
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums font-semibold text-[#202B38]">
                          {school.studentCount}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-[#202B38]">
                          {school.teacherCount}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-[#202B38]">
                          {school.pendingTeacherRequests}
                        </td>
                        <td className="py-3 px-4 text-[#536477] whitespace-nowrap">
                          {modulesText}
                        </td>
                        <td className="py-3 px-4 text-[#75808C] whitespace-nowrap tabular-nums">
                          {formatDateOrDash(school.lastActivityIso)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap space-x-2">
                          {school.status === 'pending_approval' && (
                            <button
                              type="button"
                              onClick={() => openConfirm(school, 'active')}
                              className="px-2.5 py-1.5 rounded-md bg-[#25845A] hover:bg-[#1f6e4b] text-white font-semibold cursor-pointer"
                            >
                              Approve
                            </button>
                          )}
                          {school.status === 'active' && (
                            <>
                            <button type="button" onClick={() => openConfirm(school, 'active')} className="px-2.5 py-1.5 rounded-md border border-[#E3E7EB] font-semibold cursor-pointer">Modules</button>
                            <button
                              type="button"
                              onClick={() => openConfirm(school, 'suspended')}
                              className="px-2.5 py-1.5 rounded-md border border-[#C44949]/40 text-[#C44949] hover:bg-[#C44949]/8 font-semibold cursor-pointer"
                            >
                              Suspend
                            </button>
                            </>
                          )}
                          {school.status === 'suspended' && (
                            <button
                              type="button"
                              onClick={() => openConfirm(school, 'active')}
                              className="px-2.5 py-1.5 rounded-md bg-[#24364B] hover:bg-[#304A64] text-white font-semibold cursor-pointer"
                            >
                              Reactivate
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

        <PlatformOperationsPanel schools={summaries} />
        <WhatsAppNotificationsPanel
          schools={summaries}
          settings={whatsappSettings}
          logs={whatsappLogs}
        />
        {/* Immutable Platform Audit Log */}
        <section className="admin-card overflow-hidden">
          <div className="px-5 py-4">
            <h2 className="text-sm font-bold text-[var(--admin-text)]">Platform Audit Log</h2>
          </div>
          {auditLogs.length === 0 ? (
            <div className="px-5 py-8 text-xs text-[#75808C]">
              No platform review actions recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-[#E3E7EB]">
              {auditLogs.map((entry) => (
                <div
                  key={entry.id}
                  className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[#202B38]">{entry.schoolName}</span>
                    <span className="text-[#75808C]">
                      {' '}
                      · {entry.previousStatus} → {entry.newStatus}
                    </span>
                    {entry.note && (
                      <p className="text-[11px] text-[#536477] mt-0.5">{entry.note}</p>
                    )}
                  </div>
                  <div className="text-[11px] text-[#75808C] font-mono tabular-nums shrink-0">
                    {formatDateOrDash(entry.occurredAtIso)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>

      {/* Explicit Confirmation Modal */}
      {confirmState && (
        <div
          className="fixed inset-0 z-50 bg-[#202B38]/40 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Confirm school status change"
        >
          <form
            onSubmit={handleConfirmSubmit}
            className="w-full max-w-md bg-white rounded-[12px] border border-[#E3E7EB] shadow-xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[#E3E7EB] flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#202B38]">
                {confirmState.school.status === confirmState.nextStatus ? 'Confirm Module Changes' : confirmState.nextStatus === 'suspended' ? 'Confirm School Suspension' : 'Confirm School Activation'}
              </h3>
              <button
                type="button"
                onClick={() => setConfirmState(null)}
                aria-label="Close modal"
                className="p-1 rounded hover:bg-[#F5F6F7] text-[#75808C] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              <p className="text-[#536477] leading-relaxed">
                Update{' '}
                <strong className="text-[#202B38]">{confirmState.school.schoolName}</strong> (
                <code className="font-mono text-[#24364B]">{confirmState.school.schoolCode}</code>)
                to <strong className="text-[#202B38]">{statusMeta(confirmState.nextStatus).label}</strong>.
              </p>

              <div className="space-y-2">
                <p className="font-semibold text-[#202B38]">Enabled Modules</p>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmState.enabledModules.idMaker}
                    onChange={(e) =>
                      setConfirmState((prev) =>
                        prev
                          ? {
                              ...prev,
                              enabledModules: { ...prev.enabledModules, idMaker: e.target.checked },
                            }
                          : null
                      )
                    }
                  />
                  <span>The ID Maker</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmState.enabledModules.attendance}
                    onChange={(e) =>
                      setConfirmState((prev) =>
                        prev
                          ? {
                              ...prev,
                              enabledModules: {
                                ...prev.enabledModules,
                                attendance: e.target.checked,
                              },
                            }
                          : null
                      )
                    }
                  />
                  <span>Student Attendance</span>
                </label>
              </div>

              <div>
                <label
                  htmlFor="superadmin-note"
                  className="block font-semibold text-[#202B38] mb-1.5"
                >
                  Review Note (Optional)
                </label>
                <input
                  id="superadmin-note"
                  type="text"
                  value={confirmState.note}
                  onChange={(e) =>
                    setConfirmState((prev) => (prev ? { ...prev, note: e.target.value } : null))
                  }
                  placeholder="Reason for approval or suspension..."
                  className="w-full h-9 px-3 rounded-lg border border-[#E3E7EB] text-xs focus:outline-none focus:border-[#24364B]"
                />
              </div>

              {actionError && (
                <div className="p-2.5 rounded-lg bg-[#C44949]/8 border border-[#C44949]/30 text-[#C44949] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConfirmState(null)}
                  disabled={actionBusy}
                  className="h-9 px-3.5 rounded-lg border border-[#E3E7EB] text-[#536477] hover:bg-[#F5F6F7] font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className={`h-9 px-4 rounded-lg text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 ${
                    confirmState.nextStatus === 'suspended'
                      ? 'bg-[#C44949] hover:bg-[#ad3d3d]'
                      : 'bg-[#25845A] hover:bg-[#1f6e4b]'
                  }`}
                >
                  {actionBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  <span>Confirm Update</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
