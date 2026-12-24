import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  FolderCode,
  Loader2,
  PackageCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  AuditLogCategory,
  AuditTagType,
  AuthScopes,
  TideConfig,
} from '../engine/types';
import { AdbDeviceInfo } from '../engine/realDeviceBridge';
import {
  ApkValidationResult,
  createZipArchive,
  generateAndroidKotlinProjectFiles,
  generateAutoXApkProjectFiles,
  validateApkFile,
} from '../engine/apkBuilder';

interface ApkImportExportSectionProps {
  config: TideConfig;
  authScopes: AuthScopes;
  isConnected: boolean;
  bridgeBaseUrl: string;
  selectedDevice: AdbDeviceInfo | null;
  onPushRealLog: (level: 'teal' | 'amber' | 'crimson' | 'neutral', text: string) => void;
  onPushAuditLog: (tag: AuditTagType, category: AuditLogCategory, message: string) => void;
}

export function ApkImportExportSection({
  config,
  authScopes,
  isConnected,
  bridgeBaseUrl,
  selectedDevice,
  onPushRealLog,
  onPushAuditLog,
}: ApkImportExportSectionProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validation, setValidation] = useState<ApkValidationResult | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [installing, setInstalling] = useState(false);
  const [installResult, setInstallResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [downloadedBundle, setDownloadedBundle] = useState<'autox' | 'android' | null>(null);

  const handleInspectFile = async (file: File | null) => {
    setInstallResult(null);
    if (!file) {
      setSelectedFile(null);
      setValidation(null);
      return;
    }
    try {
      const headerBuffer = await file.slice(0, 8).arrayBuffer();
      const headerBytes = new Uint8Array(headerBuffer);
      const check = validateApkFile(file.name, headerBytes, file.size);
      setSelectedFile(file);
      setValidation(check);
      if (check.valid) {
        onPushRealLog('teal', `已导入安卓安装包：${check.fileName} (${check.sizeLabel})，头校验通过`);
      } else {
        onPushRealLog('amber', `导入 APK 校验未通过：${check.error}`);
      }
    } catch {
      setSelectedFile(file);
      setValidation({
        valid: false,
        fileName: file.name,
        sizeBytes: file.size,
        sizeLabel: `${file.size} B`,
        error: '无法读取本地文件内容，请重新选择 .apk 文件。',
      });
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    void handleInspectFile(file);
    e.target.value = '';
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0] || null;
    void handleInspectFile(file);
  };

  const handleInstallApkToDevice = async () => {
    if (!selectedFile || !validation?.valid || !isConnected || !selectedDevice || installing) {
      return;
    }
    setInstalling(true);
    setInstallResult(null);
    onPushRealLog(
      'neutral',
      `正在通过 ADB 向 ${selectedDevice.model} 推送安装 ${selectedFile.name} (${validation.sizeLabel})…`
    );

    try {
      const res = await fetch(`${bridgeBaseUrl}/api/install-apk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Tide-Serial': selectedDevice.serial,
          'X-Tide-Filename': encodeURIComponent(selectedFile.name),
        },
        body: selectedFile,
      });

      if (res.status === 404) {
        const msg =
          '当前运行的本机桥接脚本尚未包含 /api/install-apk 接口，请切换到「Node.js 零依赖桥接 v1.4」重新下载并重启 tide-adb-bridge.mjs。';
        setInstallResult({ ok: false, message: msg });
        onPushRealLog('amber', msg);
        return;
      }

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        output?: string;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        const rawErr = data.error || `HTTP ${res.status}`;
        const friendly = /INSTALL_FAILED_USER_RESTRICTED|USER_CANCELED/i.test(rawErr)
          ? '手机拦截了 USB 安装：请在开发者选项开启「通过 USB 安装」，并在手机弹窗中点击「继续安装」后重试。'
          : `安装失败：${rawErr}`;
        setInstallResult({ ok: false, message: friendly });
        onPushRealLog('crimson', friendly);
        return;
      }

      const okMsg = `已成功安装 ${selectedFile.name} 到 ${selectedDevice.model}（ADB 返回：${data.output || 'Success'}）`;
      setInstallResult({ ok: true, message: okMsg });
      onPushRealLog('teal', okMsg);
      onPushAuditLog('任务', 'system', `[真机ADB] 已推送安装测试 APK：${selectedFile.name} -> ${selectedDevice.model}`);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '网络请求异常';
      const msg = `无法推送 APK 到本机桥接（${bridgeBaseUrl}）：${raw}`;
      setInstallResult({ ok: false, message: msg });
      onPushRealLog('crimson', msg);
    } finally {
      setInstalling(false);
    }
  };

  const triggerZipDownload = (
    filename: string,
    bytes: Uint8Array,
    bundle: 'autox' | 'android',
    logText: string
  ) => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    setDownloadedBundle(bundle);
    onPushRealLog('teal', logText);
  };

  const handleDownloadAutoXProjectZip = () => {
    const files = generateAutoXApkProjectFiles(config, authScopes);
    const zipBytes = createZipArchive(files);
    triggerZipDownload(
      'tide-xhs-autox-apk-project.zip',
      zipBytes,
      'autox',
      '已导出 AutoX.js 独立 APK 打包工程 (tide-xhs-autox-apk-project.zip)，导入手机点「打包应用」即可生成 .apk'
    );
  };

  const handleDownloadAndroidKotlinZip = () => {
    const files = generateAndroidKotlinProjectFiles(config, authScopes);
    const zipBytes = createZipArchive(files);
    triggerZipDownload(
      'tide-xhs-android-apk-studio.zip',
      zipBytes,
      'android',
      '已导出原生 Android Kotlin 无障碍 APK 源码工程 (tide-xhs-android-apk-studio.zip)，支持 Android Studio 或 GitHub Actions 出包'
    );
  };

  const adbInstallCmd = `adb ${selectedDevice ? `-s ${selectedDevice.serial} ` : ''}install -r -t "${
    validation?.fileName || 'tide-xhs-runner.apk'
  }"`;

  const handleCopyInstallCmd = async () => {
    try {
      await navigator.clipboard.writeText(adbInstallCmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <div className="space-y-4">
      {/* Block A: Import Local APK & Push Install to Real Phone via ADB */}
      <div className="rounded-[14px] bg-[#F8F9F7] border border-[#E3E7E3] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-[#17232E]">
            <Upload className="h-4 w-4 text-[#D7263D]" aria-hidden="true" />
            <span>A. 导入本地 .apk 安装包，一键推送到测试手机</span>
          </div>
          <span className="text-[11px] text-[#6B7A85]">
            支持拖入任意测试 APK（如打包好的潮汐 APK / AutoX.js APK）
          </span>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`rounded-[12px] border border-dashed px-4 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
            isDragging
              ? 'bg-[#E8F5F1] border-[#1E7A6B]'
              : 'bg-white border-[#CBD3CD] hover:border-[#8B99A2]'
          }`}
        >
          <div className="space-y-1">
            <div className="text-xs font-semibold text-[#17232E]">
              {selectedFile
                ? `已选择：${selectedFile.name}`
                : '将电脑里的 .apk 文件拖到这里，或点击右侧按钮选择'}
            </div>
            <div className="text-[11px] text-[#6B7A85]">
              自动校验真实安卓 APK 文件头（ZIP 魔数），拒绝损坏或改后缀的无效文件
            </div>
          </div>
          <div className="shrink-0">
            <input
              ref={fileInputRef}
              id="tide-apk-file-input"
              data-testid="apk-file-input"
              type="file"
              accept=".apk,application/vnd.android.package-archive"
              onChange={handleFileChange}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3.5 rounded-[10px] bg-[#17232E] hover:bg-[#243442] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {selectedFile ? '更换 .apk 文件' : '选择本地 .apk'}
            </button>
          </div>
        </div>

        {validation && !validation.valid && (
          <div
            data-testid="apk-validation-error"
            className="rounded-[10px] bg-[#FBEAEC] border border-[#F0C9CF] px-3.5 py-2.5 text-xs text-[#9E1C2D] flex items-start gap-2"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{validation.error}</span>
          </div>
        )}

        {validation?.valid && selectedFile && (
          <div
            data-testid="apk-validation-ok"
            className="rounded-[12px] bg-white border border-[#D8E5E1] p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <PackageCheck className="h-4 w-4 text-[#1E7A6B] shrink-0" aria-hidden="true" />
                <span className="text-xs font-bold text-[#17232E] truncate">
                  {validation.fileName}
                </span>
                <span className="font-mono text-[11px] text-[#4B5B67] tabular-nums shrink-0">
                  {validation.sizeLabel}
                </span>
              </div>
              <span className="text-[11px] font-semibold text-[#1E7A6B]">
                有效 APK 头校验通过
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={!isConnected || !selectedDevice || installing}
                onClick={() => void handleInstallApkToDevice()}
                className="h-9 px-4 rounded-[10px] bg-[#D7263D] hover:bg-[#BE1F34] disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {installing ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    正在安装到 {selectedDevice?.model}…
                  </>
                ) : (
                  <>
                    <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                    {isConnected && selectedDevice
                      ? `一键安装到 ${selectedDevice.model}`
                      : '请先连接真机后一键推装'}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleCopyInstallCmd()}
                className="h-9 px-3 rounded-[10px] bg-[#F4F5F2] hover:bg-[#EAECE9] border border-[#E3E7E3] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {copiedCmd ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-[#1E7A6B]" aria-hidden="true" />
                    已复制 ADB 安装命令
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    复制 adb install 命令
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {installResult && (
          <div
            data-testid="apk-install-result"
            className={`rounded-[10px] px-3.5 py-2.5 text-xs flex items-start gap-2 border ${
              installResult.ok
                ? 'bg-[#E8F5F1] border-[#B8DED3] text-[#145C50]'
                : 'bg-[#FBEAEC] border-[#F0C9CF] text-[#9E1C2D]'
            }`}
          >
            {installResult.ok ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#1E7A6B]" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#D7263D]" aria-hidden="true" />
            )}
            <span className="leading-relaxed">{installResult.message}</span>
          </div>
        )}
      </div>

      {/* Block B: Export Real Standalone APK Packaging Projects (Synced with Live Tide Config) */}
      <div className="rounded-[14px] bg-[#F8F9F7] border border-[#E3E7E3] p-4 space-y-3">
        <div className="space-y-1">
          <div className="text-xs font-bold text-[#17232E]">
            B. 生成同步当前配置的「手机独立 APK 打包工程」（无假包 · 2 种真实出包路径）
          </div>
          <p className="text-[11px] text-[#6B7A85] leading-relaxed">
            纯网页端无法直接执行安卓 SDK 签名编译二进制 .apk；下面两个工程均已实时写入你当前的赛道词（
            <span className="font-semibold text-[#17232E]">{config.niche}</span>
            ）、评论区深度（{config.commentReadEnabled ? `${config.commentScrollCount ?? 3} 段` : '关闭'}）、防误入作者主页重定向与合规锁定配置，出包后可直接拖回上方一键装入真机。
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Option 1: AutoX.js APK Project ZIP */}
          <div className="rounded-[12px] bg-white border border-[#E3E7E3] p-3.5 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#17232E] inline-flex items-center gap-1.5">
                  <FileArchive className="h-3.5 w-3.5 text-[#D7263D] shrink-0" aria-hidden="true" />
                  方案 1：AutoX.js 打包独立 APK
                </span>
                <span className="text-[10px] font-semibold text-[#1E7A6B] shrink-0 whitespace-nowrap">
                  最快上手
                </span>
              </div>
              <p className="text-[11px] text-[#4B5B67] leading-relaxed">
                含 <code className="font-mono text-[#17232E]">project.json</code> + v1.4 悬浮球防偏航脚本。传到手机用 AutoX.js 导入项目 → 点「打包应用」即可 30 秒生成独立 .apk，免电脑直接跑。
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadAutoXProjectZip}
              className="h-9 px-3.5 rounded-[10px] bg-[#D7263D] hover:bg-[#BE1F34] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {downloadedBundle === 'autox'
                ? '已下载 AutoX APK 工程 (.zip)'
                : '下载 AutoX APK 工程 (.zip)'}
            </button>
          </div>

          {/* Option 2: Native Android Kotlin AccessibilityService Gradle ZIP */}
          <div className="rounded-[12px] bg-white border border-[#E3E7E3] p-3.5 flex flex-col justify-between gap-3">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#17232E] inline-flex items-center gap-1.5">
                  <FolderCode className="h-3.5 w-3.5 text-[#17232E] shrink-0" aria-hidden="true" />
                  方案 2：原生 Kotlin 无障碍工程
                </span>
                <span className="text-[10px] font-semibold text-[#4B5B67] shrink-0 whitespace-nowrap">
                  零第三方壳
                </span>
              </div>
              <p className="text-[11px] text-[#4B5B67] leading-relaxed">
                完整 Android Studio Gradle 工程 + 内置 GitHub Actions 云端打包脚本（免装本地 SDK，推私有库 2 分钟自动输出 <code className="font-mono text-[#17232E]">app-debug.apk</code>）。
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadAndroidKotlinZip}
              className="h-9 px-3.5 rounded-[10px] bg-[#17232E] hover:bg-[#243442] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {downloadedBundle === 'android'
                ? '已下载原生 Android 工程 (.zip)'
                : '下载原生 Android 工程 (.zip)'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
