/**
 * Bundle Netlify functions the way production esbuild does, then import and
 * invoke them. Catches ESM banner collisions such as a duplicate __dirname.
 * ZERO real Meta API calls.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as esbuild from 'esbuild';

const root = process.cwd();
const functionsDir = path.join(root, 'netlify/functions');

// Same ESM banner Netlify's zip-it-and-ship-it injects for esbuild bundles.
const NETLIFY_ESM_BANNER = `
import {createRequire as ___nfyCreateRequire} from "module";
import {fileURLToPath as ___nfyFileURLToPath} from "url";
import {dirname as ___nfyPathDirname} from "path";
let __filename=___nfyFileURLToPath(import.meta.url);
let __dirname=___nfyPathDirname(___nfyFileURLToPath(import.meta.url));
let require=___nfyCreateRequire(import.meta.url);
`;

let passed = 0;
function check(cond, label) {
  assert.ok(cond, label);
  passed += 1;
  console.log('PASS', label);
}

function listFunctionFiles() {
  return fs
    .readdirSync(functionsDir)
    .filter((name) => /\.(mjs|js|cjs|ts)$/.test(name) && !name.startsWith('.'))
    .map((name) => path.join(functionsDir, name))
    .sort();
}

function declaresReservedDirname(source) {
  return /(?:^|\n)\s*(?:const|let|var)\s+__(?:dirname|filename)\b/.test(source);
}

async function loadHandler(filePath) {
  const mod = await import(`${pathToFileURL(filePath).href}?t=${Date.now()}-${Math.random()}`);
  const handler = mod.handler || mod.default;
  assert.equal(typeof handler, 'function', `${path.basename(filePath)} exports a handler`);
  return handler;
}

function parseJsonBody(result) {
  if (!result || typeof result.body !== 'string' || !result.body) return {};
  return JSON.parse(result.body);
}

async function bundleWithEsbuild(entry, outfile) {
  await esbuild.build({
    entryPoints: [entry],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    banner: { js: NETLIFY_ESM_BANNER },
    logLevel: 'silent',
  });
}

const functionFiles = listFunctionFiles();
check(functionFiles.length >= 2, 'Netlify functions directory contains the expected handlers');

for (const filePath of functionFiles) {
  const source = fs.readFileSync(filePath, 'utf8');
  check(
    !declaresReservedDirname(source),
    `${path.basename(filePath)} does not declare __dirname or __filename`
  );
}

const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scholarcard-netlify-fn-'));
const esbuildDir = path.join(workDir, 'esbuild');
fs.mkdirSync(esbuildDir);

const originalFetch = globalThis.fetch;
const originalWhatsappToken = process.env.WHATSAPP_TOKEN;
const originalWhatsappPhone = process.env.WHATSAPP_PHONE_NUMBER_ID;
const originalServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

try {
  delete process.env.WHATSAPP_TOKEN;
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  globalThis.fetch = async (url) => {
    const href = String(url);
    if (href.includes('graph.facebook.com')) {
      throw new Error('WhatsApp Cloud API must not be called by this regression test');
    }
    if (href.includes('accounts:lookup')) {
      return new Response(
        JSON.stringify({
          users: [{ localId: 'school_a', email: 'admin@example.com', emailVerified: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    if (href.includes('firestore.googleapis.com') || href.includes('/documents/')) {
      return new Response('{}', { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`Unexpected fetch in Netlify function test: ${href}`);
  };

  for (const filePath of functionFiles) {
    const functionName = path.basename(filePath).replace(/\.(mjs|js|cjs|ts)$/, '');
    const outfile = path.join(esbuildDir, `${functionName}.mjs`);
    await bundleWithEsbuild(filePath, outfile);
    const bundledSource = fs.readFileSync(outfile, 'utf8');
    check(
      bundledSource.includes('let __dirname='),
      `${functionName} esbuild bundle includes Netlify's __dirname banner`
    );
    const dirnameDecls = bundledSource.match(/\b(?:const|let|var)\s+__dirname\b/g) || [];
    check(
      dirnameDecls.length === 1,
      `${functionName} bundled output declares __dirname only once`
    );

    const handler = await loadHandler(outfile);
    check(true, `${functionName} bundled esbuild output loads in Node`);

    if (functionName === 'send-attendance-whatsapp') {
      const options = await handler({ httpMethod: 'OPTIONS', headers: {} });
      check(options.statusCode === 204, 'bundled WhatsApp function answers OPTIONS with 204');
      check(
        options.headers?.['Access-Control-Allow-Origin'] === '*',
        'bundled WhatsApp OPTIONS keeps CORS allow-origin'
      );

      const unauthorized = await handler({ httpMethod: 'GET', headers: {} });
      check(unauthorized.statusCode === 401, 'bundled WhatsApp GET without a token returns 401');

      const status = await handler({
        httpMethod: 'GET',
        headers: { authorization: 'Bearer test-id-token' },
      });
      const statusBody = parseJsonBody(status);
      check(status.statusCode === 200 && statusBody.ok === true, 'bundled WhatsApp GET with a token returns status');
      check(statusBody.configured === false, 'bundled WhatsApp GET reports missing Meta config');

      const missingConfig = await handler({
        httpMethod: 'POST',
        headers: { authorization: 'Bearer test-id-token' },
        body: JSON.stringify({
          action: 'send',
          schoolId: 'school_a',
          parentPhone: '9876543210',
          studentName: 'Asha Verma',
          className: 'Class 8 - A',
          attendanceStatus: 'present',
          attendanceDate: '2026-12-30',
        }),
      });
      const missingBody = parseJsonBody(missingConfig);
      check(
        missingConfig.statusCode === 200 && missingBody.status === 'not_configured',
        'bundled WhatsApp POST returns not_configured when Meta env vars are missing'
      );
    }

    if (functionName === 'auto-absent-sweep') {
      const sweep = await handler({ httpMethod: 'GET', headers: {} });
      const sweepBody = parseJsonBody(sweep);
      check(
        sweep.statusCode === 200 && sweepBody.skipped === true,
        'bundled auto-absent-sweep loads and skips without service-account credentials'
      );
    }
  }

  const sourceHandler = await loadHandler(path.join(functionsDir, 'send-attendance-whatsapp.mjs'));
  const sourceOptions = await sourceHandler({ httpMethod: 'OPTIONS', headers: {} });
  check(sourceOptions.statusCode === 204, 'unbundled WhatsApp function still answers OPTIONS');
} finally {
  globalThis.fetch = originalFetch;
  if (originalWhatsappToken === undefined) delete process.env.WHATSAPP_TOKEN;
  else process.env.WHATSAPP_TOKEN = originalWhatsappToken;
  if (originalWhatsappPhone === undefined) delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  else process.env.WHATSAPP_PHONE_NUMBER_ID = originalWhatsappPhone;
  if (originalServiceAccount === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = originalServiceAccount;
  fs.rmSync(workDir, { recursive: true, force: true });
}

console.log(`\nNetlify function bundle checks complete: ${passed} passed\n`);
