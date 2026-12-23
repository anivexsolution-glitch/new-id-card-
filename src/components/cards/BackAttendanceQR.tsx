import React, { useMemo } from 'react';
import { Student } from '../../types';
import {
  buildAttendanceQrMatrix,
  isValidAttendanceToken,
} from '../../utils/attendanceQr';

interface BackAttendanceQRProps {
  student: Student;
  x: number;
  y: number;
  /** Square physical side length in CR80 SVG units (10 units = 1 mm; 250 = 25.0 mm). */
  size?: number;
  /** Optional subtle label rendered strictly OUTSIDE and below the 4-module quiet zone. */
  showCaption?: boolean;
}

/**
 * Mandatory back-side Attendance QR code component rendered unconditionally on every
 * CR80 ID card back across all 30 portrait & landscape templates.
 *
 * Guarantees:
 * - Versioned zero-PII payload: ANIVEX:ATTENDANCE:1:<opaque_token>
 * - Pure black modules (#000000) on opaque white background (#FFFFFF)
 * - Exact 4-module quiet zone on all four sides (margin = 4)
 * - Crisp vector SVG (shapeRendering="crispEdges") with zero stretching, cropping, or overlays
 * - Physical target >= 25.0 mm (250 SVG units on CR80 540x856 / 856x540 canvas)
 * - Never invents an unpersisted random token during render
 */
export const BackAttendanceQR: React.FC<BackAttendanceQRProps> = ({
  student,
  x,
  y,
  size = 250,
  showCaption = true,
}) => {
  const token = isValidAttendanceToken(student.attendanceToken)
    ? student.attendanceToken
    : null;

  const matrix = useMemo(() => {
    if (!token) return null;
    try {
      return buildAttendanceQrMatrix(token);
    } catch {
      return null;
    }
  }, [token]);

  if (!matrix || !token) {
    // Honest placeholder when a legacy record has not yet been assigned a persisted token.
    // Never emits PII or an ephemeral unpersisted random token.
    return (
      <g
        data-attendance-qr="pending"
        data-student-id={student.id}
        data-qr-size-units={size}
      >
        <rect
          x={x}
          y={y}
          width={size}
          height={size}
          fill="#FFFFFF"
          stroke="#CBD5E1"
          strokeWidth={1.5}
          strokeDasharray="6 4"
        />
        <text
          x={x + size / 2}
          y={y + size / 2 - 12}
          textAnchor="middle"
          fontSize={13}
          fontWeight={700}
          fill="#334155"
        >
          QR TOKEN PENDING
        </text>
        <text
          x={x + size / 2}
          y={y + size / 2 + 10}
          textAnchor="middle"
          fontSize={10.5}
          fontWeight={500}
          fill="#64748B"
        >
          Save record or run backfill
        </text>
      </g>
    );
  }

  return (
    <g
      data-attendance-qr="ready"
      data-attendance-qr-version="1"
      data-student-id={student.id}
      data-qr-size-units={size}
      data-qr-quiet-zone={matrix.quietZone}
      data-qr-modules={matrix.moduleCount}
    >
      {/* Subtle framing stroke placed strictly OUTSIDE the opaque white quiet-zone box */}
      <rect
        x={x - 1}
        y={y - 1}
        width={size + 2}
        height={size + 2}
        fill="#FFFFFF"
        stroke="#E2E8F0"
        strokeWidth={1}
      />
      {/* Pure opaque white background + crisp black modules with exact 4-module quiet zone */}
      <svg
        x={x}
        y={y}
        width={size}
        height={size}
        viewBox={`0 0 ${matrix.totalModules} ${matrix.totalModules}`}
        preserveAspectRatio="xMidYMid meet"
        shapeRendering="crispEdges"
        data-attendance-qr-svg="true"
        role="img"
        aria-label="Attendance verification QR code"
      >
        <rect
          x="0"
          y="0"
          width={matrix.totalModules}
          height={matrix.totalModules}
          fill="#FFFFFF"
        />
        <path d={matrix.pathD} fill="#000000" />
      </svg>
      {showCaption && (
        <text
          x={x + size / 2}
          y={y + size + 14}
          textAnchor="middle"
          fontSize={9.5}
          fontWeight={700}
          letterSpacing={1.4}
          fill="#64748B"
        >
          OFFICIAL ID QR
        </text>
      )}
    </g>
  );
};
