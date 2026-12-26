import { AuthScopes, TideConfig } from './types';
import {
  CloudApkBuildOptions,
  escapeXmlText,
  sanitizeBuildOptions,
} from './cloudApk';

export interface ZipFileEntry {
  path: string;
  content: string | Uint8Array;
}

export interface ApkValidationResult {
  valid: boolean;
  fileName: string;
  sizeBytes: number;
  sizeLabel: string;
  error?: string;
}

const MAX_APK_SIZE_BYTES = 300 * 1024 * 1024; // 300 MB

/**
 * Formats file byte size into a clean human-readable string.
 */
export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Validates that an imported file is a real Android APK (ZIP container with PK\x03\x04 magic bytes).
 */
export function validateApkFile(
  fileName: string,
  headerBytes: Uint8Array,
  sizeBytes: number
): ApkValidationResult {
  const cleanName = (fileName || '').trim();
  const sizeLabel = formatByteSize(sizeBytes);

  if (!cleanName.toLowerCase().endsWith('.apk')) {
    return {
      valid: false,
      fileName: cleanName || '未命名文件',
      sizeBytes,
      sizeLabel,
      error: '请选择后缀为 .apk 的真实安卓安装包文件。',
    };
  }

  if (sizeBytes < 32) {
    return {
      valid: false,
      fileName: cleanName,
      sizeBytes,
      sizeLabel,
      error: 'APK 文件体积异常偏小或为空，无法安装到手机。',
    };
  }

  if (sizeBytes > MAX_APK_SIZE_BYTES) {
    return {
      valid: false,
      fileName: cleanName,
      sizeBytes,
      sizeLabel,
      error: 'APK 体积超过 300 MB 上限，建议改用电脑终端直接执行 adb install -r。',
    };
  }

  // Android APKs are ZIP archives starting with local file header signature 0x50 0x4B 0x03 0x04 ("PK\x03\x04")
  const hasZipMagic =
    headerBytes.length >= 4 &&
    headerBytes[0] === 0x50 &&
    headerBytes[1] === 0x4b &&
    headerBytes[2] === 0x03 &&
    headerBytes[3] === 0x04;

  if (!hasZipMagic) {
    return {
      valid: false,
      fileName: cleanName,
      sizeBytes,
      sizeLabel,
      error: '文件头校验未通过（非标准 APK/ZIP 结构），请确认不是改后缀的文本或损坏文件。',
    };
  }

  return {
    valid: true,
    fileName: cleanName,
    sizeBytes,
    sizeLabel,
  };
}

// Precomputed IEEE 802.3 CRC32 lookup table
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Pure TypeScript zero-dependency ZIP builder (STORE method + UTF-8 flag bit 11).
 * Output opens cleanly in Windows Explorer, macOS Archive Utility, Android, AutoX.js, and Android Studio.
 */
export function createZipArchive(entries: ZipFileEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  // Fixed DOS timestamp: 2026-01-01 00:00:00
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    const normalizedPath = entry.path.replace(/^\/+/, '').replace(/\\/g, '/');
    const nameBytes = encoder.encode(normalizedPath);
    const dataBytes =
      typeof entry.content === 'string' ? encoder.encode(entry.content) : entry.content;
    const checksum = crc32(dataBytes);
    const size = dataBytes.length;

    // Local File Header (30 bytes + filename)
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLength = offset + centralSize + eocd.length;
  const result = new Uint8Array(totalLength);
  let cursor = 0;
  for (const part of localParts) {
    result.set(part, cursor);
    cursor += part.length;
  }
  for (const part of centralParts) {
    result.set(part, cursor);
    cursor += part.length;
  }
  result.set(eocd, cursor);

  return result;
}

/**
 * Generates an upgraded v1.4 AutoX.js APK-packable project ZIP
 * (project.json + main.js + README) ready to package into a standalone .apk right on the phone.
 */
