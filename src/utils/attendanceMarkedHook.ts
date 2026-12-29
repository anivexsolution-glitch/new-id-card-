import type { AttendanceScanResultOk } from '../types/attendance';
import type { Student } from '../types';

/**
 * Payload exposed after a successful QR attendance mark.
 * A future WhatsApp sender can subscribe here without changing scan/decode/persist logic.
 * This module never calls an external messaging API.
 */
export interface AttendanceQrMarkedEvent {
  ownerId: string;
  studentId: string;
  studentName: string;
  classKey: string;
  classGrade: string;
  section: string;
  mobileNumber: string;
  status: 'present' | 'late';
  dateKey: string;
  markedAtIso: string;
  markedTimeLocal: string;
  source: 'qr_camera' | 'qr_usb' | 'qr_image' | 'qr_manual';
  recordId: string;
}

export type AttendanceQrMarkedHook = (
  event: AttendanceQrMarkedEvent
) => void | Promise<void>;

const hooks = new Set<AttendanceQrMarkedHook>();

export function registerAttendanceQrMarkedHook(hook: AttendanceQrMarkedHook): () => void {
  hooks.add(hook);
  return () => {
    hooks.delete(hook);
  };
}

export function buildAttendanceQrMarkedEvent(params: {
  ownerId: string;
  result: AttendanceScanResultOk;
  student?: Pick<Student, 'contactNumber' | 'classGrade' | 'name'> | null;
}): AttendanceQrMarkedEvent {
  const { result } = params;
  return {
    ownerId: params.ownerId,
    studentId: result.student.id,
    studentName: params.student?.name || result.student.name,
    classKey: result.record.classKey,
    classGrade: params.student?.classGrade || result.student.classGrade,
    section: result.student.section,
    mobileNumber: String(params.student?.contactNumber || '').trim(),
    status: result.status,
    dateKey: result.record.dateKey,
    markedAtIso: result.record.markedAtIso,
    markedTimeLocal: result.record.markedTimeLocal,
    source: result.record.source as AttendanceQrMarkedEvent['source'],
    recordId: result.record.id,
  };
}

export async function emitAttendanceQrMarked(event: AttendanceQrMarkedEvent): Promise<void> {
  for (const hook of hooks) {
    try {
      await hook(event);
    } catch (err) {
      console.warn('Attendance QR marked hook failed:', err);
    }
  }
}
