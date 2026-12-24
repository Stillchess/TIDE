export interface ParsedGitHubRepo {
  valid: boolean;
  owner: string;
  repo: string;
  fullName: string;
  error?: string;
}

export interface CloudApkBuildOptions {
  appName: string;
  versionName: string;
  applicationId: string;
  buildTag: string;
}

export type CloudBuildStage =
  | 'idle'
  | 'queued'
  | 'in_progress'
  | 'success'
  | 'failure'
  | 'cancelled'
  | 'not_found';

export interface CloudBuildPollResult {
  stage: CloudBuildStage;
  statusLabel: string;
  runId?: number;
  runUrl?: string;
  commitSha?: string;
  updatedAt?: string;
  apkName?: string;
  apkSizeBytes?: number;
  apkAssetId?: number;
  apkDirectUrl?: string;
  releaseUrl?: string;
  releaseTag?: string;
  failureStep?: string;
  failureExcerpt?: string;
  error?: string;
}

const OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const BRANCH_RE = /^[A-Za-z0-9._/-]{1,64}$/;
const VERSION_RE = /^\d+\.\d+\.\d+$/;
const APP_ID_RE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*){1,5}$/;
const TAG_RE = /^[A-Za-z0-9._-]{1,64}$/;
const SHA_RE = /^[a-f0-9]{7,40}$/i;

/**
 * Parses and strictly validates a GitHub repository input ("owner/repo" or "https://github.com/owner/repo").
 * Rejects path traversal, arbitrary hosts, query strings, or malformed names.
 */
export function parseGitHubRepoInput(raw: string): ParsedGitHubRepo {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      owner: '',
      repo: '',
      fullName: '',
      error: '请填写 GitHub 仓库地址（格式如 yourname/tide-xhs-apk）',
    };
  }

  let candidate = trimmed;

  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      if (parsed.hostname.toLowerCase() !== 'github.com' && parsed.hostname.toLowerCase() !== 'www.github.com') {
        return {
          valid: false,
          owner: '',
          repo: '',
          fullName: '',
          error: '仅支持 github.com 仓库地址（例如 https://github.com/owner/repo）',
        };
      }
      candidate = parsed.pathname.replace(/^\/+|\/+$/g, '');
    } catch {
      return {
        valid: false,
        owner: '',
        repo: '',
        fullName: '',
        error: '仓库链接格式无效，请使用 owner/repo 格式',
      };
    }
  } else {
    candidate = candidate.replace(/^\/+|\/+$/g, '');
  }

  candidate = candidate.replace(/\.git$/i, '');
  const parts = candidate.split('/');
  if (parts.length !== 2) {
    return {
      valid: false,
      owner: '',
      repo: '',
      fullName: '',
      error: '请使用「用户名/仓库名」两段格式，例如 alice/tide-xhs-apk',
    };
  }

  const [owner, repo] = parts;
  if (!OWNER_RE.test(owner) || !REPO_RE.test(repo) || repo === '.' || repo === '..' || repo.includes('..')) {
    return {
      valid: false,
      owner: '',
      repo: '',
      fullName: '',
      error: 'GitHub 用户名或仓库名包含非法字符，请检查后重试',
    };
  }

  return {
    valid: true,
    owner,
    repo,
    fullName: `${owner}/${repo}`,
  };
}

export function sanitizeBranchName(raw?: string): string {
  const b = (raw || 'main').trim();
  if (!b || !BRANCH_RE.test(b) || b.includes('..') || b.startsWith('/') || b.endsWith('/')) {
    return 'main';
  }
  return b;
}

