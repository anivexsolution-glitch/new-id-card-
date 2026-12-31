import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { User } from 'firebase/auth';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  CardCustomization,
  ExportHistoryRecord,
  SavedCustomTemplate,
  SchoolSettings,
  Student,
} from '../types';
import { DEFAULT_SCHOOL_SETTINGS } from '../constants/initialData';
import { sanitizeStudentPhotoUrl } from './photoUtils';
import {
  ATTENDANCE_QR_VERSION,
  AttendanceResolveResult,
  AttendanceTokenRecord,
  encodeAttendanceQrPayload,
  generateOpaqueAttendanceToken,
  isValidAttendanceToken,
  resolveAttendanceQrWithAdapter,
} from './attendanceQr';

const MAX_DATA_URL_CHARS = 240000;

export function sanitizeDocId(rawId: string, prefix = 'doc'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  return cleaned || `${prefix}_${Date.now()}`;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  const str = typeof val === 'string' ? val : val == null ? fallback : String(val);
  return str.slice(0, maxLen);
}

function stripUndefinedDeep<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (input && typeof input === 'object' && !(input instanceof Timestamp)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return input;
}

/**
 * Compresses oversized base64 image data URLs so every document fits comfortably
 * well below Firestore's 1MB limit while preserving high-DPI CR80 print clarity.
 */
export async function compressImageForFirestore(
  url: string | undefined,
  options: { maxDim?: number; preserveAlpha?: boolean } = {}
): Promise<string> {
  if (!url) return '';
  if (!url.startsWith('data:image/')) {
    return clampStr(url, MAX_DATA_URL_CHARS);
  }
  if (url.length <= MAX_DATA_URL_CHARS) {
    return url;
  }

  const maxDim = options.maxDim ?? 440;
  const preserveAlpha = options.preserveAlpha ?? url.startsWith('data:image/png');

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        let w = img.naturalWidth || img.width || maxDim;
        let h = img.naturalHeight || img.height || maxDim;
        if (w > maxDim || h > maxDim) {
          const ratio = Math.min(maxDim / w, maxDim / h);
          w = Math.max(32, Math.round(w * ratio));
          h = Math.max(32, Math.round(h * ratio));
        }

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(url.slice(0, MAX_DATA_URL_CHARS));
          return;
        }
        if (!preserveAlpha) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
        }
        ctx.drawImage(img, 0, 0, w, h);

        const mime = preserveAlpha ? 'image/webp' : 'image/jpeg';
        let quality = 0.84;
        let out = canvas.toDataURL(mime, quality);
        while (out.length > MAX_DATA_URL_CHARS && quality > 0.35) {
          quality -= 0.12;
          out = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(out.length <= MAX_DATA_URL_CHARS ? out : '');
      } catch {
        resolve('');
      }
    };
    img.onerror = () => resolve('');
    img.src = url;
  });
}

function buildSanitizedSettingsFields(
  uid: string,
  settings: SchoolSettings,
  isDemoMode: boolean
) {
  const safeCustomBrand = settings.customBrandColors
    ? {
        enabled: Boolean(settings.customBrandColors.enabled),
        primary: clampStr(settings.customBrandColors.primary || '#be123c', 24),
        secondary: clampStr(settings.customBrandColors.secondary || '#881337', 24),
        accent: clampStr(settings.customBrandColors.accent || '#fbbf24', 24),
      }
    : undefined;

  const safeVisibleFields: Record<string, boolean> = {
    fatherName: settings.visibleFields?.fatherName !== false,
    motherName: settings.visibleFields?.motherName !== false,
    contactNumber: settings.visibleFields?.contactNumber !== false,
    dob: settings.visibleFields?.dob !== false,
    address: settings.visibleFields?.address !== false,
    conveyance: settings.visibleFields?.conveyance !== false,
    session: settings.visibleFields?.session !== false,
    rollNo: settings.visibleFields?.rollNo !== false,
    classGrade: settings.visibleFields?.classGrade !== false,
    bloodGroup: false,
    principalSignature: settings.visibleFields?.principalSignature !== false,
    logo: settings.visibleFields?.logo !== false,
    schoolAddress: settings.visibleFields?.schoolAddress !== false,
    schoolContact: settings.visibleFields?.schoolContact !== false,
    barcode: settings.visibleFields?.barcode !== false,
  };

  const payload: Record<string, unknown> = {
    ownerId: uid,
    schoolName: clampStr(settings.schoolName || DEFAULT_SCHOOL_SETTINGS.schoolName, 180) || 'My School',
    tagline: clampStr(settings.tagline ?? '', 240),
    schoolCode: clampStr(settings.schoolCode ?? '', 80),
    address: clampStr(settings.address ?? '', 320),
    contactNumber: clampStr(settings.contactNumber ?? '', 80),
    email: clampStr(settings.email ?? '', 254),
    website: clampStr(settings.website ?? '', 254),
    academicSession: clampStr(settings.academicSession || '2025-26', 40),
    logoUrl: clampStr(settings.logoUrl ?? '', 260000),
    principalSignatureUrl: clampStr(settings.principalSignatureUrl ?? '', 260000),
    principalName: clampStr(settings.principalName ?? '', 120),
    defaultTemplateId: clampStr(settings.defaultTemplateId || 'portrait_red_magenta_curved', 64),
    defaultOrientation: settings.defaultOrientation === 'landscape' ? 'landscape' : 'portrait',
    cardDimensions: {
      widthMm: Number(settings.cardDimensions?.widthMm) || 53.98,
      heightMm: Number(settings.cardDimensions?.heightMm) || 85.6,
    },
    visibleFields: safeVisibleFields,
    isDemoMode: Boolean(isDemoMode),
  };

  if (safeCustomBrand) {
    payload.customBrandColors = safeCustomBrand;
  }
  if (settings.defaultCustomization) {
    payload.defaultCustomization = stripUndefinedDeep(settings.defaultCustomization);
  }
  return payload;
}

