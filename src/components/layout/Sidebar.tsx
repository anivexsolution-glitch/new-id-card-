import React, { useEffect } from 'react';
import { ActiveNavTab, AuthenticatedUser, SchoolSettings } from '../../types';
import {
  LayoutDashboard,
  Users,
  Layers,
  Palette,
  FileSpreadsheet,
  Printer,
  History,
  Settings,
  HelpCircle,
  LogOut,
  ChevronLeft,
  ChevronRight,
  X,
  CreditCard,
  QrCode,
  FileBarChart2,
  UserCheck,
  ArrowLeftRight,
} from 'lucide-react';
import type { AttendanceSection } from '../attendance/AttendanceWorkspaceView';

export type SidebarAccessMode = 'id_maker' | 'attendance' | 'teacher';

interface SidebarProps {
  activeTab: ActiveNavTab;
  onSelectTab: (tab: ActiveNavTab) => void;
  schoolSettings: SchoolSettings;
  currentUser: AuthenticatedUser | null;
  studentCount: number;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
  onOpenHelp: () => void;
  onLogout: () => void;
  accessMode?: SidebarAccessMode;
  attendanceSection?: AttendanceSection;
  onSelectAttendanceSection?: (section: AttendanceSection) => void;
  onSwitchModule?: () => void;
  searchSlot?: React.ReactNode;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onSelectTab,
  schoolSettings,
  currentUser,
  studentCount,
  isCollapsed,
  onToggleCollapse,
  isMobileOpen,
  onCloseMobile,
  onOpenHelp,
  onLogout,
  accessMode = 'id_maker',
  attendanceSection = 'overview',
  onSelectAttendanceSection,
  onSwitchModule,
  searchSlot,
}) => {
  useEffect(() => {
    if (!isMobileOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') onCloseMobile(); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isMobileOpen, onCloseMobile]);
  const isTeacher = accessMode === 'teacher';
  const isAttendanceModule = accessMode === 'attendance';
  const navItems: {
    id: ActiveNavTab;
    label: string;
    icon: React.ElementType;
    count?: number;
    group: 'School' | 'ID Cards' | 'System';
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'School' },
    { id: 'students', label: 'Students', icon: Users, count: studentCount, group: 'School' },
    { id: 'editor', label: 'ID Card Studio', icon: Layers, group: 'ID Cards' },
    { id: 'templates', label: 'Templates', icon: Palette, count: 30, group: 'ID Cards' },
    { id: 'import', label: 'Bulk Generation', icon: FileSpreadsheet, group: 'ID Cards' },
    { id: 'export', label: 'Batch Print', icon: Printer, group: 'ID Cards' },
    { id: 'history', label: 'Export History', icon: History, group: 'ID Cards' },
    { id: 'settings', label: 'Settings', icon: Settings, group: 'System' },
  ];

  const teacherNavItems: {
    id: AttendanceSection;
    label: string;
    icon: React.ElementType;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'scanner', label: 'QR Scanner', icon: QrCode },
    { id: 'roster', label: 'Class Register', icon: Users },
    { id: 'reports', label: 'Reports & CSV', icon: FileBarChart2 },
  ];

  const adminAttendanceNavItems: {
    id: AttendanceSection;
    label: string;
    icon: React.ElementType;
    group: 'School' | 'System';
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard, group: 'School' },
    { id: 'scanner', label: 'QR Scanner', icon: QrCode, group: 'School' },
    { id: 'roster', label: 'Class Register', icon: Users, group: 'School' },
    { id: 'teachers', label: 'Teachers & Classes', icon: UserCheck, group: 'School' },
    { id: 'reports', label: 'Reports & CSV', icon: FileBarChart2, group: 'System' },
    { id: 'settings', label: 'Settings', icon: Settings, group: 'System' },
  ];

  const handleNavClick = (id: ActiveNavTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  const renderGroupLabel = (collapsed: boolean, label: string) =>
    !collapsed ? (
      <p className="px-2.5 pt-3 pb-1 text-[11px] font-medium text-[var(--admin-text-muted)]">{label}</p>
    ) : null;

  const renderSidebarBody = (collapsed: boolean) => (
    <div className="admin-sidebar flex flex-col h-full min-h-0 overflow-y-auto select-none">
      <div className="flex-1 min-h-0">
        <div className={`min-h-[56px] flex items-center ${collapsed ? 'justify-center px-2' : 'justify-between px-3'}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[var(--admin-accent)] text-[var(--admin-accent-text)] flex items-center justify-center shrink-0 overflow-hidden">
              {!isTeacher && schoolSettings.logoUrl ? (
                <img
                  src={schoolSettings.logoUrl}
                  alt={schoolSettings.schoolName}
                  className="w-full h-full object-contain bg-white p-0.5"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <CreditCard className="w-4 h-4" />
              )}
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <span className="text-[15px] font-semibold tracking-tight text-[var(--admin-text)] block truncate">
                  ScholarCard Pro
                </span>
                <span className="text-xs text-[var(--admin-text-secondary)] block truncate">
                  {schoolSettings.schoolName}
                </span>
              </div>
            )}
          </div>

          {!collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="hidden lg:inline-flex p-1.5 rounded-lg text-[var(--admin-text-secondary)] hover:bg-[var(--admin-hover)]"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="admin-icon-btn lg:!hidden shrink-0 w-[44px] h-[44px]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {collapsed && (
          <div className="hidden lg:flex justify-center pt-1">
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="admin-icon-btn"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {!collapsed && searchSlot && (
          <div className="px-3 pb-1">{searchSlot}</div>
        )}

        <nav className="px-2.5 pb-2 overflow-y-auto" aria-label="Primary Sidebar Navigation">
          {isTeacher ? (
            <>
              {renderGroupLabel(collapsed, 'Class Attendance')}
              {teacherNavItems.map((item) => {
                const Icon = item.icon;
                const isActive = attendanceSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      onSelectAttendanceSection?.(item.id);
                      onCloseMobile();
                    }}
                    title={collapsed ? item.label : undefined}
                    aria-current={isActive ? 'page' : undefined}
                    className={`admin-nav-btn ${collapsed ? 'justify-center px-2' : ''}`}
                  >
                    <Icon className="w-[18px] h-[18px] shrink-0" />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </>
          ) : isAttendanceModule ? (
            <>
              {(['School', 'System'] as const).map((group) => (
                <React.Fragment key={group}>
                  {renderGroupLabel(collapsed, group)}
                  {adminAttendanceNavItems.filter((item) => item.group === group).map((item) => {
                    const Icon = item.icon;
                    const isActive = attendanceSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onSelectAttendanceSection?.(item.id);
                          onCloseMobile();
                        }}
                        title={collapsed ? item.label : undefined}
                        aria-current={isActive ? 'page' : undefined}
                        className={`admin-nav-btn ${collapsed ? 'justify-center px-2' : ''}`}
                      >
                        <Icon className="w-[18px] h-[18px] shrink-0" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </button>
                    );
                  })}
                </React.Fragment>
              ))}
            </>
          ) : (
            <>
              {(['School', 'ID Cards', 'System'] as const).map((group) => (
                <React.Fragment key={group}>
                  {renderGroupLabel(collapsed, group)}
                  {navItems.filter((item) => item.group === group).map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavClick(item.id)}
                        title={collapsed ? item.label : undefined}
                        aria-current={isActive ? 'page' : undefined}
                        className={`admin-nav-btn ${collapsed ? 'justify-center px-2' : 'justify-between'}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-[18px] h-[18px] shrink-0" />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </div>
                        {!collapsed && item.count !== undefined && (
                          <span className="text-xs tabular-nums text-[var(--admin-text-muted)]">{item.count}</span>
                        )}
                      </button>
                    );
                  })}
                </React.Fragment>
              ))}
            </>
          )}
        </nav>
      </div>

      <div className="shrink-0 p-2.5 space-y-1">
        {!isTeacher && onSwitchModule && (
          <button
            type="button"
            onClick={() => {
              onSwitchModule();
              onCloseMobile();
            }}
            title={collapsed ? 'Switch Module' : undefined}
            className={`admin-nav-btn ${collapsed ? 'justify-center px-2' : ''}`}
          >
            <ArrowLeftRight className="w-4 h-4 shrink-0" />
            {!collapsed && <span>Switch Module</span>}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            onOpenHelp();
            onCloseMobile();
          }}
          title={collapsed ? 'Help & Support' : undefined}
          className={`admin-nav-btn ${collapsed ? 'justify-center px-2' : ''}`}
        >
          <HelpCircle className="w-[18px] h-[18px] shrink-0" />
          {!collapsed && <span>Help & Support</span>}
        </button>

        <div className={`flex items-center ${collapsed ? 'justify-center p-1.5' : 'justify-between px-2 py-2'} rounded-xl`}>
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              {currentUser?.photoURL ? (
                <img
                  src={currentUser.photoURL}
                  alt={currentUser.displayName || 'Account avatar'}
                  className="w-7 h-7 rounded-lg object-cover shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-7 h-7 rounded-lg bg-[var(--admin-accent)] text-[var(--admin-accent-text)] text-xs font-bold flex items-center justify-center shrink-0 uppercase">
                  {(currentUser?.displayName || currentUser?.email || 'U').charAt(0)}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--admin-text)] truncate">
                  {schoolSettings.schoolName || currentUser?.displayName || 'Account'}
                </p>
                <p className="text-[11px] text-[var(--admin-text-muted)] truncate">
                  {currentUser?.email || currentUser?.displayName || 'Signed in'}
                </p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="admin-icon-btn shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        {!collapsed && (
          <p className="px-2 pt-1 text-[11px] text-[var(--admin-text-muted)]">
            Developed by Anivex Solution
          </p>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`no-print hidden lg:block shrink-0 h-full sticky top-0 z-30 transition-all duration-200 ${
          isCollapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        {renderSidebarBody(isCollapsed)}
      </aside>

      {isMobileOpen && (
        <div
          className="no-print fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
        >
          <div
            className="fixed inset-0 bg-black/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[280px] max-w-[88vw] h-full z-10 bg-[var(--admin-bg)]">
            {renderSidebarBody(false)}
          </aside>
        </div>
      )}
    </>
  );
};
