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
import {
  detectGitHubTokenKind,
  escapeXmlText,
  evaluateGitHubRepoDiagnosis,
  extractGradleFailureExcerpt,
  formatGitHubStepError,
  isSafeGitHubHttpUrl,
  parseGitHubRepoInput,
  parseOAuthScopesHeader,
  sanitizeBranchName,
  sanitizeBuildOptions,
  summarizeCloudBuildPoll,
} from './cloudApk';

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

  const tmpZip = path.join(os.tmpdir(), `tide-autox-test-${Date.now()}.zip`);
  fs.writeFileSync(tmpZip, zipBytes);
  try {
    execFileSync('python3', ['-m', 'zipfile', '-t', tmpZip], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpZip, { force: true });
  }
});

test('generateAndroidKotlinProjectFiles produces a valid standalone v1.5 Kotlin + signed Release GitHub Actions project', () => {
  const entries = generateAndroidKotlinProjectFiles(
    {
      ...DEFAULT_TIDE_CONFIG,
      niche: '美妆护肤',
      commentScrollCount: 4,
    },
    DEFAULT_AUTH_SCOPES,
    {
      buildOptions: {
        appName: '潮汐<测试>&"巡航"',
        versionName: '1.5.2',
        buildTag: 'v1.5.2-123456',
      },
      rootPrefix: '',
    }
  );

  assert.ok(entries.some((e) => e.path === '.github/workflows/build-apk.yml'));
  assert.ok(entries.some((e) => e.path === 'app/src/main/AndroidManifest.xml'));
  assert.ok(entries.some((e) => e.path === 'app/src/main/java/com/tide/xhs/TideAccessibilityService.kt'));

  const configKt = entries.find((e) => e.path.endsWith('TideConfig.kt'));
  const serviceKt = entries.find((e) => e.path.endsWith('TideAccessibilityService.kt'));
  const stringsXml = entries.find((e) => e.path.endsWith('strings.xml'));
  const workflowYml = entries.find((e) => e.path.endsWith('build-apk.yml'));
  assert.ok(configKt && serviceKt && stringsXml && workflowYml);

  assert.ok(String(configKt.content).includes('"美妆护肤"'));
  assert.ok(String(configKt.content).includes('COMMENT_SCROLL_COUNT = 4'));
  assert.ok(String(configKt.content).includes('INTERACTIONS_AUTHORIZED = false'));

  assert.ok(String(serviceKt.content).includes('TYPE_APPLICATION_OVERLAY'));
  assert.ok(String(serviceKt.content).includes('READING_BODY'));
  assert.ok(String(serviceKt.content).includes('READING_COMMENTS'));
  assert.ok(String(serviceKt.content).includes('到底了'));

  assert.ok(String(stringsXml.content).includes('&amp;'));
  assert.ok(!String(stringsXml.content).includes('<测试>'));

  assert.ok(String(workflowYml.content).includes('tide-apk-build'));
  assert.ok(String(workflowYml.content).includes('keytool -genkeypair'));
  assert.ok(String(workflowYml.content).includes('gradle assembleRelease'));
  assert.ok(String(workflowYml.content).includes('softprops/action-gh-release@v2'));

  const zipBytes = createZipArchive(entries);
  const tmpZip = path.join(os.tmpdir(), `tide-android-test-${Date.now()}.zip`);
  fs.writeFileSync(tmpZip, zipBytes);
  try {
    execFileSync('python3', ['-m', 'zipfile', '-t', tmpZip], { stdio: 'pipe' });
  } finally {
    fs.rmSync(tmpZip, { force: true });
  }
});

test('parseGitHubRepoInput and URL validators strictly allow GitHub repos and reject SSRF/traversal', () => {
  const okSlug = parseGitHubRepoInput('alice-dev/tide-xhs-apk');
  assert.equal(okSlug.valid, true);
  assert.equal(okSlug.owner, 'alice-dev');
  assert.equal(okSlug.repo, 'tide-xhs-apk');

  const okUrl = parseGitHubRepoInput('https://github.com/alice-dev/tide-xhs-apk.git');
  assert.equal(okUrl.valid, true);
  assert.equal(okUrl.fullName, 'alice-dev/tide-xhs-apk');

  assert.equal(parseGitHubRepoInput('https://evil.example.com/a/b').valid, false);
  assert.equal(parseGitHubRepoInput('alice/../../etc').valid, false);
  assert.equal(parseGitHubRepoInput('alice/repo/extra').valid, false);
  assert.equal(parseGitHubRepoInput('').valid, false);

  assert.equal(sanitizeBranchName('../evil'), 'main');
  assert.equal(sanitizeBranchName('tide-apk-build'), 'tide-apk-build');
  assert.equal(escapeXmlText('A&B<C>'), 'A&amp;B&lt;C&gt;');

  const opts = sanitizeBuildOptions({ appName: '我的App', versionName: 'bad-ver', applicationId: 'INVALID' });
  assert.equal(opts.appName, '我的App');
  assert.equal(opts.versionName, '1.5.0');
  assert.equal(opts.applicationId, 'com.tide.xhs.runner');

  assert.equal(isSafeGitHubHttpUrl('https://github.com/alice/tide/releases/download/v1/app.apk'), true);
  assert.equal(isSafeGitHubHttpUrl('https://objects.githubusercontent.com/some-file'), true);
  assert.equal(isSafeGitHubHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeGitHubHttpUrl('http://127.0.0.1:18610/evil'), false);
});

