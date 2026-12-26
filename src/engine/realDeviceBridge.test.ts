import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  DEFAULT_BRIDGE_URL,
  buildAdbSwipeCommand,
  generateLocalNodeBridgeScript,
  generateLocalPythonBridgeScript,
  parseAdbCommandError,
  validateBridgeUrl,
} from './realDeviceBridge';
import { DEFAULT_TIDE_CONFIG } from './presets';

test('validateBridgeUrl validates loopback and rejects phone LAN IP, CIDR masks, and invalid schemes', () => {
  const ok = validateBridgeUrl('http://127.0.0.1:18610/');
  assert.equal(ok.valid, true);
  assert.equal(ok.isLoopback, true);
  assert.equal(ok.normalized, DEFAULT_BRIDGE_URL);

  const phoneCidr = validateBridgeUrl('http://192.168.2.60/24');
  assert.equal(phoneCidr.valid, false);
  assert.ok(phoneCidr.error?.includes('127.0.0.1:18610'));

  const phoneLanNoPort = validateBridgeUrl('http://192.168.2.60');
  assert.equal(phoneLanNoPort.valid, false);
  assert.ok(phoneLanNoPort.error?.includes('127.0.0.1:18610'));

  const empty = validateBridgeUrl('   ');
  assert.equal(empty.valid, false);

  const badProto = validateBridgeUrl('javascript:alert(1)');
  assert.equal(badProto.valid, false);

  const malformed = validateBridgeUrl('not-a-url');
  assert.equal(malformed.valid, false);
});

test('buildAdbSwipeCommand scales coordinates to connected phone resolution and respects duration bounds', () => {
  const straight = buildAdbSwipeCommand(
    { ...DEFAULT_TIDE_CONFIG, humanBezierJitter: false, swipeDurationMs: 500 },
    1080,
    2400,
    1
  );
  assert.equal(straight.x1, 540);
  assert.equal(straight.x2, 540);
  assert.equal(straight.durationMs, 500);
  assert.ok(straight.y1 > straight.y2);

  const jittered = buildAdbSwipeCommand(
    { ...DEFAULT_TIDE_CONFIG, humanBezierJitter: true, swipeDurationMs: 1800 },
    1440,
    3120,
    9
  );
  assert.ok(jittered.x1 >= 0 && jittered.x1 <= 1440);
  assert.ok(jittered.y1 > jittered.y2);
  assert.ok(jittered.durationMs >= 200 && jittered.durationMs <= 1200);
});

test('parseAdbCommandError diagnoses INJECT_EVENTS SecurityException and recommends auto-pause with brand steps', () => {
  const diag = parseAdbCommandError(
    "Command failed: adb -s 833605e shell input swipe 793 2520 747 821 387 Exception occurred while executing 'swipe': java.lang.SecurityException: Injecting input events requires the caller to have the INJECT_EVENTS permission."
  );
  assert.equal(diag.code, 'INJECT_EVENTS_DENIED');
  assert.equal(diag.shouldPauseRunner, true);
  assert.ok((diag.brandChecklist?.length ?? 0) >= 4);

  const offline = parseAdbCommandError('adb: device offline');
  assert.equal(offline.code, 'DEVICE_OFFLINE');
  assert.equal(offline.shouldPauseRunner, true);
});

test('generated local bridge scripts are syntactically valid, serve built-in local console, and target com.xingin.xhs', () => {
  const nodeScript = generateLocalNodeBridgeScript(18610, {
    ...DEFAULT_TIDE_CONFIG,
    swipeDurationMs: 380,
    minDwellSec: 3,
    maxDwellSec: 15,
  });
  assert.ok(nodeScript.includes("const HOST = '127.0.0.1'"));
  assert.ok(nodeScript.includes('Access-Control-Allow-Private-Network'));
  assert.ok(nodeScript.includes('com.xingin.xhs'));
  assert.ok(nodeScript.includes('execFile'));
  assert.ok(nodeScript.includes('LOCAL_CONSOLE_HTML'));
  assert.ok(nodeScript.includes('/api/adb-connect'));
  assert.ok(nodeScript.includes('INJECT_EVENTS_DENIED'));
  assert.ok(nodeScript.includes('value="380"'));
  assert.ok(nodeScript.includes('ensureTouchWatcher'));
  assert.ok(nodeScript.includes('humanTouchDetected'));
  assert.ok(nodeScript.includes('/api/clear-takeover'));
  assert.ok(nodeScript.includes('/api/install-apk'));
  assert.ok(nodeScript.includes('/api/device-state'));
  assert.ok(nodeScript.includes('getHardwareScreenState'));
  assert.ok(nodeScript.includes('input_method'));
  assert.ok(nodeScript.includes('imeVisible'));
  assert.ok(nodeScript.includes("bridgeVersion: '1.4.2'"));

  // Verify the generated ESM script parses cleanly with Node.js
  const tmpFile = path.join(os.tmpdir(), `tide-bridge-check-${Date.now()}.mjs`);
  fs.writeFileSync(tmpFile, nodeScript, 'utf8');
  try {
    execFileSync(process.execPath, ['--check', tmpFile], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpFile, { force: true });
  }

  const pyScript = generateLocalPythonBridgeScript(18610);
  assert.ok(pyScript.includes('HOST = "127.0.0.1"'));
  assert.ok(pyScript.includes('com.xingin.xhs'));
  assert.ok(pyScript.includes('uiautomator2'));
  assert.ok(pyScript.includes('compressed=False'));
  assert.ok(pyScript.includes('/api/device-state'));
  assert.ok(pyScript.includes('input_method'));
  assert.ok(pyScript.includes('imeVisible'));
});
