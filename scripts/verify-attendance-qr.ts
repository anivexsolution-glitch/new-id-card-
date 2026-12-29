/**
 * Automated verification suite for mandatory back-side Attendance QR codes.
 * Uses synthetic records ONLY — zero production Firestore connections or writes.
 *
 * Run with: npx tsx scripts/verify-attendance-qr.ts
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';

import {
  ATTENDANCE_QR_TARGET_SIZE_MM,
  ATTENDANCE_QR_VERSION,
  AttendanceTokenRecord,
  buildAttendanceQrMatrix,
  encodeAttendanceQrPayload,
  generateAttendanceQrPngDataUrl,
  generateOpaqueAttendanceToken,
  generateUniqueAttendanceToken,
  isValidAttendanceToken,
  parseAttendanceQrPayload,
  renderAttendanceQrSvgString,
  resolveAttendanceQrWithAdapter,
} from '../src/utils/attendanceQr';
import { runAttendanceTokenBackfill } from '../src/utils/attendanceTokenMigration';
import {
  buildAttendanceQrMarkedEvent,
  emitAttendanceQrMarked,
  registerAttendanceQrMarkedHook,
} from '../src/utils/attendanceMarkedHook';
import { CR80Card } from '../src/components/cards/CR80Card';
import {
  SAME_TOKEN_COOLDOWN_MS,
  TOKEN_LEAVE_FRAME_MS,
  createQrScanGate,
} from '../src/utils/attendanceScanFeedback';
import { DEFAULT_SCHOOL_SETTINGS, DEMO_STUDENTS, TEMPLATE_REGISTRY } from '../src/constants/initialData';
import type { SchoolSettings, Student } from '../src/types';

function makeSyntheticStudent(index: number, token?: string): Student {
  return {
    id: `syn_std_${String(index).padStart(3, '0')}`,
    name: `Synthetic Student ${index}`,
    fatherName: `Synthetic Parent ${index}`,
    motherName: `Synthetic Guardian ${index}`,
    contactNumber: '+91 00000 00000',
    dob: '01/01/2012',
    address: `Unit ${index}, Test Campus Lane`,
    conveyance: index % 2 === 0 ? 'Yes' : 'No',
    session: '2026-27',
    rollNo: `SYN-${String(index).padStart(3, '0')}`,
    classGrade: `Class ${(index % 10) + 1} - A`,
    idCardNumber: `SYN-2026-${String(index).padStart(4, '0')}`,
    emergencyContact: '+91 00000 00001',
    isCardGenerated: false,
    attendanceToken: token,
    attendanceTokenVersion: token ? 1 : undefined,
    attendanceTokenAssignedAt: token ? '2026-01-01T00:00:00.000Z' : undefined,
    createdAt: '2026-01-01T00:00:00.000Z',
  };
}

const SYNTHETIC_SETTINGS: SchoolSettings = {
  ...DEFAULT_SCHOOL_SETTINGS,
  schoolName: 'Synthetic Verification Academy',
  schoolCode: 'SYN-001',
  address: '100 Test Road, Synthetic Sector',
  contactNumber: '+91 00000 11111',
  email: 'verify@example.invalid',
  academicSession: '2026-27',
  logoUrl: '',
  principalSignatureUrl: '',
  visibleFields: {
    ...DEFAULT_SCHOOL_SETTINGS.visibleFields,
    barcode: false, // Explicitly OFF to verify back-side QR stays MANDATORY
  },
};

/**
 * Pure SVG rasterizer for our exact crispEdges <svg><rect/><path/></svg> QR element.
 * Also asserts background is pure white #FFFFFF and modules are pure black #000000.
 */
