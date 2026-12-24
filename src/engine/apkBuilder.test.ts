import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  createZipArchive,
  formatByteSize,
  generateAndroidKotlinProjectFiles,
  generateAutoXApkProjectFiles,
  validateApkFile,
} from './apkBuilder';
import { DEFAULT_AUTH_SCOPES, DEFAULT_TIDE_CONFIG } from './presets';

test('validateApkFile accepts real PK\\x03\\x04 APK headers and rejects fake or oversized files', () => {
  const validHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]);
  const ok = validateApkFile('tide-runner-v1.4.apk', validHeader, 4 * 1024 * 1024);
  assert.equal(ok.valid, true);
  assert.equal(ok.sizeLabel, '4.00 MB');

  const wrongExt = validateApkFile('script.txt', validHeader, 1024);
  assert.equal(wrongExt.valid, false);
  assert.ok(wrongExt.error?.includes('.apk'));

  const fakeTextAsApk = validateApkFile('fake.apk', new TextEncoder().encode('hello world'), 1024);
  assert.equal(fakeTextAsApk.valid, false);
  assert.ok(fakeTextAsApk.error?.includes('APK/ZIP'));

  const tooSmall = validateApkFile('empty.apk', validHeader, 10);
  assert.equal(tooSmall.valid, false);

  const tooBig = validateApkFile('huge.apk', validHeader, 350 * 1024 * 1024);
  assert.equal(tooBig.valid, false);

  assert.equal(formatByteSize(512), '512 B');
  assert.equal(formatByteSize(2048), '2.0 KB');
});

test('createZipArchive produces a standard valid ZIP verified by Python zipfile', () => {
  const autoxEntries = generateAutoXApkProjectFiles(
    {
      ...DEFAULT_TIDE_CONFIG,
      niche: '宠物用品',
      commentScrollCount: 5,
      imageReadPolicy: 'full',
    },
    DEFAULT_AUTH_SCOPES
  );

  // Check project.json and main.js reflect live config
  const projectJsonEntry = autoxEntries.find((e) => e.path.endsWith('project.json'));
  const mainJsEntry = autoxEntries.find((e) => e.path.endsWith('main.js'));
  assert.ok(projectJsonEntry && mainJsEntry);
  const parsedProj = JSON.parse(String(projectJsonEntry.content));
  assert.equal(parsedProj.packageName, 'com.tide.xhs.runner');
  assert.equal(parsedProj.main, 'main.js');
  assert.ok(String(mainJsEntry.content).includes('"宠物用品"'));
  assert.ok(String(mainJsEntry.content).includes('commentScrollCount: 5'));
  assert.ok(String(mainJsEntry.content).includes('imageReadPolicy: "full"'));

  const zipBytes = createZipArchive(autoxEntries);
  assert.equal(zipBytes[0], 0x50);
  assert.equal(zipBytes[1], 0x4b);
  assert.equal(zipBytes[2], 0x03);
  assert.equal(zipBytes[3], 0x04);

  // Verify ZIP integrity & CRC32 with Python's standard library zipfile module
  const tmpZip = path.join(os.tmpdir(), `tide-autox-test-${Date.now()}.zip`);
  fs.writeFileSync(tmpZip, zipBytes);
  try {
    execFileSync('python3', ['-m', 'zipfile', '-t', tmpZip], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpZip, { force: true });
  }
});

test('generateAndroidKotlinProjectFiles produces a valid Gradle + GitHub Actions ZIP synced with Tide config', () => {
  const entries = generateAndroidKotlinProjectFiles(
    {
      ...DEFAULT_TIDE_CONFIG,
      niche: '美妆护肤',
      commentScrollCount: 4,
    },
    DEFAULT_AUTH_SCOPES
  );

  assert.ok(entries.some((e) => e.path.endsWith('AndroidManifest.xml')));
  assert.ok(entries.some((e) => e.path.endsWith('TideAccessibilityService.kt')));
  assert.ok(entries.some((e) => e.path.endsWith('build-apk.yml')));

  const configKt = entries.find((e) => e.path.endsWith('TideConfig.kt'));
  assert.ok(configKt);
  assert.ok(String(configKt.content).includes('"美妆护肤"'));
  assert.ok(String(configKt.content).includes('COMMENT_SCROLL_COUNT = 4'));
  assert.ok(String(configKt.content).includes('INTERACTIONS_AUTHORIZED = false'));

  const zipBytes = createZipArchive(entries);
  const tmpZip = path.join(os.tmpdir(), `tide-android-test-${Date.now()}.zip`);
  fs.writeFileSync(tmpZip, zipBytes);
  try {
    execFileSync('python3', ['-m', 'zipfile', '-t', tmpZip], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpZip, { force: true });
  }
});
