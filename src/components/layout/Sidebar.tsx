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
  LayoutGrid,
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
  }[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'students', label: 'Students', icon: Users, count: studentCount },
    { id: 'editor', label: 'ID Card Studio', icon: Layers },
    { id: 'templates', label: 'Templates', icon: Palette, count: 30 },
    { id: 'import', label: 'Bulk Generation', icon: FileSpreadsheet },
    { id: 'export', label: 'Batch Print', icon: Printer },
    { id: 'history', label: 'Export History', icon: History },
    { id: 'settings', label: 'Settings', icon: Settings },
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
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'scanner', label: 'QR Scanner', icon: QrCode },
    { id: 'roster', label: 'Class Register', icon: Users },
    { id: 'teachers', label: 'Teachers & Classes', icon: UserCheck },
    { id: 'reports', label: 'Reports & CSV', icon: FileBarChart2 },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleNavClick = (id: ActiveNavTab) => {
    onSelectTab(id);
    onCloseMobile();
  };

  const renderSidebarBody = (collapsed: boolean) => (
    <div className="flex flex-col h-full min-h-0 overflow-y-auto bg-white border-r border-[#E3E7EB] select-none">
      {/* Top Brand Lockup */}
      <div className="flex-1 min-h-0">
        <div
          className={`min-h-[64px] border-b border-[#E3E7EB] flex items-center ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#24364B] text-white flex items-center justify-center shrink-0 overflow-hidden">
              {!isTeacher && schoolSettings.logoUrl ? (
                <img
                  src={schoolSettings.logoUrl}
                  alt={schoolSettings.schoolName}
                  className="w-full h-full object-contain bg-white p-0.5"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <CreditCard className="w-4 h-4 text-[#A77C50]" />
              )}
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <span className="text-[15px] font-semibold tracking-normal text-[#202B38] block truncate">
                  ScholarCard Pro
                </span>
                <span className="text-xs text-[#536477] block truncate">
                  {schoolSettings.schoolName}
                </span>
              </div>
            )}
          </div>

          {/* Desktop Collapse Button */}
          {!collapsed && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="hidden lg:flex p-1.5 rounded-lg text-[#75808C] hover:text-[#202B38] hover:bg-[#F0F2F4] transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}

          {/* Mobile Close Button */}
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden grid place-items-center shrink-0 w-[44px] h-[44px] rounded-lg text-[#75808C] hover:text-[#202B38] hover:bg-[#F0F2F4]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {collapsed && (
          <div className="hidden lg:flex justify-center pt-2">
            <button
              type="button"
              onClick={onToggleCollapse}
              title="Expand sidebar"
              aria-label="Expand sidebar"
              className="p-1.5 rounded-lg text-[#75808C] hover:text-[#202B38] hover:bg-[#F0F2F4] transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Strictly Module-Isolated Sidebar Navigation */}
        <nav className="p-2.5 space-y-0.5 overflow-y-auto" aria-label="Primary Sidebar Navigation">
          {isTeacher ? (
            <>
              {!collapsed && (
                <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#75808C]">
                  Class Attendance
                </p>
              )}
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
                    className={`w-full flex items-center ${
                      collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                    } min-h-[44px] py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#24364B] text-white font-semibold'
                        : 'text-[#536477] hover:bg-[#F0F2F4] hover:text-[#202B38]'
                    }`}
                  >
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 ${
                        isActive ? 'text-white' : 'text-[#75808C]'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </>
          ) : isAttendanceModule ? (
            <>
              {!collapsed && (
                <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#25845A]">
                  Student Attendance
                </p>
              )}
              {adminAttendanceNavItems.map((item) => {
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
                    className={`w-full flex items-center ${
                      collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
                    } min-h-[44px] py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#25845A] text-white font-semibold'
                        : 'text-[#536477] hover:bg-[#F0F2F4] hover:text-[#202B38]'
                    }`}
                  >
                    <Icon
                      className={`w-[18px] h-[18px] shrink-0 ${
                        isActive ? 'text-white' : 'text-[#75808C]'
                      }`}
                    />
                    {!collapsed && <span className="truncate">{item.label}</span>}
                  </button>
                );
              })}
            </>
          ) : (
            <>
              {!collapsed && (
                <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-[0.08em] text-[#75808C]">
                  The ID Maker
                </p>
              )}
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleNavClick(item.id)}
                    title={collapsed ? item.label : undefined}
                    aria-current={isActive ? 'page' : undefined}
                    className={`w-full flex items-center ${
                      collapsed ? 'justify-center px-2' : 'justify-between px-3'
                    } min-h-[44px] py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                      isActive
                        ? 'bg-[#24364B] text-white font-semibold'
                        : 'text-[#536477] hover:bg-[#F0F2F4] hover:text-[#202B38]'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-[18px] h-[18px] shrink-0 ${
                          isActive ? 'text-white' : 'text-[#75808C]'
                        }`}
                      />
                      {!collapsed && <span className="truncate">{item.label}</span>}
                    </div>
                    {!collapsed && item.count !== undefined && (
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isActive ? 'text-white/80' : 'text-[#75808C]'
                        }`}
                      >
                        {item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </>
          )}
        </nav>
      </div>

      {/* Bottom Utility Section: Switch Module + Help & Support + User Profile */}
      <div className="shrink-0 p-2.5 border-t border-[#E3E7EB] space-y-1.5">
        {!isTeacher && onSwitchModule && (
          <button
            type="button"
            onClick={() => {
              onSwitchModule();
              onCloseMobile();
            }}
            title={collapsed ? 'Switch Module' : undefined}
            className={`w-full flex items-center ${
              collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
            } min-h-[44px] py-2 text-sm font-semibold text-[#24364B] bg-[#F5F6F7] hover:bg-[#E8ECF0] border border-[#E3E7EB] rounded-lg transition-colors whitespace-nowrap cursor-pointer`}
          >
            <LayoutGrid className="w-4 h-4 shrink-0 hidden" />
            <ArrowLeftRight className="w-4 h-4 shrink-0 text-[#24364B]" />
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
          className={`w-full flex items-center ${
            collapsed ? 'justify-center px-2' : 'gap-2.5 px-3'
          } min-h-[44px] py-2 text-sm font-medium text-[#536477] hover:text-[#202B38] hover:bg-[#F0F2F4] rounded-lg transition-colors whitespace-nowrap`}
        >
          <HelpCircle className="w-[18px] h-[18px] shrink-0 text-[#75808C]" />
          {!collapsed && <span>Help & Support</span>}
        </button>

        <div
          className={`flex items-center ${
            collapsed ? 'justify-center p-1.5' : 'justify-between px-3 py-2'
          } rounded-lg bg-[#F5F6F7] border border-[#E3E7EB]`}
        >
          {!collapsed && (
            <div className="flex items-center gap-2.5 min-w-0">
              {currentUser?.photoURL ? (
                <img
                  src={currentUser.photoURL}
                  alt={currentUser.displayName || 'Account avatar'}
                  className="w-7 h-7 rounded-lg object-cover border border-[#E3E7EB] shrink-0"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="w-7 h-7 rounded-lg bg-[#24364B] text-white text-xs font-bold flex items-center justify-center shrink-0 uppercase">
                  {(currentUser?.displayName || currentUser?.email || 'U').charAt(0)}
                </div>
              )}
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#202B38] truncate">
                  {currentUser?.displayName || currentUser?.email?.split('@')[0] || 'Account'}
                </p>
                <p className="text-[11px] text-[#75808C] truncate">
                  {currentUser?.email || 'Cloud Synced'}
                </p>
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={onLogout}
            title="Sign out"
            aria-label="Sign out"
            className="p-1.5 rounded-lg text-[#75808C] hover:text-[#C44949] hover:bg-white transition-colors shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>

        {!collapsed && (
          <div className="px-2 pt-1 flex flex-wrap items-center justify-between gap-1 text-xs text-[#536477]">
            <span className="truncate font-medium">Anivex Solution</span>
            <a
              href="https://anivexsolution.in"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[#24364B] hover:underline shrink-0"
            >
              anivexsolution.in
            </a>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`no-print hidden lg:block shrink-0 h-full sticky top-0 z-30 transition-all duration-200 ${
          isCollapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        {renderSidebarBody(isCollapsed)}
      </aside>

      {/* Mobile Navigation Drawer */}
      {isMobileOpen && (
        <div
          className="no-print fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Mobile Navigation"
        >
          <div
            className="fixed inset-0 bg-[#202B38]/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative w-[296px] max-w-[88vw] h-full z-10 shadow-xl">
            {renderSidebarBody(false)}
          </aside>
        </div>
      )}
    </>
  );
};