function buildSanitizedStudentFields(uid: string, student: Student) {
  const safeId = sanitizeDocId(student.id, 'std');
  const payload: Record<string, unknown> = {
    id: safeId,
    ownerId: uid,
    name: clampStr(student.name || 'Unnamed Student', 140) || 'Unnamed Student',
    fatherName: clampStr(student.fatherName ?? '', 140),
    motherName: clampStr(student.motherName ?? '', 140),
    contactNumber: clampStr(student.contactNumber ?? '', 40),
    dob: clampStr(student.dob ?? '', 32),
    address: clampStr(student.address ?? '', 320),
    conveyance: student.conveyance === 'Yes' ? 'Yes' : 'No',
    session: clampStr(student.session ?? '2025-26', 40),
    clientCreatedAt: clampStr(student.createdAt || new Date().toISOString(), 64),
  };

  if (student.rollNo !== undefined) payload.rollNo = clampStr(student.rollNo, 40);
  if (student.classGrade !== undefined) payload.classGrade = clampStr(student.classGrade, 60);
  if (student.bloodGroup !== undefined) payload.bloodGroup = clampStr(student.bloodGroup, 16);
  if (student.photoUrl !== undefined) {
    payload.photoUrl = clampStr(sanitizeStudentPhotoUrl(student.photoUrl) ?? '', 260000);
  }
  if (student.photoCrop) {
    payload.photoCrop = {
      zoom: Number.isFinite(student.photoCrop.zoom) ? student.photoCrop.zoom : 1,
      x: Number.isFinite(student.photoCrop.x) ? student.photoCrop.x : 0,
      y: Number.isFinite(student.photoCrop.y) ? student.photoCrop.y : 0,
    };
  }
  if (student.idCardNumber !== undefined) payload.idCardNumber = clampStr(student.idCardNumber, 64);
  if (student.emergencyContact !== undefined) payload.emergencyContact = clampStr(student.emergencyContact, 40);
  if (student.isCardGenerated !== undefined) payload.isCardGenerated = Boolean(student.isCardGenerated);
  if (student.generatedDate !== undefined) payload.generatedDate = clampStr(student.generatedDate, 32);
  if (isValidAttendanceToken(student.attendanceToken)) {
    payload.attendanceToken = student.attendanceToken;
    payload.attendanceTokenVersion = ATTENDANCE_QR_VERSION;
    payload.attendanceTokenAssignedAt = clampStr(
      student.attendanceTokenAssignedAt || new Date().toISOString(),
      64
    );
  }

  return { safeId, payload };
}

function buildAttendanceTokenDocPayload(
  uid: string,
  studentId: string,
  token: string,
  assignedAt: string
) {
  return {
    token,
    version: ATTENDANCE_QR_VERSION,
    payload: encodeAttendanceQrPayload(token),
    ownerId: uid,
    studentId,
    status: 'active' as const,
    assignedAt: clampStr(assignedAt, 64),
  };
}

function isTokenCollisionError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return msg.includes('already-exists') || msg.includes('already exists') || msg.includes('permission-denied') || msg.includes('permission denied');
}

function hydrateSettingsFromDoc(data: Record<string, unknown>): {
  settings: SchoolSettings;
  isDemoMode: boolean;
} {
  const rawVisible = (data.visibleFields as Partial<SchoolSettings['visibleFields']>) || {};
  const settings: SchoolSettings = {
    ...DEFAULT_SCHOOL_SETTINGS,
    schoolName: (data.schoolName as string) || DEFAULT_SCHOOL_SETTINGS.schoolName,
    tagline: (data.tagline as string) ?? DEFAULT_SCHOOL_SETTINGS.tagline,
    schoolCode: (data.schoolCode as string) ?? DEFAULT_SCHOOL_SETTINGS.schoolCode,
    address: (data.address as string) ?? DEFAULT_SCHOOL_SETTINGS.address,
    contactNumber: (data.contactNumber as string) ?? DEFAULT_SCHOOL_SETTINGS.contactNumber,
    email: (data.email as string) ?? DEFAULT_SCHOOL_SETTINGS.email,
    website: (data.website as string) ?? DEFAULT_SCHOOL_SETTINGS.website,
    academicSession: (data.academicSession as string) || DEFAULT_SCHOOL_SETTINGS.academicSession,
    logoUrl: (data.logoUrl as string) ?? '',
    principalSignatureUrl: (data.principalSignatureUrl as string) ?? '',
    principalName: (data.principalName as string) ?? DEFAULT_SCHOOL_SETTINGS.principalName,
    defaultTemplateId:
      (data.defaultTemplateId as SchoolSettings['defaultTemplateId']) ||
      DEFAULT_SCHOOL_SETTINGS.defaultTemplateId,
    defaultOrientation:
      data.defaultOrientation === 'landscape' ? 'landscape' : 'portrait',
    defaultCustomization: data.defaultCustomization as SchoolSettings['defaultCustomization'],
    cardDimensions:
      (data.cardDimensions as SchoolSettings['cardDimensions']) ||
      DEFAULT_SCHOOL_SETTINGS.cardDimensions,
    customBrandColors:
      (data.customBrandColors as SchoolSettings['customBrandColors']) ||
      DEFAULT_SCHOOL_SETTINGS.customBrandColors,
    visibleFields: {
      ...DEFAULT_SCHOOL_SETTINGS.visibleFields,
      ...rawVisible,
    },
  };
  return { settings, isDemoMode: Boolean(data.isDemoMode) };
}

