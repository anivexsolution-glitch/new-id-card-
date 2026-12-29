import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ActiveNavTab, AuthenticatedUser, SchoolSettings, Student } from '../../types';
import { hasValidStudentPhoto } from '../../utils/photoUtils';
import {
  Menu,
  CalendarCheck,
  Search,
  Bell,
  Plus,
  Printer,
  Sliders,
  UploadCloud,
  ChevronRight,
  AlertCircle,
  CheckCircle2,
  User,
  LogOut,
  Settings,
  ArrowLeftRight,
} from 'lucide-react';
import type { SidebarAccessMode } from './Sidebar';

interface TopBarProps {
  activeTab: ActiveNavTab;
  onSelectTab: (tab: ActiveNavTab) => void;
  onNavigateToStudents?: (filter: 'all' | 'generated' | 'pending' | 'missing_photo') => void;
  onOpenAddModal: () => void;
  onOpenMobileMenu: () => void;
  onSelectStudentForEditor: (studentId: string) => void;
  students: Student[];
  schoolSettings: SchoolSettings;
  currentUser: AuthenticatedUser | null;
  isDemoMode: boolean;
  onLogout: () => void;
  accessMode?: SidebarAccessMode;
  onSwitchModule?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  onSelectTab,
  onNavigateToStudents,
  onOpenAddModal,
  onOpenMobileMenu,
  onSelectStudentForEditor,
  students,
  schoolSettings,
  currentUser,
  isDemoMode,
  onLogout,
  accessMode = 'id_maker',
  onSwitchModule,
}) => {
  const isTeacher = accessMode === 'teacher';
  const isIdMakerModule = accessMode === 'id_maker';
  const isAttendanceModule = accessMode === 'attendance';
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [textScale, setTextScale] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem('theidmaker_ui_text_scale'));
      if (Number.isFinite(saved) && saved >= 85 && saved <= 125) return saved;
    } catch {
      // ignore storage errors
    }
    return 100;
  });

  useEffect(() => {
    document.documentElement.style.fontSize = `${textScale}%`;
    try {
      localStorage.setItem('theidmaker_ui_text_scale', String(textScale));
    } catch {
      // ignore storage errors
    }
  }, [textScale]);

  const handleDecreaseText = () => setTextScale((s) => Math.max(85, s - 5));
  const handleIncreaseText = () => setTextScale((s) => Math.min(125, s + 5));
  const handleResetText = () => setTextScale(100);

  const searchRef = useRef<HTMLDivElement>(null);
  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setShowSearchResults(false);
      }
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setShowNotifications(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const sectionLabel = useMemo(() => {
    switch (activeTab) {
      case 'hub':
        return 'School Hub';
      case 'attendance':
        return 'Student Attendance';
      case 'dashboard':
        return 'Dashboard';
      case 'students':
        return 'Students';
      case 'import':
        return 'Bulk Generation';
      case 'templates':
        return 'Templates';
      case 'editor':
        return 'ID Card Studio';
      case 'export':
        return 'Batch Print';
      case 'history':
        return 'Export History';
      case 'settings':
        return 'Settings';
      default:
        return 'Workspace';
    }
  }, [activeTab]);

  // Real data-backed search matches
  const matchedStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return [];
    return students
      .filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          (s.rollNo && s.rollNo.toLowerCase().includes(q)) ||
          (s.classGrade && s.classGrade.toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [searchTerm, students]);

  // Real operational notifications derived from actual state
  const notifications = useMemo(() => {
    const list: { id: string; title: string; detail: string; actionTab: ActiveNavTab; tone: 'warning' | 'info' }[] = [];
    const missingPhotos = students.filter((s) => !hasValidStudentPhoto(s.photoUrl)).length;
    const pendingCards = students.filter((s) => !s.isCardGenerated).length;

    if (missingPhotos > 0) {
      list.push({
        id: 'missing_photos',
        title: `${missingPhotos} student ${missingPhotos === 1 ? 'photo' : 'photos'} missing`,
        detail: 'Upload individual portraits or use Bulk Photo ZIP.',
        actionTab: 'students',
        tone: 'warning',
      });
    }
    if (pendingCards > 0) {
      list.push({
        id: 'pending_cards',
        title: `${pendingCards} ID ${pendingCards === 1 ? 'card' : 'cards'} pending generation`,
        detail: 'Ready for batch print sheets or CR80 export.',
        actionTab: 'export',
        tone: 'info',
      });
    }
    if (isDemoMode) {
      list.push({
        id: 'demo_mode',
        title: 'Sample demonstration roster active',
        detail: 'Import your school Excel/CSV file to replace demo records.',
        actionTab: 'import',
        tone: 'info',
      });
    }
    return list;
  }, [students, isDemoMode]);

  return (
    <header className={`no-print min-h-[64px] bg-white border-b border-[#E3E7EB] px-2.5 sm:px-6 py-2 flex items-center justify-between gap-2 sm:gap-4 shrink-0 z-20 ${isTeacher ? 'teacher-flat-topbar' : ''}`}>
      {/* Left: Mobile Drawer Toggle + Breadcrumbs */}
      <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-1">
        {isTeacher ? (
          <div className="teacher-flat-logo grid place-items-center shrink-0" aria-hidden="true">
            <CalendarCheck className="w-6 h-6" />
          </div>
        ) : (
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden grid place-items-center shrink-0 w-[44px] h-[44px] rounded-lg text-[#536477] hover:text-[#202B38] hover:bg-[#F0F2F4] transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>
        )}

        {isTeacher ? <div className="teacher-flat-brand"><strong>ScholarCard Teacher</strong><span>Class attendance</span></div> : <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm min-w-0 flex-1">
          <span className="font-medium text-[#536477] whitespace-nowrap hidden lg:inline">
            {isTeacher
              ? 'SCHOLARCARD PRO'
              : isAttendanceModule
                ? 'STUDENT ATTENDANCE'
                : 'THE ID MAKER'}
          </span>
          <ChevronRight className="w-3.5 h-3.5 text-[#75808C] shrink-0 hidden lg:inline" />
          <span className="font-semibold text-[#202B38] leading-tight min-w-0 break-words line-clamp-2 sm:truncate">
            {isTeacher
              ? 'Teacher Attendance Portal'
              : isAttendanceModule
                ? schoolSettings.schoolName || 'Attendance Workspace'
                : sectionLabel}
          </span>
        </nav>}
      </div>

      {/* Right: Search, Notifications, Profile, Contextual Action */}
      <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
        {/* Quick Student Search (ID Maker module ONLY) */}
        {isIdMakerModule && (
        <div ref={searchRef} className="relative hidden md:block w-56 lg:w-64">
          <Search className="w-4 h-4 text-[#75808C] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onFocus={() => setShowSearchResults(true)}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setShowSearchResults(true);
            }}
            placeholder="Search student or roll no..."
            aria-label="Quick student search"
            className="w-full h-9 pl-9 pr-3 text-xs bg-[#F5F6F7] border border-[#E3E7EB] rounded-lg text-[#202B38] placeholder:text-[#75808C] focus:outline-none focus:bg-white focus:border-[#24364B] transition-colors"
          />
          {showSearchResults && searchTerm.trim().length > 0 && (
            <div className="absolute right-0 mt-1.5 w-72 bg-white border border-[#E3E7EB] rounded-[10px] shadow-lg py-1.5 z-40">
              {matchedStudents.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-[#75808C]">
                  No students match &ldquo;{searchTerm}&rdquo;
                </div>
              ) : (
                matchedStudents.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      onSelectStudentForEditor(s.id);
                      onSelectTab('editor');
                      setSearchTerm('');
                      setShowSearchResults(false);
                    }}
                    className="w-full px-3.5 py-2 text-left hover:bg-[#F5F6F7] flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#202B38] truncate">{s.name}</p>
                      <p className="text-[11px] text-[#75808C] truncate">
                        {s.classGrade || 'Unassigned'} · Roll {s.rollNo || '—'}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-[#24364B] shrink-0">Open</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        )}

        {/* Text Size Decrease / Increase Controls */}
        <div
          role="group"
          aria-label="Text size controls"
          className={`inline-flex items-center h-[44px] rounded-lg border border-[#E3E7EB] bg-white overflow-hidden shrink-0 ${isTeacher ? 'teacher-flat-type-size' : ''}`}
        >
          <button
            type="button"
            onClick={handleDecreaseText}
            disabled={textScale <= 85}
            title="Decrease text size"
            aria-label="Decrease text size"
            className="h-full min-w-[40px] px-2 text-sm font-semibold text-[#536477] hover:text-[#202B38] hover:bg-[#F5F6F7] disabled:opacity-40 disabled:cursor-not-allowed transition-colors border-r border-[#E3E7EB]"
          >
            A-
          </button>
          <button
            type="button"
            onClick={handleResetText}
            title="Reset text size to 100%"
            aria-label={`Current text size ${textScale} percent, click to reset`}
            className="hidden sm:inline-flex items-center justify-center h-full px-2 text-xs tabular-nums text-[#75808C] hover:text-[#202B38] hover:bg-[#F5F6F7] transition-colors border-r border-[#E3E7EB]"
          >
            {textScale}%
          </button>
          <button
            type="button"
            onClick={handleIncreaseText}
            disabled={textScale >= 125}
            title="Increase text size"
            aria-label="Increase text size"
            className="h-full min-w-[40px] px-2 text-sm font-semibold text-[#536477] hover:text-[#202B38] hover:bg-[#F5F6F7] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
          >
            A+
          </button>
        </div>

        {/* Operational Notifications (ID Maker module ONLY) */}
        {isIdMakerModule && (
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setShowNotifications((v) => !v)}
            aria-label="Notifications"
            className="relative min-w-[40px] min-h-[44px] grid place-items-center rounded-lg border border-[#E3E7EB] bg-white text-[#536477] hover:text-[#202B38] hover:bg-[#F5F6F7] transition-colors"
          >
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#A77C50]" />
            )}
          </button>

          {showNotifications && (
            <div className="fixed sm:absolute right-2 sm:right-0 top-[68px] sm:top-auto mt-1.5 w-[min(320px,calc(100vw-16px))] bg-white border border-[#E3E7EB] rounded-[10px] shadow-lg overflow-hidden z-40">
              <div className="px-4 py-2.5 border-b border-[#E3E7EB] bg-[#F5F6F7] flex items-center justify-between">
                <span className="text-xs font-bold text-[#202B38]">Workspace Alerts</span>
                <span className="text-xs tabular-nums text-[#75808C]">
                  {notifications.length}
                </span>
              </div>
              {notifications.length === 0 ? (
                <div className="p-4 text-xs text-[#75808C] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#25845A]" />
                  <span>All student photos and ID cards are ready.</span>
                </div>
              ) : (
                <div className="divide-y divide-[#E3E7EB]">
                  {notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        if (n.id === 'missing_photos' && onNavigateToStudents) {
                          onNavigateToStudents('missing_photo');
                        } else {
                          onSelectTab(n.actionTab);
                        }
                        setShowNotifications(false);
                      }}
                      className="w-full px-4 py-3 text-left hover:bg-[#F5F6F7] flex items-start gap-2.5 transition-colors"
                    >
                      <AlertCircle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          n.tone === 'warning' ? 'text-[#C18A38]' : 'text-[#24364B]'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#202B38]">{n.title}</p>
                        <p className="text-[11px] text-[#75808C] mt-0.5">{n.detail}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        )}

        {/* User Profile Menu */}
        <div ref={profileRef} className="relative">
          <button
            type="button"
            onClick={() => setShowProfileMenu((v) => !v)}
            aria-label="User Profile Menu"
            className={`flex items-center gap-2 h-9 px-2.5 rounded-lg border border-[#E3E7EB] bg-white hover:bg-[#F5F6F7] transition-colors ${isTeacher ? 'teacher-flat-profile' : ''}`}
          >
            {currentUser?.photoURL ? (
              <img
                src={currentUser.photoURL}
                alt={currentUser.displayName || 'User'}
                className="w-6 h-6 rounded-md object-cover border border-[#E3E7EB]"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-6 h-6 rounded-md bg-[#24364B] text-white text-[11px] font-bold flex items-center justify-center uppercase">
                {isTeacher ? (currentUser?.displayName || currentUser?.email || 'U').split(/[\s._-]+/).filter(Boolean).slice(0,2).map(part=>part.charAt(0)).join('').toUpperCase() : (currentUser?.displayName || currentUser?.email || currentUser?.phoneNumber || 'U').charAt(0)}
              </div>
            )}
            <span className="hidden xl:inline text-sm font-semibold text-[#202B38] max-w-[130px] truncate">
              {currentUser?.displayName || currentUser?.email?.split('@')[0] || currentUser?.phoneNumber || 'Account'}
            </span>
          </button>

          {showProfileMenu && (
            <div className="absolute right-0 mt-1.5 w-[min(240px,calc(100vw-16px))] bg-white border border-[#E3E7EB] rounded-[10px] shadow-lg py-1.5 z-40">
              <div className="px-3.5 py-2 border-b border-[#E3E7EB]">
                <p className="text-xs font-semibold text-[#202B38] truncate">
                  {currentUser?.displayName || currentUser?.phoneNumber || 'Signed-in User'}
                </p>
                <p className="text-[11px] text-[#75808C] truncate">
                  {currentUser?.email || currentUser?.phoneNumber || schoolSettings.schoolName}
                </p>
              </div>
              {!isTeacher && onSwitchModule && (
                <button
                  type="button"
                  onClick={() => {
                    setShowProfileMenu(false);
                    onSwitchModule();
                  }}
                  className="w-full px-3.5 py-2 text-left text-xs text-[#24364B] font-semibold hover:bg-[#F5F6F7] flex items-center gap-2"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[#24364B]" />
                  <span>Switch Module</span>
                </button>
              )}
              {isIdMakerModule && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab('settings');
                      setShowProfileMenu(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-[#202B38] hover:bg-[#F5F6F7] flex items-center gap-2"
                  >
                    <Settings className="w-3.5 h-3.5 text-[#75808C]" />
                    <span>School & Account Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab('students');
                      setShowProfileMenu(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-[#202B38] hover:bg-[#F5F6F7] flex items-center gap-2"
                  >
                    <User className="w-3.5 h-3.5 text-[#75808C]" />
                    <span>Student Records ({students.length})</span>
                  </button>
                </>
              )}
              {!isTeacher && <div className="my-1 border-t border-[#E3E7EB]" />}
              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu(false);
                  onLogout();
                }}
                className="w-full px-3.5 py-2 text-left text-xs text-[#C44949] hover:bg-[#F5F6F7] flex items-center gap-2 font-medium"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {/* Single Contextual Primary Action (ID Maker module ONLY) */}
        {!isIdMakerModule ? null : activeTab === 'students' ? (
          <button
            type="button"
            onClick={onOpenAddModal}
            className="flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Add Student</span>
          </button>
        ) : activeTab === 'export' ? (
          <button
            type="button"
            onClick={() => {
              window.focus();
              window.print();
            }}
            className="flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>Print Current View</span>
          </button>
        ) : activeTab === 'templates' ? (
          <button
            type="button"
            onClick={() => onSelectTab('editor')}
            className="flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Sliders className="w-4 h-4" />
            <span>Open Card Studio</span>
          </button>
        ) : activeTab === 'editor' ? (
          <button
            type="button"
            onClick={() => onSelectTab('export')}
            className="flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>Batch Print A4</span>
          </button>
        ) : activeTab === 'import' ? (
          <button
            type="button"
            onClick={() => onSelectTab('export')}
            className="flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span>Print Sheets</span>
          </button>
        ) : activeTab === 'attendance' ? null : (
          <button
            type="button"
            onClick={() => onSelectTab('editor')}
            className="flex items-center gap-1.5 h-9 px-3.5 text-xs font-semibold text-white bg-[#24364B] hover:bg-[#304A64] rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <UploadCloud className="w-4 h-4 hidden" />
            <Plus className="w-4 h-4" />
            <span>Create New ID Card</span>
          </button>
        )}
      </div>
    </header>
  );
};
