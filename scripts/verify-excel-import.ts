/**
 * Offline checks for spreadsheet import column mapping.
 * Uses the official sample CSV headers only.
 */
import assert from 'node:assert/strict';
import { autoDetectColumnMapping, normalizeDateFormat } from '../src/utils/excel';

const sampleHeaders = [
  ' Student Name',
  "Father's Name",
  "Mother's Name",
  'Contact Number',
  'D.O.B. (DD/MM/YYYY)',
  'Address',
  'Conveyance (Yes/No)',
  'Session',
  'Roll No',
  'Class',
  'Blood Group',
].map((header) => header.trim());

const mapping = autoDetectColumnMapping(sampleHeaders);
assert.equal(mapping.name, 'Student Name');
assert.equal(mapping.fatherName, "Father's Name");
assert.equal(mapping.motherName, "Mother's Name");
assert.equal(mapping.contactNumber, 'Contact Number');
assert.equal(mapping.dob, 'D.O.B. (DD/MM/YYYY)');
assert.equal(mapping.address, 'Address');
assert.equal(mapping.conveyance, 'Conveyance (Yes/No)');
assert.equal(mapping.classGrade, 'Class');
assert.equal(normalizeDateFormat('14/08/2009'), '14/08/2009');
assert.equal(normalizeDateFormat('05/03/2010'), '05/03/2010');
assert.equal(normalizeDateFormat('2009-08-14'), '14/08/2009');

console.log('PASS official sample CSV headers auto-map, including D.O.B.');