export function sanitizeBuildOptions(input?: Partial<CloudApkBuildOptions>): CloudApkBuildOptions {
  const rawName = (input?.appName || '潮汐小红书巡航').trim().replace(/[\r\n\t<>]/g, '');
  const appName = (rawName.slice(0, 24) || '潮汐小红书巡航').trim();

  const rawVer = (input?.versionName || '1.5.0').trim();
  const versionName = VERSION_RE.test(rawVer) ? rawVer : '1.5.0';

  const rawAppId = (input?.applicationId || 'com.tide.xhs.runner').trim().toLowerCase();
  const applicationId = APP_ID_RE.test(rawAppId) ? rawAppId : 'com.tide.xhs.runner';

  const rawTag = (input?.buildTag || '').trim();
  const defaultTag = `v${versionName}-${Date.now().toString().slice(-6)}`;
  const buildTag = rawTag && TAG_RE.test(rawTag) ? rawTag : defaultTag;

  return {
    appName,
    versionName,
    applicationId,
    buildTag,
  };
}

export function isValidCommitSha(sha?: string): boolean {
  return Boolean(sha && SHA_RE.test(sha.trim()));
}

export function isValidBuildTag(tag?: string): boolean {
  return Boolean(tag && TAG_RE.test(tag.trim()));
}

/**
 * Validates outbound GitHub URLs before rendering them in anchor href attributes.
 */
export function isSafeGitHubHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'api.github.com' ||
      host === 'objects.githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

export function escapeXmlText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'");
}

export interface GitHubWorkflowRunSummary {
  id: number;
  status: string;
  conclusion: string | null;
  html_url: string;
  head_sha: string;
  updated_at?: string;
}

export interface GitHubReleaseAssetSummary {
  id: number;
  name: string;
  size: number;
  browser_download_url: string;
}

export interface GitHubReleaseSummary {
  tag_name: string;
  html_url: string;
  assets: GitHubReleaseAssetSummary[];
}

/**
 * Pure reducer that combines a GitHub Actions workflow run and optional GitHub Release
 * into a clean UI poll state with verified signed APK download metadata.
 */
export function summarizeCloudBuildPoll(
  run: GitHubWorkflowRunSummary | null,
  release: GitHubReleaseSummary | null
): CloudBuildPollResult {
  const apkAsset = release?.assets?.find((a) => a.name.toLowerCase().endsWith('.apk')) || null;

  if (!run && apkAsset && release) {
    return {
      stage: 'success',
      statusLabel: `云端已发布已签名成品 APK（${release.tag_name}）`,
      apkName: apkAsset.name,
      apkSizeBytes: apkAsset.size,
      apkAssetId: apkAsset.id,
      apkDirectUrl: isSafeGitHubHttpUrl(apkAsset.browser_download_url)
        ? apkAsset.browser_download_url
        : undefined,
      releaseUrl: isSafeGitHubHttpUrl(release.html_url) ? release.html_url : undefined,
      releaseTag: release.tag_name,
    };
  }

  if (!run) {
    return {
      stage: 'not_found',
      statusLabel: '尚未检测到云端构建任务（请确认代码已推送至仓库且 Actions 已启用）',
    };
  }

  const runUrl = isSafeGitHubHttpUrl(run.html_url) ? run.html_url : undefined;

  if (run.status === 'queued' || run.status === 'waiting' || run.status === 'pending') {
    return {
      stage: 'queued',
      statusLabel: '云端构建机排队中（预计 10–20 秒开始编译 Kotlin 无障碍 App）',
      runId: run.id,
      runUrl,
      commitSha: run.head_sha,
      updatedAt: run.updated_at,
    };
  }

  if (run.status === 'in_progress') {
    return {
      stage: 'in_progress',
      statusLabel: 'GitHub Actions 云端正在编译原生 Kotlin 代码并生成签名 Release APK（约 1–2 分钟）…',
      runId: run.id,
      runUrl,
      commitSha: run.head_sha,
      updatedAt: run.updated_at,
    };
  }

  if (run.status === 'completed') {
    if (run.conclusion === 'success') {
      return {
        stage: 'success',
        statusLabel: apkAsset
          ? `云端编译签名完成！可直接下载成品安装包 ${apkAsset.name}`
          : '云端编译已完成，正在同步 GitHub Release 安装包直链…',
        runId: run.id,
        runUrl,
        commitSha: run.head_sha,
        updatedAt: run.updated_at,
        apkName: apkAsset?.name,
        apkSizeBytes: apkAsset?.size,
        apkAssetId: apkAsset?.id,
        apkDirectUrl:
          apkAsset && isSafeGitHubHttpUrl(apkAsset.browser_download_url)
            ? apkAsset.browser_download_url
            : undefined,
        releaseUrl: release && isSafeGitHubHttpUrl(release.html_url) ? release.html_url : undefined,
        releaseTag: release?.tag_name,
      };
    }

    if (run.conclusion === 'cancelled') {
      return {
        stage: 'cancelled',
        statusLabel: '本次云端构建已被取消',
        runId: run.id,
        runUrl,
        commitSha: run.head_sha,
        updatedAt: run.updated_at,
      };
    }

    return {
      stage: 'failure',
      statusLabel: `云端编译未通过（${run.conclusion || 'failure'}），请点击查看 GitHub Actions 日志`,
      runId: run.id,
      runUrl,
      commitSha: run.head_sha,
      updatedAt: run.updated_at,
    };
  }

  return {
    stage: 'in_progress',
    statusLabel: `构建状态：${run.status}`,
    runId: run.id,
    runUrl,
    commitSha: run.head_sha,
    updatedAt: run.updated_at,
  };
}

