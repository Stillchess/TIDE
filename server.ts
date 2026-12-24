import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAndroidKotlinProjectFiles } from './src/engine/apkBuilder.ts';
import {
  detectGitHubTokenKind,
  evaluateGitHubRepoDiagnosis,
  extractGradleFailureExcerpt,
  formatGitHubStepError,
  isValidBuildTag,
  isValidCommitSha,
  parseGitHubRepoInput,
  parseOAuthScopesHeader,
  sanitizeBranchName,
  sanitizeBuildOptions,
  summarizeCloudBuildPoll,
} from './src/engine/cloudApk.ts';
import type {
  CloudRepoDiagnosis,
  GitHubReleaseSummary,
  GitHubWorkflowRunSummary,
} from './src/engine/cloudApk.ts';
import type { AuthScopes, TideConfig } from './src/engine/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const GITHUB_API_BASE = 'https://api.github.com';

function getServerGitHubToken(): string {
  let raw = (process.env.GITHUB_BUILD_TOKEN || '').trim();
  if ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))) {
    raw = raw.slice(1, -1).trim();
  }
  if (/^bearer\s+/i.test(raw)) {
    raw = raw.replace(/^bearer\s+/i, '').trim();
  }
  return raw;
}

function buildGitHubHeaders(token: string, accept = 'application/vnd.github+json'): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: accept,
    'User-Agent': 'Tide-XHS-Cloud-APK-Builder/1.5',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