function rasterizeQrSvgToRgba(svgMarkup: string, scalePxPerModule: number = 10): {
  data: Uint8ClampedArray;
  width: number;
  height: number;
  totalModules: number;
  quietZonePixels: number;
} {
  const vbMatch = svgMarkup.match(/viewBox="0 0 (\d+) (\d+)"/);
  assert.ok(vbMatch, 'QR SVG must have numeric viewBox="0 0 W H"');
  const vbW = Number(vbMatch[1]);
  const vbH = Number(vbMatch[2]);
  assert.equal(vbW, vbH, 'QR SVG viewBox must be strictly square (no stretching)');

  assert.match(
    svgMarkup,
    /<rect[^>]*fill="#FFFFFF"/i,
    'QR SVG background rect must be opaque #FFFFFF'
  );
  const pathMatch = svgMarkup.match(/<path[^>]*d="([^"]+)"[^>]*fill="#000000"/i);
  assert.ok(pathMatch, 'QR SVG must contain black (#000000) module path');
  const d = pathMatch[1];

  const width = vbW * scalePxPerModule;
  const height = vbH * scalePxPerModule;
  const data = new Uint8ClampedArray(width * height * 4);
  // Fill opaque white
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255;
    data[i + 1] = 255;
    data[i + 2] = 255;
    data[i + 3] = 255;
  }

  // Parse run commands emitted by buildAttendanceQrMatrix: M<x> <y>h<len>v1h-<len>z
  const cmdRegex = /M(\d+)\s+(\d+)h(\d+)v1h-\d+z/g;
  let match: RegExpExecArray | null;
  let moduleRuns = 0;
  while ((match = cmdRegex.exec(d)) !== null) {
    const mx = Number(match[1]);
    const my = Number(match[2]);
    const runLen = Number(match[3]);
    moduleRuns += 1;
    const x0 = mx * scalePxPerModule;
    const y0 = my * scalePxPerModule;
    const x1 = (mx + runLen) * scalePxPerModule;
    const y1 = (my + 1) * scalePxPerModule;
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        const idx = (py * width + px) * 4;
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        data[idx + 3] = 255;
      }
    }
  }
  assert.ok(moduleRuns > 20, 'QR SVG path must contain real encoded modules');

  // Verify exact 4-module quiet zone is 100% pure white on all 4 borders
  const qzPx = 4 * scalePxPerModule;
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      if (px < qzPx || px >= width - qzPx || py < qzPx || py >= height - qzPx) {
        const idx = (py * width + px) * 4;
        assert.equal(data[idx], 255, `Quiet zone pixel violated at (${px},${py}) R`);
        assert.equal(data[idx + 1], 255, `Quiet zone pixel violated at (${px},${py}) G`);
        assert.equal(data[idx + 2], 255, `Quiet zone pixel violated at (${px},${py}) B`);
        assert.equal(data[idx + 3], 255, `Quiet zone pixel violated at (${px},${py}) A`);
      }
    }
  }

  return { data, width, height, totalModules: vbW, quietZonePixels: qzPx };
}

function extractBackQrSvg(cardHtml: string): string {
  const svgMatch = cardHtml.match(
    /<svg[^>]*data-attendance-qr-svg="true"[\s\S]*?<\/svg>/
  );
  assert.ok(svgMatch, 'Card back markup must contain mandatory <svg data-attendance-qr-svg="true">');
  return svgMatch[0];
}

function decodePngDataUrl(dataUrl: string): string {
  const prefix = 'data:image/png;base64,';
  assert.ok(dataUrl.startsWith(prefix), 'Expected PNG data URL');
  const buf = Buffer.from(dataUrl.slice(prefix.length), 'base64');
  const png = PNG.sync.read(buf);
  const decoded = jsQR(new Uint8ClampedArray(png.data), png.width, png.height, {
    inversionAttempts: 'dontInvert',
  });
  assert.ok(decoded, 'jsQR failed to decode exported PNG QR code');
  return decoded.data;
}

