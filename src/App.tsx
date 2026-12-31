import { TEACHER_ANDROID } from './teacherAndroid';
/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { auth, db } from './firebase';
import { doc, getDoc } from 'firebase/firestore';
import {
  ActiveNavTab,
  AuthenticatedUser,
  ExportHistoryRecord,
  SavedCustomTemplate,
  SchoolSettings,
  Student,
  TemplateId,
} from './types';
import { DEFAULT_SCHOOL_SETTINGS, DEMO_STUDENTS } from './constants/initialData';
import { clearLegacyLocalCaches } from './utils/idbStorage';
import { hasValidStudentPhoto } from './utils/photoUtils';
import {
  ATTENDANCE_QR_VERSION,
  generateOpaqueAttendanceToken,
  isValidAttendanceToken,
} from './utils/attendanceQr';
import {
  appendExportHistoryCloud,
  assignMissingAttendanceTokensCloud,
  repairAttendanceTokenIndexesCloud,
  bulkMarkGeneratedCloud,
  clearExportHistoryCloud,
  deleteCustomTemplateCloud,
  deleteStudentCloud,
  deleteStudentsBatchCloud,
  ensureUserWorkspace,
  fetchSchoolSettingsOnce,
  promoteStudentsRolloverCloud,
  saveCustomTemplateCloud,
  saveUserSettingsCloud,
  StudentRolloverPatch,
  subscribeSchoolStudentsOnly,
  subscribeUserWorkspace,
  syncStudentsBulkCloud,
  toggleStudentCardStatusCloud,
  updateDemoModeCloud,
  upsertStudentCloud,
} from './utils/firestoreSync';
import { Sidebar } from './components/layout/Sidebar';
import { TopBar } from './components/layout/TopBar';
import { DashboardView } from './components/dashboard/DashboardView';
import { StudentsView } from './components/students/StudentsView';
import { StudentModal } from './components/students/StudentModal';
import {
  PromotionRolloverModal,
  RolloverApplyPayload,
  suggestPromotedClass,
} from './components/students/PromotionRolloverModal';
import { ExcelImportWizard } from './components/import/ExcelImportWizard';
import { TemplateGalleryView } from './components/templates/TemplateGalleryView';
import { CardEditorView } from './components/editor/CardEditorView';
import { PrintExportView } from './components/export/PrintExportView';
import { ExportHistoryView } from './components/export/ExportHistoryView';
import { SettingsView } from './components/settings/SettingsView';
import { LoginIntent, LoginView } from './components/auth/LoginView';
import { HelpSupportModal } from './components/ui/EnterpriseUI';
import { SchoolBillingBanners } from './components/saas/SchoolBillingBanners';
import {
  applyAdminTheme,
  clearAdminTheme,
  persistAdminTheme,
  readStoredAdminTheme,
  resolveAdminTheme,
  type AdminThemePreference,
} from './adminTheme';
import {
  clearTeacherStartupCache,
  readTeacherStartupCache,
  writeTeacherStartupCache,
} from './utils/teacherStartupCache';
import {
  AttendanceSection,
  AttendanceWorkspaceView,
} from './components/attendance/AttendanceWorkspaceView';
import { TeacherJoinCard } from './components/attendance/TeacherJoinCard';
import { ModuleSelectorView } from './components/saas/ModuleSelectorView';
import { SchoolOnboardingCard } from './components/saas/SchoolOnboardingCard';
import { SuperAdminConsoleView } from './components/saas/SuperAdminConsoleView';
import {
  PlatformAdminLoginView,
  PlatformAdminUnauthorizedView,
} from './components/saas/PlatformAdminLoginView';
import type {
  ActiveModule,
  PendingAdminSignupDraft,
  PendingTeacherSignupDraft,
  PlatformAuditLogDoc,
  SchoolEnabledModules,
  SchoolOnboardingStatus,
  SchoolRegistrationInput,
  SchoolSummaryDoc,
  SchoolWorkspaceStatus,
} from './types/saas';
import {
  checkIsPlatformSuperAdmin,
  lookupSchoolSummaryForOwner,
  registerNewSchoolCloud,
  subscribeSchoolSummary,
  subscribeAllSchoolSummaries,
  subscribePlatformAuditLogs,
  syncExistingSchoolSummaryCounts,
  updateSchoolStatusBySuperAdminCloud,
} from './utils/saasFirestore';
import { isSchoolStatusAllowedAccess } from './utils/saasCore';
import type {
  AttendanceAuditLog,
  AttendanceConfig,
  AttendanceCorrectionInput,
  AttendanceFinalizeInput,
  AttendanceNotificationOutboxItem,
  AttendanceOperator,
  AttendanceOperatorContext,
  AttendanceRecord,
  AttendanceRole,
  AttendanceScanResult,
  AttendanceSession,
  AttendanceStatus,
  ClassTeacherAssignment,
  TeacherInvite,
  TeacherMembership,
  TeacherRosterEntry,
  TeacherScheduleDoc,
} from './types/attendance';
import {
  createDefaultAttendanceConfig,
  DEFAULT_ATTENDANCE_TIMEZONE,
  parseClassSection,
  rosterEntryToStudent,
} from './utils/attendanceCore';
import {
  acceptTeacherInviteCloud,
  createFirestoreAttendanceEngine,
  createFirestoreTeacherAttendanceEngine,
  deleteAttendanceOperatorCloud,
  ensureOwnerOperatorRecord,
  fetchFreshAttendanceRecordsForOwner,
  fetchFreshTeacherRecordsForClasses,
  runAutoAbsentCatchUp,
  syncTeacherProjectionsCloud,
  lookupTeacherDirectoryCloud,
  requestTeacherJoinBySchoolCodeCloud,
  saveAttendanceConfigCloud,
  subscribeAdminTeacherData,
  subscribeAttendanceWorkspace,
  subscribeTeacherWorkspace,
  upsertAttendanceOperatorCloud,
} from './utils/attendanceFirestore';
import {
  buildAttendanceQrMarkedEvent,
  emitAttendanceQrMarked,
  registerAttendanceQrMarkedHook,
} from './utils/attendanceMarkedHook';
import {
  queueAttendanceWhatsApp,
  saveWhatsAppSchoolSettingsCloud,
  subscribeAllWhatsAppLogs,
  subscribeAllWhatsAppSchoolSettings,
  subscribeWhatsAppSchoolSettings,
  whatsappSettingsFromConfig,
} from './utils/whatsappNotifications';
import { defaultWhatsAppSchoolSettings } from './utils/whatsappCore';
import type { WhatsAppNotificationLog, WhatsAppSchoolSettings } from './types/whatsapp';
import {
  isFastScanPrepared,
  prepareFastQrAttendanceScan,
} from './utils/attendanceScanFast';
import { AlertCircle, CheckCircle2 } from 'lucide-react';

const ADMIN_DRAFT_KEY = 'scp_pending_admin_draft';
const TEACHER_DRAFT_KEY = 'scp_pending_teacher_draft';

function isPlatformAdminRoute(): boolean {
  try {
    return window.location.pathname.replace(/\/+$/, '') === '/platform-admin';
  } catch {
    return false;
  }
}

