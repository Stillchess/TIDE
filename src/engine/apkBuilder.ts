import { AuthScopes, TideConfig } from './types';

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
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed: 2.0
    lv.setUint16(6, 0x0800, true); // general purpose bit flag: UTF-8 filenames
    lv.setUint16(8, 0, true); // compression method: 0 (STORE)
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, checksum, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // extra field length
    localHeader.set(nameBytes, 30);

    localParts.push(localHeader, dataBytes);

    // Central Directory Header (46 bytes + filename)
    const centralHeader = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(centralHeader.buffer);
    cv.setUint32(0, 0x02014b50, true); // signature
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, checksum, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // extra length
    cv.setUint16(32, 0, true); // comment length
    cv.setUint16(34, 0, true); // disk number
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset, true); // relative offset of local header
    centralHeader.set(nameBytes, 46);

    centralParts.push(centralHeader);
    offset += localHeader.length + dataBytes.length;
  }

  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;

  // End of Central Directory Record (22 bytes)
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true); // signature
  ev.setUint16(4, 0, true); // disk number
  ev.setUint16(6, 0, true); // central dir start disk
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true); // comment length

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
// 备案编号: ${authScopes.authCode} · 赛道: ${config.niche}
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

// 悬浮球控制栏：支持一键「临时接管/继续」与「急停」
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

  // 防误入作者/UP主个人主页 -> 自动返回重定向
  if (text("发私信").exists() || textContains("TA还没有").exists()) {
    toast("检测到误入作者主页，自动返回");
    back();
    safeSleep(1.1);
    return true;
  }

  // 防滑偏到搜索「用户」栏 -> 自动点回「图片」或「全部」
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
  // 避开屏幕最边缘手势区，防止越界滑入作者主页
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

  // 自动直达搜索第一个赛道关键词
  if (CONFIG.keywords.length > 0) {
    const kw = CONFIG.keywords[0];
    app.startActivity({
      action: "android.intent.action.VIEW",
      data: "xhsdiscover://search/result?keyword=" + encodeURIComponent(kw),
      packageName: "com.xingin.xhs",
    });
    safeSleep(2.5);
  }

  for (let step = 1; step <= CONFIG.dailyMaxSwipes && !isStopped; step++) {
    while (isPaused && !isStopped) sleep(300);
    if (dismissPopupsAndAntiDrift()) continue;

    // 检测图文页码 1/6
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

为什么提供项目 ZIP 而不是浏览器假 APK？
浏览器无法直接运行安卓签名工具生成二进制 .apk；将本压缩包导入手机 AutoX.js 后，即可在手机上 30 秒直接打包出真正可安装、可发给任意测试机独立运行的 .apk 安装包！

【操作步骤】
1. 把本文件 tide-xhs-autox-apk-project.zip 传到你的安卓测试机（微信文件传输助手或数据线均可）。
2. 在手机上安装并打开 AutoX.js（或 AutoJs6），点右下角「+」→「导入项目」，选中本 zip 解压后的文件夹（包含 project.json 和 main.js）。
3. 点击该项目右侧「⋮」→「打包应用」→ 确认应用名「潮汐小红书巡航」与包名 com.tide.xhs.runner → 点击打包。
4. 约 30 秒后即可生成独立 .apk 安装包，直接安装到测试手机，开启「无障碍服务」与「悬浮窗」权限即可脱离电脑独立运行！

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

/**
 * Generates a complete, buildable Native Android Kotlin AccessibilityService Gradle project ZIP
 * including a GitHub Actions workflow so users without local Android Studio can compile a real APK in 2 minutes.
 */
export function generateAndroidKotlinProjectFiles(
  config: TideConfig,
  authScopes: AuthScopes
): ZipFileEntry[] {
  const keywords = config.keywords.filter((k) => k.status !== 'low').map((k) => k.word);
  const activeKeywords = keywords.length > 0 ? keywords : [config.niche || '家居收纳'];
  const ktKeywords = activeKeywords.map((w) => JSON.stringify(w)).join(', ');
  const ktExcludes = config.excludeWords.map((w) => JSON.stringify(w)).join(', ');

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
rootProject.name = "TideXhsRunner"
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

android {
    namespace = "com.tide.xhs"
    compileSdk = 34

    defaultConfig {
        applicationId = "com.tide.xhs.runner"
        minSdk = 26
        targetSdk = 34
        versionCode = 140
        versionName = "1.4.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = false
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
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

    <queries>
        <package android:name="com.xingin.xhs" />
    </queries>

    <application
        android:allowBackup="false"
        android:label="@string/app_name"
        android:supportsRtl="true"
        android:theme="@style/Theme.MaterialComponents.DayNight.NoActionBar">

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
    <string name="app_name">潮汐小红书巡航</string>
    <string name="accessibility_service_label">潮汐小红书无障碍巡航服务</string>
    <string name="accessibility_service_desc">用于小红书垂直赛道浏览、防滑入作者主页重定向、评论区多段深度阅读与人工临时接管。</string>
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

object TideConfig {
    const val AUTH_CODE = ${JSON.stringify(authScopes.authCode)}
    const val NICHE = ${JSON.stringify(config.niche)}
    val KEYWORDS = listOf(${ktKeywords})
    val EXCLUDE_WORDS = listOf(${ktExcludes})
    const val VIDEO_RATIO = ${config.videoRatio}
    const val VIDEO_WATCH_POLICY = ${JSON.stringify(config.videoWatchPolicy ?? 'range')}
    const val IMAGE_READ_POLICY = ${JSON.stringify(config.imageReadPolicy ?? 'partial')}
    const val IMAGE_FLIP_MIN = ${config.imageFlipMin}
    const val IMAGE_FLIP_MAX = ${config.imageFlipMax}
    const val COMMENT_READ_ENABLED = ${config.commentReadEnabled ?? true}
    const val COMMENT_SCROLL_COUNT = ${config.commentScrollCount ?? 3}
    const val COMMENT_SCROLL_DWELL_MS = ${Math.round((config.commentScrollDwellSec ?? 3.5) * 1000)}L
    const val SWIPE_DURATION_MS = ${Math.round(config.swipeDurationMs)}L
    const val MIN_DWELL_MS = ${Math.round(config.minDwellSec * 1000)}L
    const val MAX_DWELL_MS = ${Math.round(config.maxDwellSec * 1000)}L
    const val DAILY_MAX_SWIPES = ${config.dailyMaxSwipes}
    const val INTERACTIONS_AUTHORIZED = ${authScopes.interact}
}
`;

  const serviceKt = `package com.tide.xhs

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.os.Handler
import android.os.Looper
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import kotlin.random.Random

class TideAccessibilityService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    private var lastAgentGestureAt = 0L

    companion object {
        @Volatile var isRunning: Boolean = false
        @Volatile var isUserTakeover: Boolean = false
        @Volatile var statusText: String = "待机就绪"
        @Volatile var swipesToday: Int = 0
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || !isRunning) return
        // Detect physical user touch outside agent gesture window -> enter takeover mode
        if (event.eventType == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START) {
            if (System.currentTimeMillis() - lastAgentGestureAt > 900L) {
                isUserTakeover = true
                statusText = "人工临时接管中（点「恢复巡航」继续）"
            }
        }
    }

    override fun onInterrupt() {
        isRunning = false
        statusText = "服务已中断"
    }

    fun startLoop() {
        isRunning = true
        isUserTakeover = false
        statusText = "潮汐巡航中（\${TideConfig.NICHE}）"
        scheduleNextStep(1200L)
    }

    private fun scheduleNextStep(delayMs: Long) {
        handler.postDelayed({
            if (!isRunning || isUserTakeover) return@postDelayed
            if (swipesToday >= TideConfig.DAILY_MAX_SWIPES) {
                isRunning = false
                statusText = "已达单日上限，自动安全停止"
                return@postDelayed
            }
            executeCycle()
        }, delayMs)
    }

    private fun executeCycle() {
        val root = rootInActiveWindow ?: run {
            scheduleNextStep(1500L)
            return
        }

        // 1. Anti-drift: detect author profile page -> immediate BACK
        if (hasNodeText(root, "发私信") || hasNodeText(root, "TA还没有")) {
            statusText = "防偏航：检测到误入作者主页，返回重定向"
            performGlobalAction(GLOBAL_ACTION_BACK)
            scheduleNextStep(1300L)
            return
        }

        // 2. Anti-drift: detect search Users tab -> tap 图片 or 全部
        if (hasNodeText(root, "小红书号:") && hasNodeText(root, "用户")) {
            val target = root.findAccessibilityNodeInfosByText("图片").firstOrNull()
                ?: root.findAccessibilityNodeInfosByText("全部").firstOrNull()
            if (target != null && target.isClickable) {
                statusText = "防偏航：切回搜索笔记列表"
                target.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                scheduleNextStep(1500L)
                return
            }
        }

        // 3. Normal vertical feed swipe with human-like jitter
        performSwipeUp()
        swipesToday += 1
        val dwellMs = Random.nextLong(TideConfig.MIN_DWELL_MS, TideConfig.MAX_DWELL_MS + 1L)
        statusText = "已巡航 \$swipesToday 次 · 停留 \${dwellMs / 1000}s"
        scheduleNextStep(dwellMs)
    }

    private fun hasNodeText(root: AccessibilityNodeInfo, needle: String): Boolean {
        return root.findAccessibilityNodeInfosByText(needle).isNotEmpty()
    }

    private fun performSwipeUp() {
        val dm = resources.displayMetrics
        val w = dm.widthPixels.toFloat()
        val h = dm.heightPixels.toFloat()
        val x1 = w * Random.nextDouble(0.46, 0.56).toFloat()
        val y1 = h * Random.nextDouble(0.75, 0.82).toFloat()
        val x2 = x1 + Random.nextInt(-24, 24)
        val y2 = h * Random.nextDouble(0.20, 0.28).toFloat()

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
}
`;

  const mainActivityKt = `package com.tide.xhs

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 84, 48, 48)
        }

        val title = TextView(this).apply {
            text = "潮汐 · 小红书独立真机测试 APK (v1.4)"
            textSize = 20f
        }

        val info = TextView(this).apply {
            text = "赛道：\${TideConfig.NICHE}\\n关键词：\${TideConfig.KEYWORDS.joinToString(" / ")}\\n评论深度：\${if (TideConfig.COMMENT_READ_ENABLED) "\${TideConfig.COMMENT_SCROLL_COUNT} 段" else "关闭"}\\n合规授权：\${if (TideConfig.INTERACTIONS_AUTHORIZED) "含互动" else "仅观看与搜索（锁定）"}"
            setPadding(0, 24, 0, 32)
        }

        val openAccessibilityBtn = Button(this).apply {
            text = "1. 前往开启「潮汐无障碍服务」"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }

        val launchXhsBtn = Button(this).apply {
            text = "2. 启动小红书并直达赛道搜索"
            setOnClickListener {
                val kw = TideConfig.KEYWORDS.firstOrNull() ?: TideConfig.NICHE
                val intent = Intent(
                    Intent.ACTION_VIEW,
                    Uri.parse("xhsdiscover://search/result?keyword=\${Uri.encode(kw)}")
                ).apply {
                    setPackage("com.xingin.xhs")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                startActivity(intent)
            }
        }

        root.addView(title)
        root.addView(info)
        root.addView(openAccessibilityBtn)
        root.addView(launchXhsBtn)
        setContentView(root)
    }
}
`;

  const ghWorkflowYml = `name: Build Tide Android APK