test('summarizeCloudBuildPoll maps queued, in_progress, and completed signed APK releases cleanly', () => {
  const queued = summarizeCloudBuildPoll(
    {
      id: 101,
      status: 'queued',
      conclusion: null,
      html_url: 'https://github.com/alice/tide/actions/runs/101',
      head_sha: 'abcdef1234567',
    },
    null
  );
  assert.equal(queued.stage, 'queued');
  assert.equal(queued.runId, 101);

  const done = summarizeCloudBuildPoll(
    {
      id: 102,
      status: 'completed',
      conclusion: 'success',
      html_url: 'https://github.com/alice/tide/actions/runs/102',
      head_sha: 'abcdef1234567',
    },
    {
      tag_name: 'v1.5.0-888888',
      html_url: 'https://github.com/alice/tide/releases/tag/v1.5.0-888888',
      assets: [
        {
          id: 999,
          name: 'tide-xhs-standalone-v1.5.0-888888.apk',
          size: 5120000,
          browser_download_url:
            'https://github.com/alice/tide/releases/download/v1.5.0-888888/tide-xhs-standalone-v1.5.0-888888.apk',
        },
      ],
    }
  );
  assert.equal(done.stage, 'success');
  assert.equal(done.apkName, 'tide-xhs-standalone-v1.5.0-888888.apk');
  assert.equal(done.apkAssetId, 999);
  assert.ok(done.apkDirectUrl?.endsWith('.apk'));

  const failed = summarizeCloudBuildPoll(
    {
      id: 103,
      status: 'completed',
      conclusion: 'failure',
      html_url: 'https://github.com/alice/tide/actions/runs/103',
      head_sha: 'abcdef1234567',
    },
    null
  );
  assert.equal(failed.stage, 'failure');
});

test('evaluateGitHubRepoDiagnosis pinpoints read-only Fine-grained PAT, missing Classic workflow scope, and ready state', () => {
  assert.equal(detectGitHubTokenKind('github_pat_11ABC'), 'fine-grained');
  assert.equal(detectGitHubTokenKind('ghp_abc123'), 'classic');
  assert.deepEqual(parseOAuthScopesHeader('repo, workflow'), ['repo', 'workflow']);

  const readOnlyFineGrained = evaluateGitHubRepoDiagnosis({
    tokenKind: 'fine-grained',
    userStatus: 200,
    userLogin: 'Stillchess',
    classicScopes: [],
    repoFullName: 'Stillchess/TIDE',
    repoStatus: 200,
    repoPrivate: false,
    defaultBranch: 'main',
    canPush: false,
  });
  assert.equal(readOnlyFineGrained.readyToDispatch, false);
  assert.equal(readOnlyFineGrained.code, 'NO_WRITE_PERMISSION');

  const missingWorkflow = evaluateGitHubRepoDiagnosis({
    tokenKind: 'classic',
    userStatus: 200,
    userLogin: 'Stillchess',
    classicScopes: ['repo'],
    repoFullName: 'Stillchess/TIDE',
    repoStatus: 200,
    canPush: true,
  });
  assert.equal(missingWorkflow.readyToDispatch, false);
  assert.equal(missingWorkflow.code, 'MISSING_WORKFLOW_SCOPE');

  const ready = evaluateGitHubRepoDiagnosis({
    tokenKind: 'classic',
    userStatus: 200,
    userLogin: 'Stillchess',
    classicScopes: ['repo', 'workflow'],
    repoFullName: 'Stillchess/TIDE',
    repoStatus: 200,
    canPush: true,
  });
  assert.equal(ready.readyToDispatch, true);
  assert.equal(ready.code, 'READY');

  const stepErr = formatGitHubStepError(
    '推送独立出包分支 tide-apk-build（含 .github/workflows）',
    404,
    'Not Found',
    'fine-grained',
    'Stillchess/TIDE'
  );
  assert.ok(stepErr.includes('Workflows'));
});

test('generated Kotlin files contain zero illegal double-quoted string escapes and type-annotate empty lists', () => {
  const entries = generateAndroidKotlinProjectFiles(
    {
      ...DEFAULT_TIDE_CONFIG,
      excludeWords: [],
    },
    DEFAULT_AUTH_SCOPES,
    { rootPrefix: '' }
  );

  const configKt = String(entries.find((e) => e.path.endsWith('TideConfig.kt'))?.content || '');
  assert.ok(configKt.includes('val EXCLUDE_WORDS: List<String> = listOf()'));
  assert.ok(configKt.includes('val DEFAULT_KEYWORDS: List<String> = listOf('));

  for (const entry of entries.filter((e) => e.path.endsWith('.kt'))) {
    const src = String(entry.content);
    const withoutRawStrings = src.replace(/"""[\s\S]*?"""/g, '""');
    const doubleQuotedStrings = withoutRawStrings.match(/"(?:[^"\\]|\\.)*"/g) || [];
    for (const literal of doubleQuotedStrings) {
      const badEscape = literal.match(/\\(?![tbnr'"\\$u])/);
      assert.equal(
        badEscape,
        null,
        `Illegal Kotlin string escape ${badEscape?.[0]} in ${entry.path}: ${literal}`
      );
    }
  }

  const excerpt = extractGradleFailureExcerpt(
    [
      '2026-12-24T12:10:01.000Z > Task :app:compileReleaseKotlin FAILED',
      '2026-12-24T12:10:01.100Z e: file:///work/TideAccessibilityService.kt:297:50 Illegal escape: \\s',
      '2026-12-24T12:10:01.200Z FAILURE: Build failed with an exception.',
    ].join('\n')
  );
  assert.ok(excerpt.includes('Illegal escape'));
  assert.ok(excerpt.includes('FAILURE: Build failed'));
});