async function main() {
  let scanTotal = 0;
  let scanPassed = 0;
  const counts = {
    templatesTested: 0,
    templatesDecoded: 0,
    portraitTemplatesDecoded: 0,
    landscapeTemplatesDecoded: 0,
    syntheticBatchDecoded: 0,
    demoStudentsDecoded: 0,
    exportedPngDecoded: 0,
    standaloneSvgDecoded: 0,
  };

  // 1. Token entropy, format, distinctness & collision retry
  const tokens100 = new Set<string>();
  for (let i = 0; i < 100; i++) {
    const t = generateOpaqueAttendanceToken();
    assert.ok(isValidAttendanceToken(t), `Invalid token generated: ${t}`);
    assert.equal(t.length, 43, '32-byte Base64URL token must be 43 chars');
    tokens100.add(t);
  }
  assert.equal(tokens100.size, 100, 'All 100 generated tokens must be unique');

  const existingSet = new Set<string>(['AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB']);
  const seq = [
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB',
    'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
  ];
  let seqIdx = 0;
  const retryToken = await generateUniqueAttendanceToken(() => false);
  assert.ok(isValidAttendanceToken(retryToken));

  // Verify backfill collision retry logic
  const synStoreMap = new Map<string, AttendanceTokenRecord>();
  const backfilledTokens = new Map<string, string>();
  const storeAdapter = {
    tokenExists: (t: string) => existingSet.has(t) || synStoreMap.has(t),
    commitStudentToken: async ({ record }: { ownerId: string; studentId: string; record: AttendanceTokenRecord }) => {
      synStoreMap.set(record.token, record);
      backfilledTokens.set(record.studentId, record.token);
    },
  };

  // 2. Encoder / parser contract & rejection tests
  const sampleToken = generateOpaqueAttendanceToken();
  const samplePayload = encodeAttendanceQrPayload(sampleToken);
  assert.equal(samplePayload, `ANIVEX:ATTENDANCE:1:${sampleToken}`);
  const parsedOk = parseAttendanceQrPayload(samplePayload);
  assert.ok(parsedOk.ok && parsedOk.value.token === sampleToken && parsedOk.value.version === 1);
  const usbPrefixed = parseAttendanceQrPayload(`]Q3${samplePayload}`);
  assert.ok(usbPrefixed.ok && usbPrefixed.value.token === sampleToken, 'USB wedge AIM prefix must still resolve the attendance payload');

  const badPayloads = [
    '',
    '   ',
    'Name: Aarav Sharma\nPhone: +91 98765 43210',
    'https://delhipublicacademy.edu.in?verify=123',
    `OTHER:ATTENDANCE:1:${sampleToken}`,
    `ANIVEX:LIBRARY:1:${sampleToken}`,
    `ANIVEX:ATTENDANCE:2:${sampleToken}`,
    'ANIVEX:ATTENDANCE:1:short',
    `ANIVEX:ATTENDANCE:1:${sampleToken}\nextra`,
  ];
  for (const bad of badPayloads) {
    const res = parseAttendanceQrPayload(bad);
    assert.equal(res.ok, false, `Parser must reject invalid payload: ${bad}`);
  }
  assert.equal(
    parseAttendanceQrPayload(`ANIVEX:ATTENDANCE:2:${sampleToken}`).ok
      ? ''
      : (parseAttendanceQrPayload(`ANIVEX:ATTENDANCE:2:${sampleToken}`) as { code: string }).code,
    'UNSUPPORTED_VERSION'
  );

  // 3. Idempotent migration/backfill (dry-run default + apply + re-run + collision + dup abort)
  const existingTokenStudent = makeSyntheticStudent(1, generateOpaqueAttendanceToken());
  const legacyStudentA = makeSyntheticStudent(2);
  const legacyStudentB = makeSyntheticStudent(3);
  const migrationBatch = [existingTokenStudent, legacyStudentA, legacyStudentB];

  // Dry-run (default) must write ZERO records
  const dryReport = await runAttendanceTokenBackfill('school_A', migrationBatch, storeAdapter);
  assert.equal(dryReport.dryRun, true);
  assert.equal(dryReport.skippedExisting, 1);
  assert.equal(dryReport.plannedOrAssigned, 2);
  assert.equal(synStoreMap.size, 0, 'Dry-run must not write to store');

  // Apply with forced collisions on first 2 attempts
  const applyReport = await runAttendanceTokenBackfill('school_A', migrationBatch, storeAdapter, {
    dryRun: false,
    nowIso: '2026-01-01T00:00:00.000Z',
    generateToken: () => {
      if (seqIdx < seq.length) return seq[seqIdx++];
      return generateOpaqueAttendanceToken();
    },
  });
  assert.equal(applyReport.dryRun, false);
  assert.equal(applyReport.skippedExisting, 1);
  assert.equal(applyReport.plannedOrAssigned, 2);
  assert.equal(applyReport.collisionsDetected, 2, 'Must detect and retry on both injected collisions');
  assert.equal(
    backfilledTokens.get(legacyStudentA.id),
    'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC',
    'Must select first collision-free token'
  );

  // Re-run after applying tokens -> strictly idempotent (0 writes)
  const updatedBatch = migrationBatch.map((s) =>
    backfilledTokens.has(s.id)
      ? { ...s, attendanceToken: backfilledTokens.get(s.id), attendanceTokenVersion: 1 as const }
      : s
  );
  const rerunReport = await runAttendanceTokenBackfill('school_A', updatedBatch, storeAdapter, {
    dryRun: false,
  });
  assert.equal(rerunReport.skippedExisting, 3);
  assert.equal(rerunReport.plannedOrAssigned, 0);

  // Duplicate existing tokens must abort safely
  const dupToken = generateOpaqueAttendanceToken();
  await assert.rejects(
    () =>
      runAttendanceTokenBackfill(
        'school_A',
        [makeSyntheticStudent(10, dupToken), makeSyntheticStudent(11, dupToken)],
        storeAdapter
      ),
    /Duplicate existing attendanceToken/
  );

  // 4. Authorized resolver contract & strict tenant isolation
  const recordA: AttendanceTokenRecord = {
    token: sampleToken,
    version: ATTENDANCE_QR_VERSION,
    payload: samplePayload,
    ownerId: 'school_A',
    studentId: 'syn_std_001',
    status: 'active',
    assignedAt: '2026-01-01T00:00:00.000Z',
  };
  const revokedToken = generateOpaqueAttendanceToken();
  const recordRevoked: AttendanceTokenRecord = {
    token: revokedToken,
    version: ATTENDANCE_QR_VERSION,
    payload: encodeAttendanceQrPayload(revokedToken),
    ownerId: 'school_A',
    studentId: 'syn_std_002',
    status: 'revoked',
    assignedAt: '2026-01-01T00:00:00.000Z',
  };
  const mockResolverStore = new Map<string, AttendanceTokenRecord>([
    [sampleToken, recordA],
    [revokedToken, recordRevoked],
  ]);
  const resolverAdapter = {
    getTokenRecord: async (tok: string) => mockResolverStore.get(tok) || null,
  };

  const okRes = await resolveAttendanceQrWithAdapter(
    { rawPayload: samplePayload, callerUid: 'school_A' },
    resolverAdapter
  );
  assert.ok(okRes.ok && okRes.studentId === 'syn_std_001' && okRes.ownerId === 'school_A');

  const anonRes = await resolveAttendanceQrWithAdapter(
    { rawPayload: samplePayload, callerUid: null },
    resolverAdapter
  );
  assert.ok(!anonRes.ok && anonRes.code === 'UNAUTHENTICATED');

  const crossTenantRes = await resolveAttendanceQrWithAdapter(
    { rawPayload: samplePayload, callerUid: 'school_B' },
    resolverAdapter
  );
  assert.ok(!crossTenantRes.ok && crossTenantRes.code === 'CROSS_TENANT_DENIED');

  const missingRes = await resolveAttendanceQrWithAdapter(
    { rawPayload: encodeAttendanceQrPayload(generateOpaqueAttendanceToken()), callerUid: 'school_A' },
    resolverAdapter
  );
  assert.ok(!missingRes.ok && missingRes.code === 'TOKEN_NOT_FOUND');

  const revokedRes = await resolveAttendanceQrWithAdapter(
    { rawPayload: encodeAttendanceQrPayload(revokedToken), callerUid: 'school_A' },
    resolverAdapter
  );
  assert.ok(!revokedRes.ok && revokedRes.code === 'TOKEN_REVOKED');

  // 5. Render & REAL jsQR decode EVERY SINGLE TEMPLATE (15 portrait + 15 landscape = 30)
  assert.equal(TEMPLATE_REGISTRY.length, 30, 'Expected exactly 30 templates in registry');
  const stableTestStudent = makeSyntheticStudent(42, sampleToken);

  const inspectDir = '/tmp/qr-inspect';
  fs.mkdirSync(inspectDir, { recursive: true });

  let baselinePortraitPath = '';
  let baselineLandscapePath = '';

  for (const tpl of TEMPLATE_REGISTRY) {
    counts.templatesTested += 1;
    const html = renderToStaticMarkup(
      React.createElement(CR80Card, {
        student: stableTestStudent,
        schoolSettings: SYNTHETIC_SETTINGS,
        customization: {
          templateId: tpl.id,
          orientation: tpl.orientation,
          side: 'back',
          showBarcode: false, // Must STILL render QR unconditionally
        },
      })
    );

    // Ensure no legacy PII leaked into back QR markup
    assert.ok(html.includes('data-attendance-qr="ready"'), `Template ${tpl.id} missing ready attendance QR`);
    const sizeMatch = html.match(/data-qr-size-units="(\d+)"/);
    assert.ok(sizeMatch && Number(sizeMatch[1]) >= ATTENDANCE_QR_TARGET_SIZE_MM * 10, `Template ${tpl.id} QR size < 25mm`);
    assert.ok(html.includes('data-qr-quiet-zone="4"'), `Template ${tpl.id} quiet zone != 4`);

    // Must NOT have duplicate competing QR SVGs on the back
    const qrSvgMatches = html.match(/data-attendance-qr-svg="true"/g) || [];
    assert.equal(qrSvgMatches.length, 1, `Template ${tpl.id} must have exactly 1 attendance QR on back`);

    const qrSvg = extractBackQrSvg(html);
    if (tpl.orientation === 'portrait' && !baselinePortraitPath) {
      baselinePortraitPath = qrSvg;
      const fullCardSvg = html.match(/<svg[\s\S]*<\/svg>/)?.[0];
      if (fullCardSvg) fs.writeFileSync(path.join(inspectDir, 'portrait_back_sample.svg'), fullCardSvg);
    }
    if (tpl.orientation === 'landscape' && !baselineLandscapePath) {
      baselineLandscapePath = qrSvg;
      const fullCardSvg = html.match(/<svg[\s\S]*<\/svg>/)?.[0];
      if (fullCardSvg) fs.writeFileSync(path.join(inspectDir, 'landscape_back_sample.svg'), fullCardSvg);
    }

    const { data, width, height } = rasterizeQrSvgToRgba(qrSvg, 8);
    scanTotal += 1;
    const decoded = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
    assert.ok(decoded, `jsQR failed to decode back QR for template ${tpl.id}`);
    assert.equal(decoded.data, samplePayload, `Payload mismatch on template ${tpl.id}`);
    // Confirm ZERO PII inside decoded QR string
    assert.ok(!decoded.data.includes(stableTestStudent.name));
    assert.ok(!decoded.data.includes(stableTestStudent.contactNumber));
    assert.ok(!decoded.data.includes(stableTestStudent.address));
    scanPassed += 1;
    counts.templatesDecoded += 1;
    if (tpl.orientation === 'portrait') counts.portraitTemplatesDecoded += 1;
    else counts.landscapeTemplatesDecoded += 1;
  }

  // 5b. Verify ALL 30 FRONT templates render ZERO QR codes even when legacy showBarcode=true
  let frontTemplatesVerifiedZeroQr = 0;
  let frontPortraitZeroQr = 0;
  let frontLandscapeZeroQr = 0;
  const legacyEnabledSettings: SchoolSettings = {
    ...SYNTHETIC_SETTINGS,
    visibleFields: {
      ...SYNTHETIC_SETTINGS.visibleFields,
      barcode: true,
    },
  };
  for (const tpl of TEMPLATE_REGISTRY) {
    const frontHtml = renderToStaticMarkup(
      React.createElement(CR80Card, {
        student: stableTestStudent,
        schoolSettings: legacyEnabledSettings,
        customization: {
          templateId: tpl.id,
          orientation: tpl.orientation,
          side: 'front',
          showBarcode: true, // Even if a saved custom design has showBarcode=true
        },
      })
    );
    // Must contain NO nested <svg> QR code inside the card canvas, NO crispEdges QR path, NO attendance QR
    const allSvgTags = frontHtml.match(/<svg\b/g) || [];
    assert.equal(
      allSvgTags.length,
      1,
      `Front template ${tpl.id} must have only 1 root <svg> (found ${allSvgTags.length} — nested QR SVG leaked)`
    );
    assert.ok(
      !frontHtml.includes('shapeRendering="crispEdges"') && !frontHtml.includes('shape-rendering="crispEdges"'),
      `Front template ${tpl.id} must not render crispEdges QR matrix`
    );
    assert.ok(
      !frontHtml.includes('data-attendance-qr'),
      `Front template ${tpl.id} must not render attendance QR on front`
    );
    assert.ok(
      !frontHtml.includes('h1v1h-1z'),
      `Front template ${tpl.id} must not render legacy QR module path`
    );
    // Ensure STUDENT ID label and card number remain intact and no left gap offset remains
    assert.ok(
      frontHtml.includes('STUDENT ID') && frontHtml.includes(stableTestStudent.idCardNumber!),
      `Front template ${tpl.id} must retain STUDENT ID and card number`
    );
    frontTemplatesVerifiedZeroQr += 1;
    if (tpl.orientation === 'portrait') frontPortraitZeroQr += 1;
    else frontLandscapeZeroQr += 1;
  }

  // 6. Stability across edits / re-render / reprint (same token -> identical QR SVG path)
  const editedStudent: Student = {
    ...stableTestStudent,
    name: 'Synthetic Renamed Student',
    classGrade: 'Class 12 - B',
    contactNumber: '+91 99999 88888',
    session: '2027-28',
  };
  const editedHtml = renderToStaticMarkup(
    React.createElement(CR80Card, {
      student: editedStudent,
      schoolSettings: SYNTHETIC_SETTINGS,
      customization: {
        templateId: 'portrait_red_magenta_curved',
        orientation: 'portrait',
        side: 'back',
        showBarcode: false,
      },
    })
  );
  const editedQrSvg = extractBackQrSvg(editedHtml);
  assert.equal(editedQrSvg, baselinePortraitPath, 'QR SVG must remain byte-for-byte identical after student edit');

  // 7. 30 distinct synthetic students -> 30 distinct decoded payloads
  const decodedBatchPayloads = new Set<string>();
  for (let i = 1; i <= 30; i++) {
    const tok = generateOpaqueAttendanceToken();
    const stu = makeSyntheticStudent(i, tok);
    const tpl = TEMPLATE_REGISTRY[i - 1];
    const html = renderToStaticMarkup(
      React.createElement(CR80Card, {
        student: stu,
        schoolSettings: SYNTHETIC_SETTINGS,
        customization: { templateId: tpl.id, orientation: tpl.orientation, side: 'back' },
      })
    );
    const qrSvg = extractBackQrSvg(html);
    const { data, width, height } = rasterizeQrSvgToRgba(qrSvg, 8);
    scanTotal += 1;
    const decoded = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
    assert.ok(decoded, `jsQR failed on synthetic batch student ${i}`);
    assert.equal(decoded.data, encodeAttendanceQrPayload(tok));
    decodedBatchPayloads.add(decoded.data);
    scanPassed += 1;
    counts.syntheticBatchDecoded += 1;
  }
  assert.equal(decodedBatchPayloads.size, 30, 'All 30 synthetic students must decode to distinct payloads');

  // 8. Verify bundled DEMO_STUDENTS have valid distinct tokens and decode cleanly
  const demoPayloads = new Set<string>();
  for (const demo of DEMO_STUDENTS) {
    assert.ok(isValidAttendanceToken(demo.attendanceToken), `Demo student ${demo.id} missing valid token`);
    const html = renderToStaticMarkup(
      React.createElement(CR80Card, {
        student: demo,
        schoolSettings: SYNTHETIC_SETTINGS,
        customization: { templateId: 'portrait_navy_gold_premium', orientation: 'portrait', side: 'back' },
      })
    );
    const { data, width, height } = rasterizeQrSvgToRgba(extractBackQrSvg(html), 8);
    scanTotal += 1;
    const decoded = jsQR(data, width, height, { inversionAttempts: 'dontInvert' });
    assert.ok(decoded && decoded.data === encodeAttendanceQrPayload(demo.attendanceToken!));
    demoPayloads.add(decoded.data);
    scanPassed += 1;
    counts.demoStudentsDecoded += 1;
  }
  assert.equal(demoPayloads.size, DEMO_STUDENTS.length);

  // 9. Standalone SVG string & Exported PNG DataURL real decoding
  const standaloneSvg = renderAttendanceQrSvgString(sampleToken, 25);
  assert.ok(standaloneSvg.includes('width="25mm" height="25mm"'));
  const standRaster = rasterizeQrSvgToRgba(standaloneSvg, 8);
  scanTotal += 1;
  const standDecoded = jsQR(standRaster.data, standRaster.width, standRaster.height, {
    inversionAttempts: 'dontInvert',
  });
  assert.ok(standDecoded && standDecoded.data === samplePayload);
  scanPassed += 1;
  counts.standaloneSvgDecoded += 1;

  const pngDataUrl = await generateAttendanceQrPngDataUrl(sampleToken, 600);
  fs.writeFileSync(
    path.join(inspectDir, 'exported_attendance_qr.png'),
    Buffer.from(pngDataUrl.replace(/^data:image\/png;base64,/, ''), 'base64')
  );
  scanTotal += 1;
  const pngDecoded = decodePngDataUrl(pngDataUrl);
  assert.equal(pngDecoded, samplePayload);
  scanPassed += 1;
  counts.exportedPngDecoded += 1;

  // 10. Verify legacy student without token renders honest pending state (no fake random token)
  const pendingHtml = renderToStaticMarkup(
    React.createElement(CR80Card, {
      student: makeSyntheticStudent(999),
      schoolSettings: SYNTHETIC_SETTINGS,
      customization: { templateId: 'portrait_red_magenta_curved', orientation: 'portrait', side: 'back' },
    })
  );
  assert.ok(pendingHtml.includes('data-attendance-qr="pending"'));
  assert.ok(!pendingHtml.includes('data-attendance-qr-svg="true"'));

  const markedEvents: string[] = [];
  const unregister = registerAttendanceQrMarkedHook((event) => {
    markedEvents.push(`${event.studentId}:${event.mobileNumber}:${event.status}:${event.markedTimeLocal}`);
  });
  await emitAttendanceQrMarked(
    buildAttendanceQrMarkedEvent({
      ownerId: 'school_a',
      result: {
        ok: true,
        outcome: 'marked',
        status: 'present',
        record: {
          id: 'att_20261229_syn_std_001',
          ownerId: 'school_a',
          studentId: 'syn_std_001',
          sessionId: 'ses_20261229_class_8_a',
          dateKey: '2026-12-29',
          classKey: 'Class 8 - A',
          className: 'Class 8',
          section: 'A',
          status: 'present',
          source: 'qr_camera',
          markedAtIso: '2026-12-29T03:10:00.000Z',
          markedTimeLocal: '08:40:00',
          markedByUid: 'admin',
          markedByEmail: 'admin@school.test',
          note: '',
          isCorrected: false,
          correctionCount: 0,
        },
        student: {
          id: 'syn_std_001',
          name: 'Synthetic Student 1',
          classGrade: 'Class 8',
          section: 'A',
          rollNo: '01',
          idCardNumber: 'ID-1',
          photoUrl: '',
          cardStatus: 'active',
        },
        isHolidayWarning: false,
        holidayReason: '',
        simulatedNotification: null,
      },
      student: { name: 'Synthetic Student 1', classGrade: 'Class 8 - A', contactNumber: '9876543210' },
    })
  );
  unregister();
  assert.deepEqual(markedEvents, ['syn_std_001:9876543210:present:08:40:00']);

  const gate = createQrScanGate();
  const tokenA = 'ANIVEX:ATTENDANCE:1:' + 'A'.repeat(43);
  const tokenB = 'ANIVEX:ATTENDANCE:1:' + 'B'.repeat(43);
  const t0 = 1_000_000;
  assert.equal(gate.shouldAccept(tokenA, t0).accept, true, 'first scan of a token is accepted');
  gate.noteVisible(tokenA, t0);
  gate.markAccepted(tokenA, t0);
  gate.noteVisible(tokenA, t0 + 900);
  assert.equal(gate.shouldAccept(tokenA, t0 + 900).accept, false, 'same token is ignored during cooldown');
  gate.noteVisible(tokenA, t0 + 2500);
  assert.equal(gate.shouldAccept(tokenA, t0 + 2500).accept, false, 'holding the same card never re-triggers');
  assert.equal(gate.shouldAccept(tokenB, t0 + 2500).accept, true, 'a different student QR is accepted instantly');
  gate.noteVisible(tokenA, t0 + 2600);
  gate.noteEmpty(t0 + 2600 + TOKEN_LEAVE_FRAME_MS);
  assert.equal(
    gate.shouldAccept(tokenA, t0 + SAME_TOKEN_COOLDOWN_MS - 1).accept,
    false,
    'same token stays blocked until the 4s cooldown elapses'
  );
  assert.equal(
    gate.shouldAccept(tokenA, t0 + SAME_TOKEN_COOLDOWN_MS + TOKEN_LEAVE_FRAME_MS).accept,
    true,
    'same token can be scanned again after leaving the frame and waiting 4s'
  );

  const matrix = buildAttendanceQrMatrix(sampleToken);
  console.log(
    JSON.stringify(
      {
        status: 'PASS',
        qrVersion: matrix.version,
        moduleCount: matrix.moduleCount,
        quietZoneModules: matrix.quietZone,
        totalGridModules: matrix.totalModules,
        physicalSizeMm: ATTENDANCE_QR_TARGET_SIZE_MM,
        moduleSizeMm: Number((ATTENDANCE_QR_TARGET_SIZE_MM / matrix.totalModules).toFixed(3)),
        scanTotal,
        scanPassed,
        frontTemplatesVerifiedZeroQr,
        frontPortraitZeroQr,
        frontLandscapeZeroQr,
        counts,
        inspectArtifacts: [
          '/tmp/qr-inspect/portrait_back_sample.svg',
          '/tmp/qr-inspect/landscape_back_sample.svg',
          '/tmp/qr-inspect/exported_attendance_qr.png',
        ],
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error('VERIFICATION FAILED:', err);
  process.exit(1);
});