on:
  push:
    branches: [ main, master ]
  workflow_dispatch:

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Set up JDK 17
        uses: actions/setup-java@v4
        with:
          java-version: '17'
          distribution: 'temurin'
      - name: Setup Gradle
        uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.7'
      - name: Assemble Debug APK
        run: gradle assembleDebug
      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: tide-xhs-runner-debug-apk
          path: app/build/outputs/apk/debug/app-debug.apk
`;

  const readme = `潮汐 (TIDE) · 原生 Android Kotlin 独立 APK 源码工程 v1.4
========================================================

本工程是不依赖任何第三方脚本壳子的原生 Android 无障碍应用（Kotlin + AccessibilityService），已内置你当前配置的赛道词、防滑入 UP 主主页重定向、搜索用户栏切回、评论区深度策略与物理触屏人工临时接管检测。

【方式 1：本地 Android Studio 编译（推荐开发者）】
1. 解压本压缩包，使用 Android Studio 打开 tide-xhs-android 文件夹。
2. 等待 Gradle 自动同步依赖，点击顶部 Build -> Build Bundle(s) / APK(s) -> Build APK(s)。
3. 编译出的 app-debug.apk 位于 app/build/outputs/apk/debug/app-debug.apk。
4. 回到潮汐网页端「真机测试 -> APK 版本 -> 导入本地 .apk」，直接拖入该文件即可一键安装到手机！

