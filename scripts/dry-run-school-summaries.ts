/**
 * READ-ONLY DRY-RUN MIGRATION PREVIEW
 *
 * Demonstrates how an existing legacy school owner (such as R.S. Public School)
 * maps into the minimal non-PII `/schoolSummaries/{ownerId}` structure WITHOUT
 * touching Firestore, student records, QR tokens, or production credentials.
 *
 * Usage:
 *   npx tsx scripts/dry-run-school-summaries.ts
 */

import { computeDryRunSchoolSummary } from '../src/utils/saasCore';

const syntheticLegacyTenants = [
  {
    ownerId: 'legacy_rs_public_school_uid',
    schoolName: 'R.S. Public School',
    schoolCode: 'RSPS-001',
    contactEmail: 'admin@example.school',
    contactPhone: '',
    city: '',
    studentCount: 19,
    teacherCount: 0,
    pendingTeacherRequests: 0,
    lastActivityIso: '',
  },
];

const preview = syntheticLegacyTenants.map((tenant) => ({
  targetCollection: `schoolSummaries/${tenant.ownerId}`,
  codeLockDocument: `schoolCodes/${tenant.schoolCode.toLowerCase()}`,
  mode: 'DRY_RUN_NO_WRITES',
  document: computeDryRunSchoolSummary(tenant),
}));

console.log('=== Multi-School SaaS Dry-Run Migration Preview (NO WRITES EXECUTED) ===');
console.log(JSON.stringify(preview, null, 2));
