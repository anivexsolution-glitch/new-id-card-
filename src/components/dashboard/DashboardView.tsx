import React, { useMemo } from 'react';
import {
  ActiveNavTab,
  AuthenticatedUser,
  ExportHistoryRecord,
  SavedCustomTemplate,
  SchoolSettings,
  Student,
} from '../../types';
import { DEMO_STUDENTS, TEMPLATE_REGISTRY } from '../../constants/initialData';
import { CR80Card } from '../cards/CR80Card';
import { hasValidStudentPhoto } from '../../utils/photoUtils';
import { CardSurface, StatusText } from '../ui/EnterpriseUI';
import {
  Plus,
  UploadCloud,
  Printer,
  Sliders,
  ArrowRight,
  RotateCcw,
  Layers,
  FolderHeart,
  History,
  UserPlus,
} from 'lucide-react';

interface DashboardViewProps {
  students: Student[];
  schoolSettings: SchoolSettings;
  currentUser?: AuthenticatedUser | null;
  savedCustomTemplates?: SavedCustomTemplate[];
  exportHistory?: ExportHistoryRecord[];
  isDemoMode?: boolean;
  onNavigate: (tab: ActiveNavTab) => void;
  onNavigateToStudents?: (filter: 'all' | 'generated' | 'pending' | 'missing_photo') => void;
  onSelectStudentForEditor: (studentId: string) => void;
  onOpenAddModal?: () => void;
  onResetToDemo?: () => void;
  onClearData?: () => void;
  onToggleCardGenerated?: (studentId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  students,
  schoolSettings,
  currentUser,
  savedCustomTemplates = [],
  exportHistory = [],
  isDemoMode = false,
  onNavigate,
  onNavigateToStudents,
  onSelectStudentForEditor,
  onOpenAddModal,
  onResetToDemo,
  onClearData,
}) => {
  const totalStudents = students.length;
  const generatedCount = students.filter((s) => s.isCardGenerated).length;
  const pendingCount = totalStudents - generatedCount;
  const missingPhotosCount = students.filter((s) => !hasValidStudentPhoto(s.photoUrl)).length;

  const sampleStudent = students[0] || DEMO_STUDENTS[0];
  const currentTemplateMeta = TEMPLATE_REGISTRY.find(
    (t) => t.id === schoolSettings.defaultTemplateId
  );

  const formattedDate = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }),
    []
  );

  // Class-wise real breakdown
  const classSummary = useMemo(() => {
    const map = new Map<
      string,
      { total: number; generated: number; missingPhotos: number }
    >();
    students.forEach((s) => {
      const cls = (s.classGrade || 'Unassigned').trim();
      const entry = map.get(cls) || { total: 0, generated: 0, missingPhotos: 0 };
      entry.total += 1;
      if (s.isCardGenerated) entry.generated += 1;
      if (!hasValidStudentPhoto(s.photoUrl)) entry.missingPhotos += 1;
      map.set(cls, entry);
    });
    return Array.from(map.entries())
      .map(([name, stats]) => ({
        name,
        ...stats,
        pending: stats.total - stats.generated,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [students]);

  // Real activity feed derived from students, custom templates, and exports
  const recentActivities = useMemo(() => {
    const events: {
      id: string;
      title: string;
      detail: string;
      time: string;
      ts: number;
      tab: ActiveNavTab;
    }[] = [];

    exportHistory.slice(0, 4).forEach((exp) => {
      events.push({
        id: `act_exp_${exp.id}`,
        title: `${exp.format} exported`,
        detail: `${exp.cardCount} card${exp.cardCount === 1 ? '' : 's'} · ${exp.templateName}`,
        time: new Date(exp.timestamp).toLocaleDateString(),
        ts: new Date(exp.timestamp).getTime(),
        tab: 'history',
      });
    });

    savedCustomTemplates.slice(0, 3).forEach((tpl) => {
      events.push({
        id: `act_tpl_${tpl.id}`,
        title: `Saved design "${tpl.name}"`,
        detail: `${tpl.orientation === 'portrait' ? 'Portrait' : 'Landscape'} custom project`,
        time: new Date(tpl.updatedAt || tpl.createdAt).toLocaleDateString(),
        ts: new Date(tpl.updatedAt || tpl.createdAt).getTime(),
        tab: 'editor',
      });
    });

    students.slice(0, 4).forEach((std) => {
      events.push({
        id: `act_std_${std.id}`,
        title: std.isCardGenerated ? `Card marked ready · ${std.name}` : `Enrolled · ${std.name}`,
        detail: `${std.classGrade || 'Class unassigned'} · Roll ${std.rollNo || '—'}`,
        time: std.generatedDate || new Date(std.createdAt).toLocaleDateString(),
        ts: new Date(std.generatedDate || std.createdAt).getTime() || 0,
        tab: 'students',
      });
    });

    return events.sort((a, b) => b.ts - a.ts).slice(0, 6);
  }, [students, savedCustomTemplates, exportHistory]);

  const generatedPct = totalStudents > 0 ? Math.round((generatedCount / totalStudents) * 100) : 0;
  const maxClassTotal = Math.max(1, ...classSummary.map((cls) => cls.total));

  return (
    <div className="p-3 sm:p-5 lg:p-6 max-w-[1400px] mx-auto space-y-2.5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--admin-text-secondary)]">
            <span className="font-medium">{schoolSettings.schoolName}</span>
            <span aria-hidden="true">·</span>
            <span>{formattedDate}</span>
            {isDemoMode && <span className="text-[var(--admin-warning)] font-semibold">Demo data</span>}
          </div>
          <h2 className="sr-only">
            Welcome back, {currentUser?.displayName || currentUser?.email?.split('@')[0] || currentUser?.phoneNumber || 'Administrator'}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isDemoMode && onClearData ? (
            <button
              type="button"
              onClick={onClearData}
              className="h-9 px-3.5 text-xs font-medium text-[var(--admin-text-secondary)] rounded-lg hover:bg-[var(--admin-hover)]"
            >
              Clear Demo Data
            </button>
          ) : (
            onResetToDemo && (
              <button
                type="button"
                onClick={onResetToDemo}
                className="h-9 px-3.5 text-xs font-medium text-[var(--admin-text-secondary)] rounded-lg hover:bg-[var(--admin-hover)] flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Load Demo Data</span>
              </button>
            )
          )}

          <button
            type="button"
            onClick={() => onNavigate('editor')}
            className="h-9 px-4 text-xs font-semibold text-[var(--admin-accent-text)] bg-[var(--admin-accent)] rounded-lg flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Create New ID Card</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() =>
            onNavigateToStudents ? onNavigateToStudents('all') : onNavigate('students')
          }
          className="text-left"
        >
          <div className="admin-kpi h-full">
            <div className="admin-kpi-label">Students</div>
            <div className="admin-kpi-value">{totalStudents}</div>
            <p className="admin-kpi-hint">
              {classSummary.length} {classSummary.length === 1 ? 'class' : 'classes'}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigateToStudents ? onNavigateToStudents('generated') : onNavigate('students')
          }
          className="text-left"
        >
          <div className="admin-kpi h-full">
            <div className="admin-kpi-label">Generated cards</div>
            <div className="admin-kpi-value">{generatedCount}</div>
            <p className="admin-kpi-hint text-[var(--admin-success)]">
              {totalStudents > 0 ? `${generatedPct}% ready` : 'No students yet'}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigateToStudents ? onNavigateToStudents('pending') : onNavigate('students')
          }
          className="text-left"
        >
          <div className="admin-kpi h-full">
            <div className="admin-kpi-label">Pending cards</div>
            <div className="admin-kpi-value" style={{ color: pendingCount ? 'var(--admin-warning)' : undefined }}>{pendingCount}</div>
            <p className="admin-kpi-hint">
              {pendingCount === 0 ? 'None pending' : 'Awaiting generation'}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            onNavigateToStudents ? onNavigateToStudents('missing_photo') : onNavigate('students')
          }
          className="text-left"
        >
          <div className="admin-kpi h-full">
            <div className="admin-kpi-label">Missing photos</div>
            <div className="admin-kpi-value" style={{ color: missingPhotosCount ? 'var(--admin-danger)' : undefined }}>{missingPhotosCount}</div>
            <p className="admin-kpi-hint">
              {missingPhotosCount === 0 ? 'All photos uploaded' : 'Open Students to upload'}
            </p>
          </div>
        </button>
      </div>

      <div className="admin-card p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-[var(--admin-text)]">Cards by class</h2>
          <span className="text-xs text-[var(--admin-text-muted)]">{generatedPct}% generated</span>
        </div>
        {classSummary.length === 0 ? (
          <p className="text-xs text-[var(--admin-text-muted)]">Add students to see class totals.</p>
        ) : (
          <div className="flex items-end gap-2 h-36 overflow-x-auto pb-1">
            {classSummary.map((cls) => (
              <div key={cls.name} className="flex-1 min-w-[42px] flex flex-col items-center gap-1">
                <div className="w-full flex items-end justify-center gap-1 h-24">
                  <div className="w-2.5 rounded-t-md bg-[#c5c9d1]" style={{ height: `${Math.max(8, (cls.total / maxClassTotal) * 100)}%` }} title={`${cls.total} students`} />
                  <div className="w-2.5 rounded-t-md bg-[#8b919a]" style={{ height: `${Math.max(6, (cls.generated / maxClassTotal) * 100)}%` }} title={`${cls.generated} generated`} />
                </div>
                <span className="text-[10px] text-[var(--admin-text-muted)] truncate max-w-full">{cls.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Main Content Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
        {/* Left Column (7 cols): Class-wise Student Overview + Quick Actions */}
        <div className="lg:col-span-7 space-y-2.5">
          <CardSurface padding="md">
            <h2 className="text-sm font-semibold text-[var(--admin-text)] mb-3">Quick Actions</h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => (onOpenAddModal ? onOpenAddModal() : onNavigate('students'))}
                className="p-3 rounded-xl bg-[var(--admin-inset)] text-left"
              >
                <UserPlus className="w-4 h-4 mb-2" />
                <span className="text-xs font-semibold block">Add Student</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('import')}
                className="p-3 rounded-xl bg-[var(--admin-inset)] text-left"
              >
                <UploadCloud className="w-4 h-4 mb-2" />
                <span className="text-xs font-semibold block">Bulk Import</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('editor')}
                className="p-3 rounded-xl bg-[var(--admin-inset)] text-left"
              >
                <Sliders className="w-4 h-4 mb-2" />
                <span className="text-xs font-semibold block">Card Studio</span>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('export')}
                className="p-3 rounded-xl bg-[var(--admin-inset)] text-left"
              >
                <Printer className="w-4 h-4 mb-2" />
                <span className="text-xs font-semibold block">Print Sheets</span>
              </button>
            </div>
          </CardSurface>

          {/* Class-wise Student Overview */}
          <CardSurface padding="none" className="overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Class-wise students</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('students')}
                className="text-xs font-semibold text-[#24364B] hover:text-[#304A64] flex items-center gap-1"
              >
                <span>Open Directory</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {classSummary.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#75808C]">
                No student records found. Add a student or import an Excel roster to view class breakdowns.
              </div>
            ) : (
              <div className="overflow-x-auto admin-inset mx-3 mb-3">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="text-[var(--admin-text-muted)] font-semibold">
                      <th className="py-2.5 px-5">Class / Grade</th>
                      <th className="py-2.5 px-3 text-right">Students</th>
                      <th className="py-2.5 px-3 text-right">Generated</th>
                      <th className="py-2.5 px-3 text-right">Pending</th>
                      <th className="py-2.5 px-3 text-right">No Photo</th>
                      <th className="py-2.5 px-5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E7EB]">
                    {classSummary.map((cls) => (
                      <tr key={cls.name} className="hover:bg-[#F5F6F7]/70 transition-colors">
                        <td className="py-3 px-5 font-semibold text-[#202B38]">{cls.name}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#202B38]">
                          {cls.total}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#25845A] font-semibold">
                          {cls.generated}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#C18A38]">
                          {cls.pending}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#75808C]">
                          {cls.missingPhotos}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => onNavigate('export')}
                            className="text-xs font-semibold text-[#24364B] hover:underline"
                          >
                            Print
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardSurface>

          {/* Recent Activities */}
          <CardSurface padding="none" className="overflow-hidden">
            <div className="px-5 py-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[var(--admin-text-muted)]" />
                <h2 className="text-sm font-semibold">Recent activity</h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('history')}
                className="text-xs font-semibold text-[#24364B] hover:text-[#304A64] flex items-center gap-1"
              >
                <span>Export History</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            {recentActivities.length === 0 ? (
              <div className="p-6 text-xs text-[#75808C]">No activity recorded yet.</div>
            ) : (
              <div className="divide-y divide-[#E3E7EB]">
                {recentActivities.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={() => onNavigate(act.tab)}
                    className="w-full px-5 py-3 text-left hover:bg-[#F5F6F7]/70 flex items-center justify-between gap-4 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#202B38] truncate">{act.title}</p>
                      <p className="text-[11px] text-[#75808C] truncate mt-0.5">{act.detail}</p>
                    </div>
                    <span className="text-[11px] font-mono tabular-nums text-[#75808C] shrink-0">
                      {act.time}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </CardSurface>
        </div>

        {/* Right Column (5 cols): Active Template & Saved Projects */}
        <div className="lg:col-span-5 space-y-2.5">
          {/* Active Default / Recently Used Template */}
          <CardSurface padding="md" className="space-y-4">
            <div className="flex items-center justify-between border-b border-[#E3E7EB] pb-3">
              <div>
                <h2 className="text-sm font-bold text-[#202B38]">Active Default Template</h2>
                <p className="text-xs text-[#75808C] mt-0.5">
                  {currentTemplateMeta?.name || schoolSettings.defaultTemplateId} ·{' '}
                  {schoolSettings.defaultOrientation === 'portrait' ? 'Portrait' : 'Landscape'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('templates')}
                className="text-xs font-semibold text-[#24364B] hover:underline flex items-center gap-1"
              >
                <span>Browse 30</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="bg-[#F0F2F4] p-5 rounded-lg border border-[#E3E7EB] flex items-center justify-center">
              <div
                className={`w-full shadow-md rounded-[8px] overflow-hidden ${
                  schoolSettings.defaultOrientation === 'portrait'
                    ? 'max-w-[230px]'
                    : 'max-w-[340px]'
                }`}
              >
                <CR80Card
                  student={sampleStudent}
                  schoolSettings={schoolSettings}
                  customization={{
                    templateId: schoolSettings.defaultTemplateId,
                    orientation: schoolSettings.defaultOrientation,
                    side: 'front',
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between pt-1">
              <StatusText tone="success" label="CR80 · 85.60 × 53.98 mm" />
              <button
                type="button"
                onClick={() => {
                  if (sampleStudent) onSelectStudentForEditor(sampleStudent.id);
                  onNavigate('editor');
                }}
                className="text-xs font-semibold text-[#24364B] hover:text-[#304A64] flex items-center gap-1.5"
              >
                <Sliders className="w-3.5 h-3.5 text-[#A77C50]" />
                <span>Open in ID Card Studio</span>
              </button>
            </div>
          </CardSurface>

          {/* Recent ID Card Projects (Saved Custom Templates) */}
          <CardSurface padding="md" className="space-y-3">
            <div className="flex items-center justify-between border-b border-[#E3E7EB] pb-3">
              <div className="flex items-center gap-2">
                <FolderHeart className="w-4 h-4 text-[#A77C50]" />
                <h2 className="text-sm font-bold text-[#202B38]">Recent ID Card Projects</h2>
              </div>
              <span className="text-xs font-mono tabular-nums text-[#75808C]">
                {savedCustomTemplates.length} saved
              </span>
            </div>

            {savedCustomTemplates.length === 0 ? (
              <div className="py-5 text-center space-y-2">
                <Layers className="w-6 h-6 text-[#75808C] mx-auto" />
                <p className="text-xs text-[#75808C]">
                  No saved card projects yet.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('editor')}
                  className="text-xs font-semibold text-[#24364B] hover:underline"
                >
                  Open ID Card Studio
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E3E7EB]">
                {savedCustomTemplates.slice(0, 4).map((project) => (
                  <div
                    key={project.id}
                    className="py-2.5 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#202B38] truncate">
                        {project.name}
                      </p>
                      <p className="text-[11px] text-[#75808C] mt-0.5 capitalize">
                        {project.orientation} · Updated{' '}
                        {new Date(project.updatedAt || project.createdAt).toLocaleDateString()}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('editor')}
                      className="px-2.5 py-1 text-xs font-semibold text-[#24364B] border border-[#E3E7EB] rounded-lg hover:bg-[#F5F6F7] shrink-0"
                    >
                      Open
                    </button>
                  </div>
                ))}
              </div>
            )}
          </CardSurface>
        </div>
      </div>
    </div>
  );
};