async function githubJson<T>(
  apiPath: string,
  token: string,
  init?: RequestInit
): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  errorText: string;
  oauthScopesHeader: string | null;
}> {
  const url = `${GITHUB_API_BASE}${apiPath}`;
  const res = await fetch(url, {
    ...init,
    headers: {
      ...buildGitHubHeaders(token),
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  let parsed: T | null = null;
  try {
    parsed = text ? (JSON.parse(text) as T) : null;
  } catch {
    parsed = null;
  }
  const oauthScopesHeader = res.headers.get('x-oauth-scopes');
  if (!res.ok) {
    const msg =
      parsed && typeof parsed === 'object' && 'message' in parsed && typeof (parsed as { message?: unknown }).message === 'string'
        ? (parsed as { message: string }).message
        : text.slice(0, 220) || `HTTP ${res.status}`;
    return { ok: false, status: res.status, data: parsed, errorText: msg, oauthScopesHeader };
  }
  return { ok: true, status: res.status, data: parsed, errorText: '', oauthScopesHeader };
}

async function runRepoPermissionPreflight(
  owner: string,
  repo: string,
  token: string
): Promise<{ diagnosis: CloudRepoDiagnosis; defaultBranch: string }> {
  const tokenKind = detectGitHubTokenKind(token);
  const fullName = `${owner}/${repo}`;

  if (!token) {
    const repoRes = await githubJson<{ private?: boolean; default_branch?: string }>(
      `/repos/${owner}/${repo}`,
      ''
    );
    return {
      diagnosis: evaluateGitHubRepoDiagnosis({
        tokenKind: 'none',
        userStatus: 401,
        classicScopes: [],
        repoFullName: fullName,
        repoStatus: repoRes.status,
        repoPrivate: repoRes.data?.private,
        defaultBranch: repoRes.data?.default_branch,
        canPush: false,
      }),
      defaultBranch: repoRes.data?.default_branch || 'main',
    };
  }

  const [userRes, repoRes] = await Promise.all([
    githubJson<{ login?: string }>('/user', token),
    githubJson<{
      private?: boolean;
      default_branch?: string;
      permissions?: { push?: boolean; admin?: boolean; maintain?: boolean };
    }>(`/repos/${owner}/${repo}`, token),
  ]);

  const classicScopes = parseOAuthScopesHeader(userRes.oauthScopesHeader || repoRes.oauthScopesHeader);
  const canPush = Boolean(
    repoRes.data?.permissions?.push ||
      repoRes.data?.permissions?.admin ||
      repoRes.data?.permissions?.maintain
  );

  const diagnosis = evaluateGitHubRepoDiagnosis({
    tokenKind,
    userStatus: userRes.status,
    userLogin: userRes.data?.login,
    classicScopes,
    repoFullName: fullName,
    repoStatus: repoRes.status,
    repoPrivate: repoRes.data?.private,
    defaultBranch: repoRes.data?.default_branch,
    canPush,
  });

  return {
    diagnosis,
    defaultBranch: repoRes.data?.default_branch || 'main',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // 1. Check whether server-side one-click GitHub push is configured (never leaks token)
  app.get('/api/cloud-apk/status', (_req, res) => {
    const token = getServerGitHubToken();
    const defaultRepoRaw = (process.env.GITHUB_BUILD_REPO || '').trim();
    const parsedDefault = defaultRepoRaw ? parseGitHubRepoInput(defaultRepoRaw) : null;
    res.json({
      ok: true,
      serverDispatchEnabled: token.length > 0,
      tokenKind: detectGitHubTokenKind(token),
      defaultRepo: parsedDefault?.valid ? parsedDefault.fullName : '',
    });
  });

  // 1b. Diagnose exact Token & Repository permissions (zero secret leakage)
  app.get('/api/cloud-apk/diagnose', async (req, res) => {
    try {
      const rawRepo =
        typeof req.query.repo === 'string' && req.query.repo.includes('/')
          ? req.query.repo
          : `${typeof req.query.owner === 'string' ? req.query.owner : ''}/${typeof req.query.repo === 'string' ? req.query.repo : ''}`;
      const parsedRepo = parseGitHubRepoInput(rawRepo || process.env.GITHUB_BUILD_REPO || '');
      if (!parsedRepo.valid) {
        res.status(400).json({ ok: false, error: parsedRepo.error || '仓库格式无效' });
        return;
      }

      const token = getServerGitHubToken();
      const { diagnosis } = await runRepoPermissionPreflight(parsedRepo.owner, parsedRepo.repo, token);
      res.json(diagnosis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '权限诊断失败';
      res.status(500).json({ ok: false, error: `诊断 GitHub 权限异常：${msg}` });
    }
  });

  // 2. Push full standalone Native Kotlin Android App + signed Release GitHub Actions workflow in 1 atomic commit
  app.post('/api/cloud-apk/dispatch', async (req, res) => {
    try {
      const token = getServerGitHubToken();
      if (!token) {
        res.status(412).json({
          ok: false,
          code: 'TOKEN_NOT_CONFIGURED',
          error:
            '当前环境尚未配置 GITHUB_BUILD_TOKEN：你可以先点击「下载云端出包工程 (.zip)」上传到你的 GitHub 仓库，再直接在下方输入仓库名跟踪云端编译并获取成品 .apk 链接；或在 AI Studio Secrets 配置 GITHUB_BUILD_TOKEN 开启全自动一键推送。',
        });
        return;
      }

      const body = (req.body || {}) as {
        repoInput?: string;
        branch?: string;
        appName?: string;
        versionName?: string;
        applicationId?: string;
        config?: TideConfig;
        authScopes?: AuthScopes;
      };

      const parsedRepo = parseGitHubRepoInput(body.repoInput || process.env.GITHUB_BUILD_REPO || '');
      if (!parsedRepo.valid) {
        res.status(400).json({ ok: false, error: parsedRepo.error || '仓库格式无效' });
        return;
      }

      if (!body.config || !body.authScopes) {
        res.status(400).json({ ok: false, error: '缺少潮汐配置参数，请刷新页面后重试' });
        return;
      }

      const { owner, repo, fullName } = parsedRepo;
      const tokenKind = detectGitHubTokenKind(token);

      // Preflight: inspect Token validity, Repo visibility, Write permission, and Classic workflow scope BEFORE pushing
      const { diagnosis, defaultBranch } = await runRepoPermissionPreflight(owner, repo, token);
      if (!diagnosis.readyToDispatch) {
        const httpStatus =
          diagnosis.code === 'TOKEN_INVALID'
            ? 401
            : diagnosis.code === 'REPO_NOT_FOUND_OR_NO_ACCESS'
              ? 404
              : 403;
        res.status(httpStatus).json({
          ok: false,
          code: diagnosis.code,
          error: diagnosis.summary,
          diagnosis,
        });
        return;
      }

      const buildOpts = sanitizeBuildOptions({
        appName: body.appName,
        versionName: body.versionName,
        applicationId: body.applicationId,
      });

      const requestedBranch = sanitizeBranchName(body.branch || 'tide-apk-build');
      const targetBranch =
        requestedBranch === 'main' || requestedBranch === 'master'
          ? 'tide-apk-build'
          : requestedBranch;

      const files = generateAndroidKotlinProjectFiles(body.config, body.authScopes, {
        buildOptions: buildOpts,
        rootPrefix: '',
      });

      // Check whether target isolated APK branch already exists
      let refRes = await githubJson<{ object?: { sha?: string } }>(
        `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(targetBranch)}`,
        token
      );
      const branchAlreadyExists = Boolean(refRes.ok && refRes.data?.object?.sha);
      let parentCommitSha: string | undefined = refRes.data?.object?.sha;

      // If brand-new empty repo (no default branch yet), bootstrap default branch so Git Data API is initialized
      if (!branchAlreadyExists) {
        const defaultRefRes = await githubJson<{ object?: { sha?: string } }>(
          `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(defaultBranch || 'main')}`,
          token
        );
        if (!defaultRefRes.ok && (defaultRefRes.status === 404 || defaultRefRes.status === 409)) {
          const initFile = files.find((f) => f.path === 'settings.gradle.kts') || files[0];
          const initContent =
            typeof initFile.content === 'string'
              ? Buffer.from(initFile.content, 'utf8').toString('base64')
              : Buffer.from(initFile.content).toString('base64');
          const initRes = await githubJson<{ commit?: { sha?: string } }>(
            `/repos/${owner}/${repo}/contents/${encodeURIComponent(initFile.path)}`,
            token,
            {
              method: 'PUT',
              body: JSON.stringify({
                message: `chore: initialize Tide standalone APK repository (${buildOpts.buildTag})`,
                content: initContent,
                branch: targetBranch,
              }),
            }
          );
          if (!initRes.ok) {
            res.status(502).json({
              ok: false,
              error: formatGitHubStepError('初始化空仓库', initRes.status, initRes.errorText, tokenKind, fullName),
              diagnosis,
            });
            return;
          }
          refRes = await githubJson<{ object?: { sha?: string } }>(
            `/repos/${owner}/${repo}/git/ref/heads/${encodeURIComponent(targetBranch)}`,
            token
          );
          parentCommitSha = refRes.data?.object?.sha;
        }
      }

      // Create Git blobs for every generated Android Kotlin + GitHub Actions file
      const treeItems: { path: string; mode: string; type: string; sha: string }[] = [];
      for (const file of files) {
        const contentBase64 =
          typeof file.content === 'string'
            ? Buffer.from(file.content, 'utf8').toString('base64')
            : Buffer.from(file.content).toString('base64');
        const blobRes = await githubJson<{ sha?: string }>(
          `/repos/${owner}/${repo}/git/blobs`,
          token,
          {
            method: 'POST',
            body: JSON.stringify({
              content: contentBase64,
              encoding: 'base64',
            }),
          }
        );
        if (!blobRes.ok || !blobRes.data?.sha) {
          res.status(502).json({
            ok: false,
            error: formatGitHubStepError(
              `上传文件 ${file.path}`,
              blobRes.status,
              blobRes.errorText,
              tokenKind,
              fullName
            ),
            diagnosis,
          });
          return;
        }
        treeItems.push({
          path: file.path,
          mode: '100644',
          type: 'blob',
          sha: blobRes.data.sha,
        });
      }

      // Create clean root tree on the isolated APK build branch
      const treeRes = await githubJson<{ sha?: string }>(
        `/repos/${owner}/${repo}/git/trees`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({ tree: treeItems }),
        }
      );
      if (!treeRes.ok || !treeRes.data?.sha) {
        res.status(502).json({
          ok: false,
          error: formatGitHubStepError('生成工程目录树', treeRes.status, treeRes.errorText, tokenKind, fullName),
          diagnosis,
        });
        return;
      }

      // Create atomic commit (orphan root if creating the isolated branch for the first time)
      const commitRes = await githubJson<{ sha?: string }>(
        `/repos/${owner}/${repo}/git/commits`,
        token,
        {
          method: 'POST',
          body: JSON.stringify({
            message: `build(apk): sync Tide config (${body.config.niche}) & trigger signed APK ${buildOpts.buildTag}`,
            tree: treeRes.data.sha,
            parents: parentCommitSha ? [parentCommitSha] : [],
          }),
        }
      );
      if (!commitRes.ok || !commitRes.data?.sha) {
        res.status(502).json({
          ok: false,
          error: formatGitHubStepError('创建构建提交', commitRes.status, commitRes.errorText, tokenKind, fullName),
          diagnosis,
        });
        return;
      }

      // Create or advance the isolated APK build branch ref (NEVER overwrites main/master!)
      const refUpdateRes = parentCommitSha
        ? await githubJson<{ object?: { sha?: string } }>(
            `/repos/${owner}/${repo}/git/refs/heads/${encodeURIComponent(targetBranch)}`,
            token,
            {
              method: 'PATCH',
              body: JSON.stringify({
                sha: commitRes.data.sha,
                force: false,
              }),
            }
          )
        : await githubJson<{ object?: { sha?: string } }>(
            `/repos/${owner}/${repo}/git/refs`,
            token,
            {
              method: 'POST',
              body: JSON.stringify({
                ref: `refs/heads/${targetBranch}`,
                sha: commitRes.data.sha,
              }),
            }
          );

      if (!refUpdateRes.ok) {
        res.status(502).json({
          ok: false,
          error: formatGitHubStepError(
            `推送独立出包分支 ${targetBranch}（含 .github/workflows）`,
            refUpdateRes.status,
            refUpdateRes.errorText,
            tokenKind,
            fullName
          ),
          diagnosis,
        });
        return;
      }

      res.json({
        ok: true,
        owner,
        repo,
        fullName,
        branch: targetBranch,
        commitSha: commitRes.data.sha,
        buildTag: buildOpts.buildTag,
        appName: buildOpts.appName,
        versionName: buildOpts.versionName,
        actionsUrl: `https://github.com/${owner}/${repo}/actions`,
        releasesUrl: `https://github.com/${owner}/${repo}/releases`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '云端构建派发异常';
      res.status(500).json({ ok: false, error: `云端出包服务异常：${msg}` });
    }
  });

  // 3. Poll GitHub Actions run status & signed APK Release asset (works for public repos even without token)
  app.get('/api/cloud-apk/poll', async (req, res) => {
    try {
      const rawRepo =
        typeof req.query.repo === 'string' && req.query.repo.includes('/')
          ? req.query.repo
          : `${typeof req.query.owner === 'string' ? req.query.owner : ''}/${typeof req.query.repo === 'string' ? req.query.repo : ''}`;
      const parsedRepo = parseGitHubRepoInput(rawRepo);
      if (!parsedRepo.valid) {
        res.status(400).json({ ok: false, error: parsedRepo.error || '仓库格式无效' });
        return;
      }

      const shaParam = typeof req.query.sha === 'string' ? req.query.sha.trim() : '';
      const tagParam = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
      const validSha = isValidCommitSha(shaParam) ? shaParam : '';
      const validTag = isValidBuildTag(tagParam) ? tagParam : '';

      let effectiveToken = getServerGitHubToken();
      const tokenKind = detectGitHubTokenKind(effectiveToken);
      const { owner, repo, fullName } = parsedRepo;

      let runsRes = await githubJson<{ workflow_runs?: GitHubWorkflowRunSummary[] }>(
        `/repos/${owner}/${repo}/actions/runs?per_page=10`,
        effectiveToken
      );

      // If the configured token is expired/revoked (401), gracefully fall back to anonymous read for public repos
      if (!runsRes.ok && runsRes.status === 401 && effectiveToken) {
        const publicRunsRes = await githubJson<{ workflow_runs?: GitHubWorkflowRunSummary[] }>(
          `/repos/${owner}/${repo}/actions/runs?per_page=10`,
          ''
        );
        if (publicRunsRes.ok) {
          runsRes = publicRunsRes;
          effectiveToken = '';
        }
      }

      if (!runsRes.ok) {
        const msg =
          runsRes.status === 404 && !effectiveToken
            ? '未找到该仓库（如果是私有仓库，请在环境变量配置 GITHUB_BUILD_TOKEN 后即可查询）'
            : formatGitHubStepError('查询 Actions 进度', runsRes.status, runsRes.errorText, tokenKind, fullName);
        res.status(runsRes.status === 404 ? 404 : 502).json({ ok: false, error: msg });
        return;
      }

      const runs = runsRes.data?.workflow_runs || [];
      const matchedRun =
        (validSha ? runs.find((r) => r.head_sha?.toLowerCase().startsWith(validSha.toLowerCase())) : null) ||
        runs[0] ||
        null;

      let release: GitHubReleaseSummary | null = null;
      if (validTag) {
        const tagRel = await githubJson<GitHubReleaseSummary>(
          `/repos/${owner}/${repo}/releases/tags/${encodeURIComponent(validTag)}`,
          effectiveToken
        );
        if (tagRel.ok && tagRel.data) {
          release = tagRel.data;
        }
      }
      if (!release) {
        const latestRel = await githubJson<GitHubReleaseSummary>(
          `/repos/${owner}/${repo}/releases/latest`,
          effectiveToken
        );
        if (latestRel.ok && latestRel.data) {
          release = latestRel.data;
        }
      }

      const summary = summarizeCloudBuildPoll(matchedRun, release);

      let failureStep: string | undefined;
      let failureExcerpt: string | undefined;
      if (summary.stage === 'failure' && matchedRun?.id) {
        const jobsRes = await githubJson<{
          jobs?: Array<{
            id: number;
            conclusion?: string | null;
            steps?: Array<{ name?: string; conclusion?: string | null }>;
          }>;
        }>(`/repos/${owner}/${repo}/actions/runs/${matchedRun.id}/jobs`, effectiveToken);

        const failedJob =
          jobsRes.data?.jobs?.find((j) => j.conclusion === 'failure') || jobsRes.data?.jobs?.[0];
        if (failedJob) {
          failureStep = failedJob.steps?.find((s) => s.conclusion === 'failure')?.name;
          if (effectiveToken) {
            try {
              const logRes = await fetch(
                `${GITHUB_API_BASE}/repos/${owner}/${repo}/actions/jobs/${failedJob.id}/logs`,
                {
                  headers: buildGitHubHeaders(effectiveToken, 'application/vnd.github+json'),
                  redirect: 'follow',
                }
              );
              if (logRes.ok) {
                const rawLog = await logRes.text();
                const excerpt = extractGradleFailureExcerpt(rawLog);
                if (excerpt) failureExcerpt = excerpt;
              }
            } catch {
              // Optional log excerpt; ignore network failures cleanly
            }
          }
        }
      }

      res.json({
        ok: true,
        ...summary,
        failureStep,
        failureExcerpt,
        owner,
        repo,
        serverTokenUsed: effectiveToken.length > 0,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '查询云端状态失败';
      res.status(500).json({ ok: false, error: `查询 GitHub 构建状态失败：${msg}` });
    }
  });

  // 4. Securely stream signed .apk Release Asset via fixed api.github.com host (supports private repos + zero SSRF)
  app.get('/api/cloud-apk/download-asset', async (req, res) => {
    try {
      const ownerRaw = typeof req.query.owner === 'string' ? req.query.owner : '';
      const repoRaw = typeof req.query.repo === 'string' ? req.query.repo : '';
      const assetIdRaw = typeof req.query.assetId === 'string' ? req.query.assetId.trim() : '';
      const fileNameRaw = typeof req.query.name === 'string' ? req.query.name.trim() : 'tide-xhs-standalone.apk';

      const parsedRepo = parseGitHubRepoInput(`${ownerRaw}/${repoRaw}`);
      if (!parsedRepo.valid || !/^\d{1,15}$/.test(assetIdRaw)) {
        res.status(400).json({ ok: false, error: '无效的 APK 下载参数' });
        return;
      }

      const safeFileName =
        fileNameRaw.replace(/[^A-Za-z0-9._-]/g, '_').replace(/\.apk$/i, '') + '.apk';

      const token = getServerGitHubToken();
      const assetUrl = `${GITHUB_API_BASE}/repos/${parsedRepo.owner}/${parsedRepo.repo}/releases/assets/${assetIdRaw}`;
      let upstream = await fetch(assetUrl, {
        headers: buildGitHubHeaders(token, 'application/octet-stream'),
        redirect: 'follow',
      });

      if (!upstream.ok && upstream.status === 401 && token) {
        upstream = await fetch(assetUrl, {
          headers: buildGitHubHeaders('', 'application/octet-stream'),
          redirect: 'follow',
        });
      }

      if (!upstream.ok) {
        res.status(upstream.status).json({
          ok: false,
          error: `无法下载签名 APK（HTTP ${upstream.status}），请确认仓库权限与 Release 附件存在`,
        });
        return;
      }

      const arrayBuf = await upstream.arrayBuffer();
      const bytes = Buffer.from(arrayBuf);
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFileName}"`);
      res.setHeader('Content-Length', String(bytes.byteLength));
      res.send(bytes);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '下载流异常';
      res.status(500).json({ ok: false, error: `下载签名 APK 失败：${msg}` });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Tide console server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Tide console server:', err);
  process.exit(1);
});