function hydrateStudentFromDoc(data: Record<string, unknown>): Student {
  return {
    id: String(data.id || ''),
    name: String(data.name || ''),
    fatherName: String(data.fatherName || ''),
    motherName: String(data.motherName || ''),
    contactNumber: String(data.contactNumber || ''),
    dob: String(data.dob || ''),
    address: String(data.address || ''),
    conveyance: data.conveyance === 'Yes' ? 'Yes' : 'No',
    session: String(data.session || ''),
    rollNo: data.rollNo !== undefined ? String(data.rollNo) : undefined,
    classGrade: data.classGrade !== undefined ? String(data.classGrade) : undefined,
    bloodGroup: data.bloodGroup !== undefined ? String(data.bloodGroup) : undefined,
    photoUrl: sanitizeStudentPhotoUrl(
      data.photoUrl != null ? String(data.photoUrl) : undefined
    ),
    photoCrop: data.photoCrop as Student['photoCrop'],
    idCardNumber: data.idCardNumber !== undefined ? String(data.idCardNumber) : undefined,
    emergencyContact: data.emergencyContact !== undefined ? String(data.emergencyContact) : undefined,
    isCardGenerated: typeof data.isCardGenerated === 'boolean' ? data.isCardGenerated : undefined,
    generatedDate:
      data.generatedDate && String(data.generatedDate).trim() !== ''
        ? String(data.generatedDate)
        : undefined,
    attendanceToken: isValidAttendanceToken(data.attendanceToken)
      ? data.attendanceToken
      : undefined,
    attendanceTokenVersion:
      data.attendanceTokenVersion === ATTENDANCE_QR_VERSION
        ? ATTENDANCE_QR_VERSION
        : undefined,
    attendanceTokenAssignedAt:
      data.attendanceTokenAssignedAt && String(data.attendanceTokenAssignedAt).trim() !== ''
        ? String(data.attendanceTokenAssignedAt)
        : undefined,
    createdAt: String(data.clientCreatedAt || new Date().toISOString()),
  };
}

function hydrateTemplateFromDoc(data: Record<string, unknown>): SavedCustomTemplate {
  return {
    id: String(data.id || ''),
    name: String(data.name || 'Untitled Template'),
    baseTemplateId: String(data.baseTemplateId || 'portrait_red_magenta_curved') as SavedCustomTemplate['baseTemplateId'],
    orientation: data.orientation === 'landscape' ? 'landscape' : 'portrait',
    createdAt: String(data.clientCreatedAt || new Date().toISOString()),
    updatedAt: String(data.clientUpdatedAt || new Date().toISOString()),
    customization: (data.customization || {}) as CardCustomization,
  };
}

function hydrateExportFromDoc(data: Record<string, unknown>): ExportHistoryRecord {
  return {
    id: String(data.id || ''),
    timestamp: String(data.timestamp || new Date().toISOString()),
    format: (data.format as ExportHistoryRecord['format']) || 'PNG',
    fileName: String(data.fileName || 'export'),
    cardCount: Number(data.cardCount) || 0,
    templateName: String(data.templateName || ''),
    orientation: data.orientation === 'landscape' ? 'landscape' : 'portrait',
  };
}

/**
 * Ensures the authenticated user's root profile and initial isolated workspace exist in Firestore.
 * Existing users only refresh profile metadata and preserve all existing school/student cloud data.
 */
