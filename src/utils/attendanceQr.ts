import QRCode from 'qrcode';

/**
 * Shared Attendance QR Protocol Constants
 * Format: ANIVEX:ATTENDANCE:1:<opaque_token>
 *
 * Security invariants:
 * - Zero PII (no name, parent, phone, DOB, address, or public URL).
 * - Cryptographically random opaque token (>= 256 bits entropy, 32 bytes Base64URL = 43 chars).
 * - Versioned prefix enables safe future protocol evolution without breaking issued cards.
 * - Strict tenant isolation is enforced during authorized database resolution.
 */
export const ATTENDANCE_QR_PREFIX = 'ANIVEX';
export const ATTENDANCE_QR_DOMAIN = 'ATTENDANCE';
export const ATTENDANCE_QR_VERSION = 1 as const;
export const ATTENDANCE_TOKEN_BYTES = 32; // 256 bits of CSPRNG entropy
export const ATTENDANCE_TOKEN_MIN_LEN = 32;
export const ATTENDANCE_TOKEN_MAX_LEN = 64;
export const ATTENDANCE_QR_QUIET_ZONE_MODULES = 4;
export const ATTENDANCE_QR_TARGET_SIZE_MM = 25;
export const ATTENDANCE_QR_ERROR_CORRECTION = 'M' as const;

export const ATTENDANCE_TOKEN_REGEX = /^[A-Za-z0-9_-]{32,64}$/;
export const ATTENDANCE_PAYLOAD_REGEX = /^ANIVEX:ATTENDANCE:1:([A-Za-z0-9_-]{32,64})$/;

export interface ParsedAttendanceQrPayload {
  prefix: typeof ATTENDANCE_QR_PREFIX;
  domain: typeof ATTENDANCE_QR_DOMAIN;
  version: typeof ATTENDANCE_QR_VERSION;
  token: string;
  raw: string;
}

export type AttendanceQrParseErrorCode =
  | 'EMPTY_PAYLOAD'
  | 'INVALID_FORMAT'
  | 'UNSUPPORTED_VERSION'
  | 'INVALID_TOKEN';

export type AttendanceQrParseResult =
  | { ok: true; value: ParsedAttendanceQrPayload }
  | { ok: false; code: AttendanceQrParseErrorCode; message: string };

/**
 * Authorized resolver contract for future attendance integration.
 * Attendance recording and WhatsApp notifications are intentionally NOT implemented here.
 */
export interface AttendanceTokenRecord {
  token: string;
  version: typeof ATTENDANCE_QR_VERSION;
  payload: string;
  ownerId: string; // School / tenant UID
  studentId: string; // Existing student document ID under users/{ownerId}/students/{studentId}
  status: 'active' | 'revoked';
  assignedAt: string; // ISO-8601 timestamp
}

export interface AttendanceResolveRequest {
  /** Raw scanned QR string (expected ANIVEX:ATTENDANCE:1:<token>). */
  rawPayload: string;
  /** Verified authenticated caller UID (school / tenant UID). Null/empty must be rejected. */
  callerUid: string | null | undefined;
}

export type AttendanceResolveErrorCode =
  | 'UNAUTHENTICATED'
  | 'INVALID_PAYLOAD'
  | 'UNSUPPORTED_VERSION'
  | 'TOKEN_NOT_FOUND'
  | 'CROSS_TENANT_DENIED'
  | 'TOKEN_REVOKED'
  | 'LOOKUP_ERROR';

export type AttendanceResolveResult =
  | {
      ok: true;
      token: string;
      version: typeof ATTENDANCE_QR_VERSION;
      studentId: string;
      ownerId: string;
      status: 'active';
      assignedAt: string;
    }
  | {
      ok: false;
      code: AttendanceResolveErrorCode;
      message: string;
    };

export interface AttendanceTokenStoreAdapter {
  /** Looks up an opaque token mapping record. Must not expose cross-tenant records to callers. */
  getTokenRecord(token: string, callerUid: string): Promise<AttendanceTokenRecord | null>;
}

/**
 * Encodes raw bytes to URL-safe Base64 without padding (RFC 4648 Section 5).
 * Works in both browser and Node.js runtimes.
 */
export function bytesToBase64Url(bytes: Uint8Array): string {
  let base64: string;
  if (typeof btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    base64 = btoa(binary);
  } else {
    // Node.js fallback
    base64 = Buffer.from(bytes).toString('base64');
  }
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Generates a cryptographically random opaque token (256 bits -> 43 Base64URL chars).
 * Throws if a CSPRNG is unavailable — never falls back to Math.random().
 */
export function generateOpaqueAttendanceToken(): string {
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi || typeof cryptoApi.getRandomValues !== 'function') {
    throw new Error('Cryptographically secure RNG (crypto.getRandomValues) is unavailable.');
  }
  const bytes = new Uint8Array(ATTENDANCE_TOKEN_BYTES);
  cryptoApi.getRandomValues(bytes);
  const token = bytesToBase64Url(bytes);
  if (!isValidAttendanceToken(token)) {
    throw new Error('Generated attendance token failed format validation.');
  }
  return token;
}