function readSessionJson<T>(key: string): T | null {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function writeSessionJson(key: string, value: unknown | null): void {
  try {
    if (value === null) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // ignore storage errors
  }
}

function readInitialInviteCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') || '').trim();
  } catch {
    return '';
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveNavTab>('dashboard');
  const [attendanceSection, setAttendanceSection] = useState<AttendanceSection>('overview');
  const [students, setStudents] = useState<Student[]>([]);
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [schoolSettings, setSchoolSettings] = useState<SchoolSettings>(DEFAULT_SCHOOL_SETTINGS);

  // Firebase Auth & Per-User Cloud Workspace State
  const [authUser, setAuthUser] = useState<AuthenticatedUser | null>(null);
  const [pendingVerificationUser, setPendingVerificationUser] = useState<AuthenticatedUser | null>(
    null
  );
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [syncingWorkspace, setSyncingWorkspace] = useState<boolean>(false);
  const [workspaceError, setWorkspaceError] = useState<string>('');
  const [studentsLoaded, setStudentsLoaded] = useState<boolean>(false);
  const [isBackfillingTokens, setIsBackfillingTokens] = useState<boolean>(false);
  const autoBackfillAttemptedUidRef = useRef<string | null>(null);
  const [authReloadNonce, setAuthReloadNonce] = useState<number>(0);

  // Navigation & Shell States
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState<boolean>(false);
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);

  // Editor states
  const [selectedStudentForEditor, setSelectedStudentForEditor] = useState<string>('');
  const [selectedTemplateForEditor, setSelectedTemplateForEditor] = useState<TemplateId>(
    'portrait_red_magenta_curved'
  );
  const [customTemplates, setCustomTemplates] = useState<SavedCustomTemplate[]>([]);
  const [exportHistory, setExportHistory] = useState<ExportHistoryRecord[]>([]);

  // Student Attendance Cloud Workspace State (strictly additive & school-isolated)
  const [attendanceConfig, setAttendanceConfig] = useState<AttendanceConfig>(() =>
    createDefaultAttendanceConfig('pending')
  );
  const [attendanceSessions, setAttendanceSessions] = useState<AttendanceSession[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [attendanceAuditLogs, setAttendanceAuditLogs] = useState<AttendanceAuditLog[]>([]);
  const [attendanceNotifications, setAttendanceNotifications] = useState<
    AttendanceNotificationOutboxItem[]
  >([]);
  const [attendanceOperators, setAttendanceOperators] = useState<AttendanceOperator[]>([]);
  // Admin Teacher Management state
  const [teacherMemberships, setTeacherMemberships] = useState<TeacherMembership[]>([]);
  const [classAssignments, setClassAssignments] = useState<ClassTeacherAssignment[]>([]);
  const [sessionInvites, setSessionInvites] = useState<TeacherInvite[]>([]);
  // Signed-out login intent (NOT authorization — server rules enforce permissions)
  const [loginIntent, setLoginIntent] = useState<LoginIntent>(() =>
    TEACHER_ANDROID || readInitialInviteCode() ? 'teacher' : 'admin'
  );
  const loginIntentRef = useRef<LoginIntent>(loginIntent);
  loginIntentRef.current = loginIntent;

  const onPlatformAdminRoute = !TEACHER_ANDROID && isPlatformAdminRoute();

  // Multi-School SaaS & Clean Module Selector State (defaults to 'none' on login and refresh)
  const [activeModule, setActiveModule] = useState<ActiveModule>('none');
  const [schoolStatus, setSchoolStatus] = useState<SchoolWorkspaceStatus>('none');
  const [schoolSummary, setSchoolSummary] = useState<SchoolSummaryDoc | null>(null);
  const [schoolLookupWarning, setSchoolLookupWarning] = useState<string>('');
  const [isSuperAdminMode, setIsSuperAdminMode] = useState<'none' | 'locked' | 'verified'>('none');
  const [platformSummaries, setPlatformSummaries] = useState<SchoolSummaryDoc[]>([]);
  const [platformAuditLogs, setPlatformAuditLogs] = useState<PlatformAuditLogDoc[]>([]);
  const [platformWhatsAppSettings, setPlatformWhatsAppSettings] = useState<WhatsAppSchoolSettings[]>([]);
  const [platformWhatsAppLogs, setPlatformWhatsAppLogs] = useState<WhatsAppNotificationLog[]>([]);
  const [platformLoading, setPlatformLoading] = useState<boolean>(false);
  const [platformError, setPlatformError] = useState<string>('');
  const [adminSignupDraft, setAdminSignupDraft] = useState<PendingAdminSignupDraft | null>(() =>
    readSessionJson<PendingAdminSignupDraft>(ADMIN_DRAFT_KEY)
  );
  const [teacherSignupDraft, setTeacherSignupDraft] = useState<PendingTeacherSignupDraft | null>(
    () => readSessionJson<PendingTeacherSignupDraft>(TEACHER_DRAFT_KEY)
  );

  // Verified-Email Teacher Portal isolation state
  const [teacherMode, setTeacherMode] = useState<
    'none' | 'pending' | 'active' | 'rejected' | 'revoked'
  >('none');
  const [teacherSchoolOwnerId, setTeacherSchoolOwnerId] = useState<string>('');
  const [teacherSchoolName, setTeacherSchoolName] = useState<string>('');
  const [teacherSchoolCodeLower, setTeacherSchoolCodeLower] = useState<string>('');
  const [teacherSubject, setTeacherSubject] = useState<string>('');
  const [teacherRequestedClassSlugs, setTeacherRequestedClassSlugs] = useState<string[]>([]);
  const [teacherReviewNote, setTeacherReviewNote] = useState<string>('');
  const [teacherSchedule, setTeacherSchedule] = useState<TeacherScheduleDoc | null>(null);
  const [teacherRoster, setTeacherRoster] = useState<TeacherRosterEntry[]>([]);
  const [teacherOwnAssignments, setTeacherOwnAssignments] = useState<ClassTeacherAssignment[]>([]);
  const [pendingInviteCode, setPendingInviteCode] = useState<string>(() => readInitialInviteCode());
  const [showInviteJoinPrompt, setShowInviteJoinPrompt] = useState<boolean>(() => Boolean(readInitialInviteCode()));
  const skipInvitePromptRef = useRef<boolean>(false);

  const studentsRef = useRef<Student[]>([]);
  const attendanceRecordsRef = useRef<AttendanceRecord[]>([]);
  const attendanceSessionsRef = useRef<AttendanceSession[]>([]);
  const attendanceConfigRef = useRef(attendanceConfig);
  const teacherRosterRef = useRef<TeacherRosterEntry[]>([]);
  const teacherScheduleRef = useRef<TeacherScheduleDoc | null>(null);
  const whatsappSettingsRef = useRef<WhatsAppSchoolSettings>(defaultWhatsAppSchoolSettings('pending'));
  studentsRef.current = students;
  attendanceRecordsRef.current = attendanceRecords;
  attendanceSessionsRef.current = attendanceSessions;
  attendanceConfigRef.current = attendanceConfig;
  teacherRosterRef.current = teacherRoster;
  teacherScheduleRef.current = teacherSchedule;

  // Modal states
  const [isStudentModalOpen, setIsStudentModalOpen] = useState<boolean>(false);
  const [studentToEdit, setStudentToEdit] = useState<Student | null>(null);
  const [isPromotionModalOpen, setIsPromotionModalOpen] = useState<boolean>(false);
  const [studentsFilterRequest, setStudentsFilterRequest] = useState<{
    value: 'all' | 'generated' | 'pending' | 'missing_photo';
    nonce: number;
  } | null>(null);

  const navigateToStudentsWithFilter = (
    filter: 'all' | 'generated' | 'pending' | 'missing_photo'
  ) => {
    setStudentsFilterRequest({ value: filter, nonce: Date.now() });
    setActiveTab('students');
  };

  const [toastState, setToastState] = useState<{
    message: string;
    tone: 'success' | 'error';
  } | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const triggerToast = (message: string, tone: 'success' | 'error' = 'success') => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastState({ message, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToastState(null);
      toastTimerRef.current = null;
    }, 4500);
  };

  const activateAuthenticatedWorkspace = async (
    firebaseUser: User,
    isActive: () => boolean,
    setUnsub: (fn: () => void) => void
  ) => {
    const nextUser: AuthenticatedUser = {
      uid: firebaseUser.uid,
      email: firebaseUser.email,
      displayName: firebaseUser.displayName,
      photoURL: firebaseUser.photoURL,
      phoneNumber: firebaseUser.phoneNumber,
      emailVerified: firebaseUser.emailVerified,
    };
    setPendingVerificationUser(null);
    setAuthUser(nextUser);
    setAuthReady(true);
    setSyncingWorkspace(true);
    setWorkspaceError('');

    const cachedTeacher = TEACHER_ANDROID || loginIntentRef.current === 'teacher'
      ? readTeacherStartupCache(firebaseUser.uid)
      : null;
    if (cachedTeacher?.membership?.status === 'active' && cachedTeacher.directory) {
      setTeacherMode('active');
      setTeacherSchoolOwnerId(cachedTeacher.ownerId);
      setTeacherSchoolName(cachedTeacher.schoolName || cachedTeacher.directory.schoolName || 'School');
      setTeacherSchedule(cachedTeacher.schedule);
      setTeacherOwnAssignments(cachedTeacher.assignments);
      setTeacherRoster(cachedTeacher.roster);
      setAttendanceSessions(cachedTeacher.sessions);
      setAttendanceRecords(cachedTeacher.records);
      setActiveTab('attendance');
      setAttendanceSection('overview');
      setSyncingWorkspace(false);
    }

    try {
      const currentIntent = TEACHER_ANDROID ? 'teacher' : loginIntentRef.current;

      // 1. Dedicated /platform-admin URL ONLY (FAIL-CLOSED — verified claim or immutable registry only)
      //    Ordinary school users are strictly denied even on direct URL navigation.
      if (!TEACHER_ANDROID && isPlatformAdminRoute()) {
        const verified = await checkIsPlatformSuperAdmin(firebaseUser);
        if (!isActive() || auth.currentUser?.uid !== firebaseUser.uid) return;
        setActiveModule('none');
        setSchoolStatus('none');
        setSchoolSummary(null);
        setTeacherMode('none');
        setShowInviteJoinPrompt(false);
        setIsSuperAdminMode(verified ? 'verified' : 'locked');
        return;
      }

      setIsSuperAdminMode('none');

      // 2. Check if this verified-email user is redeeming a single-use invite or already belongs to a school as Teacher
      if (firebaseUser.emailVerified && firebaseUser.email) {
        const lookupPromise = lookupTeacherDirectoryCloud(firebaseUser.uid);
        const cachedOwnerId = cachedTeacher?.ownerId;
        const membershipPrefetch = cachedOwnerId
          ? getDoc(doc(db, 'users', cachedOwnerId, 'teacherMemberships', firebaseUser.uid)).catch(() => null)
          : Promise.resolve(null);
        const [lookup] = await Promise.all([lookupPromise, membershipPrefetch]);
        if (!isActive() || auth.currentUser?.uid !== firebaseUser.uid) return;

        if (lookup.status === 'pending' && lookup.directory) {
          setTeacherMode('pending');
          setTeacherSchoolOwnerId(lookup.directory.ownerId);
          setTeacherSchoolName(lookup.directory.schoolName || '');
          setTeacherSchoolCodeLower(lookup.membership?.schoolCodeLower || lookup.directory.schoolCodeLower || '');
          setTeacherSubject(lookup.membership?.subject || lookup.directory.subject || '');
          setTeacherRequestedClassSlugs(lookup.membership?.requestedClassSlugs || []);
          setTeacherReviewNote('');
          setShowInviteJoinPrompt(false);
          return;
        }

        if (lookup.status === 'rejected' && lookup.directory) {
          setTeacherMode('rejected');
          setTeacherSchoolOwnerId(lookup.directory.ownerId);
          setTeacherSchoolName(lookup.directory.schoolName || '');
          setTeacherReviewNote(lookup.membership?.reviewNote || '');
          setShowInviteJoinPrompt(false);
          return;
        }

        if (lookup.status === 'revoked' && lookup.directory) {
          setTeacherMode('revoked');
          setTeacherSchoolOwnerId(lookup.directory.ownerId);
          setTeacherSchoolName(lookup.directory.schoolName || '');
          setTeacherReviewNote(lookup.membership?.reviewNote || '');
          setShowInviteJoinPrompt(false);
          return;
        }

        if (lookup.status === 'active' && lookup.directory && lookup.membership) {
          const ownerId = lookup.directory.ownerId;
          setTeacherMode('active');
          setTeacherSchoolOwnerId(ownerId);
          setTeacherSchoolName(lookup.directory.schoolName || 'School');
          setTeacherRequestedClassSlugs([]);
          setTeacherReviewNote('');
          setShowInviteJoinPrompt(false);
          setPendingInviteCode('');
          setActiveTab('attendance');
          setAttendanceSection('overview');

          const unsubTeacher = subscribeTeacherWorkspace(ownerId, firebaseUser.uid, {
            onSchedule: (sched) => {
              if (!isActive()) return;
              setTeacherSchedule(sched);
              if (sched?.schoolName) setTeacherSchoolName(sched.schoolName);
            },
            onMembership: (member) => {
              if (!isActive()) return;
              if (!member || member.status !== 'active') {
                const nextMode =
                  member?.status === 'pending'
                    ? 'pending'
                    : member?.status === 'rejected'
                      ? 'rejected'
                      : 'revoked';
                setTeacherMode(nextMode);
                setTeacherReviewNote(member?.reviewNote || '');
                setTeacherRoster([]);
                setTeacherOwnAssignments([]);
                setAttendanceSessions([]);
                setAttendanceRecords([]);
              }
            },
            onAssignments: (list) => {
              if (isActive()) setTeacherOwnAssignments(list);
            },
            onRoster: (list) => {
              if (isActive()) setTeacherRoster(list);
            },
            onSessions: (list) => {
              if (isActive()) setAttendanceSessions(list);
            },
            onRecords: (list) => {
              if (isActive()) setAttendanceRecords(list);
            },
            onError: (label, err) => {
              if (isActive()) console.warn(`Teacher workspace warning (${label}):`, err);
            },
          });
          setUnsub(unsubTeacher);
          return;
        }

        // Not yet linked to a school — if URL contains ?invite=, user chose Teacher Login intent,
        // or a pending teacher signup draft matches this verified email, show the join request screen.
        const savedTeacherDraft = readSessionJson<PendingTeacherSignupDraft>(TEACHER_DRAFT_KEY);
        const matchesTeacherDraft =
          Boolean(savedTeacherDraft?.email) &&
          savedTeacherDraft!.email === firebaseUser.email.trim().toLowerCase();
        if (
          (pendingInviteCode || currentIntent === 'teacher' || matchesTeacherDraft) &&
          !skipInvitePromptRef.current
        ) {
          setShowInviteJoinPrompt(true);
          return;
        }
      }

      // Dedicated Android teacher edition never queries or opens an administrator workspace.
      if (TEACHER_ANDROID) {
        setTeacherMode('none');
        setShowInviteJoinPrompt(true);
        return;
      }

      // 3. School Admin tenancy & onboarding check (ZERO writes for legacy owners!)
      setTeacherMode('none');
      setTeacherSchoolOwnerId('');
      setTeacherSchoolName('');
      setActiveModule('none'); // Always land on clean full-screen Module Selector first

      const statusLookup = await lookupSchoolSummaryForOwner(firebaseUser.uid);
      if (!isActive() || auth.currentUser?.uid !== firebaseUser.uid) return;

      setSchoolStatus(statusLookup.status);
      setSchoolSummary(statusLookup.summary);
      setSchoolLookupWarning(statusLookup.lookupError?.message || '');

      if (!isSchoolStatusAllowedAccess(statusLookup.status)) {
        // New ('none'), 'pending_approval', or 'suspended': DO NOT mount any workspace listeners
        return;
      }

      // Legacy or explicitly approved active school:
      // Fetch only minimal branding once for the clean full-screen Module Selector.
      // Real-time ID Maker / Attendance listeners mount ONLY after a module is selected!
      const initialSettings = await fetchSchoolSettingsOnce(firebaseUser.uid);
      if (!isActive() || auth.currentUser?.uid !== firebaseUser.uid) return;
      if (initialSettings) {
        setSchoolSettings(initialSettings.settings);
        setIsDemoMode(initialSettings.isDemoMode);
      } else if (statusLookup.summary) {
        setSchoolSettings((prev) => ({
          ...prev,
          address: statusLookup.summary?.city || '', tagline: '', website: '', principalName: '', principalSignatureUrl: '',
          schoolName: statusLookup.summary?.schoolName || prev.schoolName,
          schoolCode: statusLookup.summary?.schoolCode || prev.schoolCode,
          logoUrl: statusLookup.summary?.logoUrl || prev.logoUrl,
          email: statusLookup.summary?.contactEmail || prev.email,
          contactNumber: statusLookup.summary?.contactPhone || prev.contactNumber,
        }));
      }
    } catch (err) {
      console.error('Failed to initialize isolated cloud workspace:', err);
      if (isActive()) {
        setWorkspaceError('Failed to sync your cloud workspace. Please refresh and try again.');
        triggerToast('Failed to sync your cloud workspace. Please refresh and try again.', 'error');
      }
    } finally {
      if (isActive()) {
        setSyncingWorkspace(false);
      }
    }
  };

  // Subscribe to Firebase Auth and isolate workspace strictly per authenticated UID
  useEffect(() => {
    let active = true;
    let unsubWorkspace: (() => void) | null = null;

    const resetWorkspaceState = () => {
      setStudents([]);
      setCustomTemplates([]);
      setExportHistory([]);
      setSchoolSettings(DEFAULT_SCHOOL_SETTINGS);
      setIsDemoMode(false);
      setSelectedStudentForEditor('');
      setSelectedTemplateForEditor('portrait_red_magenta_curved');
      setStudentToEdit(null);
      setIsStudentModalOpen(false);
      setStudentsLoaded(false);
      setIsBackfillingTokens(false);
      autoBackfillAttemptedUidRef.current = null;
      setAttendanceConfig(createDefaultAttendanceConfig('pending'));
      setAttendanceSessions([]);
      setAttendanceRecords([]);
      setAttendanceAuditLogs([]);
      setAttendanceNotifications([]);
      setAttendanceOperators([]);
      setTeacherMemberships([]);
      setClassAssignments([]);
      setSessionInvites([]);
      setTeacherMode('none');
      setTeacherSchoolOwnerId('');
      setTeacherSchoolName('');
      setTeacherSchoolCodeLower('');
      setTeacherSubject('');
      setTeacherRequestedClassSlugs([]);
      setTeacherReviewNote('');
      setTeacherSchedule(null);
      setTeacherRoster([]);
      setTeacherOwnAssignments([]);
      setWorkspaceError('');
      setActiveModule('none');
      setSchoolStatus('none');
      setSchoolSummary(null);
      setSchoolLookupWarning('');
      setIsSuperAdminMode('none');
      setPlatformSummaries([]);
      setPlatformAuditLogs([]);
      setPlatformWhatsAppSettings([]);
      setPlatformWhatsAppLogs([]);
      setPlatformError('');
    };

    const unsubAuth = onAuthStateChanged(auth, async (firebaseUser: User | null) => {
      // Tear down previous user's listeners & in-memory state immediately
      if (unsubWorkspace) {
        unsubWorkspace();
        unsubWorkspace = null;
      }
      resetWorkspaceState();
      void clearLegacyLocalCaches();

      if (!firebaseUser) {
        if (!active) return;
        setAuthUser(null);
        setPendingVerificationUser(null);
        setAuthReady(true);
        setSyncingWorkspace(false);
        return;
      }

      if (!active) return;

      const isPhoneVerified = Boolean(
        firebaseUser.phoneNumber &&
          firebaseUser.providerData?.some((p) => p.providerId === 'phone')
      );

      if (!firebaseUser.emailVerified && (TEACHER_ANDROID || !isPhoneVerified)) {
        setAuthUser(null);
        setPendingVerificationUser({
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          displayName: firebaseUser.displayName,
          photoURL: firebaseUser.photoURL,
          phoneNumber: firebaseUser.phoneNumber,
          emailVerified: false,
        });
        setAuthReady(true);
        setSyncingWorkspace(false);
        return;
      }

      await activateAuthenticatedWorkspace(
        firebaseUser,
        () => active,
        (fn) => {
          unsubWorkspace = fn;
        }
      );
    });

    return () => {
      active = false;
      unsubAuth();
      if (unsubWorkspace) {
        unsubWorkspace();
      }
    };
  }, [authReloadNonce]);

  // Super Admin ONLY: mount minimal platform summary listeners strictly on /platform-admin when verified
  useEffect(() => {
    if (!onPlatformAdminRoute || !authUser?.uid || isSuperAdminMode !== 'verified') return;
    setPlatformLoading(true);
    setPlatformError('');

    const unsubSummaries = subscribeAllSchoolSummaries({
      onData: (list) => {
        setPlatformSummaries(list);
        setPlatformLoading(false);
      },
      onError: (err: any) => {
        setPlatformError(err?.message || 'Permission denied while reading school summaries.');
        setPlatformLoading(false);
      },
    });
    const unsubAudit = subscribePlatformAuditLogs({
      onData: (logs) => setPlatformAuditLogs(logs),
      onError: (err) => console.warn('Platform audit listener warning:', err),
    });
    const unsubWhatsAppSettings = subscribeAllWhatsAppSchoolSettings(
      (list) => setPlatformWhatsAppSettings(list),
      (err) => console.warn('Platform WhatsApp settings listener warning:', err)
    );
    const unsubWhatsAppLogs = subscribeAllWhatsAppLogs(
      (list) => setPlatformWhatsAppLogs(list),
      (err) => console.warn('Platform WhatsApp logs listener warning:', err)
    );

    return () => {
      unsubSummaries();
      unsubAudit();
      unsubWhatsAppSettings();
      unsubWhatsAppLogs();
    };
  }, [onPlatformAdminRoute, authUser?.uid, isSuperAdminMode]);

  // Live platform status gate: do not leave a suspended or disabled module mounted.
  useEffect(() => {
    if (!authUser?.uid || onPlatformAdminRoute || teacherMode !== 'none' || !schoolSummary) return;
    return subscribeSchoolSummary(authUser.uid, summary => {
      if (!summary) return;
      setSchoolSummary(summary);
      setSchoolStatus(summary.status);
      if (summary.status !== 'active' || (activeModule === 'id_maker' && !summary.enabledModules.idMaker) || (activeModule === 'attendance' && !summary.enabledModules.attendance)) {
        setActiveModule('none'); setStudents([]); setTeacherRoster([]); setAttendanceSessions([]); setAttendanceRecords([]); setCustomTemplates([]); setExportHistory([]);
      }
    }, err => { console.warn('School status subscription failed', err); setActiveModule('none'); setStudents([]); if ((err as any)?.code === 'permission-denied') setSchoolStatus('suspended'); });
  }, [authUser?.uid, onPlatformAdminRoute, teacherMode, schoolSummary?.schoolId, activeModule]);

  // Strict module-scoped Firestore listener lifecycle:
  //   - activeModule === 'none' (Module Selector): ZERO module listeners mounted!
  //   - activeModule === 'id_maker': mounts ID Maker listeners ONLY.
  //   - activeModule === 'attendance': mounts Attendance + student roster + teacher management listeners ONLY.
  //   - Switching modules immediately unmounts old listeners and clears unrelated state.
  useEffect(() => {
    const uid = authUser?.uid;
    const firebaseUser = auth.currentUser;
    if (
      TEACHER_ANDROID ||
      !uid ||
      !firebaseUser ||
      isSuperAdminMode !== 'none' ||
      teacherMode !== 'none' ||
      !isSchoolStatusAllowedAccess(schoolStatus) ||
      activeModule === 'none'
    ) {
      return;
    }

    let alive = true;

    const initialized = ensureUserWorkspace(firebaseUser, schoolSummary);
    void initialized.catch((err) => console.warn('Workspace initialization warning:', err));

    if (activeModule === 'id_maker') {
      const unsubIdMaker = subscribeUserWorkspace(uid, {
        onSettings: (settings, demoFlag) => {
          if (!alive) return;
          setSchoolSettings(settings);
          setIsDemoMode(demoFlag);
          setSelectedTemplateForEditor((prev) =>
            prev === 'portrait_red_magenta_curved' && settings.defaultTemplateId
              ? settings.defaultTemplateId
              : prev
          );
        },
        onStudents: (cloudStudents) => {
          if (!alive) return;
          setStudents(cloudStudents);
          setStudentsLoaded(true);
          if (schoolSummary) {
            void syncExistingSchoolSummaryCounts(uid, {
              studentCount: cloudStudents.length,
              lastActivityIso: new Date().toISOString(),
            });
          }
        },
        onTemplates: (cloudTemplates) => {
          if (alive) setCustomTemplates(cloudTemplates);
        },
        onExportHistory: (cloudHistory) => {
          if (alive) setExportHistory(cloudHistory);
        },
      });
      return () => {
        alive = false;
        unsubIdMaker();
        setCustomTemplates([]);
        setExportHistory([]);
        setStudentsLoaded(false);
      };
    }

    if (activeModule === 'attendance') {
      void initialized.then(() => { if (alive) return ensureOwnerOperatorRecord(uid, firebaseUser.email || '', firebaseUser.displayName || ''); }).catch(err => console.warn('Operator initialization warning:',err));
      const unsubStudentsOnly = subscribeSchoolStudentsOnly(uid, (cloudStudents) => {
        if (!alive) return;
        setStudents(cloudStudents);
        setStudentsLoaded(true);
      });
      const unsubAttendance = subscribeAttendanceWorkspace(uid, {
        onConfig: (cfg) => {
          if (alive) setAttendanceConfig(cfg);
        },
        onSessions: (list) => {
          if (alive) setAttendanceSessions(list);
        },
        onRecords: (list) => {
          if (alive) setAttendanceRecords(list);
        },
        onAuditLogs: (list) => {
          if (alive) setAttendanceAuditLogs(list);
        },
        onNotifications: (list) => {
          if (alive) setAttendanceNotifications(list);
        },
        onOperators: (list) => {
          if (alive) setAttendanceOperators(list);
        },
        onError: (label, err) => {
          if (alive) console.warn(`Attendance sync warning (${label}):`, err);
        },
      });
      const unsubAdminTeachers = subscribeAdminTeacherData(uid, {
        onMemberships: (list) => {
          if (!alive) return;
          setTeacherMemberships(list);
          if (schoolSummary) {
            const activeTeachers = list.filter((m) => m.status === 'active').length;
            const pendingTeachers = list.filter((m) => m.status === 'pending').length;
            void syncExistingSchoolSummaryCounts(uid, {
              teacherCount: activeTeachers,
              pendingTeacherRequests: pendingTeachers,
              lastActivityIso: new Date().toISOString(),
            });
          }
        },
        onAssignments: (list) => {
          if (alive) setClassAssignments(list);
        },
        onInvites: () => undefined,
        onError: (label, err) => {
          if (alive) console.warn(`Admin teacher listener warning (${label}):`, err);
        },
      });
      return () => {
        alive = false;
        unsubStudentsOnly();
        unsubAttendance();
        unsubAdminTeachers();
        setAttendanceSessions([]);
        setAttendanceRecords([]);
        setAttendanceAuditLogs([]);
        setAttendanceNotifications([]);
        setAttendanceOperators([]);
        setTeacherMemberships([]);
        setClassAssignments([]);
        setSessionInvites([]);
        setStudentsLoaded(false);
      };
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.uid, schoolStatus, activeModule, teacherMode, isSuperAdminMode]);

  const teacherProjectionSyncRef = useRef('');
  useEffect(() => {
    const uid = authUser?.uid;
    if (TEACHER_ANDROID || !uid || teacherMode !== 'none' || !studentsLoaded || schoolStatus !== 'active') return;
    const attendanceEnabled = schoolSummary?.enabledModules.attendance !== false;
    const hasActiveAssignment = classAssignments.some(a => a.status === 'active');
    if (!attendanceEnabled && !hasActiveAssignment) return;
    const signature = JSON.stringify([uid, schoolSettings.schoolName, students.map(s => [
      s.id, s.name, s.classGrade, s.rollNo, s.idCardNumber, s.cardStatus, s.attendanceToken,
      s.photoUrl, s.fatherName, s.motherName, s.contactNumber
    ]), attendanceConfig.timezone, attendanceConfig.workingDays, attendanceConfig.holidays,
      attendanceConfig.entryStartTime, attendanceConfig.lateCutoffTime, attendanceConfig.includeTeacherPhotos,
      attendanceConfig.autoAbsentEnabled, attendanceConfig.autoAbsentCutoffTime]);
    if (teacherProjectionSyncRef.current === signature) return;
    const timer = window.setTimeout(() => {
      teacherProjectionSyncRef.current = signature;
      void syncTeacherProjectionsCloud({
        ownerId: uid, schoolName: schoolSettings.schoolName, students, config: attendanceConfig,
        actor: { uid, email: authUser?.email || 'owner@school', role: 'admin', emailVerified: true },
      }).catch(error => {
        teacherProjectionSyncRef.current = '';
        triggerToast('Teacher roster sync failed. Retry in Teacher Assignments.', 'error');
        console.warn('Teacher roster sync failed:', error);
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [authUser?.uid, authUser?.email, activeModule, teacherMode, schoolStatus, studentsLoaded, students, classAssignments, attendanceConfig, schoolSettings.schoolName, schoolSummary?.enabledModules.attendance]);

  const handleBackfillMissingTokens = async (sourceStudents?: Student[]) => {
    const uid = authUser?.uid;
    if (!uid || isBackfillingTokens) return;
    const list = sourceStudents ?? students;
    const missingCount = list.filter((s) => !isValidAttendanceToken(s.attendanceToken)).length;
    if (missingCount === 0) return;

    setIsBackfillingTokens(true);
    try {
      const { assignedCount, updatedStudents } = await assignMissingAttendanceTokensCloud(uid, list);
      setStudents(updatedStudents);
      if (assignedCount > 0) {
        triggerToast(
          `Generated and saved secure QR tokens for ${assignedCount} student${assignedCount === 1 ? '' : 's'}.`
        );
      }
    } catch (err) {
      handleCloudError('generating missing QR tokens', err);
    } finally {
      setIsBackfillingTokens(false);
    }
  };

  // Assign missing card tokens and rebuild the scan lookup index in ID Maker and Attendance.
  useEffect(() => {
    const uid = authUser?.uid;
    if (!uid || (activeModule !== 'id_maker' && activeModule !== 'attendance') || !studentsLoaded || isBackfillingTokens) return;
    if (autoBackfillAttemptedUidRef.current === uid && activeModule !== 'attendance') return;
    const hasMissing = students.some((s) => !isValidAttendanceToken(s.attendanceToken));
    autoBackfillAttemptedUidRef.current = uid;
    void (async () => {
      if (hasMissing) {
        await handleBackfillMissingTokens(students);
      }
      try {
        await repairAttendanceTokenIndexesCloud(uid, studentsRef.current);
      } catch (err) {
        console.warn('Attendance token index repair warning:', err);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authUser?.uid, activeModule, studentsLoaded, students]);

  const handleCheckVerification = async (): Promise<boolean> => {
    const user = auth.currentUser;
    if (!user) return false;
    await user.reload();
    await user.getIdToken(true);
    if (user.emailVerified) {
      setAuthReloadNonce((n) => n + 1);
      return true;
    }
    return false;
  };

  const handleSaveAdminSignupDraft = (draft: PendingAdminSignupDraft) => {
    setAdminSignupDraft(draft);
    writeSessionJson(ADMIN_DRAFT_KEY, draft);
    setTeacherSignupDraft(null);
    writeSessionJson(TEACHER_DRAFT_KEY, null);
  };

  const handleSaveTeacherSignupDraft = (draft: PendingTeacherSignupDraft) => {
    setTeacherSignupDraft(draft);
    writeSessionJson(TEACHER_DRAFT_KEY, draft);
    setAdminSignupDraft(null);
    writeSessionJson(ADMIN_DRAFT_KEY, null);
  };

  const handleLogout = async () => {
    try {
      if (authUser?.uid) clearTeacherStartupCache(authUser.uid);
      await clearLegacyLocalCaches();
      await signOut(auth);
      setActiveTab('dashboard');
      setAttendanceSection('overview');
      setActiveModule('none');
      setSchoolStatus('none');
      setSchoolSummary(null);
      setSchoolLookupWarning('');
      setIsSuperAdminMode('none');
      setTeacherMode('none');
      setTeacherSchoolCodeLower('');
      setTeacherSubject('');
      setTeacherRequestedClassSlugs([]);
      setTeacherReviewNote('');
      setAdminSignupDraft(null);
      setTeacherSignupDraft(null);
      writeSessionJson(ADMIN_DRAFT_KEY, null);
      writeSessionJson(TEACHER_DRAFT_KEY, null);
      setLoginIntent(readInitialInviteCode() ? 'teacher' : 'admin');
      setShowInviteJoinPrompt(false);
      skipInvitePromptRef.current = false;
      triggerToast('Signed out securely.');
    } catch (err) {
      console.error('Sign out error:', err);
      triggerToast('Could not sign out cleanly. Please refresh.', 'error');
    }
  };

  const handleSelectModule = (module: Exclude<ActiveModule, 'none'>) => {
    setIsMobileMenuOpen(false);
    if (schoolSummary && (module === 'id_maker' ? !schoolSummary.enabledModules.idMaker : !schoolSummary.enabledModules.attendance)) return;
    setActiveModule(module);
    if (module === 'id_maker') {
      setActiveTab('dashboard');
    } else {
      setActiveTab('attendance');
      setAttendanceSection('overview');
    }
  };

  const handleSwitchModule = () => {
    setIsMobileMenuOpen(false);
    setIsStudentModalOpen(false);
    setStudentToEdit(null);
    setActiveModule('none');
    setActiveTab('dashboard');
    setAttendanceSection('overview');
  };

  const handleRegisterNewSchool = async (input: SchoolRegistrationInput) => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      throw new Error('Please sign in with your verified email address first.');
    }
    const created = await registerNewSchoolCloud(firebaseUser, input);
    setAdminSignupDraft(null);
    writeSessionJson(ADMIN_DRAFT_KEY, null);
    setSchoolSummary(created);
    setSchoolLookupWarning('');
    setSchoolStatus('pending_approval');
    triggerToast(
      `Submitted "${created.schoolName}" for platform approval. Access unlocks once approved.`
    );
  };

  const handleSuperAdminUpdateSchool = async (params: {
    schoolId: string;
    nextStatus: SchoolOnboardingStatus;
    enabledModules: SchoolEnabledModules;
    note: string;
  }) => {
    const uid = authUser?.uid;
    if (!uid || !onPlatformAdminRoute || isSuperAdminMode !== 'verified') {
      throw new Error('Unauthorized.');
    }
    await updateSchoolStatusBySuperAdminCloud({
      actorUid: uid,
      ...params,
    });
    triggerToast(`Updated school status to ${params.nextStatus.replace('_', ' ')}.`);
  };

  const handleAcceptTeacherInvite = async (inviteCode: string) => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      throw new Error('Please sign in with your verified email first.');
    }
    const result = await acceptTeacherInviteCloud(firebaseUser, inviteCode);
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete('invite');
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore history errors
    }
    setTeacherSignupDraft(null);
    writeSessionJson(TEACHER_DRAFT_KEY, null);
    setPendingInviteCode('');
    setShowInviteJoinPrompt(false);
    setTeacherMode('pending');
    setTeacherSchoolOwnerId(result.ownerId);
    setTeacherSchoolName(result.schoolName);
    setTeacherSchoolCodeLower('');
    setTeacherSubject('');
    setTeacherRequestedClassSlugs(result.requestedClassSlugs);
    setTeacherReviewNote('');
    triggerToast(
      `Request submitted for ${result.schoolName}. Access stays pending until the school admin approves and assigns your class.`
    );
  };

  const handleJoinTeacherBySchoolCode = async (input: {
    schoolCode: string;
    displayName: string;
    subject: string;
  }) => {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser) {
      throw new Error('Please sign in with your verified email first.');
    }
    const result = await requestTeacherJoinBySchoolCodeCloud(firebaseUser, input);
    setTeacherSignupDraft(null);
    writeSessionJson(TEACHER_DRAFT_KEY, null);
    setPendingInviteCode('');
    setShowInviteJoinPrompt(false);
    setTeacherMode('pending');
    setTeacherSchoolOwnerId(result.ownerId);
    setTeacherSchoolName(result.schoolName);
    setTeacherSchoolCodeLower(result.schoolCodeLower);
    setTeacherSubject(result.subject);
    setTeacherRequestedClassSlugs([]);
    setTeacherReviewNote('');
    triggerToast(
      `Join request submitted for ${result.schoolName}. Access stays pending until the same-school admin approves and assigns your class.`
    );
  };

  const handleCloudError = (actionLabel: string, err: unknown) => {
    console.error(`Cloud sync error (${actionLabel}):`, err);
    triggerToast(`Cloud sync failed while ${actionLabel}. Please check your connection.`, 'error');
  };

  const handleLogExport = (entry: Omit<ExportHistoryRecord, 'id' | 'timestamp'>) => {
    const uid = authUser?.uid;
    if (!uid) return;
    void appendExportHistoryCloud(uid, entry).catch((err) =>
      handleCloudError('recording export history', err)
    );
  };

  const handleClearExportHistory = () => {
    const uid = authUser?.uid;
    if (!uid) return;
    setExportHistory([]);
    void clearExportHistoryCloud(uid)
      .then(() => triggerToast('Export history cleared across your devices.'))
      .catch((err) => handleCloudError('clearing export history', err));
  };

  const handleSaveCustomTemplate = (template: SavedCustomTemplate) => {
    const uid = authUser?.uid;
    if (!uid) return;
    setCustomTemplates((prev) => {
      const existingIndex = prev.findIndex((t) => t.id === template.id);
      if (existingIndex >= 0) {
        const next = [...prev];
        next[existingIndex] = template;
        return next;
      }
      return [template, ...prev];
    });
    void saveCustomTemplateCloud(uid, template)
      .then(() => triggerToast(`Saved template "${template.name}" to cloud.`))
      .catch((err) => handleCloudError('saving custom template', err));
  };

  const handleDeleteCustomTemplate = (templateId: string) => {
    const uid = authUser?.uid;
    if (!uid) return;
    setCustomTemplates((prev) => prev.filter((t) => t.id !== templateId));
    void deleteCustomTemplateCloud(uid, templateId)
      .then(() => triggerToast('Custom template deleted.'))
      .catch((err) => handleCloudError('deleting custom template', err));
  };

  const handleSaveStudent = (savedStudent: Student) => {
    const uid = authUser?.uid;
    if (!uid) return;
    const existingRecord = students.find((s) => s.id === savedStudent.id);
    const exists = Boolean(existingRecord);
    const stableToken =
      existingRecord && isValidAttendanceToken(existingRecord.attendanceToken)
        ? existingRecord.attendanceToken
        : isValidAttendanceToken(savedStudent.attendanceToken)
        ? savedStudent.attendanceToken
        : generateOpaqueAttendanceToken();
    const stableAssignedAt =
      existingRecord?.attendanceTokenAssignedAt ||
      savedStudent.attendanceTokenAssignedAt ||
      new Date().toISOString();
    const studentWithToken: Student = {
      ...savedStudent,
      attendanceToken: stableToken,
      attendanceTokenVersion: ATTENDANCE_QR_VERSION,
      attendanceTokenAssignedAt: stableAssignedAt,
    };

    setStudents((prev) =>
      exists
        ? prev.map((s) => (s.id === studentWithToken.id ? studentWithToken : s))
        : [studentWithToken, ...prev]
    );
    setIsDemoMode(false);
    void Promise.all([
      upsertStudentCloud(uid, studentWithToken),
      isDemoMode ? updateDemoModeCloud(uid, false) : Promise.resolve(),
    ])
      .then(() =>
        triggerToast(
          exists ? `Updated record for ${studentWithToken.name}.` : `Added student: ${studentWithToken.name}.`
        )
      )
      .catch((err) => handleCloudError('saving student record', err));
  };

  const handleDeleteStudent = (studentId: string) => {
    const uid = authUser?.uid;
    if (!uid) return;
    const nextCount = students.filter((s) => s.id !== studentId).length;
    const nextDemo = isDemoMode && nextCount > 0;
    setStudents((prev) => prev.filter((s) => s.id !== studentId));
    setIsDemoMode(nextDemo);
    void Promise.all([
      deleteStudentCloud(uid, studentId),
      nextDemo !== isDemoMode ? updateDemoModeCloud(uid, nextDemo) : Promise.resolve(),
    ])
      .then(() => triggerToast('Student record removed.'))
      .catch((err) => handleCloudError('removing student record', err));
  };

  const handleBulkDelete = (studentIds: string[]) => {
    const uid = authUser?.uid;
    if (!uid) return;
    setStudents((prev) => prev.filter((s) => !studentIds.includes(s.id)));
    setIsDemoMode(false);
    void Promise.all([
      deleteStudentsBatchCloud(uid, studentIds),
      isDemoMode ? updateDemoModeCloud(uid, false) : Promise.resolve(),
    ])
      .then(() => triggerToast(`Deleted ${studentIds.length} student records.`))
      .catch((err) => handleCloudError('deleting selected students', err));
  };

  const handleToggleCardGenerated = (studentId: string) => {
    const uid = authUser?.uid;
    if (!uid) return;
    const target = students.find((s) => s.id === studentId);
    if (!target) return;
    const nextStatus = !target.isCardGenerated;
    const nextDate = nextStatus ? new Date().toISOString().split('T')[0] : undefined;

    setStudents((prev) =>
      prev.map((s) =>
        s.id === studentId
          ? {
              ...s,
              isCardGenerated: nextStatus,
              generatedDate: nextDate,
            }
          : s
      )
    );
    void toggleStudentCardStatusCloud(uid, studentId, nextStatus, nextDate).catch((err) =>
      handleCloudError('updating card status', err)
    );
  };

  const handleBulkGenerate = (studentIds: string[]) => {
    const uid = authUser?.uid;
    if (!uid || studentIds.length === 0) return;
    const today = new Date().toISOString().split('T')[0];
    setStudents((prev) =>
      prev.map((s) =>
        studentIds.includes(s.id)
          ? {
              ...s,
              isCardGenerated: true,
              generatedDate: today,
            }
          : s
      )
    );
    void bulkMarkGeneratedCloud(uid, studentIds, today)
      .then(() => triggerToast(`Marked ${studentIds.length} ID cards as generated.`))
      .catch((err) => handleCloudError('updating batch generation status', err));
  };

  const handleImportComplete = (importedStudents: Student[], mode: 'append' | 'replace') => {
    const uid = authUser?.uid;
    if (!uid) return;
    const existingIds = mode === 'replace' ? students.map((s) => s.id) : [];
    const existingById = new Map(students.map((s) => [s.id, s]));
    const usedTokens = new Set<string>(
      mode === 'append'
        ? students.map((s) => s.attendanceToken).filter((t): t is string => isValidAttendanceToken(t))
        : []
    );
    const nowIso = new Date().toISOString();
    const tokenizedImports: Student[] = importedStudents.map((item) => {
      const prev = existingById.get(item.id);
      if (mode === 'append' && prev && isValidAttendanceToken(prev.attendanceToken)) {
        return {
          ...item,
          attendanceToken: prev.attendanceToken,
          attendanceTokenVersion: ATTENDANCE_QR_VERSION,
          attendanceTokenAssignedAt: prev.attendanceTokenAssignedAt || nowIso,
        };
      }
      let token = isValidAttendanceToken(item.attendanceToken) ? item.attendanceToken : '';
      if (!token || usedTokens.has(token)) {
        do {
          token = generateOpaqueAttendanceToken();
        } while (usedTokens.has(token));
      }
      usedTokens.add(token);
      return {
        ...item,
        attendanceToken: token,
        attendanceTokenVersion: ATTENDANCE_QR_VERSION,
        attendanceTokenAssignedAt: item.attendanceTokenAssignedAt || nowIso,
      };
    });

    setStudents((prev) =>
      mode === 'replace' ? tokenizedImports : [...tokenizedImports, ...prev]
    );
    setIsDemoMode(false);
    void Promise.all([
      syncStudentsBulkCloud(uid, tokenizedImports, mode, existingIds),
      updateDemoModeCloud(uid, false),
    ])
      .then(() => triggerToast(`Synced ${tokenizedImports.length} imported student records to cloud.`))
      .catch((err) => handleCloudError('importing students', err));
  };

  const handleSaveSettings = (newSettings: SchoolSettings) => {
    const uid = authUser?.uid;
    if (!uid) return;
    setSchoolSettings(newSettings);
    void saveUserSettingsCloud(uid, newSettings, isDemoMode)
      .then(() => triggerToast('School settings synced across devices.'))
      .catch((err) => handleCloudError('saving school settings', err));
  };

  const handleRestoreData = (restoredSettings: SchoolSettings, restoredStudents: Student[]) => {
    const uid = authUser?.uid;
    if (!uid) return;
    const existingIds = students.map((s) => s.id);
    setStudents(restoredStudents);
    setSchoolSettings(restoredSettings);
    setIsDemoMode(false);
    void Promise.all([
      syncStudentsBulkCloud(uid, restoredStudents, 'replace', existingIds),
      saveUserSettingsCloud(uid, restoredSettings, false),
    ])
      .then(() => triggerToast('Backup restored and synced to your cloud workspace.'))
      .catch((err) => handleCloudError('restoring backup', err));
  };

  const handleResetToDemo = () => {
    const uid = authUser?.uid;
    if (!uid) return;
    const existingIds = students.map((s) => s.id);
    setStudents(DEMO_STUDENTS);
    setSchoolSettings(DEFAULT_SCHOOL_SETTINGS);
    setIsDemoMode(true);
    void Promise.all([
      syncStudentsBulkCloud(uid, DEMO_STUDENTS, 'replace', existingIds),
      saveUserSettingsCloud(uid, DEFAULT_SCHOOL_SETTINGS, true),
    ])
      .then(() => triggerToast('Reset to demonstration roster.'))
      .catch((err) => handleCloudError('resetting demo roster', err));
  };

  const handleClearDemoData = () => {
    const uid = authUser?.uid;
    if (!uid) return;
    if (confirm('Clear all sample student records and start with an empty roster?')) {
      const existingIds = students.map((s) => s.id);
      setStudents([]);
      setIsDemoMode(false);
      void Promise.all([
        deleteStudentsBatchCloud(uid, existingIds),
        updateDemoModeCloud(uid, false),
      ])
        .then(() => triggerToast('Cleared student roster.'))
        .catch((err) => handleCloudError('clearing student roster', err));
    }
  };

  const handleUpdateStudentPhoto = (studentId: string, photoUrl: string) => {
    const uid = authUser?.uid;
    if (!uid) return;
    const target = students.find((s) => s.id === studentId);
    if (!target) return;
    const updatedStudent = { ...target, photoUrl };
    setStudents((prev) => prev.map((s) => (s.id === studentId ? updatedStudent : s)));
    setIsDemoMode(false);
    void Promise.all([
      upsertStudentCloud(uid, updatedStudent),
      isDemoMode ? updateDemoModeCloud(uid, false) : Promise.resolve(),
    ])
      .then(() => triggerToast('Student portrait synced.'))
      .catch((err) => handleCloudError('updating student photo', err));
  };

  const handleUpdateStudentPhotoCrop = (
    studentId: string,
    crop: { zoom: number; x: number; y: number }
  ) => {
    const uid = authUser?.uid;
    if (!uid) return;
    const target = students.find((s) => s.id === studentId);
    if (!target) return;
    const updatedStudent = { ...target, photoCrop: crop };
    setStudents((prev) => prev.map((s) => (s.id === studentId ? updatedStudent : s)));
    void upsertStudentCloud(uid, updatedStudent).catch((err) =>
      handleCloudError('updating portrait crop', err)
    );
  };

  const handleUpdateStudentsBulk = (updatedStudents: Student[]) => {
    const uid = authUser?.uid;
    if (!uid) return;
    setStudents(updatedStudents);
    setIsDemoMode(false);
    void Promise.all([
      syncStudentsBulkCloud(uid, updatedStudents, 'append'),
      updateDemoModeCloud(uid, false),
    ])
      .then(() =>
        triggerToast(
          `Synced portraits for ${updatedStudents.filter((s) => hasValidStudentPhoto(s.photoUrl)).length} students.`
        )
      )
      .catch((err) => handleCloudError('syncing bulk portraits', err));
  };

  const handlePromotionRollover = async (payload: RolloverApplyPayload) => {
    const uid = authUser?.uid;
    if (!uid) return;

    const updates: StudentRolloverPatch[] = [];
    const removeIds: string[] = [];
    const nextStudents: Student[] = [];

    for (const student of students) {
      const sourceKey = (student.classGrade || '').trim();
      const mapping = payload.classMappings[sourceKey];
      const suggestion = suggestPromotedClass(sourceKey);

      if (!mapping || !mapping.include) {
        nextStudents.push(student);
        continue;
      }

      if (suggestion.isGraduating && payload.graduatingPolicy === 'remove') {
        removeIds.push(student.id);
        continue;
      }

      const targetClass = mapping.targetClass.trim();
      const nextClassGrade =
        suggestion.isGraduating && payload.graduatingPolicy === 'keep'
          ? student.classGrade
          : targetClass || student.classGrade;

      const nextGenerated = payload.resetCardStatus ? false : Boolean(student.isCardGenerated);
      const nextGeneratedDate = payload.resetCardStatus ? '' : student.generatedDate || '';

      updates.push({
        id: student.id,
        classGrade: nextClassGrade,
        session: payload.nextSession,
        isCardGenerated: nextGenerated,
        generatedDate: nextGeneratedDate,
      });

      nextStudents.push({
        ...student,
        classGrade: nextClassGrade,
        session: payload.nextSession,
        isCardGenerated: nextGenerated,
        generatedDate: nextGeneratedDate || undefined,
      });
    }

    const nextSettings: SchoolSettings | null = payload.updateSettingsSession
      ? {
          ...schoolSettings,
          academicSession: payload.nextSession,
        }
      : null;

    setStudents(nextStudents);
    if (nextSettings) {
      setSchoolSettings(nextSettings);
    }

    try {
      await promoteStudentsRolloverCloud(uid, updates, removeIds, nextSettings, isDemoMode);
      triggerToast(
        `Promoted ${updates.length} student${updates.length === 1 ? '' : 's'} to session ${payload.nextSession}${
          removeIds.length > 0 ? ` (${removeIds.length} graduated removed)` : ''
        }.`
      );
    } catch (err) {
      handleCloudError('applying class promotion rollover', err);
      throw err;
    }
  };

  // Attendance Operator Context & Transactional Handlers
  const isTeacherPortal = teacherMode === 'active';
  const [adminThemePref, setAdminThemePref] = useState<AdminThemePreference>(() => readStoredAdminTheme());
  const adminTheme = resolveAdminTheme(adminThemePref);
  const toggleAdminTheme = () => {
    setAdminThemePref((current) => {
      const resolved = resolveAdminTheme(current);
      return resolved === 'dark' ? 'light' : 'dark';
    });
  };

  useEffect(() => {
    if (TEACHER_ANDROID || isTeacherPortal) {
      clearAdminTheme();
      return;
    }
    applyAdminTheme(adminThemePref);
    persistAdminTheme(adminThemePref);
    if (adminThemePref !== 'system') return;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyAdminTheme('system');
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, [adminThemePref, isTeacherPortal]);

  const assignedClassSlugs = teacherOwnAssignments
    .filter((a) => a.status === 'active')
    .map((a) => a.classSlug);

  const currentOperatorRole: AttendanceRole = (() => {
    if (isTeacherPortal) return 'teacher';
    if (!authUser) return 'operator';
    const registered = attendanceOperators.find((o) => o.uid === authUser.uid && o.active);
    if (registered) return registered.role;
    return 'admin'; // Verified school workspace owner defaults to Admin
  })();

  const currentOperatorContext: AttendanceOperatorContext = {
    uid: authUser?.uid || '',
    email: auth.currentUser?.email || authUser?.email || authUser?.phoneNumber || 'owner@school',
    role: currentOperatorRole,
    emailVerified: Boolean(authUser?.emailVerified),
    assignedClassSlugs: isTeacherPortal ? assignedClassSlugs : undefined,
  };

  // Teacher-facing blanked-PII student projection & read-only schedule config
  const teacherProjectedStudents: Student[] = teacherRoster.filter(row => assignedClassSlugs.includes(row.classSlug)).map(rosterEntryToStudent);
  const teacherReadOnlyConfig: AttendanceConfig = teacherSchedule
    ? {
        ...createDefaultAttendanceConfig(teacherSchoolOwnerId),
        timezone: teacherSchedule.timezone || DEFAULT_ATTENDANCE_TIMEZONE,
        workingDays: teacherSchedule.workingDays,
        holidays: teacherSchedule.holidays,
        entryStartTime: teacherSchedule.entryStartTime,
        lateCutoffTime: teacherSchedule.lateCutoffTime,
        autoAbsentEnabled: teacherSchedule.autoAbsentEnabled === true,
        autoAbsentCutoffTime: teacherSchedule.autoAbsentCutoffTime || '11:00',
        allowManualAttendance: teacherSchedule.allowManualAttendance === true,
        notificationPref: 'off',
        updatedAtIso: teacherSchedule.updatedAtIso,
      }
    : createDefaultAttendanceConfig(teacherSchoolOwnerId);

  useEffect(() => {
    const schoolId = isTeacherPortal ? teacherSchoolOwnerId : authUser?.uid || '';
    if (!schoolId || onPlatformAdminRoute) return;
    return subscribeWhatsAppSchoolSettings(schoolId, (settings) => {
      whatsappSettingsRef.current = settings;
    });
  }, [isTeacherPortal, teacherSchoolOwnerId, authUser?.uid, onPlatformAdminRoute]);

  useEffect(() => {
    if (!authUser?.uid || teacherMode !== 'active' || !teacherSchoolOwnerId) return;
    writeTeacherStartupCache({
      uid: authUser.uid,
      ownerId: teacherSchoolOwnerId,
      schoolName: teacherSchoolName,
      directory: {
        uid: authUser.uid,
        ownerId: teacherSchoolOwnerId,
        schoolName: teacherSchoolName,
        inviteCode: '',
        emailLower: (authUser.email || '').toLowerCase(),
        status: 'active',
        joinedAtIso: '',
      },
      membership: {
        uid: authUser.uid,
        ownerId: teacherSchoolOwnerId,
        inviteCode: '',
        email: authUser.email || '',
        emailLower: (authUser.email || '').toLowerCase(),
        displayName: authUser.displayName || '',
        role: 'teacher',
        status: 'active',
        joinedAtIso: '',
      },
      schedule: teacherSchedule,
      assignments: teacherOwnAssignments,
      roster: teacherRoster,
      sessions: attendanceSessions,
      records: attendanceRecords,
      savedAt: Date.now(),
    });
  }, [
    authUser?.uid,
    authUser?.email,
    authUser?.displayName,
    teacherMode,
    teacherSchoolOwnerId,
    teacherSchoolName,
    teacherSchedule,
    teacherOwnAssignments,
    teacherRoster,
    attendanceSessions,
    attendanceRecords,
  ]);

  useEffect(() => {
    return registerAttendanceQrMarkedHook((event) => {
      const settings = isTeacherPortal
        ? whatsappSettingsRef.current
        : {
            ...whatsappSettingsRef.current,
            enabled: attendanceConfigRef.current.whatsappEnabled,
            mode: attendanceConfigRef.current.whatsappMode,
            senderLabel: attendanceConfigRef.current.whatsappSenderLabel,
            templatePresent: attendanceConfigRef.current.whatsappTemplatePresent,
            templateAbsent: attendanceConfigRef.current.whatsappTemplateAbsent,
          };
      const rosterStudent = teacherRosterRef.current.find((row) => row.studentId === event.studentId);
      const adminStudent = studentsRef.current.find((row) => row.id === event.studentId);
      queueAttendanceWhatsApp({
        schoolId: event.ownerId,
        schoolName: isTeacherPortal ? teacherSchoolName || settings.schoolName : schoolSettings.schoolName,
        settings,
        studentId: event.studentId,
        studentName: event.studentName,
        className: event.classKey || event.classGrade,
        rollNumber: rosterStudent?.rollNo || adminStudent?.rollNo || '',
        parentPhone: event.mobileNumber || rosterStudent?.contactNumber || adminStudent?.contactNumber || '',
        attendanceDate: event.dateKey,
        attendanceStatus: event.status,
        markedTimeLocal: event.markedTimeLocal,
        triggeredByUid: authUser?.uid || event.ownerId,
      });
    });
  }, [isTeacherPortal, teacherSchoolName, schoolSettings.schoolName, authUser?.uid]);

  const handleAttendanceScan = async (params: {
    rawPayload: string;
    source: 'qr_camera' | 'qr_usb' | 'qr_image' | 'qr_manual';
    dateKey: string;
    allowHolidayOverride: boolean;
  }): Promise<AttendanceScanResult> => {
    const uid = authUser?.uid;
    if (!uid) {
      return { ok: false, code: 'UNAUTHENTICATED', message: 'Please sign in first.' };
    }
    const applyOptimisticRecord = (record: AttendanceRecord) => {
      setAttendanceRecords((prev) => {
        const next = [record, ...prev.filter((row) => row.id !== record.id)];
        attendanceRecordsRef.current = next;
        return next;
      });
    };
    const rollbackOptimisticRecord = (recordId: string) => {
      setAttendanceRecords((prev) => {
        const next = prev.filter((row) => row.id !== recordId);
        attendanceRecordsRef.current = next;
        return next;
      });
    };

    const finishMarkedScan = (
      ownerIdForHook: string,
      result: Extract<AttendanceScanResult, { ok: true }>,
      studentHint?: Pick<Student, 'name' | 'classGrade' | 'contactNumber'> | null
    ) => {
      void emitAttendanceQrMarked(
        buildAttendanceQrMarkedEvent({
          ownerId: ownerIdForHook,
          result,
          student: studentHint || null,
        })
      );
    };

    if (isTeacherPortal) {
      const prepared = await prepareFastQrAttendanceScan({
        ownerId: teacherSchoolOwnerId,
        operator: currentOperatorContext,
        rawPayload: params.rawPayload,
        source: params.source,
        dateKey: params.dateKey,
        allowHolidayOverride: params.allowHolidayOverride,
        schoolName: teacherSchoolName,
        config: teacherReadOnlyConfig,
        students: teacherProjectedStudents,
        records: attendanceRecordsRef.current,
        sessions: attendanceSessionsRef.current,
        teacherMode: true,
        teacherRoster: teacherRosterRef.current,
        teacherSchedule: teacherScheduleRef.current,
      });
      if (!isFastScanPrepared(prepared)) {
        if (!prepared.ok && (prepared.code === 'TOKEN_NOT_FOUND' || prepared.code === 'STORAGE_ERROR')) {
          const engine = createFirestoreTeacherAttendanceEngine(
            teacherSchoolOwnerId,
            teacherSchoolName,
            () => ({
              roster: teacherRosterRef.current,
              records: attendanceRecordsRef.current,
              schedule: teacherScheduleRef.current,
            })
          );
          return engine.scanQr({
            ownerId: teacherSchoolOwnerId,
            operator: currentOperatorContext,
            rawPayload: params.rawPayload,
            source: params.source,
            dateKey: params.dateKey,
            allowHolidayOverride: params.allowHolidayOverride,
            overrideSchoolName: teacherSchoolName,
          });
        }
        return prepared;
      }
      applyOptimisticRecord(prepared.result.record);
      const matchedRoster = teacherRosterRef.current.find((row) => row.studentId === prepared.result.student.id);
      void prepared.persist().then((persisted) => {
        if (!persisted.ok && persisted.code !== 'DUPLICATE_SCAN') {
          rollbackOptimisticRecord(prepared.result.record.id);
          triggerToast(persisted.message, 'error');
          return;
        }
        if (persisted.ok) {
          finishMarkedScan(teacherSchoolOwnerId, prepared.result, matchedRoster
            ? {
                name: matchedRoster.name,
                classGrade: matchedRoster.classKey,
                contactNumber: matchedRoster.contactNumber,
              }
            : null);
        }
      });
      return prepared.result;
    }

    if (attendanceConfigRef.current.notificationPref === 'off') {
      const prepared = await prepareFastQrAttendanceScan({
        ownerId: uid,
        operator: currentOperatorContext,
        rawPayload: params.rawPayload,
        source: params.source,
        dateKey: params.dateKey,
        allowHolidayOverride: params.allowHolidayOverride,
        schoolName: schoolSettings.schoolName,
        config: attendanceConfigRef.current,
        students: studentsRef.current,
        records: attendanceRecordsRef.current,
        sessions: attendanceSessionsRef.current,
        teacherMode: false,
      });
      if (isFastScanPrepared(prepared)) {
        applyOptimisticRecord(prepared.result.record);
        const matched = studentsRef.current.find((student) => student.id === prepared.result.student.id);
        void prepared.persist().then((persisted) => {
          if (!persisted.ok && persisted.code !== 'DUPLICATE_SCAN') {
            rollbackOptimisticRecord(prepared.result.record.id);
            triggerToast(persisted.message, 'error');
            return;
          }
          if (persisted.ok) {
            finishMarkedScan(uid, prepared.result, matched || null);
          }
        });
        return prepared.result;
      }
      if (!prepared.ok && prepared.code !== 'TOKEN_NOT_FOUND') {
        return prepared;
      }
      if (prepared.ok) {
        return prepared;
      }
    }

    const engine = createFirestoreAttendanceEngine(
      () => ({
        ownerId: uid,
        students: studentsRef.current,
        records: attendanceRecordsRef.current,
      }),
      schoolSettings.schoolName
    );
    const result = await engine.scanQr({
      ownerId: uid,
      operator: currentOperatorContext,
      rawPayload: params.rawPayload,
      source: params.source,
      dateKey: params.dateKey,
      allowHolidayOverride: params.allowHolidayOverride,
      overrideSchoolName: schoolSettings.schoolName,
    });
    if (result.ok) {
      const matched = studentsRef.current.find((student) => student.id === result.student.id);
      finishMarkedScan(uid, result, matched || null);
      triggerToast(
        `${result.student.name} marked ${result.status.toUpperCase()} (${result.record.markedTimeLocal}).`
      );
    }
    return result;
  };

  const handleAttendanceManualMark = async (params: {
    studentId: string;
    dateKey: string;
    status: AttendanceStatus;
    note?: string;
  }): Promise<boolean> => {
    const uid = authUser?.uid;
    if (!uid) return false;
    if (isTeacherPortal) {
      if (currentOperatorRole !== 'teacher') {
        triggerToast('Only the assigned class teacher can mark manual attendance.', 'error');
        return false;
      }
      if (teacherReadOnlyConfig.allowManualAttendance !== true) {
        triggerToast('Manual attendance is disabled by the school administrator.', 'error');
        return false;
      }
    } else if (currentOperatorRole !== 'admin') {
      triggerToast('Only the school administrator can manually mark attendance.', 'error');
      return false;
    }
    try {
      const engine = isTeacherPortal
        ? createFirestoreTeacherAttendanceEngine(
            teacherSchoolOwnerId,
            teacherSchoolName,
            () => ({
              roster: teacherRosterRef.current,
              records: attendanceRecordsRef.current,
              schedule: teacherScheduleRef.current,
            })
          )
        : createFirestoreAttendanceEngine(
            () => ({ ownerId: uid, students: studentsRef.current, records: attendanceRecordsRef.current }),
            schoolSettings.schoolName
          );
      const res = await engine.markManual({
        ownerId: isTeacherPortal ? teacherSchoolOwnerId : uid,
        operator: currentOperatorContext,
        studentId: params.studentId,
        dateKey: params.dateKey,
        status: params.status,
        note: params.note,
      });
      if (!res.ok) {
        triggerToast(res.message, 'error');
        return false;
      }
      const rosterStudent = teacherRosterRef.current.find((row) => row.studentId === params.studentId);
      const student = studentsRef.current.find((row) => row.id === params.studentId);
      if ((student || rosterStudent) && (params.status === 'present' || params.status === 'late' || params.status === 'absent')) {
        queueAttendanceWhatsApp({
          schoolId: isTeacherPortal ? teacherSchoolOwnerId : uid,
          schoolName: isTeacherPortal ? teacherSchoolName || schoolSettings.schoolName : schoolSettings.schoolName,
          settings: isTeacherPortal ? whatsappSettingsRef.current : attendanceConfigRef.current,
          studentId: params.studentId,
          studentName: rosterStudent?.name || student?.name || params.studentId,
          className: rosterStudent?.classKey || student?.classGrade || res.record.classKey,
          rollNumber: rosterStudent?.rollNo || student?.rollNo || '',
          parentPhone: rosterStudent?.contactNumber || student?.contactNumber || '',
          attendanceDate: params.dateKey,
          attendanceStatus: params.status,
          markedTimeLocal: res.record.markedTimeLocal,
          triggeredByUid: uid,
        });
      }
      return true;
    } catch (err) {
      handleCloudError('recording manual attendance', err);
      return false;
    }
  };

  const notifyAbsentWhatsApp = (
    schoolId: string,
    schoolName: string,
    dateKey: string,
    classKey: string,
    records: AttendanceRecord[],
    triggeredByUid: string
  ) => {
    const settings = isTeacherPortal
      ? whatsappSettingsRef.current
      : attendanceConfigRef.current;
    const absentRows = records.filter(
      (row) => row.dateKey === dateKey && row.classKey === classKey && row.status === 'absent'
    );
    for (const row of absentRows) {
      const rosterStudent = teacherRosterRef.current.find((item) => item.studentId === row.studentId);
      const adminStudent = studentsRef.current.find((item) => item.id === row.studentId);
      queueAttendanceWhatsApp({
        schoolId,
        schoolName,
        settings,
        studentId: row.studentId,
        studentName: rosterStudent?.name || adminStudent?.name || row.studentId,
        className: rosterStudent?.classKey || adminStudent?.classGrade || row.classKey,
        rollNumber: rosterStudent?.rollNo || adminStudent?.rollNo || '',
        parentPhone: rosterStudent?.contactNumber || adminStudent?.contactNumber || '',
        attendanceDate: row.dateKey,
        attendanceStatus: 'absent',
        markedTimeLocal: row.markedTimeLocal,
        triggeredByUid,
      });
    }
  };

  const handleAttendanceFinalize = async (
    input: AttendanceFinalizeInput
  ): Promise<boolean> => {
    const uid = authUser?.uid;
    if (!uid) return false;
    try {
      if (isTeacherPortal) {
        if (currentOperatorRole !== 'teacher') {
          triggerToast('Only the assigned class teacher can finalize this class.', 'error');
          return false;
        }
        const freshRecords = await fetchFreshTeacherRecordsForClasses(
          teacherSchoolOwnerId,
          assignedClassSlugs
        );
        const engine = createFirestoreTeacherAttendanceEngine(
          teacherSchoolOwnerId,
          teacherSchoolName,
          () => ({
            roster: teacherRosterRef.current,
            records: freshRecords,
            schedule: teacherScheduleRef.current,
          })
        );
        const res = await engine.finalizeSession({
          ownerId: teacherSchoolOwnerId,
          operator: currentOperatorContext,
          input: { ...input, unmarkedAction: 'mark_absent' },
          overrideSchoolName: teacherSchoolName,
        });
        if (!res.ok) {
          triggerToast(res.message, 'error');
          return false;
        }
        triggerToast(`Finalized ${input.classKey} (${res.markedAbsentCount} marked absent).`);
        try {
          const after = await fetchFreshTeacherRecordsForClasses(teacherSchoolOwnerId, assignedClassSlugs);
          notifyAbsentWhatsApp(
            teacherSchoolOwnerId,
            teacherSchoolName || schoolSettings.schoolName,
            input.dateKey,
            input.classKey,
            after,
            uid
          );
        } catch (whatsErr) {
          console.warn('WhatsApp absent notifications after teacher finalize failed:', whatsErr);
        }
        return true;
      }
      if (currentOperatorRole !== 'admin') {
        triggerToast('Only the school administrator can finalize attendance.', 'error');
        return false;
      }
      const freshRecords = await fetchFreshAttendanceRecordsForOwner(uid);
      const engine = createFirestoreAttendanceEngine(
        () => ({
          ownerId: uid,
          students: studentsRef.current,
          records: freshRecords,
        }),
        schoolSettings.schoolName
      );
      const res = await engine.finalizeSession({
        ownerId: uid,
        operator: currentOperatorContext,
        input,
        overrideSchoolName: schoolSettings.schoolName,
      });
      if (!res.ok) {
        triggerToast(res.message, 'error');
        return false;
      }
      triggerToast(
        input.unmarkedAction === 'mark_absent'
          ? `Finalized ${input.classKey} (${res.markedAbsentCount} marked absent).`
          : `Finalized ${input.classKey} (unmarked kept uninferred).`
      );
      if (input.unmarkedAction === 'mark_absent') {
        try {
          const after = await fetchFreshAttendanceRecordsForOwner(uid);
          notifyAbsentWhatsApp(uid, schoolSettings.schoolName, input.dateKey, input.classKey, after, uid);
        } catch (whatsErr) {
          console.warn('WhatsApp absent notifications after finalize failed:', whatsErr);
        }
      }
      return true;
    } catch (err) {
      handleCloudError('finalizing attendance session', err);
      return false;
    }
  };

  const handleForgotIdMark = async (studentId: string): Promise<boolean> => {
    if (!isTeacherPortal || currentOperatorRole !== 'teacher') {
      triggerToast('Only the assigned class teacher can mark Forgot ID Card attendance.', 'error');
      return false;
    }
    const uid = authUser?.uid;
    if (!uid) return false;
    try {
      const freshRecords = await fetchFreshTeacherRecordsForClasses(
        teacherSchoolOwnerId,
        assignedClassSlugs
      );
      const engine = createFirestoreTeacherAttendanceEngine(
        teacherSchoolOwnerId,
        teacherSchoolName,
        () => ({
          roster: teacherRosterRef.current,
          records: freshRecords,
          schedule: teacherScheduleRef.current,
        })
      );
      const res = await engine.markForgotIdCard({
        ownerId: teacherSchoolOwnerId,
        operator: currentOperatorContext,
        studentId,
      });
      if (!res.ok) {
        triggerToast(res.message, 'error');
        return false;
      }
      triggerToast(`${res.student.name} marked ${res.record.status.toUpperCase()} (Forgot ID Card).`);
      const rosterStudent = teacherRosterRef.current.find((row) => row.studentId === studentId);
      if (res.record.status === 'present' || res.record.status === 'late') {
        queueAttendanceWhatsApp({
          schoolId: teacherSchoolOwnerId,
          schoolName: teacherSchoolName || schoolSettings.schoolName,
          settings: whatsappSettingsRef.current,
          studentId,
          studentName: rosterStudent?.name || res.student.name,
          className: res.record.classKey,
          rollNumber: rosterStudent?.rollNo || res.student.rollNo || '',
          parentPhone: rosterStudent?.contactNumber || '',
          attendanceDate: res.record.dateKey,
          attendanceStatus: res.record.status,
          markedTimeLocal: res.record.markedTimeLocal,
          triggeredByUid: uid,
        });
      }
      return true;
    } catch (err) {
      handleCloudError('recording Forgot ID Card attendance', err);
      return false;
    }
  };

  const handleAttendanceCorrection = async (
    input: AttendanceCorrectionInput
  ): Promise<boolean> => {
    if (isTeacherPortal) {
      triggerToast('Only the school administrator can correct finalized attendance.', 'error');
      return false;
    }
    const uid = authUser?.uid;
    if (!uid) return false;
    const engine = createFirestoreAttendanceEngine(
      () => ({
        ownerId: uid,
        students: studentsRef.current,
        records: attendanceRecordsRef.current,
      }),
      schoolSettings.schoolName
    );
    try {
      const res = await engine.correctAttendance({
        ownerId: uid,
        operator: currentOperatorContext,
        input,
      });
      if (!res.ok) {
        triggerToast(res.message, 'error');
        return false;
      }
      triggerToast('Saved audited attendance correction.');
      const student = studentsRef.current.find((row) => row.id === input.studentId);
      if (student && (input.newStatus === 'present' || input.newStatus === 'late' || input.newStatus === 'absent')) {
        queueAttendanceWhatsApp({
          schoolId: uid,
          schoolName: schoolSettings.schoolName,
          settings: attendanceConfigRef.current,
          studentId: student.id,
          studentName: student.name,
          className: student.classGrade || '',
          rollNumber: student.rollNo || '',
          parentPhone: student.contactNumber || '',
          attendanceDate: input.dateKey,
          attendanceStatus: input.newStatus,
          markedTimeLocal: '',
          triggeredByUid: uid,
        });
      }
      return true;
    } catch (err) {
      handleCloudError('saving audited correction', err);
      return false;
    }
  };

  const autoAbsentSweepRef = useRef('');
  useEffect(() => {
    const uid = authUser?.uid;
    if (!uid || onPlatformAdminRoute) return;
    const teacherPortal = teacherMode === 'active';
    if (!teacherPortal && activeModule !== 'attendance') return;
    if (teacherPortal && (!teacherSchoolOwnerId || assignedClassSlugs.length === 0)) return;

    const config = teacherPortal ? teacherReadOnlyConfig : attendanceConfig;
    const ownerId = teacherPortal ? teacherSchoolOwnerId : uid;
    const classKeys = teacherPortal
      ? teacherOwnAssignments.filter((a) => a.status === 'active').map((a) => a.classKey)
      : Array.from(new Set(students.map((s) => parseClassSection(s.classGrade).classKey)));
    if (classKeys.length === 0) return;

    const signature = JSON.stringify([
      ownerId,
      teacherPortal ? 'teacher' : 'admin',
      config.autoAbsentEnabled,
      config.autoAbsentCutoffTime,
      config.timezone,
      classKeys,
      attendanceSessions.filter((s) => s.status !== 'finalized').map((s) => s.id),
    ]);
    if (autoAbsentSweepRef.current === signature) return;

    const timer = window.setTimeout(() => {
      autoAbsentSweepRef.current = signature;
      void runAutoAbsentCatchUp({
        ownerId,
        operator: currentOperatorContext,
        config,
        classKeys,
        sessions: attendanceSessionsRef.current,
        schoolName: teacherPortal ? teacherSchoolName || 'School' : schoolSettings.schoolName,
        teacherMode: teacherPortal,
        teacherRoster: teacherRosterRef.current,
        teacherSchedule: teacherScheduleRef.current,
        students: studentsRef.current,
      })
        .then(async (result) => {
          if (!result.ran || result.finalizedClassKeys.length === 0) return;
          triggerToast(
            `Auto-absent backup finalized ${result.finalizedClassKeys.length} class${result.finalizedClassKeys.length === 1 ? '' : 'es'} (${result.markedAbsentCount} marked absent).`
          );
          try {
            const after = teacherPortal
              ? await fetchFreshTeacherRecordsForClasses(ownerId, assignedClassSlugs)
              : await fetchFreshAttendanceRecordsForOwner(ownerId);
            const dateKey = new Intl.DateTimeFormat('en-CA', {
              timeZone: config.timezone,
              year: 'numeric',
              month: '2-digit',
              day: '2-digit',
            }).format(new Date());
            for (const classKey of result.finalizedClassKeys) {
              notifyAbsentWhatsApp(
                ownerId,
                teacherPortal ? teacherSchoolName || schoolSettings.schoolName : schoolSettings.schoolName,
                dateKey,
                classKey,
                after,
                uid
              );
            }
          } catch (whatsErr) {
            console.warn('WhatsApp absent notifications after auto-absent failed:', whatsErr);
          }
        })
        .catch((err) => {
          autoAbsentSweepRef.current = '';
          console.warn('Auto-absent catch-up sweep failed:', err);
        });
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    authUser?.uid,
    activeModule,
    teacherMode,
    teacherSchoolOwnerId,
    teacherSchoolName,
    assignedClassSlugs,
    attendanceConfig,
    teacherSchedule,
    students,
    attendanceSessions,
    teacherOwnAssignments,
    onPlatformAdminRoute,
    schoolSettings.schoolName,
  ]);

  const handleSaveAttendanceConfig = async (next: AttendanceConfig, reason: string) => {
    const uid = authUser?.uid;
    if (!uid || isTeacherPortal) return;
    try {
      await saveAttendanceConfigCloud(
        uid,
        next,
        currentOperatorContext,
        reason,
        schoolSettings.schoolName
      );
      await saveWhatsAppSchoolSettingsCloud(
        whatsappSettingsFromConfig(uid, schoolSettings.schoolName, next)
      );
      setAttendanceConfig({ ...next, ownerId: uid });
      triggerToast('Attendance settings saved to cloud.');
    } catch (err) {
      handleCloudError('saving attendance settings', err);
    }
  };

  const handleUpsertAttendanceOperator = async (op: AttendanceOperator) => {
    const uid = authUser?.uid;
    if (!uid || isTeacherPortal) return;
    try {
      await upsertAttendanceOperatorCloud(uid, op, currentOperatorContext);
      triggerToast(`Updated operator role for ${op.displayName}.`);
    } catch (err) {
      handleCloudError('updating operator role', err);
    }
  };

  const handleDeleteAttendanceOperator = async (operatorUid: string) => {
    const uid = authUser?.uid;
    if (!uid || isTeacherPortal) return;
    try {
      await deleteAttendanceOperatorCloud(uid, operatorUid);
      triggerToast('Operator removed.');
    } catch (err) {
      handleCloudError('removing operator', err);
    }
  };

  if (workspaceError && (!authReady || syncingWorkspace || teacherMode === 'none')) {
    return (
      <div className="min-h-screen bg-[#F5F6F7] flex flex-col items-center justify-center p-6 text-[#202B38]">
        <div className="bg-white border border-[#E3E7EB] rounded-[12px] shadow-sm px-8 py-6 flex flex-col items-center gap-3 max-w-sm text-center">
          <p className="text-sm font-bold text-[#202B38]">Could not open ScholarCard</p>
          <p className="text-xs text-[#75808C]">{workspaceError}</p>
          <button type="button" className="min-h-11 px-4 rounded-lg bg-[#24364B] text-white text-sm font-semibold" onClick={() => setAuthReloadNonce((n) => n + 1)}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!authReady || (syncingWorkspace && teacherMode !== 'active')) {
    return (
      <div className="min-h-screen bg-[#F5F6F7] p-4 text-[#202B38]" aria-busy="true" aria-label="Loading ScholarCard">
        <div className="mx-auto w-full max-w-[850px] space-y-3 pt-6">
          <div className="h-8 w-40 rounded-lg bg-[#E3E7EB] animate-pulse" />
          <div className="h-28 rounded-2xl bg-white border border-[#E3E7EB] animate-pulse" />
          <div className="grid grid-cols-4 gap-2">
            <div className="h-16 rounded-xl bg-white border border-[#E3E7EB] animate-pulse" />
            <div className="h-16 rounded-xl bg-white border border-[#E3E7EB] animate-pulse" />
            <div className="h-16 rounded-xl bg-white border border-[#E3E7EB] animate-pulse" />
            <div className="h-16 rounded-xl bg-white border border-[#E3E7EB] animate-pulse" />
          </div>
          <div className="h-12 rounded-full bg-[#E3E7EB] animate-pulse" />
          <div className="h-40 rounded-2xl bg-white border border-[#E3E7EB] animate-pulse" />
        </div>
      </div>
    );
  }

  // Dedicated /platform-admin URL: completely isolated from public login and school workspaces
  if (onPlatformAdminRoute) {
    if (!authUser) {
      return (
        <PlatformAdminLoginView
          pendingVerification={Boolean(pendingVerificationUser)}
          onCheckVerification={handleCheckVerification}
        />
      );
    }
    if (isSuperAdminMode === 'verified') {
      return (
        <SuperAdminConsoleView
          currentUser={authUser}
          summaries={platformSummaries}
          auditLogs={platformAuditLogs}
          loading={platformLoading}
          errorMsg={platformError}
          onUpdateSchoolStatus={handleSuperAdminUpdateSchool}
          onLogout={handleLogout}
          whatsappSettings={platformWhatsAppSettings}
          whatsappLogs={platformWhatsAppLogs}
          theme={adminTheme}
          onToggleTheme={toggleAdminTheme}
        />
      );
    }
    return <PlatformAdminUnauthorizedView onLogout={handleLogout} />;
  }

  if (!authUser) {
    return (
      <LoginView
        schoolSettings={schoolSettings}
        pendingVerificationUser={pendingVerificationUser}
        onCheckVerification={handleCheckVerification}
        loginIntent={TEACHER_ANDROID ? 'teacher' : loginIntent}
        onSelectLoginIntent={TEACHER_ANDROID ? undefined : setLoginIntent}
        teacherOnly={TEACHER_ANDROID}
        hasInviteCode={Boolean(pendingInviteCode)}
        onSaveAdminSignupDraft={handleSaveAdminSignupDraft}
        onSaveTeacherSignupDraft={handleSaveTeacherSignupDraft}
      />
    );
  }

  if (teacherMode === 'pending') {
    return (
      <TeacherJoinCard
        currentUser={authUser}
        mode="pending_approval"
        schoolName={teacherSchoolName}
        schoolCodeLower={teacherSchoolCodeLower}
        subject={teacherSubject}
        requestedClassSlugs={teacherRequestedClassSlugs}
        onRefreshStatus={() => setAuthReloadNonce((n) => n + 1)}
        onLogout={handleLogout}
      />
    );
  }

  if (teacherMode === 'rejected') {
    return (
      <TeacherJoinCard
        currentUser={authUser}
        mode="rejected"
        schoolName={teacherSchoolName}
        reviewNote={teacherReviewNote}
        onLogout={handleLogout}
      />
    );
  }

  if (teacherMode === 'revoked') {
    return (
      <TeacherJoinCard
        currentUser={authUser}
        mode="revoked"
        schoolName={teacherSchoolName}
        onLogout={handleLogout}
      />
    );
  }

  if (showInviteJoinPrompt && teacherMode === 'none') {
    const matchedTeacherDraft =
      teacherSignupDraft &&
      authUser.email &&
      teacherSignupDraft.email === authUser.email.trim().toLowerCase()
        ? teacherSignupDraft
        : null;
    return (
      <TeacherJoinCard
        currentUser={authUser}
        mode="invite"
        initialInviteCode={pendingInviteCode}
        initialSchoolCode={matchedTeacherDraft?.schoolCode || ''}
        initialFullName={matchedTeacherDraft?.fullName || authUser.displayName || ''}
        initialSubject={matchedTeacherDraft?.subject || ''}
        onAcceptInvite={handleAcceptTeacherInvite}
        onJoinBySchoolCode={handleJoinTeacherBySchoolCode}
        onCancelInvite={
          !TEACHER_ANDROID && loginIntent !== 'teacher' && pendingInviteCode
            ? () => {
                skipInvitePromptRef.current = true;
                setShowInviteJoinPrompt(false);
                setAuthReloadNonce((n) => n + 1);
              }
            : undefined
        }
        onLogout={handleLogout}
      />
    );
  }

  // Strictly isolated Teacher Attendance Portal (ZERO ID Maker, settings, admin, PII, or other classes)
  if (isTeacherPortal) {
    if (assignedClassSlugs.length === 0) {
      return (
        <TeacherJoinCard
          currentUser={authUser}
          mode="no_classes"
          schoolName={teacherSchoolName}
          onRefreshStatus={() => setAuthReloadNonce((n) => n + 1)}
          onLogout={handleLogout}
        />
      );
    }
    return (
      <div className="print-app-shell workspace-shell teacher-portal-shell flex overflow-hidden antialiased">
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          {toastState && (
            <div className="no-print workspace-toast fixed z-50 bg-[#202B38] text-white text-sm px-4 py-3 rounded-lg shadow-lg flex items-start gap-2 border border-[#E3E7EB]/20">
              {toastState.tone === 'error' ? (
                <AlertCircle className="w-4 h-4 text-[#C44949] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#25845A] shrink-0" />
              )}
              <span role={toastState.tone === 'error' ? 'alert' : 'status'} className="min-w-0 break-words">{toastState.message}</span>
            </div>
          )}
          <main className="print-main flex-1 min-h-0 min-w-0 overflow-y-auto">
            <AttendanceWorkspaceView
              activeSection={attendanceSection}
              onSelectSection={setAttendanceSection}
              students={teacherProjectedStudents}
              schoolName={teacherSchoolName || 'School'}
              ownerUid={teacherSchoolOwnerId}
              operator={currentOperatorContext}
              config={teacherReadOnlyConfig}
              sessions={attendanceSessions}
              records={attendanceRecords}
              auditLogs={[]}
              notifications={[]}
              operators={[]}
              isTeacherPortal={true}
              teacherUserName={authUser?.displayName || authUser?.email || 'Teacher'}
              teacherUserEmail={authUser?.email || ''}
              onTeacherLogout={handleLogout}
              classAssignments={teacherOwnAssignments}
              onScanPayload={handleAttendanceScan}
              onMarkManual={handleAttendanceManualMark}
              onFinalizeSession={handleAttendanceFinalize}
              onForgotIdMark={handleForgotIdMark}
              allowManualAttendance={teacherReadOnlyConfig.allowManualAttendance === true}
              onCorrectAttendance={handleAttendanceCorrection}
              onSaveConfig={handleSaveAttendanceConfig}
              onUpsertOperator={handleUpsertAttendanceOperator}
              onDeleteOperator={handleDeleteAttendanceOperator}
            />
          </main>
        </div>
        <HelpSupportModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
      </div>
    );
  }

  // New School Onboarding / Pending Approval / Suspended Gates (ZERO module data or listeners)
  if (TEACHER_ANDROID) {
    return (
      <div className="min-h-[100dvh] bg-white flex flex-col items-center justify-center gap-4 p-5 text-center">
        <h1 className="text-xl font-bold">Teacher workspace unavailable</h1>
        <p className="text-sm text-[#536477]">Sign in with a verified teacher account and assigned class. School administration is not available in this app.</p>
        <button type="button" className="min-h-11 px-5 rounded-lg bg-[#166a58] text-white" onClick={() => setAuthReloadNonce(n => n+1)}>Retry</button>
        <button type="button" className="min-h-11 px-5 text-sm text-[#536477]" onClick={handleLogout}>Sign out</button>
      </div>
    );
  }

  if (schoolStatus === 'none') {
    const matchedAdminDraft =
      adminSignupDraft &&
      authUser.email &&
      adminSignupDraft.email === authUser.email.trim().toLowerCase()
        ? adminSignupDraft
        : null;
    return (
      <SchoolOnboardingCard
        currentUser={authUser}
        mode="register"
        initialSchoolName={matchedAdminDraft?.schoolName || ''}
        initialSchoolCode={matchedAdminDraft?.schoolCode || ''}
        lookupWarning={schoolLookupWarning}
        onRegisterSchool={handleRegisterNewSchool}
        onLogout={handleLogout}
      />
    );
  }

  if (schoolStatus === 'pending_approval') {
    return (
      <SchoolOnboardingCard
        currentUser={authUser}
        mode="pending_approval"
        summary={schoolSummary}
        onRefreshStatus={() => setAuthReloadNonce((n) => n + 1)}
        onLogout={handleLogout}
      />
    );
  }

  if (schoolStatus === 'suspended') {
    return (
      <SchoolOnboardingCard
        currentUser={authUser}
        mode="suspended"
        summary={schoolSummary}
        onLogout={handleLogout}
      />
    );
  }

  // CLEAN FULL-SCREEN MODULE SELECTOR (NO sidebar, NO topbar, NO breadcrumbs, NO mixed stats, NO listeners)
  if (activeModule === 'none') {
    return (
      <ModuleSelectorView
        schoolId={authUser.uid}
        legacySchoolCode={schoolSettings.schoolCode}
        onEnrollLegacy={schoolStatus === 'legacy_active' ? async (code) => {
          const user = auth.currentUser;
          if (!user?.emailVerified) throw new Error('Verified email required.');
          const created = await registerNewSchoolCloud(user,{schoolName:schoolSettings.schoolName,schoolCode:code,logoUrl:schoolSettings.logoUrl,contactEmail:schoolSettings.email||user.email||'',contactPhone:schoolSettings.contactNumber,city:''},true);
          setSchoolSummary(created); setSchoolStatus('active'); triggerToast('Existing school enrolled; all records preserved.');
        } : undefined}
        schoolName={schoolSummary?.schoolName || schoolSettings.schoolName}
        schoolLogoUrl={schoolSummary?.logoUrl || schoolSettings.logoUrl}
        userEmail={authUser.email}
        enabledModules={schoolSummary?.enabledModules}
        onSelectModule={handleSelectModule}
        onLogout={handleLogout}
        theme={adminTheme}
        onToggleTheme={toggleAdminTheme}
      />
    );
  }

  // STRICTLY ISOLATED STUDENT ATTENDANCE MODULE (ZERO ID Maker sidebar, search, alerts, templates, or print UI)
  if (activeModule === 'attendance') {
    return (
      <div className="print-app-shell workspace-shell admin-shell flex overflow-hidden antialiased">
        <Sidebar
          activeTab="attendance"
          onSelectTab={() => undefined}
          schoolSettings={schoolSettings}
          currentUser={authUser}
          studentCount={students.length}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
          isMobileOpen={isMobileMenuOpen}
          onCloseMobile={() => setIsMobileMenuOpen(false)}
          onOpenHelp={() => setIsHelpOpen(true)}
          onLogout={handleLogout}
          accessMode="attendance"
          attendanceSection={attendanceSection}
          onSelectAttendanceSection={setAttendanceSection}
          onSwitchModule={handleSwitchModule}
        />

        <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
          <TopBar
            activeTab="attendance"
            onSelectTab={() => undefined}
            onOpenAddModal={() => undefined}
            onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
            onSelectStudentForEditor={() => undefined}
            students={[]}
            schoolSettings={schoolSettings}
            currentUser={authUser}
            isDemoMode={false}
            onLogout={handleLogout}
            accessMode="attendance"
            onSwitchModule={handleSwitchModule}
            theme={adminTheme}
            onToggleTheme={toggleAdminTheme}
          />
          <SchoolBillingBanners schoolId={authUser.uid} />

          {toastState && (
            <div className="no-print workspace-toast fixed z-50 bg-[#202B38] text-white text-sm px-4 py-3 rounded-lg shadow-lg flex items-start gap-2 border border-[#E3E7EB]/20">
              {toastState.tone === 'error' ? (
                <AlertCircle className="w-4 h-4 text-[#C44949] shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#25845A] shrink-0" />
              )}
              <span role={toastState.tone === 'error' ? 'alert' : 'status'} className="min-w-0 break-words">{toastState.message}</span>
            </div>
          )}

          <main className="print-main flex-1 min-h-0 min-w-0 overflow-y-auto">
            <AttendanceWorkspaceView
              activeSection={attendanceSection}
              onSelectSection={setAttendanceSection}
              students={students}
              schoolName={schoolSettings.schoolName}
              ownerUid={authUser.uid}
              operator={currentOperatorContext}
              config={attendanceConfig}
              sessions={attendanceSessions}
              records={attendanceRecords}
              auditLogs={attendanceAuditLogs}
              notifications={attendanceNotifications}
              operators={attendanceOperators}
              teacherMemberships={teacherMemberships}
              classAssignments={classAssignments}
              sessionInvites={sessionInvites}
              onInviteCreated={(inv) => setSessionInvites((prev) => [inv, ...prev])}
              onInviteUpdated={(code, status) =>
                setSessionInvites((prev) =>
                  prev.map((i) => (i.inviteCode === code ? { ...i, status } : i))
                )
              }
              onToast={triggerToast}
              onScanPayload={handleAttendanceScan}
              onMarkManual={handleAttendanceManualMark}
              onFinalizeSession={handleAttendanceFinalize}
              onForgotIdMark={handleForgotIdMark}
              onCorrectAttendance={handleAttendanceCorrection}
              onSaveConfig={handleSaveAttendanceConfig}
              onUpsertOperator={handleUpsertAttendanceOperator}
              onDeleteOperator={handleDeleteAttendanceOperator}
            />
          </main>
        </div>

        <HelpSupportModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
      </div>
    );
  }

  // STRICTLY ISOLATED THE ID MAKER MODULE (ZERO Attendance menus, listeners, or data)
  return (
    <div className="print-app-shell workspace-shell admin-shell flex overflow-hidden antialiased">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        schoolSettings={schoolSettings}
        currentUser={authUser}
        studentCount={students.length}
        isCollapsed={isSidebarCollapsed}
        onToggleCollapse={() => setIsSidebarCollapsed((v) => !v)}
        isMobileOpen={isMobileMenuOpen}
        onCloseMobile={() => setIsMobileMenuOpen(false)}
        onOpenHelp={() => setIsHelpOpen(true)}
        onLogout={handleLogout}
        accessMode="id_maker"
        onSwitchModule={handleSwitchModule}
      />

      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        <TopBar
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          onNavigateToStudents={navigateToStudentsWithFilter}
          onOpenAddModal={() => {
            setStudentToEdit(null);
            setIsStudentModalOpen(true);
          }}
          onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
          onSelectStudentForEditor={(studentId) => {
            setSelectedStudentForEditor(studentId);
            setActiveTab('editor');
          }}
          students={students}
          schoolSettings={schoolSettings}
          currentUser={authUser}
          isDemoMode={isDemoMode}
          onLogout={handleLogout}
          accessMode="id_maker"
          onSwitchModule={handleSwitchModule}
          theme={adminTheme}
          onToggleTheme={toggleAdminTheme}
        />
        <SchoolBillingBanners schoolId={authUser.uid} />

        {toastState && (
          <div className="no-print workspace-toast fixed z-50 bg-[#202B38] text-white text-sm px-4 py-3 rounded-lg shadow-lg flex items-start gap-2 border border-[#E3E7EB]/20">
            {toastState.tone === 'error' ? (
              <AlertCircle className="w-4 h-4 text-[#C44949] shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[#25845A] shrink-0" />
            )}
            <span role={toastState.tone === 'error' ? 'alert' : 'status'} className="min-w-0 break-words">{toastState.message}</span>
          </div>
        )}

        <main className="print-main flex-1 min-h-0 min-w-0 overflow-y-auto">

          {activeTab === 'dashboard' && (
            <DashboardView
              students={students}
              schoolSettings={schoolSettings}
              currentUser={authUser}
              savedCustomTemplates={customTemplates}
              exportHistory={exportHistory}
              isDemoMode={isDemoMode}
              onNavigate={setActiveTab}
              onNavigateToStudents={navigateToStudentsWithFilter}
              onSelectStudentForEditor={(studentId) => {
                setSelectedStudentForEditor(studentId);
                setActiveTab('editor');
              }}
              onOpenAddModal={() => {
                setStudentToEdit(null);
                setIsStudentModalOpen(true);
              }}
              onResetToDemo={handleResetToDemo}
              onClearData={handleClearDemoData}
              onToggleCardGenerated={handleToggleCardGenerated}
            />
          )}

          {activeTab === 'students' && (
            <StudentsView
              students={students}
              schoolSettings={schoolSettings}
              onEditStudent={(student) => {
                setStudentToEdit(student);
                setIsStudentModalOpen(true);
              }}
              onDeleteStudent={handleDeleteStudent}
              onToggleCardGenerated={handleToggleCardGenerated}
              onOpenAddModal={() => {
                setStudentToEdit(null);
                setIsStudentModalOpen(true);
              }}
              onSelectStudentForEditor={(studentId) => {
                setSelectedStudentForEditor(studentId);
                setActiveTab('editor');
              }}
              onNavigate={setActiveTab}
              onBulkGenerate={handleBulkGenerate}
              onBulkDelete={handleBulkDelete}
              onUpdateStudentPhoto={handleUpdateStudentPhoto}
              onUpdateStudentsBulk={handleUpdateStudentsBulk}
              onLogExport={handleLogExport}
              onOpenPromotionModal={() => setIsPromotionModalOpen(true)}
              initialStatusFilter={studentsFilterRequest}
            />
          )}

          {activeTab === 'import' && (
            <div className="preserve-id-card-ui">
            <ExcelImportWizard
              schoolSettings={schoolSettings}
              onImportComplete={handleImportComplete}
              onNavigate={setActiveTab}
              onLogExport={handleLogExport}
            />
            </div>
          )}

          {activeTab === 'templates' && (
            <div className="preserve-id-card-ui">
            <TemplateGalleryView
              schoolSettings={schoolSettings}
              students={students}
              onSetDefaultTemplate={(templateId) => {
                const updated: SchoolSettings = {
                  ...schoolSettings,
                  defaultTemplateId: templateId,
                  defaultOrientation: templateId.startsWith('portrait_')
                    ? 'portrait'
                    : 'landscape',
                };
                handleSaveSettings(updated);
              }}
              onNavigate={setActiveTab}
              onSelectTemplateForEditor={(templateId) => {
                setSelectedTemplateForEditor(templateId);
                setActiveTab('editor');
              }}
            />
            </div>
          )}

          {activeTab === 'editor' && (
            <div className="preserve-id-card-ui">
            <CardEditorView
              students={students}
              schoolSettings={schoolSettings}
              selectedStudentId={selectedStudentForEditor}
              initialTemplateId={selectedTemplateForEditor}
              onUpdateSchoolSettings={handleSaveSettings}
              onUpdateStudentPhotoCrop={handleUpdateStudentPhotoCrop}
              onSaveStudent={handleSaveStudent}
              savedCustomTemplates={customTemplates}
              onSaveCustomTemplate={handleSaveCustomTemplate}
              onDeleteCustomTemplate={handleDeleteCustomTemplate}
              onBackToProjects={() => setActiveTab('dashboard')}
              onNavigate={setActiveTab}
              onLogExport={handleLogExport}
            />
            </div>
          )}

          {activeTab === 'export' && (
            <div className="preserve-id-card-ui">
            <PrintExportView
              students={students}
              schoolSettings={schoolSettings}
              savedCustomTemplates={customTemplates}
              onMarkCardsAsGenerated={handleBulkGenerate}
              onLogExport={handleLogExport}
              onGenerateMissingTokens={() => void handleBackfillMissingTokens()}
              isGeneratingTokens={isBackfillingTokens}
            />
            </div>
          )}

          {activeTab === 'history' && (
            <ExportHistoryView
              history={exportHistory}
              onClearHistory={handleClearExportHistory}
              onNavigate={setActiveTab}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              settings={schoolSettings}
              students={students}
              currentUser={authUser}
              onSaveSettings={handleSaveSettings}
              onRestoreData={handleRestoreData}
              onResetToDemo={handleResetToDemo}
              onLogout={handleLogout}
              onOpenPromotionModal={() => setIsPromotionModalOpen(true)}
            />
          )}
        </main>
      </div>

      <StudentModal
        isOpen={isStudentModalOpen}
        onClose={() => {
          setIsStudentModalOpen(false);
          setStudentToEdit(null);
        }}
        onSave={handleSaveStudent}
        studentToEdit={studentToEdit}
        schoolSettings={schoolSettings}
      />

      <PromotionRolloverModal
        isOpen={isPromotionModalOpen}
        onClose={() => setIsPromotionModalOpen(false)}
        students={students}
        schoolSettings={schoolSettings}
        onApplyRollover={handlePromotionRollover}
      />

      <HelpSupportModal isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
    </div>
  );
}