export function generateAutoXApkProjectFiles(
  config: TideConfig,
  authScopes: AuthScopes
): ZipFileEntry[] {
  const keywords = config.keywords.filter((k) => k.status !== 'low').map((k) => k.word);
  const activeKeywords = keywords.length > 0 ? keywords : [config.niche || '家居收纳'];
  const allowLike = authScopes.interact && config.interactions.like.enabled;
  const allowCollect = authScopes.interact && config.interactions.collect.enabled;

  const projectJson = JSON.stringify(
    {
      name: '潮汐小红书巡航',
      main: 'main.js',
      ignore: ['build'],
      packageName: 'com.tide.xhs.runner',
      versionName: '1.4.0',
      versionCode: 140,
      launchConfig: {
        displaySplash: false,
        hideLogs: false,
        splashText: '潮汐 · 合规观看巡航',
        stableMode: true,
      },
      optimization: {
        removeOpenCv: true,
        unusedResources: false,
      },
      permissionConfig: {
        manifestPermissions: [
          'android.permission.SYSTEM_ALERT_WINDOW',
          'android.permission.FOREGROUND_SERVICE',
          'android.permission.WAKE_LOCK',
        ],
        requestListOnStartup: [],
      },
    },
    null,
    2
  );

  const mainJs = `// 潮汐 (TIDE) 独立 APK 手机端直跑版 v1.4 (AutoX.js / AutoJs6)
// 模式: 个人自用（不限时长） · 赛道: ${config.niche}
// 支持：自动排除AI回答、防滑入UP主主页/用户栏自动重定向、多段评论区深度浏览、悬浮球临时接管

const CONFIG = {
  niche: ${JSON.stringify(config.niche)},
  keywords: ${JSON.stringify(activeKeywords)},
  excludeWords: ${JSON.stringify(config.excludeWords)},
  videoRatio: ${config.videoRatio},
  videoWatchPolicy: ${JSON.stringify(config.videoWatchPolicy ?? 'range')},
  videoWatchPercent: ${config.videoWatchPercent ?? 80},
  videoFullWatchMaxSec: ${config.videoFullWatchMaxSec ?? 180},
  imageReadPolicy: ${JSON.stringify(config.imageReadPolicy ?? 'partial')},
  imageReadPercent: ${config.imageReadPercent ?? 100},
  imageFlipMin: ${config.imageFlipMin},
  imageFlipMax: ${config.imageFlipMax},
  commentReadEnabled: ${config.commentReadEnabled ?? true},
  commentScrollCount: ${config.commentScrollCount ?? 3},
  commentScrollDwellSec: ${config.commentScrollDwellSec ?? 3.5},
  swipeDurationMs: ${Math.round(config.swipeDurationMs)},
  minDwellSec: ${config.minDwellSec},
  maxDwellSec: ${config.maxDwellSec},
  dailyMaxSwipes: ${config.dailyMaxSwipes},
  skipLiveAndAds: ${config.skipLiveAndAds},
  interactionsAuthorized: ${authScopes.interact},
  likeEnabled: ${allowLike},
  collectEnabled: ${allowCollect},
};

auto.waitFor();
device.keepScreenOn(3600 * 1000);

let isPaused = false;
let isStopped = false;

const win = floaty.window(
  <horizontal bg="#E617232E" padding="8 6" gravity="center_vertical">
    <text id="status" text="潮汐巡航中" textColor="#5ED9BF" textSize="12sp" marginRight="10" />
    <button id="toggleBtn" text="临时接管" textSize="11sp" style="Widget.AppCompat.Button.Colored" />
    <button id="stopBtn" text="急停" textSize="11sp" marginLeft="6" />
  </horizontal>
);
win.setPosition(36, 180);

win.toggleBtn.click(() => {
  isPaused = !isPaused;
  ui.run(() => {
    win.toggleBtn.setText(isPaused ? "恢复巡航" : "临时接管");
    win.status.setText(isPaused ? "人工接管中" : "潮汐巡航中");
  });
  toast(isPaused ? "已让出手机，自由浏览后点「恢复巡航」" : "已恢复潮汐巡航");
});

win.stopBtn.click(() => {
  isStopped = true;
  toast("潮汐已安全停止");
  exit();
});

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function safeSleep(sec) {
  const end = Date.now() + Math.round(sec * 1000);
  while (Date.now() < end && !isStopped) {
    while (isPaused && !isStopped) sleep(300);
    sleep(200);
  }
}

function dismissPopupsAndAntiDrift() {
  const teen = text("我知道了").findOne(150);
  if (teen) { teen.click(); return true; }
  const skip = text("暂不更新").findOne(150);
  if (skip) { skip.click(); return true; }

  if (text("发私信").exists() || textContains("TA还没有").exists()) {
    toast("检测到误入作者主页，自动返回");
    back();
    safeSleep(1.1);
    return true;
  }

  if (textContains("小红书号:").exists() && text("用户").exists()) {
    const imgTab = text("图片").findOne(200) || text("全部").findOne(200);
    if (imgTab) {
      toast("检测到偏移至用户栏，自动切回笔记列表");
      imgTab.click();
      safeSleep(1.2);
      return true;
    }
  }
  return false;
}

function swipeUpFeed() {
  const w = device.width;
  const h = device.height;
  gesture(
    Math.round(CONFIG.swipeDurationMs * rand(0.9, 1.12)),
    [Math.round(w * rand(0.48, 0.56)), Math.round(h * rand(0.76, 0.82))],
    [Math.round(w * rand(0.46, 0.54)), Math.round(h * rand(0.20, 0.28))]
  );
}

function flipImagePage() {
  const w = device.width;
  const h = device.height;
  gesture(
    Math.round(rand(260, 380)),
    [Math.round(w * rand(0.76, 0.82)), Math.round(h * rand(0.42, 0.50))],
    [Math.round(w * rand(0.18, 0.24)), Math.round(h * rand(0.42, 0.50))]
  );
}

function readCommentsDeeply() {
  if (!CONFIG.commentReadEnabled) return;
  for (let s = 1; s <= CONFIG.commentScrollCount; s++) {
    if (isStopped) return;
    while (isPaused && !isStopped) sleep(300);
    if (dismissPopupsAndAntiDrift()) return;
    if (textContains("到底了").exists() || textContains("没有更多评论").exists()) break;
    swipeUpFeed();
    safeSleep(CONFIG.commentScrollDwellSec * rand(0.85, 1.15));
  }
}

threads.start(() => {
  app.launchPackage("com.xingin.xhs");
  safeSleep(2.5);

  if (CONFIG.keywords.length > 0) {
    const kw = CONFIG.keywords[0];
    app.startActivity({
      action: "android.intent.action.VIEW",
      data: "xhsdiscover://search/result?keyword=" + encodeURIComponent(kw),
      packageName: "com.xingin.xhs",
    });
    safeSleep(2.5);
  }

  for (let step = 1; (CONFIG.dailyMaxSwipes <= 0 || step <= CONFIG.dailyMaxSwipes) && !isStopped; step++) {
    while (isPaused && !isStopped) sleep(300);
    if (dismissPopupsAndAntiDrift()) continue;

    const pageNode = textMatches(/^\\d{1,2}\\/\\d{1,2}$/).findOne(250);
    if (pageNode) {
      const parts = String(pageNode.text()).split("/");
      const cur = Number(parts[0]) || 1;
      const total = Number(parts[1]) || 1;
      const targetFlips =
        CONFIG.imageReadPolicy === "full"
          ? Math.max(0, total - cur)
          : Math.min(Math.max(0, total - cur), Math.round(rand(CONFIG.imageFlipMin, CONFIG.imageFlipMax)));

      safeSleep(rand(2.0, 3.5));
      for (let f = 0; f < targetFlips && !isStopped; f++) {
        while (isPaused && !isStopped) sleep(300);
        flipImagePage();
        safeSleep(rand(1.8, 3.2));
        if (dismissPopupsAndAntiDrift()) break;
      }
      readCommentsDeeply();
      back();
      safeSleep(1.3);
      continue;
    }

    const dwell = rand(CONFIG.minDwellSec, CONFIG.maxDwellSec);
    safeSleep(dwell);
    swipeUpFeed();
    safeSleep(rand(${config.swipeIntervalMinSec}, ${config.swipeIntervalMaxSec}));
  }

  toast("潮汐今日任务完成，已自动安全停止");
  exit();
});
`;

  const readme = `潮汐 (TIDE) · 30 秒手机本地打包独立 APK 步骤说明
================================================

【操作步骤】
1. 把本文件 tide-xhs-autox-apk-project.zip 传到你的安卓测试机。
2. 在手机上安装并打开 AutoX.js（或 AutoJs6），点右下角「+」→「导入项目」，选中本 zip 解压后的文件夹（包含 project.json 和 main.js）。
3. 点击该项目右侧「⋮」→「打包应用」→ 确认应用名「潮汐小红书巡航」与包名 com.tide.xhs.runner → 点击打包。
4. 约 30 秒后即可生成独立 .apk 安装包，开启「无障碍服务」与「悬浮窗」权限即可脱离电脑独立运行！

【已同步的潮汐配置】
- 当前赛道：${config.niche}
- 赛道关键词：${activeKeywords.join('、')}
- 图文策略：${config.imageReadPolicy ?? 'partial'} | 视频策略：${config.videoWatchPolicy ?? 'range'}
- 评论深度：${config.commentReadEnabled ? `下滑 ${config.commentScrollCount ?? 3} 段，每段 ${config.commentScrollDwellSec ?? 3.5}s` : '关闭'}
- 互动合规锁：${authScopes.interact ? '已授权' : '严格锁定（仅观看与搜索）'}
`;

  return [
    { path: 'tide-xhs-autox/project.json', content: projectJson },
    { path: 'tide-xhs-autox/main.js', content: mainJs },
    { path: 'tide-xhs-autox/README-手机打包APK步骤.txt', content: readme },
  ];
}

export interface AndroidProjectGenerationOptions {
  buildOptions?: Partial<CloudApkBuildOptions>;
  /**
   * Prefix for entry paths inside the archive/repo.
   * Defaults to 'tide-xhs-android/' for downloadable ZIPs; pass '' when pushing to a GitHub repo root.
   */
  rootPrefix?: string;
}