export type GitHubTokenKind = 'none' | 'fine-grained' | 'classic' | 'other';

export interface CloudRepoDiagnosis {
  ok: boolean;
  readyToDispatch: boolean;
  tokenPresent: boolean;
  tokenKind: GitHubTokenKind;
  tokenValid: boolean;
  tokenOwnerLogin?: string;
  classicScopes: string[];
  repoFullName: string;
  repoExists: boolean;
  repoPrivate?: boolean;
  defaultBranch?: string;
  canPush: boolean;
  code:
    | 'READY'
    | 'TOKEN_MISSING'
    | 'TOKEN_INVALID'
    | 'REPO_NOT_FOUND_OR_NO_ACCESS'
    | 'NO_WRITE_PERMISSION'
    | 'MISSING_WORKFLOW_SCOPE';
  summary: string;
  fixSteps: string[];
}

export const GITHUB_CLASSIC_TOKEN_CREATE_URL =
  'https://github.com/settings/tokens/new?scopes=repo,workflow&description=Tide-Cloud-APK';

export function detectGitHubTokenKind(token: string): GitHubTokenKind {
  const t = (token || '').trim();
  if (!t) return 'none';
  if (t.startsWith('github_pat_')) return 'fine-grained';
  if (t.startsWith('ghp_') || t.startsWith('gho_') || t.startsWith('ghu_')) return 'classic';
  return 'other';
}