/**
 * Validates that a candidate token is opaque, URL-safe, and within allowed length bounds.
 */
export function isValidAttendanceToken(token: unknown): token is string {
  return typeof token === 'string' && ATTENDANCE_TOKEN_REGEX.test(token);
}

/**
 * Encodes a validated opaque token into the canonical versioned QR payload:
 * ANIVEX:ATTENDANCE:1:<token>
 */
export function encodeAttendanceQrPayload(token: string): string {
  if (!isValidAttendanceToken(token)) {
    throw new Error(
      `Invalid attendance token format. Expected ${ATTENDANCE_TOKEN_MIN_LEN}-${ATTENDANCE_TOKEN_MAX_LEN} Base64URL characters.`
    );
  }
  return `${ATTENDANCE_QR_PREFIX}:${ATTENDANCE_QR_DOMAIN}:${ATTENDANCE_QR_VERSION}:${token}`;
}

const ATTENDANCE_PAYLOAD_EXTRACT =
  /ANIVEX:ATTENDANCE:(\d+):([A-Za-z0-9_-]{32,64})/;

/**
 * Normalizes camera, USB-wedge, and image-decode output into a candidate payload.
 * USB scanners sometimes prefix AIM identifiers such as "]Q3".
 */
export function normalizeAttendanceQrScanInput(rawPayload: string): string {
  let value = rawPayload.replace(/^\uFEFF/, '').trim();
  if (value.includes('\n') || value.includes('\r')) {
    return value;
  }
  if (value.startsWith(']Q') && value.length > 3) {
    value = value.slice(3).trim();
  }
  const extracted = value.match(ATTENDANCE_PAYLOAD_EXTRACT);
  if (extracted) {
    return `ANIVEX:ATTENDANCE:${extracted[1]}:${extracted[2]}`;
  }
  return value;
}

/**
 * Strictly parses and validates a scanned Attendance QR payload.
 * Rejects malformed strings, PII blobs, URLs, and unsupported versions.
 */
export function parseAttendanceQrPayload(rawPayload: unknown): AttendanceQrParseResult {
  if (typeof rawPayload !== 'string' || rawPayload.trim().length === 0) {
    return {
      ok: false,
      code: 'EMPTY_PAYLOAD',
      message: 'QR payload is empty.',
    };
  }

  const trimmed = normalizeAttendanceQrScanInput(rawPayload);
  // Reject multi-line or oversized inputs immediately
  if (trimmed.length > 128 || trimmed.includes('\n') || trimmed.includes('\r')) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'QR payload does not match ANIVEX:ATTENDANCE:<version>:<token>.',
    };
  }

  const parts = trimmed.split(':');
  if (parts.length !== 4 || parts[0] !== ATTENDANCE_QR_PREFIX || parts[1] !== ATTENDANCE_QR_DOMAIN) {
    return {
      ok: false,
      code: 'INVALID_FORMAT',
      message: 'QR payload prefix or domain does not match ANIVEX:ATTENDANCE.',
    };
  }

  if (parts[2] !== String(ATTENDANCE_QR_VERSION)) {
    return {
      ok: false,
      code: 'UNSUPPORTED_VERSION',
      message: `Unsupported attendance QR version: ${parts[2]}. Expected ${ATTENDANCE_QR_VERSION}.`,
    };
  }

  const token = parts[3];
  if (!isValidAttendanceToken(token)) {
    return {
      ok: false,
      code: 'INVALID_TOKEN',
      message: 'Attendance token failed opaque format validation.',
    };
  }

  return {
    ok: true,
    value: {
      prefix: ATTENDANCE_QR_PREFIX,
      domain: ATTENDANCE_QR_DOMAIN,
      version: ATTENDANCE_QR_VERSION,
      token,
      raw: trimmed,
    },
  };
}

/**
 * Generates a unique opaque token avoiding collisions against an existence predicate.
 */
export async function generateUniqueAttendanceToken(
  tokenExists: (candidate: string) => Promise<boolean> | boolean,
  maxAttempts: number = 8
): Promise<string> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const candidate = generateOpaqueAttendanceToken();
    const exists = await tokenExists(candidate);
    if (!exists) {
      return candidate;
    }
  }
  throw new Error(`Failed to allocate collision-free attendance token after ${maxAttempts} attempts.`);
}

/**
 * Pure authorized resolver contract implementation backed by any tenant-isolated store adapter.
 * Enforces:
 * 1. Authenticated caller required (rejects anonymous/missing UID).
 * 2. Strict payload format & version parsing.
 * 3. Strict school/tenant ownership match (ownerId === callerUid).
 * 4. Active (non-revoked) token status.
 */