/**
 * Generates a complete, standalone, buildable Native Android Kotlin Accessibility + Floating-Overlay App
 * including a GitHub Actions workflow that auto-signs a Release APK and publishes a direct .apk download link.
 */
export function generateAndroidKotlinProjectFiles(
  config: TideConfig,
  authScopes: AuthScopes,
  options?: AndroidProjectGenerationOptions
): ZipFileEntry[] {
  const buildOpts = sanitizeBuildOptions(options?.buildOptions);
  const rawPrefix = options?.rootPrefix !== undefined ? options.rootPrefix : 'tide-xhs-android/';
  const prefix = rawPrefix ? (rawPrefix.endsWith('/') ? rawPrefix : `${rawPrefix}/`) : '';

  const keywords = config.keywords.filter((k) => k.status !== 'low').map((k) => k.word);
  const activeKeywords = keywords.length > 0 ? keywords : [config.niche || '家居收纳'];
  const ktKeywords = activeKeywords.map((w) => JSON.stringify(w)).join(', ');
  const ktExcludes = config.excludeWords.map((w) => JSON.stringify(w)).join(', ');
  const versionParts = buildOpts.versionName.split('.').map((n) => Number(n) || 0);
  const versionCode = Math.max(
    150,
    (versionParts[0] || 1) * 10000 + (versionParts[1] || 5) * 100 + (versionParts[2] || 0)
  );
  const xmlAppName = escapeXmlText(buildOpts.appName);

  const settingsGradle = `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "TideXhsStandalone"
include(":app")
`;

  const rootBuildGradle = `plugins {
    id("com.android.application") version "8.5.2" apply false
    id("org.jetbrains.kotlin.android") version "1.9.24" apply false
}
`;

  const gradleProperties = `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`;

  const appBuildGradle = `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

val releaseKeystorePath = System.getenv("TIDE_KEYSTORE_PATH") ?: ""
val releaseKeystorePass = System.getenv("TIDE_KEYSTORE_PASS") ?: ""
val releaseKeyAlias = System.getenv("TIDE_KEY_ALIAS") ?: "tide"
val releaseKeyPass = System.getenv("TIDE_KEY_PASS") ?: releaseKeystorePass

android {
    namespace = "com.tide.xhs"
    compileSdk = 34

    defaultConfig {
        applicationId = ${JSON.stringify(buildOpts.applicationId)}
        minSdk = 26
        targetSdk = 34
        versionCode = ${versionCode}
        versionName = ${JSON.stringify(buildOpts.versionName)}
    }

    signingConfigs {
        if (releaseKeystorePath.isNotEmpty() && file(releaseKeystorePath).exists()) {
            create("release") {
                storeFile = file(releaseKeystorePath)
                storePassword = releaseKeystorePass
                keyAlias = releaseKeyAlias
                keyPassword = releaseKeyPass
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = if (releaseKeystorePath.isNotEmpty() && file(releaseKeystorePath).exists()) {
                signingConfigs.getByName("release")
            } else {
                signingConfigs.getByName("debug")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    lint {
        checkReleaseBuilds = false
        abortOnError = false
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("com.google.android.material:material:1.12.0")
}
`;

  const manifestXml = `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS" />

    <queries>
        <package android:name="com.xingin.xhs" />
    </queries>

    <application
        android:allowBackup="false"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.MaterialComponents.Light.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".TideAccessibilityService"
            android:exported="false"
            android:label="@string/accessibility_service_label"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>
    </application>
</manifest>
`;

  const stringsXml = `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="app_name">${xmlAppName}</string>
    <string name="accessibility_service_label">${xmlAppName} · 无障碍服务</string>
    <string name="accessibility_service_desc">独立免电脑运行小红书垂直赛道巡航：自动排除AI回答、图文长文案与评论区智能识别、防滑入作者主页重定向与人工临时接管。</string>
</resources>
`;

  const accessibilityConfigXml = `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged|typeWindowContentChanged|typeViewScrolled|typeTouchInteractionStart"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagReportViewIds|flagRetrieveInteractiveWindows"
    android:canPerformGestures="true"
    android:canRetrieveWindowContent="true"
    android:description="@string/accessibility_service_desc"
    android:notificationTimeout="150"
    android:packageNames="com.xingin.xhs" />
`;

  const tideConfigKt = `package com.tide.xhs

import android.content.Context

object TideConfig {
    const val BUILD_TAG = ${JSON.stringify(buildOpts.buildTag)}
    const val APP_NAME = ${JSON.stringify(buildOpts.appName)}
    const val AUTH_CODE = ${JSON.stringify(authScopes.authCode)}
    const val NICHE = ${JSON.stringify(config.niche)}
    val DEFAULT_KEYWORDS: List<String> = listOf(${ktKeywords})
    val EXCLUDE_WORDS: List<String> = listOf(${ktExcludes})
    const val VIDEO_RATIO = ${config.videoRatio}
    const val VIDEO_WATCH_POLICY = ${JSON.stringify(config.videoWatchPolicy ?? 'range')}
    const val VIDEO_WATCH_PERCENT = ${config.videoWatchPercent ?? 80}
    const val VIDEO_FULL_WATCH_MAX_SEC = ${config.videoFullWatchMaxSec ?? 180}
    const val IMAGE_READ_POLICY = ${JSON.stringify(config.imageReadPolicy ?? 'partial')}
    const val IMAGE_READ_PERCENT = ${config.imageReadPercent ?? 100}
    const val IMAGE_FLIP_MIN = ${config.imageFlipMin}
    const val IMAGE_FLIP_MAX = ${config.imageFlipMax}
    const val COMMENT_READ_ENABLED = ${config.commentReadEnabled ?? true}
    const val COMMENT_SCROLL_COUNT = ${config.commentScrollCount ?? 3}
    const val COMMENT_SCROLL_DWELL_MS = ${Math.round((config.commentScrollDwellSec ?? 3.5) * 1000)}L
    const val TAKEOVER_RESUME_MODE = ${JSON.stringify(config.userTakeoverMode === 'auto_resume' ? 'auto_idle' : 'manual')}
    const val TAKEOVER_IDLE_SEC = ${config.userTakeoverAutoResumeSec ?? 15}
    const val SWIPE_DURATION_MS = ${Math.round(config.swipeDurationMs)}L
    const val MIN_DWELL_MS = ${Math.round(config.minDwellSec * 1000)}L
    const val MAX_DWELL_MS = ${Math.round(config.maxDwellSec * 1000)}L
    const val DAILY_MAX_SWIPES = ${config.dailyMaxSwipes}
    const val SKIP_LIVE_AND_ADS = ${config.skipLiveAndAds}
    const val QUIET_HOURS_ENABLED = ${config.nightQuietEnabled}
    const val QUIET_START = ${JSON.stringify((config.nightQuietWindow || '23:00–07:00').split(/[–-]/)[0]?.trim() || '23:00')}
    const val QUIET_END = ${JSON.stringify((config.nightQuietWindow || '23:00–07:00').split(/[–-]/)[1]?.trim() || '07:00')}
    const val INTERACTIONS_AUTHORIZED = ${authScopes.interact}

    private const val PREFS_NAME = "tide_runtime_prefs"
    private const val KEY_KEYWORDS = "custom_keywords"
    private const val KEY_COMMENTS_ON = "comments_enabled"

    fun loadKeywords(context: Context): List<String> {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_KEYWORDS, null)
        if (raw.isNullOrBlank()) return DEFAULT_KEYWORDS
        val parsed = raw.split(Regex("[,，、\\n]+"))
            .map { it.trim() }
            .filter { it.isNotEmpty() }
        return if (parsed.isNotEmpty()) parsed else DEFAULT_KEYWORDS
    }

    fun saveKeywords(context: Context, rawText: String) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_KEYWORDS, rawText.trim())
            .apply()
    }

    fun isCommentReadEnabled(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_COMMENTS_ON, COMMENT_READ_ENABLED)
    }

    fun setCommentReadEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_COMMENTS_ON, enabled)
            .apply()
    }
}
`;

  const serviceKt = `package com.tide.xhs

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Color
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.util.Calendar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.random.Random

/**
 * 潮汐 (TIDE) 原生独立无障碍引擎 v1.5
 */
class TideAccessibilityService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    private var windowManager: WindowManager? = null
    private var overlayView: View? = null
    private var statusBadge: TextView? = null
    private var toggleBtn: Button? = null

    private var lastAgentGestureAt = 0L
    private var lastHumanTouchAt = 0L
    private var keywordIndex = 0
    private var notesSinceKeywordSwitch = 0

    private enum class NotePhase { IDLE, FLIPPING_IMAGES, READING_BODY, READING_COMMENTS }
    private var notePhase = NotePhase.IDLE
    private var remainingFlips = 0
    private var lastImagePage = 1
    private var bodyScrollsUsed = 0
    private var commentSegmentsUsed = 0
    private var commentSegmentsCap = 1
    private var lastViewportFp = ""

    companion object {
        @Volatile var instance: TideAccessibilityService? = null
        @Volatile var isRunning: Boolean = false
        @Volatile var isUserTakeover: Boolean = false
        @Volatile var statusText: String = "待机就绪"
        @Volatile var swipesToday: Int = 0
        @Volatile var notesToday: Int = 0
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        statusText = "无障碍服务已就绪"
        if (Settings.canDrawOverlays(this)) {
            showFloatingOverlay()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        removeFloatingOverlay()
        handler.removeCallbacksAndMessages(null)
        if (instance === this) instance = null
    }

    override fun onInterrupt() {
        stopCruise("无障碍服务被系统中断")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || !isRunning) return
        if (event.eventType == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START) {
            val now = System.currentTimeMillis()
            if (now - lastAgentGestureAt > 950L) {
                lastHumanTouchAt = now
                if (!isUserTakeover) {
                    isUserTakeover = true
                    updateStatus("人工接管中 · 不抢控")
                    if (TideConfig.TAKEOVER_RESUME_MODE == "auto_idle") {
                        scheduleIdleResumeCheck()
                    }
                }
            }
        }
    }

    fun startCruiseAndOpenXhs(deepLinkFirstKeyword: Boolean = true) {
        if (Settings.canDrawOverlays(this)) {
            showFloatingOverlay()
        }
        isRunning = true
        isUserTakeover = false
        resetNoteState()
        updateStatus("启动小红书 · \${TideConfig.NICHE}")
        if (deepLinkFirstKeyword) {
            openXhsSearchKeyword()
        } else {
            val launch = packageManager.getLaunchIntentForPackage("com.xingin.xhs")
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(launch)
            }
        }
        scheduleNextTick(2600L)
    }

    fun toggleTakeover() {
        if (!isRunning) {
            startCruiseAndOpenXhs(false)
            return
        }
        isUserTakeover = !isUserTakeover
        if (isUserTakeover) {
            updateStatus("人工接管中 · 点击恢复")
        } else {
            resetNoteState()
            updateStatus("已恢复巡航 · \${TideConfig.NICHE}")
            scheduleNextTick(900L)
        }
    }

    fun stopCruise(reason: String = "已安全停止") {
        isRunning = false
        isUserTakeover = false
        resetNoteState()
        handler.removeCallbacksAndMessages(null)
        updateStatus(reason)
    }

    private fun resetNoteState() {
        notePhase = NotePhase.IDLE
        remainingFlips = 0
        lastImagePage = 1
        bodyScrollsUsed = 0
        commentSegmentsUsed = 0
        commentSegmentsCap = 1
        lastViewportFp = ""
    }

    private fun scheduleIdleResumeCheck() {
        handler.postDelayed({
            if (!isRunning || !isUserTakeover) return@postDelayed
            val idleMs = System.currentTimeMillis() - lastHumanTouchAt
            if (idleMs >= TideConfig.TAKEOVER_IDLE_SEC * 1000L) {
                isUserTakeover = false
                resetNoteState()
                updateStatus("无触控自动恢复巡航")
                scheduleNextTick(900L)
            } else {
                scheduleIdleResumeCheck()
            }
        }, 2000L)
    }

    private fun scheduleNextTick(delayMs: Long) {
        handler.removeCallbacksAndMessages(null)
        handler.postDelayed({
            if (!isRunning || isUserTakeover) return@postDelayed
            if (TideConfig.DAILY_MAX_SWIPES > 0 && swipesToday >= TideConfig.DAILY_MAX_SWIPES) {
                stopCruise("已达单日上限 (\${TideConfig.DAILY_MAX_SWIPES})")
                return@postDelayed
            }
            if (isWithinQuietHours()) {
                updateStatus("夜间静默时段 · 暂停中")
                scheduleNextTick(30_000L)
                return@postDelayed
            }
            runSmartStep()
        }, delayMs)
    }

    private fun openXhsSearchKeyword() {
        val keywords = TideConfig.loadKeywords(this)
        val kw = keywords[keywordIndex % keywords.size]
        keywordIndex += 1
        notesSinceKeywordSwitch = 0
        try {
            val intent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("xhsdiscover://search/result?keyword=\${Uri.encode(kw)}")
            ).apply {
                setPackage("com.xingin.xhs")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            updateStatus("搜索「\$kw」")
        } catch (_: Throwable) {
            val fallback = packageManager.getLaunchIntentForPackage("com.xingin.xhs")
            if (fallback != null) {
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(fallback)
            }
        }
    }

    private data class NodeInfo(val text: String, val bounds: Rect, val clickable: Boolean, val node: AccessibilityNodeInfo)

    private fun collectNodes(root: AccessibilityNodeInfo, out: MutableList<NodeInfo>) {
        val label = (root.text?.toString() ?: root.contentDescription?.toString() ?: "").trim()
        val rect = Rect()
        root.getBoundsInScreen(rect)
        if (label.isNotEmpty() || root.isClickable) {
            out.add(NodeInfo(label, rect, root.isClickable, root))
        }
        for (i in 0 until root.childCount) {
            val child = root.getChild(i) ?: continue
            collectNodes(child, out)
        }
    }

    private fun runSmartStep() {
        val root = rootInActiveWindow ?: run {
            scheduleNextTick(1500L)
            return
        }
        val pkg = root.packageName?.toString() ?: ""
        if (pkg.isNotEmpty() && pkg != "com.xingin.xhs") {
            updateStatus("等待切回小红书…")
            scheduleNextTick(2500L)
            return
        }

        val dm = resources.displayMetrics
        val w = dm.widthPixels
        val h = dm.heightPixels
        val nodes = mutableListOf<NodeInfo>()
        collectNodes(root, nodes)
        val labels = nodes.mapNotNull { it.text.takeIf { s -> s.isNotEmpty() } }

        val popupTarget = nodes.firstOrNull {
            it.clickable && (it.text == "我知道了" || it.text == "暂不更新" || it.text == "以后再说" || it.text == "跳过")
        }
        if (popupTarget != null) {
            popupTarget.node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            updateStatus("已关闭弹窗")
            scheduleNextTick(1200L)
            return
        }

        val isAiAnswer = labels.any { it.contains("问点点") } &&
            (labels.any { it.contains("ai参考", ignoreCase = true) || it.contains("继续追问") })
        if (isAiAnswer) {
            resetNoteState()
            updateStatus("排除 AI 回答页 · 返回")
            performGlobalAction(GLOBAL_ACTION_BACK)
            scheduleNextTick(1100L)
            return
        }

        if (labels.any { it == "发私信" || it.contains("TA还没有") }) {
            resetNoteState()
            updateStatus("防偏航：退出作者主页")
            performGlobalAction(GLOBAL_ACTION_BACK)
            scheduleNextTick(1200L)
            return
        }

        if (labels.any { it.contains("小红书号:") } && labels.any { it == "用户" }) {
            resetNoteState()
            val tab = nodes.firstOrNull { it.clickable && (it.text == "全部" || it.text == "图片") }
            if (tab != null) {
                tab.node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                updateStatus("防偏航：切回笔记列表")
                scheduleNextTick(1400L)
                return
            }
        }

        val isNoteDetail = labels.any {
            it.contains("说点什么") || Regex("""^共\\s*[\\d.]+[万wW]?\\s*条评论$""").matches(it)
        }
        val hasSeekBar = nodes.any { it.node.className?.toString()?.contains("SeekBar") == true }

        if (isNoteDetail && !hasSeekBar) {
            handleImageNoteDetail(nodes, labels, w, h)
            return
        }
        if (isNoteDetail && hasSeekBar) {
            handleVideoDetail(labels)
            return
        }

        resetNoteState()
        if (notesSinceKeywordSwitch >= 5 && TideConfig.loadKeywords(this).size > 1) {
            openXhsSearchKeyword()
            scheduleNextTick(2600L)
            return
        }

        val aiDisclaimerY = nodes.firstOrNull {
            it.text.contains("ai参考", ignoreCase = true) || it.text.contains("以下内容由AI", ignoreCase = true)
        }?.bounds?.bottom ?: 0
        val minCardY = max((h * 0.16f).toInt(), aiDisclaimerY + 120)

        val candidateCards = nodes.filter { n ->
            n.clickable &&
                n.text.length >= 6 &&
                n.bounds.top >= minCardY &&
                n.bounds.bottom <= (h * 0.90f).toInt() &&
                !TideConfig.EXCLUDE_WORDS.any { ex -> ex.isNotBlank() && n.text.contains(ex, ignoreCase = true) } &&
                !(TideConfig.SKIP_LIVE_AND_ADS && (n.text.contains("直播中") || n.text.contains("广告") || n.text.contains("赞助")))
        }

        if (candidateCards.isNotEmpty() && Random.nextFloat() < 0.72f) {
            val pick = candidateCards[Random.nextInt(min(candidateCards.size, 4))]
            notesSinceKeywordSwitch += 1
            notesToday += 1
            updateStatus("打开笔记：\${pick.text.take(8)}…")
            tapPoint(pick.bounds.centerX().toFloat(), pick.bounds.centerY().toFloat())
            scheduleNextTick(2200L)
            return
        }

        performSwipeUp()
        swipesToday += 1
        updateStatus("浏览列表 · 已滑 \$swipesToday 次")
        scheduleNextTick(Random.nextLong(1800L, 3200L))
    }

    private fun handleVideoDetail(labels: List<String>) {
        val combinedRegex = Regex("""(\\d{1,2}:\\d{2})\\s*/\\s*(\\d{1,2}:\\d{2})""")
        var totalSec: Int? = null
        for (txt in labels) {
            val m = combinedRegex.find(txt)
            if (m != null) {
                totalSec = parseClockSeconds(m.groupValues[2])
                break
            }
        }
        val watchSec = when {
            TideConfig.VIDEO_WATCH_POLICY == "full" && totalSec != null ->
                min(totalSec, TideConfig.VIDEO_FULL_WATCH_MAX_SEC).coerceAtLeast(4)
            TideConfig.VIDEO_WATCH_POLICY == "percent" && totalSec != null ->
                min((totalSec * TideConfig.VIDEO_WATCH_PERCENT / 100.0).roundToInt(), TideConfig.VIDEO_FULL_WATCH_MAX_SEC).coerceAtLeast(4)
            else -> {
                val minMs = TideConfig.MIN_DWELL_MS.coerceAtLeast(1000L)
                val maxMs = max(minMs + 1000L, TideConfig.MAX_DWELL_MS + 1L)
                (Random.nextLong(minMs, maxMs) / 1000L).toInt()
            }
        }
        notesToday += 1
        updateStatus("观看视频 · 停留 \${watchSec}s")
        handler.postDelayed({
            if (!isRunning || isUserTakeover) return@postDelayed
            performSwipeUp()
            swipesToday += 1
            scheduleNextTick(1500L)
        }, watchSec * 1000L)
    }

    private fun handleImageNoteDetail(nodes: List<NodeInfo>, labels: List<String>, w: Int, h: Int) {
        val pagePair = parseImageProgress(labels)
        if (notePhase == NotePhase.IDLE) {
            val cur = pagePair?.first ?: 1
            val total = pagePair?.second ?: 1
            lastImagePage = cur
            remainingFlips = when {
                total <= 1 -> 0
                TideConfig.IMAGE_READ_POLICY == "full" -> max(0, total - cur)
                TideConfig.IMAGE_READ_POLICY == "percent" -> {
                    val target = max(1, (total * TideConfig.IMAGE_READ_PERCENT / 100.0).roundToInt())
                    max(0, min(total, target) - cur)
                }
                else -> {
                    val minFlips = TideConfig.IMAGE_FLIP_MIN.coerceAtLeast(0)
                    val maxFlipsExclusive = max(minFlips + 1, TideConfig.IMAGE_FLIP_MAX + 1)
                    min(max(0, total - cur), Random.nextInt(minFlips, maxFlipsExclusive))
                }
            }
            notePhase = if (remainingFlips > 0) NotePhase.FLIPPING_IMAGES else NotePhase.READING_BODY
            updateStatus("图文第 \$cur/\${max(total, 1)} 页")
            scheduleNextTick(Random.nextLong(2200L, 3600L))
            return
        }

        if (notePhase == NotePhase.FLIPPING_IMAGES) {
            if (pagePair != null && pagePair.first >= pagePair.second) {
                remainingFlips = 0
            }
            if (remainingFlips <= 0) {
                notePhase = NotePhase.READING_BODY
                scheduleNextTick(700L)
                return
            }
            remainingFlips -= 1
            performHorizontalFlip(w, h)
            swipesToday += 1
            updateStatus("翻看图文 · 剩余 \$remainingFlips 页")
            scheduleNextTick(Random.nextLong(2000L, 3400L))
            return
        }

        val commentsEnabled = TideConfig.isCommentReadEnabled(this)
        if (!commentsEnabled) {
            finishCurrentImageNote()
            return
        }

        val fp = nodes.filter {
            it.text.isNotEmpty() && it.bounds.top >= (h * 0.14f).toInt() && it.bounds.bottom <= (h * 0.88f).toInt()
        }.take(10).joinToString("|") { it.text.take(18) }

        val commentHeader = nodes.firstOrNull { Regex("""^共\\s*[\\d.]+[万wW]?\\s*条评论$""").matches(it.text) }
        val commentCount = parseCommentCount(labels)
        val hasReachedEnd = labels.any { it.contains("到底了") || it.contains("没有更多评论") }
        val hasReplyRows = labels.any { it.contains("回复") || it == "首评" || it.contains("展开") }
        val commentHeaderInMainView = commentHeader != null && commentHeader.bounds.centerY() <= (h * 0.66f).toInt()
        val inCommentsZone = hasReachedEnd || hasReplyRows || commentHeaderInMainView

        if (notePhase == NotePhase.READING_BODY) {
            if (bodyScrollsUsed == 0) {
                bodyScrollsUsed += 1
                lastViewportFp = fp
                performSwipeUp()
                swipesToday += 1
                updateStatus("下滑查看正文与评论…")
                scheduleNextTick(1200L)
                return
            }

            if (inCommentsZone) {
                if (commentCount == 0) {
                    updateStatus("暂无评论 · 返回")
                    finishCurrentImageNote()
                    return
                }
                notePhase = NotePhase.READING_COMMENTS
                lastViewportFp = fp
                if (hasReachedEnd) {
                    commentSegmentsUsed = 1
                    commentSegmentsCap = 1
                    updateStatus("评论区 1 段已全览（到底了）")
                    scheduleNextTick(TideConfig.COMMENT_SCROLL_DWELL_MS)
                    return
                }
                val adaptiveExtra = when {
                    commentCount != null && commentCount <= 4 -> 1
                    commentCount != null && commentCount <= 10 -> min(TideConfig.COMMENT_SCROLL_COUNT - 1, 2)
                    else -> max(0, TideConfig.COMMENT_SCROLL_COUNT - 1)
                }
                commentSegmentsCap = 1 + max(0, adaptiveExtra)
                commentSegmentsUsed = 1
                updateStatus("阅读评论区 1/\$commentSegmentsCap 段")
                scheduleNextTick(TideConfig.COMMENT_SCROLL_DWELL_MS)
                return
            }

            if (bodyScrollsUsed >= 4 || (fp.isNotEmpty() && fp == lastViewportFp)) {
                finishCurrentImageNote()
                return
            }
            lastViewportFp = fp
            bodyScrollsUsed += 1
            performSwipeUp()
            swipesToday += 1
            updateStatus("阅读长文案正文（第 \$bodyScrollsUsed 段）")
            scheduleNextTick(2200L)
            return
        }

        if (commentSegmentsUsed >= commentSegmentsCap || hasReachedEnd || (fp.isNotEmpty() && fp == lastViewportFp && commentSegmentsUsed > 1)) {
            finishCurrentImageNote()
            return
        }
        lastViewportFp = fp
        commentSegmentsUsed += 1
        performSwipeUp()
        swipesToday += 1
        updateStatus("阅读评论区 \$commentSegmentsUsed/\$commentSegmentsCap 段")
        scheduleNextTick(TideConfig.COMMENT_SCROLL_DWELL_MS)
    }

    private fun finishCurrentImageNote() {
        resetNoteState()
        updateStatus("本篇阅读完成 · 返回列表")
        performGlobalAction(GLOBAL_ACTION_BACK)
        scheduleNextTick(1400L)
    }

    private fun parseImageProgress(labels: List<String>): Pair<Int, Int>? {
        val slash = Regex("""^(\\d{1,2})\\s*/\\s*(\\d{1,2})$""")
        val cn = Regex("""第\\s*(\\d{1,2})\\s*[张页].*?共\\s*(\\d{1,2})\\s*[张页]""")
        for (l in labels) {
            val m1 = slash.find(l)
            if (m1 != null) {
                val c = m1.groupValues[1].toIntOrNull() ?: continue
                val t = m1.groupValues[2].toIntOrNull() ?: continue
                if (t in 2..30 && c in 1..t) return Pair(c, t)
            }
            val m2 = cn.find(l)
            if (m2 != null) {
                val c = m2.groupValues[1].toIntOrNull() ?: continue
                val t = m2.groupValues[2].toIntOrNull() ?: continue
                if (t in 2..30 && c in 1..t) return Pair(c, t)
            }
        }
        return null
    }

    private fun parseCommentCount(labels: List<String>): Int? {
        for (l in labels) {
            if (l.contains("暂无评论") || l.contains("抢首评")) return 0
            val m = Regex("""共\\s*(\\d+(?:\\.\\d+)?)\\s*([万wW])?\\s*条评论""").find(l)
            if (m != null) {
                val n = m.groupValues[1].toDoubleOrNull() ?: continue
                val mult = if (m.groupValues[2].isNotEmpty()) 10000 else 1
                return (n * mult).roundToInt()
            }
        }
        return null
    }

    private fun parseClockSeconds(clock: String): Int? {
        val parts = clock.split(":").mapNotNull { it.toIntOrNull() }
        return when (parts.size) {
            2 -> parts[0] * 60 + parts[1]
            3 -> parts[0] * 3600 + parts[1] * 60 + parts[2]
            else -> null
        }
    }

    private fun isWithinQuietHours(): Boolean {
        if (!TideConfig.QUIET_HOURS_ENABLED) return false
        val cal = Calendar.getInstance()
        val nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
        val sParts = TideConfig.QUIET_START.split(":")
        val eParts = TideConfig.QUIET_END.split(":")
        val startMin = (sParts.getOrNull(0)?.toIntOrNull() ?: 23) * 60 + (sParts.getOrNull(1)?.toIntOrNull() ?: 0)
        val endMin = (eParts.getOrNull(0)?.toIntOrNull() ?: 7) * 60 + (eParts.getOrNull(1)?.toIntOrNull() ?: 0)
        return if (startMin <= endMin) nowMin in startMin until endMin else (nowMin >= startMin || nowMin < endMin)
    }

    private fun tapPoint(x: Float, y: Float) {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, 65L))
            .build()
        lastAgentGestureAt = System.currentTimeMillis()
        dispatchGesture(gesture, null, null)
    }

    private fun performSwipeUp() {
        val dm = resources.displayMetrics
        val w = dm.widthPixels.toFloat()
        val h = dm.heightPixels.toFloat()
        val x1 = w * Random.nextDouble(0.46, 0.56).toFloat()
        val y1 = h * Random.nextDouble(0.74, 0.81).toFloat()
        val x2 = x1 + Random.nextInt(-22, 22)
        val y2 = h * Random.nextDouble(0.24, 0.32).toFloat()
        val path = Path().apply {
            moveTo(x1, y1)
            lineTo(x2, y2)
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, TideConfig.SWIPE_DURATION_MS))
            .build()
        lastAgentGestureAt = System.currentTimeMillis()
        dispatchGesture(gesture, null, null)
    }

    private fun performHorizontalFlip(w: Int, h: Int) {
        val x1 = w * Random.nextDouble(0.75, 0.81).toFloat()
        val x2 = w * Random.nextDouble(0.19, 0.25).toFloat()
        val y = h * Random.nextDouble(0.42, 0.49).toFloat()
        val path = Path().apply {
            moveTo(x1, y)
            lineTo(x2, y + Random.nextInt(-10, 10))
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, Random.nextLong(260L, 360L)))
            .build()
        lastAgentGestureAt = System.currentTimeMillis()
        dispatchGesture(gesture, null, null)
    }

    private fun updateStatus(text: String) {
        statusText = text
        handler.post {
            statusBadge?.text = text
            toggleBtn?.text = when {
                !isRunning -> "开始"
                isUserTakeover -> "恢复"
                else -> "接管"
            }
        }
    }

    fun showFloatingOverlay() {
        if (overlayView != null || !Settings.canDrawOverlays(this)) return
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(24, 14, 18, 14)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#EE17232E"))
                cornerRadius = 40f
                setStroke(2, Color.parseColor("#334756"))
            }
        }

        val label = TextView(this).apply {
            text = statusText
            setTextColor(Color.parseColor("#5ED9BF"))
            textSize = 12f
            setPadding(0, 0, 16, 0)
            maxWidth = 380
            isSingleLine = true
        }
        statusBadge = label

        val btnToggle = Button(this).apply {
            text = if (!isRunning) "开始" else if (isUserTakeover) "恢复" else "接管"
            textSize = 11f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1E7A6B"))
                cornerRadius = 24f
            }
            setPadding(20, 8, 20, 8)
            minHeight = 0
            minimumHeight = 0
            minWidth = 0
            minimumWidth = 0
            setOnClickListener { toggleTakeover() }
        }
        toggleBtn = btnToggle

        val btnStop = Button(this).apply {
            text = "急停"
            textSize = 11f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#D7263D"))
                cornerRadius = 24f
            }
            setPadding(20, 8, 20, 8)
            minHeight = 0
            minimumHeight = 0
            minWidth = 0
            minimumWidth = 0
            setOnClickListener { stopCruise("已通过悬浮窗急停") }
        }

        val spacer = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(12, 1)
        }

        container.addView(label)
        container.addView(btnToggle)
        container.addView(spacer)
        container.addView(btnStop)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 28
            y = 180
        }

        var initX = 0
        var initY = 0
        var touchX = 0f
        var touchY = 0f
        container.setOnTouchListener { _, ev ->
            when (ev.action) {
                MotionEvent.ACTION_DOWN -> {
                    initX = params.x
                    initY = params.y
                    touchX = ev.rawX
                    touchY = ev.rawY
                    false
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (ev.rawX - touchX).toInt()
                    val dy = (ev.rawY - touchY).toInt()
                    if (abs(dx) > 6 || abs(dy) > 6) {
                        params.x = initX + dx
                        params.y = initY + dy
                        windowManager?.updateViewLayout(container, params)
                    }
                    true
                }
                else -> false
            }
        }

        overlayView = container
        try {
            windowManager?.addView(container, params)
        } catch (_: Throwable) {
            overlayView = null
        }
    }

    private fun removeFloatingOverlay() {
        overlayView?.let {
            try {
                windowManager?.removeView(it)
            } catch (_: Throwable) {
            }
        }
        overlayView = null
    }
}
`;

  const mainActivityKt = `package com.tide.xhs

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    private lateinit var permStatusText: TextView
    private lateinit var keywordsInput: EditText
    private lateinit var commentSwitch: Switch

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#F7F6F3"))
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 72, 48, 64)
        }

        val title = TextView(this).apply {
            text = "\${TideConfig.APP_NAME} (独立版)"
            textSize = 22f
            setTextColor(Color.parseColor("#17232E"))
        }

        val subtitle = TextView(this).apply {
            text = "免电脑 · 免桥接 · 原生无障碍悬浮窗直跑\\n赛道：\${TideConfig.NICHE} · 构建：\${TideConfig.BUILD_TAG}"
            textSize = 13f
            setTextColor(Color.parseColor("#5B6B77"))
            setPadding(0, 12, 0, 28)
        }

        permStatusText = TextView(this).apply {
            textSize = 13f
            setTextColor(Color.parseColor("#17232E"))
            setPadding(32, 24, 32, 24)
            background = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = 24f
                setStroke(2, Color.parseColor("#E3E7E3"))
            }
        }

        val btnA11y = makeButton("1. 开启「无障碍服务」权限", "#17232E") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }

        val btnOverlay = makeButton("2. 开启「悬浮窗」控制条权限", "#2A3B49") {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:\$packageName")
            )
            startActivity(intent)
        }

        val btnBattery = makeButton("3. 加入「省电白名单」（防小米/OPPO杀后台）", "#4B5B67") {
            try {
                val intent = Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:\$packageName")
                )
                startActivity(intent)
            } catch (_: Throwable) {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
        }

        val kwLabel = TextView(this).apply {
            text = "本机关键词库（逗号分隔，随时可改无需重新打包）"
            textSize = 13f
            setTextColor(Color.parseColor("#17232E"))
            setPadding(0, 32, 0, 12)
        }

        keywordsInput = EditText(this).apply {
            setText(TideConfig.loadKeywords(this@MainActivity).joinToString("，"))
            textSize = 14f
            setPadding(28, 22, 28, 22)
            background = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = 20f
                setStroke(2, Color.parseColor("#D6DCD7"))
            }
        }

        commentSwitch = Switch(this).apply {
            text = "评论区智能浏览（区分长文案 · 到底即停）"
            isChecked = TideConfig.isCommentReadEnabled(this@MainActivity)
            setPadding(0, 24, 0, 20)
            setOnCheckedChangeListener { _, checked ->
                TideConfig.setCommentReadEnabled(this@MainActivity, checked)
            }
        }

        val btnStart = makeButton("启动悬浮窗并打开小红书开始巡航", "#D7263D") {
            TideConfig.saveKeywords(this, keywordsInput.text.toString())
            val svc = TideAccessibilityService.instance
            if (svc == null) {
                Toast.makeText(this, "请先点击上方第 1 步开启「无障碍服务」", Toast.LENGTH_LONG).show()
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                return@makeButton
            }
            if (!Settings.canDrawOverlays(this)) {
                Toast.makeText(this, "请先开启悬浮窗权限以便随时接管/急停", Toast.LENGTH_LONG).show()
                startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:\$packageName")))
                return@makeButton
            }
            svc.startCruiseAndOpenXhs(true)
        }

        val btnStop = makeButton("立即停止当前任务", "#6B7A85") {
            TideAccessibilityService.instance?.stopCruise("已在主界面停止")
            Toast.makeText(this, "已安全停止", Toast.LENGTH_SHORT).show()
        }

        root.addView(title)
        root.addView(subtitle)
        root.addView(permStatusText)
        root.addView(btnA11y)
        root.addView(btnOverlay)
        root.addView(btnBattery)
        root.addView(kwLabel)
        root.addView(keywordsInput)
        root.addView(commentSwitch)
        root.addView(btnStart)
        root.addView(btnStop)

        scroll.addView(root)
        setContentView(scroll)
    }

    override fun onResume() {
        super.onResume()
        refreshPermissionStatus()
    }

    private fun refreshPermissionStatus() {
        val a11yOk = TideAccessibilityService.instance != null
        val overlayOk = Settings.canDrawOverlays(this)
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        val batteryOk = pm.isIgnoringBatteryOptimizations(packageName)
        permStatusText.text = buildString {
            appendLine("权限自检（全部绿勾即可脱离电脑独立运行）：")
            appendLine(if (a11yOk) "✓ 无障碍巡航服务：已开启" else "✕ 无障碍巡航服务：未开启")
            appendLine(if (overlayOk) "✓ 悬浮窗控制条：已开启" else "✕ 悬浮窗控制条：未开启")
            appendLine(if (batteryOk) "✓ 电池优化白名单：已加入" else "• 电池优化白名单：建议开启")
            append("合规锁：\${if (TideConfig.INTERACTIONS_AUTHORIZED) "已授权互动" else "严格仅观看与搜索（锁定）"}")
        }
    }

    private fun makeButton(label: String, hexColor: String, onClick: () -> Unit): Button {
        return Button(this).apply {
            text = label
            setTextColor(Color.WHITE)
            textSize = 14f
            background = GradientDrawable().apply {
                setColor(Color.parseColor(hexColor))
                cornerRadius = 24f
            }
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = 24
            }
            layoutParams = lp
            setPadding(24, 28, 24, 28)
            setOnClickListener { onClick() }
        }
    }
}
`;

  const ghWorkflowYml = `name: Build Tide Standalone APK

on:
  push:
    branches: [ tide-apk-build, main, master ]
  workflow_dispatch:

permissions:
  contents: write

jobs:
  build-signed-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4

      - name: Set up JDK 17
        uses: actions/setup-java@v5
        with:
          java-version: '17'
          distribution: 'temurin'

      - name: Setup Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.7'

      - name: Prepare Release Signing Keystore
        run: |
          if [ -n "\${{ secrets.TIDE_KEYSTORE_BASE64 }}" ]; then
            echo "\${{ secrets.TIDE_KEYSTORE_BASE64 }}" | base64 -d > tide-release.jks
            echo "TIDE_KEYSTORE_PASS=\${{ secrets.TIDE_KEYSTORE_PASS }}" >> $GITHUB_ENV
            echo "TIDE_KEY_ALIAS=\${{ secrets.TIDE_KEY_ALIAS }}" >> $GITHUB_ENV
            echo "TIDE_KEY_PASS=\${{ secrets.TIDE_KEY_PASS }}" >> $GITHUB_ENV
          else
            RAND_PASS=$(openssl rand -hex 12)
            keytool -genkeypair -v \\
              -keystore tide-release.jks \\
              -storetype PKCS12 \\
              -keyalg RSA -keysize 2048 -validity 3650 \\
              -alias tide \\
              -storepass "$RAND_PASS" -keypass "$RAND_PASS" \\
              -dname "CN=TideXhsRunner, OU=Mobile, O=Tide, L=Shanghai, S=SH, C=CN"
            echo "TIDE_KEYSTORE_PASS=$RAND_PASS" >> $GITHUB_ENV
            echo "TIDE_KEY_ALIAS=tide" >> $GITHUB_ENV
            echo "TIDE_KEY_PASS=$RAND_PASS" >> $GITHUB_ENV
          fi
          echo "TIDE_KEYSTORE_PATH=$PWD/tide-release.jks" >> $GITHUB_ENV

      - name: Assemble Signed Release APK
        run: gradle assembleRelease --no-daemon --stacktrace

      - name: Rename Signed Release APK
        run: |
          TAG_NAME="${buildOpts.buildTag}"
          OUT_APK="tide-xhs-standalone-\${TAG_NAME}.apk"
          cp app/build/outputs/apk/release/app-release.apk "$OUT_APK"
          echo "OUT_APK=$OUT_APK" >> $GITHUB_ENV
          echo "RELEASE_TAG=$TAG_NAME" >> $GITHUB_ENV

      - name: Upload APK Workflow Artifact
        uses: actions/upload-artifact@v4
        with:
          name: tide-xhs-standalone-apk
          path: \${{ env.OUT_APK }}

      - name: Publish Direct Download APK Release
        uses: softprops/action-gh-release@v2
        with:
          tag_name: \${{ env.RELEASE_TAG }}
          name: "潮汐独立手机版 \${{ env.RELEASE_TAG }}"
          body: |
            已自动完成云端编译与签名，无需解压，手机直接点击下方 \`.apk\` 文件即可安装运行（完全免电脑、免桥接）。
            - 赛道：${config.niche}
            - 版本：${buildOpts.versionName}
          files: \${{ env.OUT_APK }}
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
`;

  const readme = `潮汐 (TIDE) · 原生 Android 独立成品 APK 云端自动出包工程 (${buildOpts.versionName})
========================================================================

本工程会通过 GitHub Actions 云端自动完成编译与签名，2 分钟直接生成可直接装在安卓手机上独立运行的成品 .apk 安装包（独立分支 tide-apk-build 出包，绝不覆盖网页主分支）。
`;

  return [
    { path: `${prefix}settings.gradle.kts`, content: settingsGradle },
    { path: `${prefix}build.gradle.kts`, content: rootBuildGradle },
    { path: `${prefix}gradle.properties`, content: gradleProperties },
    { path: `${prefix}app/build.gradle.kts`, content: appBuildGradle },
    { path: `${prefix}app/src/main/AndroidManifest.xml`, content: manifestXml },
    { path: `${prefix}app/src/main/res/values/strings.xml`, content: stringsXml },
    {
      path: `${prefix}app/src/main/res/xml/accessibility_service_config.xml`,
      content: accessibilityConfigXml,
    },
    { path: `${prefix}app/src/main/java/com/tide/xhs/TideConfig.kt`, content: tideConfigKt },
    {
      path: `${prefix}app/src/main/java/com/tide/xhs/TideAccessibilityService.kt`,
      content: serviceKt,
    },
    {
      path: `${prefix}app/src/main/java/com/tide/xhs/MainActivity.kt`,
      content: mainActivityKt,
    },
    { path: `${prefix}.github/workflows/build-apk.yml`, content: ghWorkflowYml },
    { path: `${prefix}README-云端出包指南.md`, content: readme },
  ];
}