export function parseOAuthScopesHeader(headerValue: string | null | undefined): string[] {
  if (!headerValue) return [];
  return headerValue
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Pure diagnostic evaluator that explains EXACTLY why a GitHub repository/token pair
 * can or cannot push + trigger GitHub Actions APK builds.
 */
export function evaluateGitHubRepoDiagnosis(input: {
  tokenKind: GitHubTokenKind;
  userStatus: number;
  userLogin?: string;
  classicScopes: string[];
  repoFullName: string;
  repoStatus: number;
  repoPrivate?: boolean;
  defaultBranch?: string;
  canPush?: boolean;
}): CloudRepoDiagnosis {
  const base = {
    tokenPresent: input.tokenKind !== 'none',
    tokenKind: input.tokenKind,
    tokenValid: input.userStatus === 200,
    tokenOwnerLogin: input.userLogin,
    classicScopes: input.classicScopes,
    repoFullName: input.repoFullName,
    repoExists: input.repoStatus === 200,
    repoPrivate: input.repoPrivate,
    defaultBranch: input.defaultBranch,
    canPush: Boolean(input.canPush),
  };

  if (input.tokenKind === 'none') {
    return {
      ...base,
      ok: true,
      readyToDispatch: false,
      code: 'TOKEN_MISSING',
      summary: '服务端尚未配置 GITHUB_BUILD_TOKEN（当前可使用零密钥下载上传 + 公开库跟踪）。',
      fixSteps: [
        '点击上方「一键生成新 Token（已自动勾选 repo + workflow）」拉到底部点 Generate token 复制新值。',
        '在 AI Studio 的 Secrets / 环境变量中保存为 GITHUB_BUILD_TOKEN 后刷新页面。',
      ],
    };
  }

  if (input.userStatus === 401 || input.userStatus === 403) {
    return {
      ...base,
      ok: true,
      readyToDispatch: false,
      code: 'TOKEN_INVALID',
      summary: '服务端 GITHUB_BUILD_TOKEN 鉴权失败（Token 已被重新生成/撤销、已过期，或粘贴时带有多余字符）。',
      fixSteps: [
        '点击上方「一键生成新 Token（已自动勾选 repo + workflow）」，直接拉到页面最底部点绿色「Generate token」，复制新生成的 ghp_ 开头字符串。',
        '打开 AI Studio 左侧「Secrets / 环境变量」，用刚复制的新值覆盖 GITHUB_BUILD_TOKEN（不要带空格），保存后回来点「检测仓库与 Token 权限」即可变绿。',
      ],
    };
  }

  if (input.repoStatus === 404) {
    const isFineGrained = input.tokenKind === 'fine-grained';
    return {
      ...base,
      ok: true,
      readyToDispatch: false,
      code: 'REPO_NOT_FOUND_OR_NO_ACCESS',
      summary: `当前 Token（账号 @${input.userLogin || '未知'}）看不到仓库 ${input.repoFullName}：仓库未创建、拼写有误，或该私有仓库未授权给当前 Token。`,
      fixSteps: isFineGrained
        ? [
            `确认已在 GitHub 创建仓库 ${input.repoFullName}。`,
            `你使用的是 Fine-grained Token（github_pat_）：请在 Token 设置的「Repository access」选择「Only select repositories」并勾选 ${input.repoFullName}。`,
            '同时在「Repository permissions」中将 Contents 与 Workflows 均设为 Read and write。',
          ]
        : [
            `确认已在 GitHub 创建仓库 ${input.repoFullName}，且账号 @${input.userLogin || '当前账号'} 是仓库拥有者或协作者。`,
            '如果是私有仓库，请确认 Classic Token（ghp_）已勾选完整的「repo」与「workflow」权限。',
          ],
    };
  }

  if (!input.canPush) {
    const isFineGrained = input.tokenKind === 'fine-grained';
    return {
      ...base,
      ok: true,
      readyToDispatch: false,
      code: 'NO_WRITE_PERMISSION',
      summary: `已找到仓库 ${input.repoFullName}，但当前 Token（@${input.userLogin || '未知'}）仅有只读权限、没有推送写入权限！`,
      fixSteps: isFineGrained
        ? [
            `你在 GitHub 创建 Fine-grained Token 时可能保留了默认的「Public Repositories (read-only)」。`,
            `请编辑或新建 Token：在「Repository access」选择「Only select repositories」并勾选 ${input.repoFullName}。`,
            '展开「Repository permissions」，把「Contents」设为 Read and write、把「Workflows」设为 Read and write（以及 Metadata: Read-only）。',
            '将新 Token 更新到 AI Studio Secrets 的 GITHUB_BUILD_TOKEN 后重试。',
          ]
        : [
            `当前 Classic Token 的权限范围是：[${input.classicScopes.join(', ') || '无写入权限'}]，缺少推送权限。`,
            '点击上方「一键生成新 Token（已自动勾选 repo + workflow）」生成新 Token 并更新 GITHUB_BUILD_TOKEN。',
          ],
    };
  }

  // Classic PAT can explicitly report missing 'workflow' scope before we even try to push!
  if (
    input.tokenKind === 'classic' &&
    input.classicScopes.length > 0 &&
    !input.classicScopes.includes('workflow')
  ) {
    return {
      ...base,
      ok: true,
      readyToDispatch: false,
      code: 'MISSING_WORKFLOW_SCOPE',
      summary: `已连接仓库 ${input.repoFullName}（可写入），但当前 Classic Token 缺少「workflow」权限，无法推送 .github/workflows/build-apk.yml。`,
      fixSteps: [
        '点击上方「一键生成新 Token（已自动勾选 repo + workflow）」，拉到底部点「Generate token」复制新值。',
        '用新值更新 AI Studio Secrets 中的 GITHUB_BUILD_TOKEN 后，即可点击「一键云端编译并签名成品 .apk」。',
      ],
    };
  }

  return {
    ...base,
    ok: true,
    readyToDispatch: true,
    code: 'READY',
    summary: `仓库 ${input.repoFullName} 与服务端 Token（@${input.userLogin || '已验证'}）权限校验通过，可一键推送并触发云端签名出包。`,
    fixSteps: [],
  };
}

export function formatGitHubStepError(
  stepLabel: string,
  status: number,
  rawMessage: string,
  tokenKind: GitHubTokenKind,
  repoFullName: string
): string {
  const lower = (rawMessage || '').toLowerCase();
  if (status === 401) {
    return `[${stepLabel}] 服务端 GITHUB_BUILD_TOKEN 无效或已过期，请在 Secrets 中更新有效 Token。`;
  }
  if (
    lower.includes('workflow') ||
    (stepLabel.includes('推送分支') && (status === 422 || status === 403 || status === 404))
  ) {
    return tokenKind === 'fine-grained'
      ? `[${stepLabel}] GitHub 拒绝写入工作流文件：请在 Fine-grained Token 的 Repository permissions 中将「Workflows」和「Contents」同时设为 Read and write。`
      : `[${stepLabel}] Token 缺少 workflow 权限，无法写入 .github/workflows/build-apk.yml。请为 Classic Token 勾选「repo」+「workflow」后重试。`;
  }
  if (status === 403 && lower.includes('resource not accessible by personal access token')) {
    return `[${stepLabel}] Fine-grained Token 权限不足（Resource not accessible）：请在 Token 设置中选中仓库 ${repoFullName}，并把 Contents 与 Workflows 都改为 Read and write。`;
  }
  if (status === 403 && lower.includes('rate limit')) {
    return `[${stepLabel}] GitHub API 达到频率限制，请稍后重试。`;
  }
  if (status === 404) {
    return tokenKind === 'fine-grained'
      ? `[${stepLabel}] GitHub 返回 404：通常是 Fine-grained Token 未勾选仓库 ${repoFullName} 或缺少 Contents / Workflows 读写权限（默认 Public Repositories 为只读）。`
      : `[${stepLabel}] GitHub 返回 404（${rawMessage}）：请确认仓库 ${repoFullName} 存在且当前 Token 勾选了 repo + workflow 权限。`;
  }
  return `[${stepLabel}] GitHub 返回 HTTP ${status}：${rawMessage}`;
}

/**
 * Extracts concise, non-sensitive Kotlin/Gradle compiler error lines from a raw GitHub Actions job log.
 */
export function extractGradleFailureExcerpt(rawLog: string): string {
  if (!rawLog) return '';
  const cleanedLines = rawLog
    .split(/\r?\n/)
    .map((line) => line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s*/, '').trim())
    .filter(Boolean);

  const errorLines = cleanedLines.filter((line) =>
    /^(e:\s|FAILURE:|>\s*Compilation|>\s*Execution failed|\*\s*What went wrong:|Illegal escape|Unresolved reference|error:|AAPT|Task\s+:\S+\s+FAILED)/i.test(
      line
    )
  );

  const chosen = errorLines.length > 0 ? errorLines.slice(0, 12) : cleanedLines.slice(-8);
  return chosen.join('\n').slice(0, 1200);
}