export async function resolveAttendanceQrWithAdapter(
  request: AttendanceResolveRequest,
  adapter: AttendanceTokenStoreAdapter
): Promise<AttendanceResolveResult> {
  const callerUid = typeof request.callerUid === 'string' ? request.callerUid.trim() : '';
  if (!callerUid) {
    return {
      ok: false,
      code: 'UNAUTHENTICATED',
      message: 'Authentication is required to resolve attendance QR tokens.',
    };
  }

  const parsed = parseAttendanceQrPayload(request.rawPayload);
  if (!parsed.ok) {
    return {
      ok: false,
      code: parsed.code === 'UNSUPPORTED_VERSION' ? 'UNSUPPORTED_VERSION' : 'INVALID_PAYLOAD',
      message: parsed.message,
    };
  }

  try {
    const record = await adapter.getTokenRecord(parsed.value.token, callerUid);
    if (!record) {
      return {
        ok: false,
        code: 'TOKEN_NOT_FOUND',
        message: 'Attendance QR token was not found.',
      };
    }

    if (record.ownerId !== callerUid) {
      return {
        ok: false,
        code: 'CROSS_TENANT_DENIED',
        message: 'Access denied: token belongs to a different school tenant.',
      };
    }

    if (record.status !== 'active') {
      return {
        ok: false,
        code: 'TOKEN_REVOKED',
        message: 'Attendance QR token is revoked or inactive.',
      };
    }

    return {
      ok: true,
      token: record.token,
      version: ATTENDANCE_QR_VERSION,
      studentId: record.studentId,
      ownerId: record.ownerId,
      status: 'active',
      assignedAt: record.assignedAt,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('denied')) {
      return {
        ok: false,
        code: 'CROSS_TENANT_DENIED',
        message: 'Access denied by tenant isolation rules.',
      };
    }
    return {
      ok: false,
      code: 'LOOKUP_ERROR',
      message: 'Failed to resolve attendance QR token.',
    };
  }
}

export interface AttendanceQrMatrixData {
  payload: string;
  version: number;
  moduleCount: number;
  quietZone: number;
  totalModules: number;
  pathD: string;
}

/**
 * Generates a standards-compliant QR matrix and SVG path for an opaque attendance token.
 * Enforces:
 * - Error correction level M (robust for CR80 PVC/paper print)
 * - Exact 4-module quiet zone around the symbol
 * - Black modules (#000000) on opaque white (#FFFFFF)
 */
export function buildAttendanceQrMatrix(token: string): AttendanceQrMatrixData {
  const payload = encodeAttendanceQrPayload(token);
  const qr = QRCode.create(payload, {
    errorCorrectionLevel: ATTENDANCE_QR_ERROR_CORRECTION,
  });

  const moduleCount = qr.modules.size;
  const quietZone = ATTENDANCE_QR_QUIET_ZONE_MODULES;
  const totalModules = moduleCount + quietZone * 2;

  let pathD = '';
  for (let r = 0; r < moduleCount; r++) {
    let runStart = -1;
    for (let c = 0; c <= moduleCount; c++) {
      const dark = c < moduleCount && Boolean(qr.modules.get(r, c));
      if (dark && runStart === -1) {
        runStart = c;
      } else if (!dark && runStart !== -1) {
        const runLen = c - runStart;
        pathD += `M${runStart + quietZone} ${r + quietZone}h${runLen}v1h-${runLen}z`;
        runStart = -1;
      }
    }
  }

  return {
    payload,
    version: qr.version,
    moduleCount,
    quietZone,
    totalModules,
    pathD,
  };
}

/**
 * Renders a standalone crisp vector SVG string of the Attendance QR code.
 * Black modules (#000000) on opaque white (#FFFFFF), 4-module quiet zone, no stretching.
 */
export function renderAttendanceQrSvgString(
  token: string,
  sizeMm: number = ATTENDANCE_QR_TARGET_SIZE_MM
): string {
  const matrix = buildAttendanceQrMatrix(token);
  const mm = Math.max(25, sizeMm);
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${mm}mm" height="${mm}mm" viewBox="0 0 ${matrix.totalModules} ${matrix.totalModules}" shape-rendering="crispEdges" role="img" aria-label="Attendance verification QR code">`,
    `<rect x="0" y="0" width="${matrix.totalModules}" height="${matrix.totalModules}" fill="#FFFFFF"/>`,
    `<path d="${matrix.pathD}" fill="#000000"/>`,
    `</svg>`,
  ].join('');
}

/**
 * Generates a high-resolution PNG DataURL for export/printing fallback.
 * Pure black (#000000) on opaque white (#FFFFFF) with exact 4-module quiet zone.
 */
export async function generateAttendanceQrPngDataUrl(
  token: string,
  widthPx: number = 600
): Promise<string> {
  const payload = encodeAttendanceQrPayload(token);
  return QRCode.toDataURL(payload, {
    errorCorrectionLevel: ATTENDANCE_QR_ERROR_CORRECTION,
    margin: ATTENDANCE_QR_QUIET_ZONE_MODULES,
    width: widthPx,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
}
