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
  AlertCircle,
  CheckCircle2,
  User,
  LogOut,
  Settings,
  ArrowLeftRight,
  Moon,
  Sun,
} from 'lucide-react';
import type { SidebarAccessMode } from './Sidebar';
import {
  persistTextScale,
  readStoredTextScale,
} from '../../adminTheme';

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
  theme?: 'light' | 'dark';
  onToggleTheme?: () => void;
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
  theme = 'light',
  onToggleTheme,
}) => {
  const isTeacher = accessMode === 'teacher';
  const isIdMakerModule = accessMode === 'id_maker';
  const isAttendanceModule = accessMode === 'attendance';
  const [searchTerm, setSearchTerm] = useState('');
  const [showSearchResults, setShowSearchResults] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  const [textScale, setTextScale] = useState<number>(() => readStoredTextScale());

  useEffect(() => {
    persistTextScale(textScale);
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

  const notifications = useMemo(() => {
    const list: { id: string; title: string; detail: string; actionTab: ActiveNavTab; tone: 'warning' | 'info' }[] = [];
    const missingPhotos = students.filter((s) => !hasValidStudentPhoto(s.photoUrl)).length;
    const pendingCards = students.filter((s) => !s.isCardGenerated).length;

    if (missingPhotos > 0) {
      list.push({
        id: 'missing_photos',
        title: `${missingPhotos} student ${missingPhotos === 1 ? 'photo' : 'photos'} missing`,
        detail: 'Upload photos from Students.',
        actionTab: 'students',
        tone: 'warning',
      });
    }
    if (pendingCards > 0) {
      list.push({
        id: 'pending_cards',
        title: `${pendingCards} ID ${pendingCards === 1 ? 'card' : 'cards'} pending`,
        detail: 'Ready for batch print.',
        actionTab: 'export',
        tone: 'info',
      });
    }
    if (isDemoMode) {
      list.push({
        id: 'demo_mode',
        title: 'Demo roster active',
        detail: 'Import Excel/CSV to replace demo records.',
        actionTab: 'import',
        tone: 'info',
      });
    }
    return list;
  }, [students, isDemoMode]);

  const pageTitle = isTeacher
    ? 'Teacher Attendance Portal'
    : isAttendanceModule
      ? schoolSettings.schoolName || 'Attendance'
      : sectionLabel;

  return (
    <header className={`no-print admin-page-header ${isTeacher ? 'teacher-flat-topbar' : ''}`}>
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
          className="admin-icon-btn lg:!hidden shrink-0 w-[44px] h-[44px]"
        >
          <Menu className="w-5 h-5" />
        </button>
        )}

        {isTeacher ? <div className="teacher-flat-brand"><strong>ScholarCard Teacher</strong><span>Class attendance</span></div> : (
          <p className="admin-page-title min-w-0 truncate">{pageTitle}</p>
        )}
      </div>

      <div className="flex items-center gap-1 sm:gap-2 shrink-0">
        {isIdMakerModule && (
        <div ref={searchRef} className="relative hidden md:block w-48 lg:w-56">
          <Search className="w-4 h-4 text-[var(--admin-text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onFocus={() => setShowSearchResults(true)}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setShowSearchResults(true);
            }}
            placeholder="Search..."
            aria-label="Quick student search"
            className="admin-search"
          />
          {showSearchResults && searchTerm.trim().length > 0 && (
            <div className="absolute right-0 mt-1.5 w-72 bg-[var(--admin-inset)] rounded-xl py-1.5 z-40 border border-[var(--admin-line)]">
              {matchedStudents.length === 0 ? (
                <div className="px-3.5 py-3 text-xs text-[var(--admin-text-muted)]">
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
                    className="w-full px-3.5 py-2 text-left hover:bg-[var(--admin-hover)] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[var(--admin-text)] truncate">{s.name}</p>
                      <p className="text-[11px] text-[var(--admin-text-muted)] truncate">
                        {s.classGrade || 'Unassigned'} · Roll {s.rollNo || '—'}
                      </p>
                    </div>
                    <span className="text-[11px] font-medium text-[var(--admin-text)] shrink-0">Open</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>
        )}

        <div
          role="group"
          aria-label="Text size controls"
          className={`inline-flex items-center h-9 rounded-lg bg-[var(--admin-hover)] overflow-hidden shrink-0 ${isTeacher ? 'teacher-flat-type-size' : ''}`}
        >
          <button
            type="button"
            onClick={handleDecreaseText}
            disabled={textScale <= 85}
            title="Decrease text size"
            aria-label="Decrease text size"
            className="h-full min-w-[36px] px-2 text-sm font-semibold text-[var(--admin-text-secondary)] hover:text-[var(--admin-text)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            A-
          </button>
          <button
            type="button"
            onClick={handleResetText}
            title="Reset text size to 100%"
            aria-label={`Current text size ${textScale} percent, click to reset`}
            className="hidden sm:inline-flex items-center justify-center h-full px-2 text-xs tabular-nums text-[var(--admin-text-muted)] hover:text-[var(--admin-text)]"
          >
            {textScale}%
          </button>
          <button
            type="button"
            onClick={handleIncreaseText}
            disabled={textScale >= 125}
            title="Increase text size"
            aria-label="Increase text size"
            className="h-full min-w-[36px] px-2 text-sm font-semibold text-[var(--admin-text-secondary)] hover:text-[var(--admin-text)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            A+
          </button>
        </div>

        {onToggleTheme && (
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
            className="admin-icon-btn"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        )}

        {isIdMakerModule && (
        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setShowNotifications((v) => !v)}
            aria-label="Notifications"
            className="admin-icon-btn relative"
          >
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[var(--admin-warning)]" />
            )}
          </button>

          {showNotifications && (
            <div className="fixed sm:absolute right-2 sm:right-0 top-[68px] sm:top-auto mt-1.5 w-[min(320px,calc(100vw-16px))] bg-[var(--admin-inset)] rounded-xl overflow-hidden z-40 border border-[var(--admin-line)]">
              <div className="px-4 py-2.5 border-b border-[var(--admin-line)] flex items-center justify-between">
                <span className="text-xs font-bold text-[var(--admin-text)]">Alerts</span>
                <span className="text-xs tabular-nums text-[var(--admin-text-muted)]">
                  {notifications.length}
                </span>
              </div>
              {notifications.length === 0 ? (
                <div className="p-4 text-xs text-[var(--admin-text-muted)] flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[var(--admin-success)]" />
                  <span>Photos and ID cards are ready.</span>
                </div>
              ) : (
                <div className="divide-y divide-[var(--admin-line)]">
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
                      className="w-full px-4 py-3 text-left hover:bg-[var(--admin-hover)] flex items-start gap-2.5"
                    >
                      <AlertCircle
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          n.tone === 'warning' ? 'text-[var(--admin-warning)]' : 'text-[var(--admin-text)]'
                        }`}
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--admin-text)]">{n.title}</p>
                        <p className="text-[11px] text-[var(--admin-text-muted)] mt-0.5">{n.detail}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
        )}

        <div ref={profileRef} className="relative">
          <button
            type="button"
            onClick={() => setShowProfileMenu((v) => !v)}
            aria-label="User Profile Menu"
            className={`flex items-center gap-2 h-9 px-2 rounded-lg hover:bg-[var(--admin-hover)] ${isTeacher ? 'teacher-flat-profile' : ''}`}
          >
            {currentUser?.photoURL ? (
              <img
                src={currentUser.photoURL}
                alt={currentUser.displayName || 'User'}
                className="w-6 h-6 rounded-md object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="w-6 h-6 rounded-md bg-[var(--admin-accent)] text-[var(--admin-accent-text)] text-[11px] font-bold flex items-center justify-center uppercase">
                {isTeacher ? (currentUser?.displayName || currentUser?.email || 'U').split(/[\s._-]+/).filter(Boolean).slice(0,2).map(part=>part.charAt(0)).join('').toUpperCase() : (currentUser?.displayName || currentUser?.email || currentUser?.phoneNumber || 'U').charAt(0)}
              </div>
            )}
            <span className="hidden xl:inline text-sm font-semibold text-[var(--admin-text)] max-w-[130px] truncate">
              {currentUser?.displayName || currentUser?.email?.split('@')[0] || currentUser?.phoneNumber || 'Account'}
            </span>
          </button>

          {showProfileMenu && (
            <div className="absolute right-0 mt-1.5 w-[min(240px,calc(100vw-16px))] bg-[var(--admin-inset)] rounded-xl py-1.5 z-40 border border-[var(--admin-line)]">
              <div className="px-3.5 py-2 border-b border-[var(--admin-line)]">
                <p className="text-xs font-semibold text-[var(--admin-text)] truncate">
                  {currentUser?.displayName || currentUser?.phoneNumber || 'Signed-in User'}
                </p>
                <p className="text-[11px] text-[var(--admin-text-muted)] truncate">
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
                  className="w-full px-3.5 py-2 text-left text-xs text-[var(--admin-text)] font-semibold hover:bg-[var(--admin-hover)] flex items-center gap-2"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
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
                    className="w-full px-3.5 py-2 text-left text-xs text-[var(--admin-text)] hover:bg-[var(--admin-hover)] flex items-center gap-2"
                  >
                    <Settings className="w-3.5 h-3.5 text-[var(--admin-text-muted)]" />
                    <span>School & Account Settings</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectTab('students');
                      setShowProfileMenu(false);
                    }}
                    className="w-full px-3.5 py-2 text-left text-xs text-[var(--admin-text)] hover:bg-[var(--admin-hover)] flex items-center gap-2"
                  >
                    <User className="w-3.5 h-3.5 text-[var(--admin-text-muted)]" />
                    <span>Student Records ({students.length})</span>
                  </button>
                </>
              )}
              {!isTeacher && <div className="my-1 border-t border-[var(--admin-line)]" />}
              <button
                type="button"
                onClick={() => {
                  setShowProfileMenu(false);
                  onLogout();
                }}
                className="w-full px-3.5 py-2 text-left text-xs text-[var(--admin-danger)] hover:bg-[var(--admin-hover)] flex items-center gap-2 font-medium"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>

        {!isIdMakerModule ? null : activeTab === 'students' ? (
          <button
            type="button"
            onClick={onOpenAddModal}
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[var(--admin-accent-text)] bg-[var(--admin-accent)] rounded-lg whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Add Student</span>
          </button>
        ) : activeTab === 'export' ? (
          <button
            type="button"
            onClick={() => {
              window.focus();
              window.print();
            }}
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[var(--admin-accent-text)] bg-[var(--admin-accent)] rounded-lg whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span className="hidden sm:inline">Print Current View</span>
          </button>
        ) : activeTab === 'templates' ? (
          <button
            type="button"
            onClick={() => onSelectTab('editor')}
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[var(--admin-accent-text)] bg-[var(--admin-accent)] rounded-lg whitespace-nowrap shrink-0"
          >
            <Sliders className="w-4 h-4" />
            <span className="hidden sm:inline">Open Card Studio</span>
          </button>
        ) : activeTab === 'editor' ? (
          <button
            type="button"
            onClick={() => onSelectTab('export')}
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[var(--admin-accent-text)] bg-[var(--admin-accent)] rounded-lg whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span className="hidden sm:inline">Batch Print A4</span>
          </button>
        ) : activeTab === 'import' ? (
          <button
            type="button"
            onClick={() => onSelectTab('export')}
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[var(--admin-accent-text)] bg-[var(--admin-accent)] rounded-lg whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            <span className="hidden sm:inline">Print Sheets</span>
          </button>
        ) : activeTab === 'attendance' ? null : (
          <button
            type="button"
            onClick={() => onSelectTab('editor')}
            className="flex items-center gap-1.5 h-9 px-3 text-xs font-semibold text-[var(--admin-accent-text)] bg-[var(--admin-accent)] rounded-lg whitespace-nowrap shrink-0"
          >
            <UploadCloud className="w-4 h-4 hidden" />
            <Plus className="w-4 h-4" />
            <span className="hidden sm:inline">Create New ID Card</span>
          </button>
        )}
      </div>
    </header>
  );
};
