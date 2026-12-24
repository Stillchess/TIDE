import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  GitBranch,
  HelpCircle,
  Loader2,
  PackageCheck,
  RefreshCw,
  Rocket,
  ShieldCheck,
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
  formatByteSize,
  generateAndroidKotlinProjectFiles,
  generateAutoXApkProjectFiles,
  validateApkFile,
} from '../engine/apkBuilder';
import {
  CloudBuildPollResult,
  CloudRepoDiagnosis,
  GITHUB_CLASSIC_TOKEN_CREATE_URL,
  isSafeGitHubHttpUrl,
  parseGitHubRepoInput,
} from '../engine/cloudApk';

interface ApkImportExportSectionProps {
  config: TideConfig;
  authScopes: AuthScopes;
  isConnected: boolean;
  bridgeBaseUrl: string;
  selectedDevice: AdbDeviceInfo | null;
  onPushRealLog: (level: 'teal' | 'amber' | 'crimson' | 'neutral', text: string) => void;
  onPushAuditLog: (tag: AuditTagType, category: AuditLogCategory, message: string) => void;
}

const STORAGE_REPO_KEY = 'tide_cloud_apk_github_repo_v1';

export function ApkImportExportSection({
  config,
  authScopes,
  isConnected,
  bridgeBaseUrl,
  selectedDevice,
  onPushRealLog,
  onPushAuditLog,
}: ApkImportExportSectionProps) {
  const [serverDispatchEnabled, setServerDispatchEnabled] = useState<boolean>(false);
  const [statusLoaded, setStatusLoaded] = useState<boolean>(false);
  const [repoInput, setRepoInput] = useState<string>(() => {
    try {
      return localStorage.getItem(STORAGE_REPO_KEY) || '';
    } catch {
      return '';
    }
  });
  const [appName, setAppName] = useState<string>('潮汐小红书巡航');
  const [versionName, setVersionName] = useState<string>('1.5.0');
  const [branchName, setBranchName] = useState<string>('tide-apk-build');

  const [dispatching, setDispatching] = useState<boolean>(false);
  const [diagnosing, setDiagnosing] = useState<boolean>(false);
  const [diagnosis, setDiagnosis] = useState<CloudRepoDiagnosis | null>(null);
  const [polling, setPolling] = useState<boolean>(false);
  const [autoPollActive, setAutoPollActive] = useState<boolean>(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [activeCommitSha, setActiveCommitSha] = useState<string>('');
  const [activeBuildTag, setActiveBuildTag] = useState<string>('');
  const [pollResult, setPollResult] = useState<CloudBuildPollResult | null>(null);
  const [copiedApkLink, setCopiedApkLink] = useState<boolean>(false);
  const [copiedTokenLink, setCopiedTokenLink] = useState<boolean>(false);
  const [copiedGitCmd, setCopiedGitCmd] = useState<boolean>(false);
  const [showZeroConfigGuide, setShowZeroConfigGuide] = useState<boolean>(false);
  const [pushingCloudApkToPhone, setPushingCloudApkToPhone] = useState<boolean>(false);
  const [cloudPushNotice, setCloudPushNotice] = useState<{ ok: boolean; message: string } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [validation, setValidation] = useState<ApkValidationResult | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [installResult, setInstallResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [downloadedBundle, setDownloadedBundle] = useState<'autox' | 'android' | null>(null);

  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/cloud-apk/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { ok?: boolean; serverDispatchEnabled?: boolean; defaultRepo?: string } | null) => {
        if (cancelled || !data) return;
        setServerDispatchEnabled(Boolean(data.serverDispatchEnabled));
        if (data.defaultRepo) {
          setRepoInput((prev) => prev || data.defaultRepo || '');
        }
      })
      .catch(() => {
        // Fallback cleanly if backend route unavailable
      })
      .finally(() => {
        if (!cancelled) setStatusLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    try {
      if (repoInput.trim()) {
        localStorage.setItem(STORAGE_REPO_KEY, repoInput.trim());
      }
    } catch {
      // ignore storage errors
    }
  }, [repoInput]);

  const parsedRepo = parseGitHubRepoInput(repoInput);
  const activeKeywordCount = config.keywords.filter((k) => k.status !== 'low').length;

  const pollCloudStatus = useCallback(
    async (opts?: { repoOverride?: string; shaOverride?: string; tagOverride?: string; silent?: boolean }) => {
      const targetRepoStr = opts?.repoOverride ?? repoInput;
      const check = parseGitHubRepoInput(targetRepoStr);
      if (!check.valid) {
        setCloudError(check.error || '请先填写有效的 GitHub 仓库地址（例如 yourname/tide-xhs-apk）');
        setAutoPollActive(false);
        return;
      }

      if (!opts?.silent) {
        setPolling(true);
        setCloudError(null);
      }

      try {
        const params = new URLSearchParams({
          owner: check.owner,
          repo: check.repo,
        });
        const sha = opts?.shaOverride !== undefined ? opts.shaOverride : activeCommitSha;
        const tag = opts?.tagOverride !== undefined ? opts.tagOverride : activeBuildTag;
        if (sha) params.set('sha', sha);
        if (tag) params.set('tag', tag);

        const res = await fetch(`/api/cloud-apk/poll?${params.toString()}`);
        const data = (await res.json().catch(() => ({}))) as CloudBuildPollResult & {
          ok?: boolean;
          error?: string;
        };

        if (!res.ok || !data.ok) {
          const errMsg = data.error || `查询云端构建失败（HTTP ${res.status}）`;
          setCloudError(errMsg);
          setAutoPollActive(false);
          return;
        }

        setPollResult(data);
        setCloudError(null);

        if (data.stage === 'success' && (data.apkDirectUrl || data.apkAssetId)) {
          setAutoPollActive(false);
          onPushRealLog(
            'teal',
            `GitHub Actions 云端已编译出已签名成品 APK：${data.apkName || 'tide-xhs-standalone.apk'}`
          );
          onPushAuditLog(
            '任务',
            'system',
            `[云端APK] GitHub Actions 构建成功 (${check.fullName}) -> ${data.apkName || 'signed-release.apk'}`
          );
        } else if (data.stage === 'failure' || data.stage === 'cancelled') {
          setAutoPollActive(false);
          onPushRealLog('amber', data.statusLabel);
        } else if (data.stage === 'queued' || data.stage === 'in_progress' || (data.stage === 'success' && !data.apkName)) {
          setAutoPollActive(true);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : '网络请求异常';
        setCloudError(`无法连接云端构建查询接口：${msg}`);
        setAutoPollActive(false);
      } finally {
        setPolling(false);
      }
    },
    [repoInput, activeCommitSha, activeBuildTag, onPushRealLog, onPushAuditLog]
  );

  useEffect(() => {
    if (!autoPollActive) {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }
    pollTimerRef.current = window.setInterval(() => {
      void pollCloudStatus({ silent: true });
    }, 6000);
    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
  }, [autoPollActive, pollCloudStatus]);

  const handleDiagnoseRepo = async () => {
    if (!parsedRepo.valid) {
      setCloudError(parsedRepo.error || '请先填写 GitHub 仓库地址（owner/repo）');
      return;
    }
    setDiagnosing(true);
    setCloudError(null);
    try {
      const res = await fetch(
        `/api/cloud-apk/diagnose?repo=${encodeURIComponent(parsedRepo.fullName)}`
      );
      const data = (await res.json().catch(() => ({}))) as CloudRepoDiagnosis & {
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setCloudError(data.error || `检测失败（HTTP ${res.status}）`);
        return;
      }
      setDiagnosis(data);
      onPushRealLog(data.readyToDispatch ? 'teal' : 'amber', data.summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '网络请求异常';
      setCloudError(`无法检测 GitHub 权限：${msg}`);
    } finally {
      setDiagnosing(false);
    }
  };

  const handleDispatchCloudBuild = async () => {
    if (!parsedRepo.valid) {
      setCloudError(parsedRepo.error || '请填写 GitHub 仓库地址（owner/repo）');
      return;
    }
    const safeBranch =
      branchName.trim() === 'main' || branchName.trim() === 'master' || !branchName.trim()
        ? 'tide-apk-build'
        : branchName.trim();
    if (safeBranch !== branchName) {
      setBranchName(safeBranch);
    }

    setDispatching(true);
    setCloudError(null);
    setDiagnosis(null);
    setCloudPushNotice(null);
    onPushRealLog(
      'neutral',
      `正在将当前策略与完整原生 Kotlin 无障碍 App 推送至独立分支 ${parsedRepo.fullName}@${safeBranch} 触发云端签名编译…`
    );

    try {
      const res = await fetch('/api/cloud-apk/dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          repoInput: parsedRepo.fullName,
          branch: safeBranch,
          appName: appName.trim() || '潮汐小红书巡航',
          versionName: versionName.trim() || '1.5.0',
          config,
          authScopes,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        diagnosis?: CloudRepoDiagnosis;
        commitSha?: string;
        buildTag?: string;
        actionsUrl?: string;
        fullName?: string;
        branch?: string;
      };

      if (!res.ok || !data.ok) {
        if (data.diagnosis) {
          setDiagnosis(data.diagnosis);
        }
        setCloudError(data.error || `云端推送失败（HTTP ${res.status}）`);
        onPushRealLog('amber', data.error || '云端构建触发失败');
        return;
      }

      const sha = data.commitSha || '';
      const tag = data.buildTag || '';
      setActiveCommitSha(sha);
      setActiveBuildTag(tag);
      setPollResult({
        stage: 'queued',
        statusLabel: `代码已推送至独立分支 ${data.branch || safeBranch}（主分支不受影响），正在等待云端构建机启动编译…`,
        commitSha: sha,
        runUrl: isSafeGitHubHttpUrl(data.actionsUrl) ? data.actionsUrl : undefined,
        releaseTag: tag,
      });
      setAutoPollActive(true);
      onPushRealLog(
        'teal',
        `已推送至 ${data.fullName || parsedRepo.fullName}@${data.branch || safeBranch}（${tag}），GitHub Actions 云端正在自动编译并签名 Release APK…`
      );
      onPushAuditLog(
        '任务',
        'system',
        `[云端APK] 已触发 GitHub Actions 签名构建：${parsedRepo.fullName}@${data.branch || safeBranch} (${tag})`
      );

      window.setTimeout(() => {
        void pollCloudStatus({
          repoOverride: parsedRepo.fullName,
          shaOverride: sha,
          tagOverride: tag,
          silent: true,
        });
      }, 3500);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '网络请求异常';
      setCloudError(`云端构建派发失败：${msg}`);
    } finally {
      setDispatching(false);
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

  const handleDownloadAndroidCloudZip = () => {
    const files = generateAndroidKotlinProjectFiles(config, authScopes, {
      buildOptions: {
        appName: appName.trim() || '潮汐小红书巡航',
        versionName: versionName.trim() || '1.5.0',
      },
      rootPrefix: 'tide-xhs-android/',
    });
    const zipBytes = createZipArchive(files);
    triggerZipDownload(
      `tide-xhs-standalone-cloud-apk-${versionName.trim() || '1.5.0'}.zip`,
      zipBytes,
      'android',
      '已导出完整原生 Kotlin 独立 App 云端出包工程（含自动签名与 Release 直链工作流），上传到 GitHub 约 2 分钟即出成品 .apk'
    );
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

  const cloudApkServerDownloadHref =
    parsedRepo.valid && pollResult?.apkAssetId
      ? `/api/cloud-apk/download-asset?owner=${encodeURIComponent(parsedRepo.owner)}&repo=${encodeURIComponent(
          parsedRepo.repo
        )}&assetId=${encodeURIComponent(String(pollResult.apkAssetId))}&name=${encodeURIComponent(
          pollResult.apkName || 'tide-xhs-standalone.apk'
        )}`
      : pollResult?.apkDirectUrl && isSafeGitHubHttpUrl(pollResult.apkDirectUrl)
        ? pollResult.apkDirectUrl
        : '';

  const handleCopyApkDownloadLink = async () => {
    const urlToCopy = pollResult?.apkDirectUrl || cloudApkServerDownloadHref;
    if (!urlToCopy) return;
    try {
      await navigator.clipboard.writeText(urlToCopy);
      setCopiedApkLink(true);
      window.setTimeout(() => setCopiedApkLink(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePushCloudApkToPhone = async () => {
    if (!cloudApkServerDownloadHref || !isConnected || !selectedDevice || pushingCloudApkToPhone) {
      return;
    }
    setPushingCloudApkToPhone(true);
    setCloudPushNotice(null);
    const apkFileName = pollResult?.apkName || 'tide-xhs-standalone.apk';
    onPushRealLog('neutral', `正在拉取云端已签名成品 ${apkFileName} 并直接推装到 ${selectedDevice.model}…`);
    try {
      const apkRes = await fetch(cloudApkServerDownloadHref);
      if (!apkRes.ok) {
        throw new Error(`拉取云端 APK 失败（HTTP ${apkRes.status}）`);
      }
      const apkBlob = await apkRes.blob();
      const installRes = await fetch(`${bridgeBaseUrl}/api/install-apk`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-Tide-Serial': selectedDevice.serial,
          'X-Tide-Filename': encodeURIComponent(apkFileName),
        },
        body: apkBlob,
      });
      const installData = (await installRes.json().catch(() => ({}))) as {
        ok?: boolean;
        output?: string;
        error?: string;
      };
      if (!installRes.ok || !installData.ok) {
        throw new Error(installData.error || `ADB 安装返回 HTTP ${installRes.status}`);
      }
      const msg = `已将云端已签名成品 ${apkFileName} 安装到 ${selectedDevice.model}！打开手机上的「${appName}」开启无障碍与悬浮窗即可脱离电脑独立运行。`;
      setCloudPushNotice({ ok: true, message: msg });
      onPushRealLog('teal', msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '推送安装失败';
      setCloudPushNotice({ ok: false, message: msg });
      onPushRealLog('crimson', `云端成品 APK 推装失败：${msg}`);
    } finally {
      setPushingCloudApkToPhone(false);
    }
  };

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
          '当前运行的本机桥接脚本尚未包含 /api/install-apk 接口，请切换到「Node.js 桥接 v1.4」重新下载并重启 tide-adb-bridge.mjs。';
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

  const adbInstallCmd = `adb ${selectedDevice ? `-s ${selectedDevice.serial} ` : ''}install -r -t "${
    validation?.fileName || 'tide-xhs-standalone.apk'
  }"`;

  const gitPushCmd = `cd tide-xhs-android && git init -b tide-apk-build && git add . && git commit -m "build: Tide APK" && git remote add origin https://github.com/${
    parsedRepo.valid ? parsedRepo.fullName : '你的用户名/tide-xhs-apk'
  }.git && git push -u origin tide-apk-build --force`;

  const handleCopyInstallCmd = async () => {
    try {
      await navigator.clipboard.writeText(adbInstallCmd);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleCopyGitCmd = async () => {
    try {
      await navigator.clipboard.writeText(gitPushCmd);
      setCopiedGitCmd(true);
      window.setTimeout(() => setCopiedGitCmd(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const buildStepIndex =
    !pollResult || pollResult.stage === 'idle' || pollResult.stage === 'not_found'
      ? 0
      : pollResult.stage === 'queued'
        ? 1
        : pollResult.stage === 'in_progress'
          ? 2
          : pollResult.stage === 'success' && (pollResult.apkDirectUrl || pollResult.apkAssetId)
            ? 3
            : 2;

  return (
    <div className="space-y-4">
      {/* PRIMARY BLOCK A: GitHub Actions Cloud Signed Standalone APK Builder */}
      <div
        data-testid="cloud-apk-builder-card"
        className="rounded-[14px] bg-[#F8F9F7] border border-[#DCE3DE] p-4 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-bold text-[#17232E]">
              <Cloud className="h-4 w-4 text-[#D7263D] shrink-0" aria-hidden="true" />
              <span>A. 云端自动出包 · 2 分钟生成已签名成品 .apk（独立出包分支 · 不覆盖网页主分支）</span>
            </div>
            <p className="text-[11px] text-[#4B5B67] leading-relaxed">
              将你当前的策略打包为<strong>完整原生 Kotlin 无障碍 + 悬浮窗独立手机 App</strong>，自动推送到隔离分支{' '}
              <code className="font-mono text-[#17232E]">tide-apk-build</code> 触发 GitHub 云端签名编译（绝不覆盖{' '}
              <code className="font-mono text-[#17232E]">main</code> 主分支网页源码）。
            </p>
          </div>
          <span
            data-testid="cloud-dispatch-mode-badge"
            className={`text-[11px] font-semibold shrink-0 whitespace-nowrap inline-flex items-center gap-1 ${
              serverDispatchEnabled ? 'text-[#1E7A6B]' : 'text-[#4B5B67]'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {!statusLoaded
              ? '检测云端通道…'
              : serverDispatchEnabled
                ? '已接入服务端全自动推送'
                : '支持零密钥公开库跟踪 · 可配服务端自动推送'}
          </span>
        </div>

        <div className="rounded-[10px] bg-white border border-[#E3E7E3] px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[#4B5B67]">
          <span>
            内置赛道：<strong className="text-[#17232E]">{config.niche}</strong>（{activeKeywordCount} 词 · 手机内可随时改词）
          </span>
          <span>
            智能引擎：<strong className="text-[#17232E]">悬浮窗接管/急停 · 排除 AI 回答 · 防滑入作者主页 · 长文案与短评论区分</strong>
          </span>
          <span>
            合规锁：
            <strong className={authScopes.interact ? 'text-[#C47C15]' : 'text-[#1E7A6B]'}>
              {authScopes.interact ? '已授权互动' : '严格仅观看搜索'}
            </strong>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 space-y-1">
            <label
              htmlFor="cloud-apk-repo-input"
              className="block text-[11px] font-semibold text-[#17232E]"
            >
              GitHub 仓库（owner/repo 或仓库网址）
            </label>
            <div className="relative">
              <GitBranch
                className="h-3.5 w-3.5 text-[#6B7A85] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="cloud-apk-repo-input"
                data-testid="cloud-apk-repo-input"
                type="text"
                value={repoInput}
                onChange={(e) => {
                  setRepoInput(e.target.value);
                  setCloudError(null);
                }}
                placeholder="例如：yourname/tide-xhs-apk"
                className="w-full h-9 pl-8 pr-3 rounded-[10px] bg-white border border-[#D4DBD6] focus:border-[#17232E] focus:outline-none text-xs font-mono text-[#17232E]"
              />
            </div>
          </div>

          <div className="md:col-span-3 space-y-1">
            <label
              htmlFor="cloud-apk-appname-input"
              className="block text-[11px] font-semibold text-[#17232E]"
            >
              手机桌面 App 名称
            </label>
            <input
              id="cloud-apk-appname-input"
              data-testid="cloud-apk-appname-input"
              type="text"
              value={appName}
              maxLength={24}
              onChange={(e) => setAppName(e.target.value)}
              placeholder="潮汐小红书巡航"
              className="w-full h-9 px-3 rounded-[10px] bg-white border border-[#D4DBD6] focus:border-[#17232E] focus:outline-none text-xs text-[#17232E]"
            />
          </div>

          <div className="md:col-span-4 grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <label
                htmlFor="cloud-apk-version-input"
                className="block text-[11px] font-semibold text-[#17232E]"
              >
                版本号
              </label>
              <input
                id="cloud-apk-version-input"
                type="text"
                value={versionName}
                onChange={(e) => setVersionName(e.target.value)}
                placeholder="1.5.0"
                className="w-full h-9 px-2.5 rounded-[10px] bg-white border border-[#D4DBD6] focus:border-[#17232E] focus:outline-none text-xs font-mono text-[#17232E]"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="cloud-apk-branch-input"
                className="block text-[11px] font-semibold text-[#17232E]"
              >
                独立出包分支
              </label>
              <input
                id="cloud-apk-branch-input"
                type="text"
                value={branchName}
                onChange={(e) => setBranchName(e.target.value)}
                placeholder="tide-apk-build"
                className="w-full h-9 px-2.5 rounded-[10px] bg-white border border-[#D4DBD6] focus:border-[#17232E] focus:outline-none text-xs font-mono text-[#17232E]"
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {serverDispatchEnabled ? (
            <>
              <button
                type="button"
                data-testid="cloud-apk-dispatch-btn"
                disabled={dispatching}
                onClick={() => void handleDispatchCloudBuild()}
                className="h-9 px-4 rounded-[10px] bg-[#D7263D] hover:bg-[#BE1F34] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {dispatching ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    正在推送源码并触发云端编译…
                  </>
                ) : (
                  <>
                    <Rocket className="h-3.5 w-3.5" aria-hidden="true" />
                    一键云端编译并签名成品 .apk
                  </>
                )}
              </button>

              <button
                type="button"
                data-testid="cloud-apk-poll-btn"
                disabled={polling}
                onClick={() => void pollCloudStatus()}
                className="h-9 px-3.5 rounded-[10px] bg-[#17232E] hover:bg-[#243442] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${polling ? 'animate-spin' : ''}`} aria-hidden="true" />
                {autoPollActive ? '自动跟踪进度中…' : '刷新构建进度与 .apk 链接'}
              </button>

              <button
                type="button"
                data-testid="cloud-apk-diagnose-btn"
                disabled={diagnosing}
                onClick={() => void handleDiagnoseRepo()}
                className="h-9 px-3 rounded-[10px] bg-white hover:bg-[#EFF2EE] border border-[#D4DBD6] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {diagnosing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 text-[#1E7A6B]" aria-hidden="true" />
                )}
                检测仓库与 Token 权限
              </button>

              <button
                type="button"
                onClick={handleDownloadAndroidCloudZip}
                className="h-9 px-3 rounded-[10px] bg-white hover:bg-[#EFF2EE] border border-[#D4DBD6] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                备份云端源码工程 (.zip)
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                data-testid="cloud-apk-download-zip-btn"
                onClick={handleDownloadAndroidCloudZip}
                className="h-9 px-4 rounded-[10px] bg-[#D7263D] hover:bg-[#BE1F34] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {downloadedBundle === 'android'
                  ? '① 已下载云端自动出包工程 (.zip)'
                  : '① 下载云端自动出包工程 (.zip)'}
              </button>

              <button
                type="button"
                data-testid="cloud-apk-poll-btn"
                disabled={polling}
                onClick={() => void pollCloudStatus()}
                className="h-9 px-4 rounded-[10px] bg-[#17232E] hover:bg-[#243442] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${polling ? 'animate-spin' : ''}`} aria-hidden="true" />
                {autoPollActive ? '正在跟踪云端出包…' : '② 跟踪云端构建并获取 .apk 直链'}
              </button>

              <button
                type="button"
                onClick={() => setShowZeroConfigGuide((v) => !v)}
                className="h-9 px-3 rounded-[10px] bg-white hover:bg-[#EFF2EE] border border-[#D4DBD6] text-[#4B5B67] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <HelpCircle className="h-3.5 w-3.5" aria-hidden="true" />
                {showZeroConfigGuide ? '收起步骤' : '怎么上传到 GitHub / 开启全自动一键推送？'}
              </button>
            </>
          )}
        </div>

        {showZeroConfigGuide && !serverDispatchEnabled && (
          <div className="rounded-[12px] bg-white border border-[#E3E7E3] p-3.5 space-y-2.5 text-[11px] text-[#4B5B67] leading-relaxed">
            <div className="font-bold text-[#17232E]">
              零本机开发软件 · 2 分钟拿到已签名成品 .apk（独立分支，不覆盖主分支）
            </div>
            <div className="rounded-[8px] bg-[#17232E] text-[#E6ECE8] px-3 py-2 flex items-center justify-between gap-2 font-mono text-[11px]">
              <span className="truncate">{gitPushCmd}</span>
              <button
                type="button"
                onClick={() => void handleCopyGitCmd()}
                className="shrink-0 text-[#5ED9BF] hover:text-white inline-flex items-center gap-1"
              >
                {copiedGitCmd ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedGitCmd ? '已复制' : '复制推送命令'}
              </button>
            </div>
          </div>
        )}

        {cloudError && !diagnosis && (
          <div
            data-testid="cloud-apk-error"
            className="rounded-[10px] bg-[#FBEAEC] border border-[#F0C9CF] px-3.5 py-2.5 text-xs text-[#9E1C2D] flex items-start gap-2"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span className="leading-relaxed">{cloudError}</span>
          </div>
        )}

        {diagnosis && (
          <div
            data-testid="cloud-apk-diagnosis-card"
            className={`rounded-[12px] border p-3.5 space-y-2.5 text-xs ${
              diagnosis.readyToDispatch
                ? 'bg-[#EEF8F5] border-[#B4DFD4] text-[#145C50]'
                : 'bg-[#FBEAEC] border-[#F0C9CF] text-[#9E1C2D]'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-start gap-2 font-semibold leading-relaxed">
                {diagnosis.readyToDispatch ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#1E7A6B]" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#D7263D]" aria-hidden="true" />
                )}
                <span>{cloudError || diagnosis.summary}</span>
              </div>
              {!diagnosis.readyToDispatch && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <a
                    data-testid="cloud-apk-create-token-link"
                    href={GITHUB_CLASSIC_TOKEN_CREATE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-7 px-2.5 rounded-[8px] bg-[#D7263D] hover:bg-[#BE1F34] text-white text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    一键生成新 Token（已勾选 repo + workflow）
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                  <button
                    type="button"
                    data-testid="cloud-apk-copy-token-link-btn"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(GITHUB_CLASSIC_TOKEN_CREATE_URL);
                        setCopiedTokenLink(true);
                        window.setTimeout(() => setCopiedTokenLink(false), 1800);
                      } catch {
                        // ignore clipboard errors
                      }
                    }}
                    className="h-7 px-2.5 rounded-[8px] bg-white hover:bg-[#FFF5F6] border border-[#E5B8BF] text-[#9E1C2D] text-[11px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    {copiedTokenLink ? (
                      <>
                        <Check className="h-3 w-3 text-[#1E7A6B]" aria-hidden="true" />
                        已复制链接
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" aria-hidden="true" />
                        复制生成链接
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] opacity-90">
              <span>
                Token 类型：
                <strong className="font-mono">
                  {diagnosis.tokenKind === 'fine-grained'
                    ? 'Fine-grained (github_pat_)'
                    : diagnosis.tokenKind === 'classic'
                      ? 'Classic (ghp_)'
                      : diagnosis.tokenKind === 'none'
                        ? '未配置'
                        : '其他格式'}
                </strong>
              </span>
              {diagnosis.tokenOwnerLogin && (
                <span>
                  所属账号：<strong>@{diagnosis.tokenOwnerLogin}</strong>
                </span>
              )}
              <span>
                仓库状态：<strong>{diagnosis.repoExists ? '已找到' : '未找到/无访问权'}</strong>
              </span>
              <span>
                推送权限：<strong>{diagnosis.canPush ? '可写入' : '无写入权'}</strong>
              </span>
            </div>

            {diagnosis.fixSteps.length > 0 && (
              <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed">
                {diagnosis.fixSteps.map((step, idx) => (
                  <li key={idx}>{step}</li>
                ))}
              </ol>
            )}
          </div>
        )}

        {pollResult && (
          <div
            data-testid="cloud-apk-status-panel"
            className={`rounded-[12px] border p-3.5 space-y-3 ${
              pollResult.stage === 'success' && cloudApkServerDownloadHref
                ? 'bg-[#EEF8F5] border-[#B4DFD4]'
                : pollResult.stage === 'failure' || pollResult.stage === 'cancelled'
                  ? 'bg-[#FBEAEC] border-[#F0C9CF]'
                  : 'bg-white border-[#DDE3DE]'
            }`}
          >
            <div className="grid grid-cols-3 gap-2 text-[11px]">
              {[
                { idx: 1, label: '1. 同步策略与 Kotlin 工程' },
                { idx: 2, label: '2. 云端编译签名 APK' },
                { idx: 3, label: '3. 输出成品 .apk 直链' },
              ].map((step) => {
                const failedHere = step.idx === 2 && pollResult.stage === 'failure';
                const done = !failedHere && buildStepIndex >= step.idx;
                const active =
                  !failedHere &&
                  ((step.idx === 2 && (pollResult.stage === 'queued' || pollResult.stage === 'in_progress')) ||
                    (step.idx === 3 && pollResult.stage === 'success' && !cloudApkServerDownloadHref));
                return (
                  <div
                    key={step.idx}
                    className={`rounded-[8px] px-2.5 py-1.5 border font-medium truncate ${
                      failedHere
                        ? 'bg-[#FBEAEC] border-[#E8AEB7] text-[#9E1C2D]'
                        : done
                          ? 'bg-[#1E7A6B]/10 border-[#1E7A6B]/30 text-[#145C50]'
                          : active
                            ? 'bg-[#FFF7E6] border-[#E7C684] text-[#8A5A00]'
                            : 'bg-[#F4F5F2] border-[#E3E7E3] text-[#6B7A85]'
                    }`}
                  >
                    {failedHere ? '✕ ' : done ? '✓ ' : active ? '● ' : ''}
                    {step.label}
                  </div>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-[#17232E] font-semibold">
                {pollResult.stage === 'queued' || pollResult.stage === 'in_progress' ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#D7263D] shrink-0" aria-hidden="true" />
                ) : pollResult.stage === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 text-[#1E7A6B] shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-[#D7263D] shrink-0" aria-hidden="true" />
                )}
                <span>{pollResult.statusLabel}</span>
              </div>
              {pollResult.runUrl && isSafeGitHubHttpUrl(pollResult.runUrl) && (
                <a
                  href={pollResult.runUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[11px] font-semibold text-[#17232E] hover:text-[#D7263D] inline-flex items-center gap-1 whitespace-nowrap"
                >
                  查看 GitHub 编译日志
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </a>
              )}
            </div>

            {pollResult.stage === 'failure' && (pollResult.failureStep || pollResult.failureExcerpt) && (
              <div
                data-testid="cloud-apk-failure-excerpt"
                className="rounded-[10px] bg-white/90 border border-[#F0C9CF] p-2.5 space-y-1.5 text-[11px]"
              >
                {pollResult.failureStep && (
                  <div className="font-semibold text-[#9E1C2D]">
                    失败步骤：<span className="font-mono">{pollResult.failureStep}</span>
                  </div>
                )}
                {pollResult.failureExcerpt && (
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all font-mono text-[10px] leading-relaxed text-[#7A1826] bg-[#FFF5F6] rounded-[6px] p-2 border border-[#F5D6DB]">
                    {pollResult.failureExcerpt}
                  </pre>
                )}
              </div>
            )}

            {pollResult.stage === 'success' && cloudApkServerDownloadHref && (
              <div
                data-testid="cloud-apk-download-ready"
                className="rounded-[10px] bg-white border border-[#C6E4DC] p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <PackageCheck className="h-4 w-4 text-[#1E7A6B] shrink-0" aria-hidden="true" />
                    <span className="text-xs font-bold text-[#17232E] truncate">
                      {pollResult.apkName || 'tide-xhs-standalone.apk'}
                    </span>
                    {typeof pollResult.apkSizeBytes === 'number' && (
                      <span className="font-mono text-[11px] text-[#4B5B67] tabular-nums shrink-0">
                        {formatByteSize(pollResult.apkSizeBytes)}
                      </span>
                    )}
                  </div>
                  <span className="text-[11px] font-semibold text-[#1E7A6B]">
                    已签名 Release 成品 · 手机点开即装
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    data-testid="cloud-apk-direct-download-link"
                    href={cloudApkServerDownloadHref}
                    download={pollResult.apkName || 'tide-xhs-standalone.apk'}
                    className="h-9 px-4 rounded-[10px] bg-[#D7263D] hover:bg-[#BE1F34] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    直接下载已签名 .apk
                  </a>

                  <button
                    type="button"
                    onClick={() => void handleCopyApkDownloadLink()}
                    className="h-9 px-3 rounded-[10px] bg-[#F4F5F2] hover:bg-[#EAECE9] border border-[#DCE3DE] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {copiedApkLink ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#1E7A6B]" aria-hidden="true" />
                        已复制手机下载直链
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        复制发到手机下载链接
                      </>
                    )}
                  </button>

                  {isConnected && selectedDevice && (
                    <button
                      type="button"
                      disabled={pushingCloudApkToPhone}
                      onClick={() => void handlePushCloudApkToPhone()}
                      className="h-9 px-3.5 rounded-[10px] bg-[#1E7A6B] hover:bg-[#176457] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {pushingCloudApkToPhone ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                          正在装入 {selectedDevice.model}…
                        </>
                      ) : (
                        <>
                          <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                          一键装到已连手机 ({selectedDevice.model})
                        </>
                      )}
                    </button>
                  )}
                </div>

                {cloudPushNotice && (
                  <div
                    className={`text-[11px] rounded-[8px] px-3 py-2 border ${
                      cloudPushNotice.ok
                        ? 'bg-[#EEF8F5] border-[#B4DFD4] text-[#145C50]'
                        : 'bg-[#FBEAEC] border-[#F0C9CF] text-[#9E1C2D]'
                    }`}
                  >
                    {cloudPushNotice.message}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* SECONDARY BLOCKS: Local APK Import + AutoX Fallback */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        <div className="lg:col-span-7 rounded-[14px] bg-[#F8F9F7] border border-[#E3E7E3] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-[#17232E]">
              <Upload className="h-4 w-4 text-[#17232E]" aria-hidden="true" />
              <span>B. 导入本地 .apk 安装包，一键推送到测试手机</span>
            </div>
            <span className="text-[11px] text-[#6B7A85]">校验真实 APK 魔数</span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            className={`rounded-[12px] border border-dashed px-3.5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
              isDragging
                ? 'bg-[#E8F5F1] border-[#1E7A6B]'
                : 'bg-white border-[#CBD3CD] hover:border-[#8B99A2]'
            }`}
          >
            <div className="space-y-0.5">
              <div className="text-xs font-semibold text-[#17232E]">
                {selectedFile ? `已选择：${selectedFile.name}` : '拖入下载好的 .apk 文件，或点击选择'}
              </div>
              <div className="text-[11px] text-[#6B7A85]">
                把云端编译好的 .apk 拖进来即可直接通过 USB 装到已连测试机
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
                className="h-8 px-3 rounded-[9px] bg-[#17232E] hover:bg-[#243442] text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                {selectedFile ? '更换 .apk' : '选择 .apk'}
              </button>
            </div>
          </div>

          {validation && !validation.valid && (
            <div
              data-testid="apk-validation-error"
              className="rounded-[10px] bg-[#FBEAEC] border border-[#F0C9CF] px-3 py-2 text-xs text-[#9E1C2D] flex items-start gap-2"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{validation.error}</span>
            </div>
          )}

          {validation?.valid && selectedFile && (
            <div
              data-testid="apk-validation-ok"
              className="rounded-[10px] bg-white border border-[#D8E5E1] p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[#17232E] truncate">
                  {validation.fileName} ({validation.sizeLabel})
                </span>
                <span className="text-[11px] font-semibold text-[#1E7A6B] shrink-0">头校验通过</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!isConnected || !selectedDevice || installing}
                  onClick={() => void handleInstallApkToDevice()}
                  className="h-8 px-3.5 rounded-[9px] bg-[#D7263D] hover:bg-[#BE1F34] disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {installing ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      正在安装…
                    </>
                  ) : (
                    <>
                      <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
                      {isConnected && selectedDevice
                        ? `一键安装到 ${selectedDevice.model}`
                        : '先连接真机后推装'}
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyInstallCmd()}
                  className="h-8 px-3 rounded-[9px] bg-[#F4F5F2] border border-[#E3E7E3] text-[#17232E] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  {copiedCmd ? <Check className="h-3.5 w-3.5 text-[#1E7A6B]" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedCmd ? '已复制命令' : '复制 adb install'}
                </button>
              </div>
            </div>
          )}

          {installResult && (
            <div
              data-testid="apk-install-result"
              className={`rounded-[10px] px-3 py-2 text-xs flex items-start gap-2 border ${
                installResult.ok
                  ? 'bg-[#E8F5F1] border-[#B8DED3] text-[#145C50]'
                  : 'bg-[#FBEAEC] border-[#F0C9CF] text-[#9E1C2D]'
              }`}
            >
              <span>{installResult.message}</span>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-[14px] bg-[#F8F9F7] border border-[#E3E7E3] p-4 flex flex-col justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#17232E] inline-flex items-center gap-1.5">
                <FileArchive className="h-4 w-4 text-[#4B5B67] shrink-0" aria-hidden="true" />
                C. 备选：手机端 AutoX.js 打包
              </span>
              <span className="text-[10px] font-semibold text-[#6B7A85]">无需 GitHub</span>
            </div>
            <p className="text-[11px] text-[#4B5B67] leading-relaxed">
              若暂时没有 GitHub 账号，也可下载含 <code className="font-mono text-[#17232E]">project.json</code> 的脚本包，在手机 AutoX.js 中点「打包应用」30 秒生成独立 .apk。
            </p>
          </div>
          <button
            type="button"
            onClick={handleDownloadAutoXProjectZip}
            className="h-9 px-3.5 rounded-[10px] bg-white hover:bg-[#EFF2EE] border border-[#D4DBD6] text-[#17232E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {downloadedBundle === 'autox' ? '已下载 AutoX 打包工程 (.zip)' : '下载 AutoX 打包工程 (.zip)'}
          </button>
        </div>
      </div>
    </div>
  );
}