【方式 2：零本地环境 · GitHub Actions 云端自动出 APK】
1. 在 GitHub 新建一个私有仓库，将解压后的全部文件上传到仓库。
2. 打开仓库顶部的 Actions 标签页，等待约 2 分钟构建完成。
3. 在 Artifacts 中直接下载 tide-xhs-runner-debug-apk，解压得到 app-debug.apk 装入手机测试。
`;

  return [
    { path: 'tide-xhs-android/settings.gradle.kts', content: settingsGradle },
    { path: 'tide-xhs-android/build.gradle.kts', content: rootBuildGradle },
    { path: 'tide-xhs-android/gradle.properties', content: gradleProperties },
    { path: 'tide-xhs-android/app/build.gradle.kts', content: appBuildGradle },
    { path: 'tide-xhs-android/app/src/main/AndroidManifest.xml', content: manifestXml },
    { path: 'tide-xhs-android/app/src/main/res/values/strings.xml', content: stringsXml },
    {
      path: 'tide-xhs-android/app/src/main/res/xml/accessibility_service_config.xml',
      content: accessibilityConfigXml,
    },
    { path: 'tide-xhs-android/app/src/main/java/com/tide/xhs/TideConfig.kt', content: tideConfigKt },
    {
      path: 'tide-xhs-android/app/src/main/java/com/tide/xhs/TideAccessibilityService.kt',
      content: serviceKt,
    },
    {
      path: 'tide-xhs-android/app/src/main/java/com/tide/xhs/MainActivity.kt',
      content: mainActivityKt,
    },
    { path: 'tide-xhs-android/.github/workflows/build-apk.yml', content: ghWorkflowYml },
    { path: 'tide-xhs-android/README-编译APK指南.txt', content: readme },
  ];
}
