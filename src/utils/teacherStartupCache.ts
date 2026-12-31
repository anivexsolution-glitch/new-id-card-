import type {
  AttendanceRecord,
  AttendanceSession,
  ClassTeacherAssignment,
  TeacherDirectoryEntry,
  TeacherMembership,
  TeacherRosterEntry,
  TeacherScheduleDoc,
} from '../types/attendance';

const CACHE_PREFIX = 'scholarcard.teacher.workspace.v1.';

export interface TeacherStartupCache {
  uid: string;
  ownerId: string;
  schoolName: string;
  directory: TeacherDirectoryEntry | null;
  membership: TeacherMembership | null;
  schedule: TeacherScheduleDoc | null;
  assignments: ClassTeacherAssignment[];
  roster: TeacherRosterEntry[];
  sessions: AttendanceSession[];
  records: AttendanceRecord[];
  savedAt: number;
}

function cacheKey(uid: string): string {
  return CACHE_PREFIX + uid;
}

export function readTeacherStartupCache(uid: string): TeacherStartupCache | null {
  if (!uid) return null;
  try {
    const raw = localStorage.getItem(cacheKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as TeacherStartupCache;
    if (!parsed || parsed.uid !== uid || !parsed.ownerId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeTeacherStartupCache(cache: TeacherStartupCache): void {
  if (!cache.uid || !cache.ownerId) return;
  try {
    localStorage.setItem(
      cacheKey(cache.uid),
      JSON.stringify({
        ...cache,
        roster: cache.roster.slice(0, 500),
        records: cache.records.slice(0, 1500),
        sessions: cache.sessions.slice(0, 200),
        savedAt: Date.now(),
      })
    );
  } catch {
    // Best-effort cache for faster Teacher App startup.
  }
}

export function clearTeacherStartupCache(uid?: string): void {
  try {
    if (uid) {
      localStorage.removeItem(cacheKey(uid));
      return;
    }
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const key = localStorage.key(i);
      if (key && key.startsWith(CACHE_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  } catch {
    // ignore storage errors
  }
}