export async function ensureUserWorkspace(user: User, registeredSchool?: import('../types/saas').SchoolSummaryDoc | null): Promise<void> {
  const uid = user.uid;
  const userPath = `users/${uid}`;
  const settingsPath = `users/${uid}/settings/school`;
  try {
    const userRef = doc(db, 'users', uid);
    const settingsRef = doc(db, 'users', uid, 'settings', 'school');
    const [userSnap, settingsSnap] = await Promise.all([getDoc(userRef), getDoc(settingsRef)]);
    const profilePayload = { uid, email: clampStr(user.email || '', 254), displayName: clampStr(user.displayName || user.email?.split('@')[0] || user.phoneNumber || 'Administrator', 120), ...(user.photoURL ? { photoURL: clampStr(user.photoURL, 1024) } : {}), ...(user.phoneNumber ? { phoneNumber: clampStr(user.phoneNumber, 32) } : {}) };
    if (!settingsSnap.exists() && (!registeredSchool || registeredSchool.schoolId !== uid || registeredSchool.status !== 'active')) throw new Error('An active registered school is required before initializing a workspace.');
    // Registered tenants start with their own branding and an empty roster; never copy the sample school's records or signature.
    // Existing settings, templates, students, photos and QR tokens are left untouched.
    const batch = writeBatch(db);
    if (!userSnap.exists()) batch.set(userRef, { ...profilePayload, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
    else {
      const { uid: _uid, ...profile } = profilePayload;
      batch.update(userRef, { ...profile, updatedAt: serverTimestamp() });
    }
    if (!settingsSnap.exists() && registeredSchool) {
      const now = new Date(); const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear()-1;
      const seedSettings = buildSanitizedSettingsFields(uid, {
        ...DEFAULT_SCHOOL_SETTINGS, schoolName: registeredSchool.schoolName, schoolCode: registeredSchool.schoolCode,
        tagline:'', address:registeredSchool.city, contactNumber:registeredSchool.contactPhone, email:registeredSchool.contactEmail,
        website:'', principalName:'', principalSignatureUrl:'', logoUrl:registeredSchool.logoUrl,
        academicSession:`${year}-${String(year+1).slice(-2)}`,defaultCardValidUntil:`31/03/${year+1}`,
      }, false);
      batch.set(settingsRef, {...seedSettings,createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
    }
    await batch.commit();
  } catch(error) { handleFirestoreError(error,OperationType.WRITE,`${userPath} / ${settingsPath}`); }
}

export interface WorkspaceCallbacks {
  onSettings: (settings: SchoolSettings, isDemoMode: boolean) => void;
  onStudents: (students: Student[]) => void;
  onTemplates: (templates: SavedCustomTemplate[]) => void;
  onExportHistory: (history: ExportHistoryRecord[]) => void;
}

/**
 * Attaches real-time Firestore listeners scoped strictly to the signed-in user's UID.
 */
export function subscribeUserWorkspace(uid: string, callbacks: WorkspaceCallbacks): () => void {
  const settingsQ = query(
    collection(db, 'users', uid, 'settings'),
    where('ownerId', '==', uid)
  );
  const studentsQ = query(
    collection(db, 'users', uid, 'students'),
    where('ownerId', '==', uid)
  );
  const templatesQ = query(
    collection(db, 'users', uid, 'customTemplates'),
    where('ownerId', '==', uid)
  );
  const historyQ = query(
    collection(db, 'users', uid, 'exportHistory'),
    where('ownerId', '==', uid)
  );

  const unsubSettings = onSnapshot(
    settingsQ,
    (snap) => {
      const schoolDoc = snap.docs.find((d) => d.id === 'school') || snap.docs[0];
      if (schoolDoc) {
        const { settings, isDemoMode } = hydrateSettingsFromDoc(schoolDoc.data());
        callbacks.onSettings(settings, isDemoMode);
      }
    },
    (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/settings`)
  );

  const unsubStudents = onSnapshot(
    studentsQ,
    (snap) => {
      const list = snap.docs
        .map((d) => hydrateStudentFromDoc(d.data()))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      callbacks.onStudents(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/students`)
  );

  const unsubTemplates = onSnapshot(
    templatesQ,
    (snap) => {
      const list = snap.docs
        .map((d) => hydrateTemplateFromDoc(d.data()))
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      callbacks.onTemplates(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/customTemplates`)
  );

  const unsubHistory = onSnapshot(
    historyQ,
    (snap) => {
      const list = snap.docs
        .map((d) => hydrateExportFromDoc(d.data()))
        .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
      callbacks.onExportHistory(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/exportHistory`)
  );

  return () => {
    unsubSettings();
    unsubStudents();
    unsubTemplates();
    unsubHistory();
  };
}

/**
 * One-shot fetch of school branding settings for the Module Selector shell
 * without mounting real-time listeners for ID Maker or Attendance modules.
 */
export async function fetchSchoolSettingsOnce(
  uid: string
): Promise<{ settings: SchoolSettings; isDemoMode: boolean } | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'settings', 'school'));
    if (!snap.exists()) return null;
    return hydrateSettingsFromDoc(snap.data());
  } catch {
    return null;
  }
}

/**
 * Lightweight student-list listener mounted ONLY while the Student Attendance module
 * is active, avoiding unnecessary ID Maker template or export-history listeners.
 */
export function subscribeSchoolStudentsOnly(
  uid: string,
  onStudents: (students: Student[]) => void
): () => void {
  const studentsQ = query(
    collection(db, 'users', uid, 'students'),
    where('ownerId', '==', uid)
  );
  return onSnapshot(
    studentsQ,
    (snap) => {
      const list = snap.docs
        .map((d) => hydrateStudentFromDoc(d.data()))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onStudents(list);
    },
    (error) => handleFirestoreError(error, OperationType.LIST, `users/${uid}/students`)
  );
}

export async function saveUserSettingsCloud(
  uid: string,
  settings: SchoolSettings,
  isDemoMode: boolean
): Promise<void> {
  const path = `users/${uid}/settings/school`;
  try {
    const cleanLogo = await compressImageForFirestore(settings.logoUrl, {
      maxDim: 340,
      preserveAlpha: true,
    });
    const cleanSig = await compressImageForFirestore(settings.principalSignatureUrl, {
      maxDim: 380,
      preserveAlpha: true,
    });
    const fields = buildSanitizedSettingsFields(
      uid,
      {
        ...settings,
        logoUrl: cleanLogo,
        principalSignatureUrl: cleanSig,
      },
      isDemoMode
    );

    const ref = doc(db, 'users', uid, 'settings', 'school');
    const existing = await getDoc(ref);
    if (existing.exists()) {
      const { ownerId: _o, ...updateFields } = fields;
      await updateDoc(ref, {
        ...updateFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateDemoModeCloud(uid: string, isDemoMode: boolean): Promise<void> {
  const path = `users/${uid}/settings/school`;
  try {
    const ref = doc(db, 'users', uid, 'settings', 'school');
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        isDemoMode: Boolean(isDemoMode),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function upsertStudentCloud(uid: string, student: Student): Promise<void> {
  const validPhoto = sanitizeStudentPhotoUrl(student.photoUrl);
  const cleanPhoto = validPhoto
    ? await compressImageForFirestore(validPhoto, { maxDim: 420, preserveAlpha: false })
    : undefined;
  const safeId = sanitizeDocId(student.id, 'std');
  const path = `users/${uid}/students/${safeId}`;
  try {
    const ref = doc(db, 'users', uid, 'students', safeId);
    const existingSnap = await getDoc(ref);
    const existingData = existingSnap.exists() ? (existingSnap.data() as Record<string, unknown>) : null;
    const existingToken =
      existingData && isValidAttendanceToken(existingData.attendanceToken)
        ? existingData.attendanceToken
        : undefined;
    const existingAssignedAt =
      existingData && typeof existingData.attendanceTokenAssignedAt === 'string' && existingData.attendanceTokenAssignedAt.trim()
        ? existingData.attendanceTokenAssignedAt
        : undefined;

    if (existingSnap.exists() && existingToken) {
      // Strictly reuse existing persisted token on edits / reprints — never rotate or overwrite
      const { payload } = buildSanitizedStudentFields(uid, {
        ...student,
        id: safeId,
        photoUrl: cleanPhoto,
        attendanceToken: existingToken,
        attendanceTokenVersion: ATTENDANCE_QR_VERSION,
        attendanceTokenAssignedAt: existingAssignedAt || new Date().toISOString(),
      });
      const { id: _i, ownerId: _o, clientCreatedAt: _c, ...updateFields } = payload;
      await updateDoc(ref, {
        ...updateFields,
        updatedAt: serverTimestamp(),
      });
      await ensureAttendanceTokenIndexDoc(
        uid,
        safeId,
        existingToken,
        existingAssignedAt || new Date().toISOString()
      );
      return;
    }

    // New student or legacy student without a token yet: assign collision-free token atomically
    const preferredToken = isValidAttendanceToken(student.attendanceToken)
      ? student.attendanceToken
      : undefined;
    const assignedAt = student.attendanceTokenAssignedAt || new Date().toISOString();
    const maxAttempts = 6;
    let lastError: unknown = null;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      const candidateToken =
        attempt === 1 && preferredToken ? preferredToken : generateOpaqueAttendanceToken();
      const { payload } = buildSanitizedStudentFields(uid, {
        ...student,
        id: safeId,
        photoUrl: cleanPhoto,
        attendanceToken: candidateToken,
        attendanceTokenVersion: ATTENDANCE_QR_VERSION,
        attendanceTokenAssignedAt: assignedAt,
      });

      const batch = writeBatch(db);
      if (existingSnap.exists()) {
        const { id: _i, ownerId: _o, clientCreatedAt: _c, ...updateFields } = payload;
        batch.update(ref, {
          ...updateFields,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      batch.set(doc(db, 'attendanceTokens', candidateToken), {
        ...buildAttendanceTokenDocPayload(uid, safeId, candidateToken, assignedAt),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
        return;
      } catch (err) {
        lastError = err;
        if (!isTokenCollisionError(err) || attempt === maxAttempts) {
          throw err;
        }
      }
    }

    throw lastError || new Error('Failed to persist student with unique attendance token.');
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStudentCloud(uid: string, studentId: string): Promise<void> {
  const safeId = sanitizeDocId(studentId, 'std');
  const path = `users/${uid}/students/${safeId}`;
  try {
    const studentRef = doc(db, 'users', uid, 'students', safeId);
    const snap = await getDoc(studentRef);
    const batch = writeBatch(db);
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      if (isValidAttendanceToken(data.attendanceToken)) {
        batch.delete(doc(db, 'attendanceTokens', data.attendanceToken));
      }
    }
    batch.delete(studentRef);
    const rosterRef = doc(db, 'users', uid, 'teacherRoster', safeId);
    const rosterSnap = await getDoc(rosterRef);
    if (rosterSnap.exists()) {
      batch.delete(rosterRef);
    }
    if (snap.exists()) {
      const data = snap.data() as Record<string, unknown>;
      if (isValidAttendanceToken(data.attendanceToken)) {
        const mirrorRef = doc(db, 'teacherQrTokens', data.attendanceToken);
        const mirrorSnap = await getDoc(mirrorRef);
        if (mirrorSnap.exists()) {
          batch.delete(mirrorRef);
        }
      }
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteStudentsBatchCloud(uid: string, studentIds: string[]): Promise<void> {
  const path = `users/${uid}/students`;
  try {
    const chunkSize = 180;
    for (let i = 0; i < studentIds.length; i += chunkSize) {
      const slice = studentIds.slice(i, i + chunkSize);
      const snaps = await Promise.all(
        slice.map((rawId) => getDoc(doc(db, 'users', uid, 'students', sanitizeDocId(rawId, 'std'))))
      );
      const rosterSnaps = await Promise.all(
        slice.map((rawId) => getDoc(doc(db, 'users', uid, 'teacherRoster', sanitizeDocId(rawId, 'std'))))
      );
      const batch = writeBatch(db);
      for (let j = 0; j < slice.length; j++) {
        const safeId = sanitizeDocId(slice[j], 'std');
        const snap = snaps[j];
        if (snap.exists()) {
          const data = snap.data() as Record<string, unknown>;
          if (isValidAttendanceToken(data.attendanceToken)) {
            batch.delete(doc(db, 'attendanceTokens', data.attendanceToken));
            const mirrorRef = doc(db, 'teacherQrTokens', data.attendanceToken);
            const mirrorSnap = await getDoc(mirrorRef);
            if (mirrorSnap.exists()) {
              batch.delete(mirrorRef);
            }
          }
        }
        batch.delete(doc(db, 'users', uid, 'students', safeId));
        if (rosterSnaps[j].exists()) {
          batch.delete(doc(db, 'users', uid, 'teacherRoster', safeId));
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function toggleStudentCardStatusCloud(
  uid: string,
  studentId: string,
  isCardGenerated: boolean,
  generatedDate?: string
): Promise<void> {
  const safeId = sanitizeDocId(studentId, 'std');
  const path = `users/${uid}/students/${safeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'students', safeId), {
      isCardGenerated: Boolean(isCardGenerated),
      generatedDate: generatedDate ? clampStr(generatedDate, 32) : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function bulkMarkGeneratedCloud(
  uid: string,
  studentIds: string[],
  generatedDate: string
): Promise<void> {
  const path = `users/${uid}/students`;
  try {
    const chunkSize = 400;
    for (let i = 0; i < studentIds.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const rawId of studentIds.slice(i, i + chunkSize)) {
        const safeId = sanitizeDocId(rawId, 'std');
        batch.update(doc(db, 'users', uid, 'students', safeId), {
          isCardGenerated: true,
          generatedDate: clampStr(generatedDate, 32),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface StudentRolloverPatch {
  id: string;
  classGrade?: string;
  session: string;
  isCardGenerated: boolean;
  generatedDate: string;
}

export async function promoteStudentsRolloverCloud(
  uid: string,
  updates: StudentRolloverPatch[],
  removeIds: string[],
  nextSettings: SchoolSettings | null,
  isDemoMode: boolean
): Promise<void> {
  const path = `users/${uid}/students`;
  try {
    type BatchOp =
      | { type: 'update'; id: string; data: Record<string, unknown> }
      | { type: 'delete'; id: string };

    const ops: BatchOp[] = [
      ...updates.map((u) => {
        const data: Record<string, unknown> = {
          session: clampStr(u.session, 40),
          isCardGenerated: Boolean(u.isCardGenerated),
          generatedDate: clampStr(u.generatedDate, 32),
          updatedAt: serverTimestamp(),
        };
        if (u.classGrade !== undefined) {
          data.classGrade = clampStr(u.classGrade, 60);
        }
        return {
          type: 'update' as const,
          id: sanitizeDocId(u.id, 'std'),
          data,
        };
      }),
      ...removeIds.map((rawId) => ({
        type: 'delete' as const,
        id: sanitizeDocId(rawId, 'std'),
      })),
    ];

    const chunkSize = 400;
    for (let i = 0; i < ops.length; i += chunkSize) {
      const batch = writeBatch(db);
      for (const op of ops.slice(i, i + chunkSize)) {
        const ref = doc(db, 'users', uid, 'students', op.id);
        if (op.type === 'update') {
          batch.update(ref, op.data);
        } else {
          batch.delete(ref);
        }
      }
      await batch.commit();
    }

    if (nextSettings) {
      await saveUserSettingsCloud(uid, nextSettings, isDemoMode);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncStudentsBulkCloud(
  uid: string,
  nextStudents: Student[],
  mode: 'append' | 'replace',
  existingIdsToDelete: string[] = []
): Promise<void> {
  const path = `users/${uid}/students`;
  try {
    if (mode === 'replace' && existingIdsToDelete.length > 0) {
      await deleteStudentsBatchCloud(uid, existingIdsToDelete);
    }

    const seenBatchTokens = new Set<string>();
    const prepared = await Promise.all(
      nextStudents.map(async (student) => {
        const validPhoto = sanitizeStudentPhotoUrl(student.photoUrl);
        const cleanPhoto = validPhoto
          ? await compressImageForFirestore(validPhoto, { maxDim: 420, preserveAlpha: false })
          : undefined;
        let token = isValidAttendanceToken(student.attendanceToken)
          ? student.attendanceToken
          : undefined;
        if (!token || seenBatchTokens.has(token)) {
          do {
            token = generateOpaqueAttendanceToken();
          } while (seenBatchTokens.has(token));
        }
        seenBatchTokens.add(token);
        const assignedAt = student.attendanceTokenAssignedAt || new Date().toISOString();
        const built = buildSanitizedStudentFields(uid, {
          ...student,
          photoUrl: cleanPhoto,
          attendanceToken: token,
          attendanceTokenVersion: ATTENDANCE_QR_VERSION,
          attendanceTokenAssignedAt: assignedAt,
        });
        return { ...built, token, assignedAt };
      })
    );

    const chunkSize = 180; // 2 writes per new student (student + token mapping) stays well under 500 ops
    for (let i = 0; i < prepared.length; i += chunkSize) {
      const batch = writeBatch(db);
      const slice = prepared.slice(i, i + chunkSize);
      for (const { safeId, payload, token, assignedAt } of slice) {
        const ref = doc(db, 'users', uid, 'students', safeId);
        if (mode === 'replace') {
          batch.set(ref, {
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'attendanceTokens', token), {
            ...buildAttendanceTokenDocPayload(uid, safeId, token, assignedAt),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else {
          // Check whether student doc exists so update preserves immutable createdAt & attendanceToken
          const snap = await getDoc(ref);
          if (snap.exists()) {
            const existingData = snap.data() as Record<string, unknown>;
            const existingToken = isValidAttendanceToken(existingData.attendanceToken)
              ? existingData.attendanceToken
              : undefined;
            const { id: _i, ownerId: _o, clientCreatedAt: _c, ...updateFields } = payload;
            if (existingToken) {
              updateFields.attendanceToken = existingToken;
              updateFields.attendanceTokenVersion = ATTENDANCE_QR_VERSION;
              updateFields.attendanceTokenAssignedAt =
                typeof existingData.attendanceTokenAssignedAt === 'string' &&
                existingData.attendanceTokenAssignedAt.trim()
                  ? existingData.attendanceTokenAssignedAt
                  : assignedAt;
            } else {
              batch.set(doc(db, 'attendanceTokens', token), {
                ...buildAttendanceTokenDocPayload(uid, safeId, token, assignedAt),
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
            }
            batch.update(ref, {
              ...updateFields,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(ref, {
              ...payload,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            batch.set(doc(db, 'attendanceTokens', token), {
              ...buildAttendanceTokenDocPayload(uid, safeId, token, assignedAt),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveCustomTemplateCloud(
  uid: string,
  template: SavedCustomTemplate
): Promise<void> {
  const safeId = sanitizeDocId(template.id, 'tpl');
  const path = `users/${uid}/customTemplates/${safeId}`;
  try {
    const ref = doc(db, 'users', uid, 'customTemplates', safeId);
    const existing = await getDoc(ref);
    const cleanCustomization = stripUndefinedDeep(template.customization || {});

    if (existing.exists()) {
      await updateDoc(ref, {
        name: clampStr(template.name, 120),
        baseTemplateId: clampStr(template.baseTemplateId, 64),
        orientation: template.orientation === 'landscape' ? 'landscape' : 'portrait',
        clientUpdatedAt: clampStr(template.updatedAt || new Date().toISOString(), 64),
        customization: cleanCustomization,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: safeId,
        ownerId: uid,
        name: clampStr(template.name, 120),
        baseTemplateId: clampStr(template.baseTemplateId, 64),
        orientation: template.orientation === 'landscape' ? 'landscape' : 'portrait',
        clientCreatedAt: clampStr(template.createdAt || new Date().toISOString(), 64),
        clientUpdatedAt: clampStr(template.updatedAt || new Date().toISOString(), 64),
        customization: cleanCustomization,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCustomTemplateCloud(uid: string, templateId: string): Promise<void> {
  const safeId = sanitizeDocId(templateId, 'tpl');
  const path = `users/${uid}/customTemplates/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customTemplates', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function appendExportHistoryCloud(
  uid: string,
  entry: Omit<ExportHistoryRecord, 'id' | 'timestamp'>
): Promise<void> {
  const safeId = sanitizeDocId(`exp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, 'exp');
  const path = `users/${uid}/exportHistory/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'exportHistory', safeId), {
      id: safeId,
      ownerId: uid,
      timestamp: new Date().toISOString(),
      format: entry.format,
      fileName: clampStr(entry.fileName || 'export', 180),
      cardCount: Math.max(0, Math.round(Number(entry.cardCount) || 0)),
      templateName: clampStr(entry.templateName || '', 120),
      orientation: entry.orientation === 'landscape' ? 'landscape' : 'portrait',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearExportHistoryCloud(uid: string): Promise<void> {
  const path = `users/${uid}/exportHistory`;
  try {
    const q = query(collection(db, 'users', uid, 'exportHistory'), where('ownerId', '==', uid));
    const snap = await getDocs(q);
    if (snap.empty) return;
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Authorized resolver contract backed by Firestore /attendanceTokens/{token}.
 * Strictly requires an authenticated verified caller whose UID matches ownerId.
 * Returns only opaque routing metadata ({ studentId, ownerId }) — no attendance logging.
 */
export async function resolveAttendanceTokenAuthorized(
  rawPayload: string,
  callerUid: string | null | undefined
): Promise<AttendanceResolveResult> {
  return resolveAttendanceQrWithAdapter(
    { rawPayload, callerUid },
    {
      async getTokenRecord(token: string): Promise<AttendanceTokenRecord | null> {
        const snap = await getDoc(doc(db, 'attendanceTokens', token));
        if (!snap.exists()) return null;
        const data = snap.data() as Record<string, unknown>;
        return {
          token: String(data.token || ''),
          version: ATTENDANCE_QR_VERSION,
          payload: String(data.payload || ''),
          ownerId: String(data.ownerId || ''),
          studentId: String(data.studentId || ''),
          status: data.status === 'revoked' ? 'revoked' : 'active',
          assignedAt: String(data.assignedAt || ''),
        };
      },
    }
  );
}

/**
 * Safely and idempotently assigns unique CSPRNG attendance QR tokens ONLY to existing
 * student records owned by `uid` that do not already have a valid persisted token.
 * Never rotates, overwrites, or alters any existing token or student profile field.
 */
export async function assignMissingAttendanceTokensCloud(
  uid: string,
  students: ReadonlyArray<Student>
): Promise<{ assignedCount: number; updatedStudents: Student[] }> {
  const path = `users/${uid}/students`;
  const missing = students.filter((s) => !isValidAttendanceToken(s.attendanceToken));
  if (missing.length === 0) {
    return { assignedCount: 0, updatedStudents: [...students] };
  }

  const usedTokens = new Set<string>(
    students
      .map((s) => s.attendanceToken)
      .filter((t): t is string => isValidAttendanceToken(t))
  );

  const resolvedMap = new Map<string, { token: string; assignedAt: string }>();
  let assignedCount = 0;

  try {
    const chunkSize = 150; // 2 writes per student stays well under Firestore 500-op batch limit
    for (let i = 0; i < missing.length; i += chunkSize) {
      const slice = missing.slice(i, i + chunkSize);
      const pendingItems: Array<{ safeId: string; studentId: string; assignedAt: string }> = [];

      // Re-read each candidate once to avoid overwriting a token set concurrently on another tab/device
      const snaps = await Promise.all(
        slice.map((s) => getDoc(doc(db, 'users', uid, 'students', sanitizeDocId(s.id, 'std'))))
      );

      for (let j = 0; j < slice.length; j++) {
        const student = slice[j];
        const snap = snaps[j];
        if (!snap.exists()) continue;

        const data = snap.data() as Record<string, unknown>;
        if (isValidAttendanceToken(data.attendanceToken)) {
          const existingToken = data.attendanceToken;
          const existingAssignedAt =
            typeof data.attendanceTokenAssignedAt === 'string' &&
            data.attendanceTokenAssignedAt.trim()
              ? data.attendanceTokenAssignedAt
              : new Date().toISOString();
          usedTokens.add(existingToken);
          resolvedMap.set(student.id, {
            token: existingToken,
            assignedAt: existingAssignedAt,
          });
          continue;
        }

        pendingItems.push({
          safeId: sanitizeDocId(student.id, 'std'),
          studentId: student.id,
          assignedAt: new Date().toISOString(),
        });
      }

      if (pendingItems.length === 0) continue;

      const commitStudentToken = async (item: { safeId: string; studentId: string; assignedAt: string }) => {
        const maxAttempts = 5;
        let lastError: unknown = null;
        for (let attempt = 1; attempt <= maxAttempts; attempt++) {
          let token: string;
          do {
            token = generateOpaqueAttendanceToken();
          } while (usedTokens.has(token));
          usedTokens.add(token);

          const batch = writeBatch(db);
          batch.update(doc(db, 'users', uid, 'students', item.safeId), {
            attendanceToken: token,
            attendanceTokenVersion: ATTENDANCE_QR_VERSION,
            attendanceTokenAssignedAt: item.assignedAt,
            updatedAt: serverTimestamp(),
          });
          batch.set(doc(db, 'attendanceTokens', token), {
            ...buildAttendanceTokenDocPayload(uid, item.safeId, token, item.assignedAt),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          try {
            await batch.commit();
            resolvedMap.set(item.studentId, { token, assignedAt: item.assignedAt });
            assignedCount += 1;
            return;
          } catch (err) {
            lastError = err;
            usedTokens.delete(token);
            if (!isTokenCollisionError(err) || attempt === maxAttempts) {
              throw err;
            }
          }
        }
        throw lastError || new Error('Failed to assign attendance token.');
      };

      // Commit per student so one legacy/invalid record cannot block the rest of the roster.
      const failures: unknown[] = [];
      for (const item of pendingItems) {
        try {
          await commitStudentToken(item);
        } catch (err) {
          failures.push(err);
        }
      }
      if (failures.length > 0 && assignedCount === 0) {
        throw failures[0];
      }
      if (failures.length > 0) {
        console.warn(`Attendance token backfill skipped ${failures.length} student record(s).`, failures[0]);
      }
    }

    const updatedStudents = students.map((s) => {
      const assigned = resolvedMap.get(s.id);
      if (!assigned) return s;
      return {
        ...s,
        attendanceToken: assigned.token,
        attendanceTokenVersion: ATTENDANCE_QR_VERSION,
        attendanceTokenAssignedAt: assigned.assignedAt,
      };
    });

    return { assignedCount, updatedStudents };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function ensureAttendanceTokenIndexForStudent(
  uid: string,
  studentId: string,
  token: string,
  assignedAt: string
): Promise<void> {
  await ensureAttendanceTokenIndexDoc(uid, studentId, token, assignedAt);
}

async function ensureAttendanceTokenIndexDoc(
  uid: string,
  studentId: string,
  token: string,
  assignedAt: string
): Promise<void> {
  const tokenRef = doc(db, 'attendanceTokens', token);
  const existing = await getDoc(tokenRef);
  if (existing.exists()) return;
  await setDoc(tokenRef, {
    ...buildAttendanceTokenDocPayload(uid, studentId, token, assignedAt),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Rebuilds missing `/attendanceTokens/{token}` lookup rows for students who already
 * have a persisted card token. Scanning reads this index; printed cards only need
 * the token stored on the student record, so a missing index made valid QR scans fail.
 */
export async function repairAttendanceTokenIndexesCloud(
  uid: string,
  students: ReadonlyArray<Student>
): Promise<{ repairedCount: number }> {
  const path = `attendanceTokens`;
  let repairedCount = 0;
  try {
    const candidates = students.filter((student) => isValidAttendanceToken(student.attendanceToken));
    const CHUNK = 20;
    for (let i = 0; i < candidates.length; i += CHUNK) {
      const slice = candidates.slice(i, i + CHUNK);
      const snaps = await Promise.all(
        slice.map((student) => getDoc(doc(db, 'attendanceTokens', student.attendanceToken as string)))
      );
      await Promise.all(
        slice.map(async (student, index) => {
          if (snaps[index].exists()) return;
          const safeId = sanitizeDocId(student.id, 'std');
          await ensureAttendanceTokenIndexDoc(
            uid,
            safeId,
            student.attendanceToken as string,
            student.attendanceTokenAssignedAt || new Date().toISOString()
          );
          repairedCount += 1;
        })
      );
    }
    return { repairedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

