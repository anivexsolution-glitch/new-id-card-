import { Student } from '../types';
import {
  ATTENDANCE_QR_VERSION,
  AttendanceTokenRecord,
  encodeAttendanceQrPayload,
  generateUniqueAttendanceToken,
  isValidAttendanceToken,
} from './attendanceQr';

/**
 * Safe, idempotent, dry-run-by-default migration/backfill helper for assigning
 * unique opaque attendance QR tokens to existing student records.
 *
 * IMPORTANT:
 * - This module MUST NOT be executed automatically against production data.
 * - Existing valid tokens are ALWAYS preserved (never rotated or overwritten).
 * - Collision checks run against both the existing batch and the backing store.
 */

export interface TokenBackfillStore {
  tokenExists(token: string): Promise<boolean> | boolean;
  commitStudentToken(assignment: {
    ownerId: string;
    studentId: string;
    record: AttendanceTokenRecord;
  }): Promise<void>;
}

export interface TokenBackfillItemResult {
  studentId: string;
  action: 'skipped_existing' | 'planned' | 'assigned';
  token: string;
  version: typeof ATTENDANCE_QR_VERSION;
  assignedAt: string;
}

export interface TokenBackfillReport {
  ownerId: string;
  dryRun: boolean;
  totalStudents: number;
  skippedExisting: number;
  plannedOrAssigned: number;
  collisionsDetected: number;
  items: TokenBackfillItemResult[];
}

export interface TokenBackfillOptions {
  /** Defaults to true (read-only simulation). Must explicitly pass false to write. */
  dryRun?: boolean;
  /** Optional deterministic clock override for repeatable tests. */
  nowIso?: string;
  /** Optional custom token generator override (used for collision tests only). */
  generateToken?: () => string;
  /** Max collision retry attempts per student. */
  maxRetries?: number;
}

/**
 * Safely plans or applies idempotent attendance token backfill for a tenant's students.
 * Never mutates the input student array.
 */
export async function runAttendanceTokenBackfill(
  ownerId: string,
  students: ReadonlyArray<Student>,
  store: TokenBackfillStore,
  options: TokenBackfillOptions = {}
): Promise<TokenBackfillReport> {
  const cleanOwnerId = (ownerId || '').trim();
  if (!cleanOwnerId) {
    throw new Error('ownerId (school tenant UID) is required for attendance token backfill.');
  }

  const dryRun = options.dryRun !== false; // Strict default: dry-run
  const nowIso = options.nowIso || new Date().toISOString();
  const maxRetries = options.maxRetries ?? 8;

  const seenTokens = new Set<string>();
  let collisionsDetected = 0;

  // Register already-assigned valid tokens so newly generated tokens cannot collide with them
  for (const s of students) {
    if (isValidAttendanceToken(s.attendanceToken)) {
      if (seenTokens.has(s.attendanceToken)) {
        throw new Error(
          `Duplicate existing attendanceToken detected across students (studentId=${s.id}). Abort backfill and resolve manually.`
        );
      }
      seenTokens.add(s.attendanceToken);
    }
  }

  const items: TokenBackfillItemResult[] = [];
  let skippedExisting = 0;
  let plannedOrAssigned = 0;

  const existsWithTracking = async (candidate: string): Promise<boolean> => {
    if (seenTokens.has(candidate)) {
      collisionsDetected += 1;
      return true;
    }
    const inStore = await store.tokenExists(candidate);
    if (inStore) {
      collisionsDetected += 1;
      return true;
    }
    return false;
  };

  for (const student of students) {
    if (isValidAttendanceToken(student.attendanceToken)) {
      skippedExisting += 1;
      items.push({
        studentId: student.id,
        action: 'skipped_existing',
        token: student.attendanceToken,
        version: ATTENDANCE_QR_VERSION,
        assignedAt: student.attendanceTokenAssignedAt || nowIso,
      });
      continue;
    }

    let allocatedToken: string;
    if (options.generateToken) {
      allocatedToken = '';
      for (let attempt = 1; attempt <= maxRetries; attempt++) {
        const candidate = options.generateToken();
        if (!isValidAttendanceToken(candidate)) {
          throw new Error('Token generator returned an invalid token format.');
        }
        const collides = await existsWithTracking(candidate);
        if (!collides) {
          allocatedToken = candidate;
          break;
        }
      }
      if (!allocatedToken) {
        throw new Error(
          `Failed to allocate collision-free token for student ${student.id} after ${maxRetries} attempts.`
        );
      }
    } else {
      allocatedToken = await generateUniqueAttendanceToken(existsWithTracking, maxRetries);
    }

    seenTokens.add(allocatedToken);

    const record: AttendanceTokenRecord = {
      token: allocatedToken,
      version: ATTENDANCE_QR_VERSION,
      payload: encodeAttendanceQrPayload(allocatedToken),
      ownerId: cleanOwnerId,
      studentId: student.id,
      status: 'active',
      assignedAt: nowIso,
    };

    if (!dryRun) {
      await store.commitStudentToken({
        ownerId: cleanOwnerId,
        studentId: student.id,
        record,
      });
    }

    plannedOrAssigned += 1;
    items.push({
      studentId: student.id,
      action: dryRun ? 'planned' : 'assigned',
      token: allocatedToken,
      version: ATTENDANCE_QR_VERSION,
      assignedAt: nowIso,
    });
  }

  return {
    ownerId: cleanOwnerId,
    dryRun,
    totalStudents: students.length,
    skippedExisting,
    plannedOrAssigned,
    collisionsDetected,
    items,
  };
}
