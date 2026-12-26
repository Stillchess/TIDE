import { TideConfig } from './types';

export interface AdbDeviceInfo {
  serial: string;
  model: string;
  state: string;
  width: number;
  height: number;
  foregroundPackage?: string;
}

export interface BridgeHealthResponse {
  ok: boolean;
  bridgeVersion: string;
  adbAvailable: boolean;
  devices: AdbDeviceInfo[];
  error?: string;
}

export interface AdbSwipeCommand {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  durationMs: number;
  screenFraction: number;
}

export interface BridgeUrlValidation {
  valid: boolean;
  normalized: string;
  isLoopback?: boolean;
  error?: string;
}

export interface AdbErrorDiagnosis {
  code: 'INJECT_EVENTS_DENIED' | 'DEVICE_OFFLINE' | 'UNAUTHORIZED' | 'UNKNOWN';
  shortMessage: string;
  shouldPauseRunner: boolean;
  brandChecklist?: { brand: string; setting: string }[];
}

export const DEFAULT_BRIDGE_URL = 'http://127.0.0.1:18610';

const INJECT_EVENTS_CHECKLIST: { brand: string; setting: string }[] = [
  { brand: '小米 / 红米 (MIUI / HyperOS)', setting: '开发者选项 → 开启「USB 调试（安全设置）」' },
  { brand: 'OPPO / 一加 / 真我 (ColorOS)', setting: '开发者选项最底部 → 开启「禁止权限监控」' },
  { brand: 'vivo / iQOO (OriginOS)', setting: '开发者选项 → 开启「USB 模拟点击」' },
  { brand: '华为 / 荣耀', setting: '开发者选项 → 开启「仅充电模式下允许 ADB 调试」并保持屏幕解锁' },
];

/**
 * Translates raw ADB stderr/stack traces into actionable Chinese diagnostics.
 */
export function parseAdbCommandError(rawError: string): AdbErrorDiagnosis {
  const text = rawError || '';
  if (/INJECT_EVENTS|injectInputEvent|SecurityException/i.test(text)) {
    return {
      code: 'INJECT_EVENTS_DENIED',
      shortMessage:
        '手机系统拦截了模拟滑动（缺少 INJECT_EVENTS / USB 模拟点击权限）。请在手机「开发者选项」中开启对应模拟点击开关后重试，或改用「免电脑 AutoX.js」方案。',
      shouldPauseRunner: true,
      brandChecklist: INJECT_EVENTS_CHECKLIST,
    };
  }
  if (/unauthorized/i.test(text)) {
    return {
      code: 'UNAUTHORIZED',
      shortMessage: '手机未授权此电脑调试，请在手机屏幕点击「始终允许这台计算机进行调试」。',
      shouldPauseRunner: true,
    };
  }
  if (/device offline|not found|no devices/i.test(text)) {
    return {
      code: 'DEVICE_OFFLINE',
      shortMessage: '真机连接已断开或离线，请重新插拔数据线并点击「检测并连接真机」。',
      shouldPauseRunner: true,
    };
  }
  return {
    code: 'UNKNOWN',
    shortMessage: text.length > 180 ? `${text.slice(0, 180)}…` : text || '真机指令执行失败',
    shouldPauseRunner: false,
  };
}

const PRIVATE_IPV4_RE = /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)\d+\.\d+$/;

function seededFloat(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Validates and normalizes the local ADB bridge endpoint URL.
 * Rejects common mistakes like pasting the phone's Wi-Fi IP or CIDR mask (e.g. 192.168.2.60/24).
 */
export function validateBridgeUrl(rawUrl: string): BridgeUrlValidation {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, normalized: '', error: '请输入本机桥接服务地址（默认 http://127.0.0.1:18610）' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        valid: false,
        normalized: '',
        error: '仅支持 http:// 或 https:// 协议地址',
      };
    }

    const hostLower = parsed.hostname.toLowerCase();
    const isLoopback = hostLower === '127.0.0.1' || hostLower === 'localhost';

    if (/^\/\d{1,2}\/?$/.test(parsed.pathname)) {
      return {
        valid: false,
        normalized: '',
        isLoopback,
        error:
          '检测到你填写了手机 Wi-Fi 的 IP/子网掩码（如 /24）。这里应保持电脑本机桥接地址 http://127.0.0.1:18610，手机由本机 adb 自动识别。',
      };
    }

    if (PRIVATE_IPV4_RE.test(hostLower) && !parsed.port) {
      return {
        valid: false,
        normalized: '',
        isLoopback: false,
        error:
          '检测到局域网设备 IP。桥接服务运行在你的电脑本机，请改回 http://127.0.0.1:18610（不要填手机 IP）。',
      };
    }

    const normalized = `${parsed.protocol}//${parsed.host}${parsed.pathname}`.replace(/\/+$/, '');
    return { valid: true, normalized, isLoopback };
  } catch {
    return {
      valid: false,
      normalized: '',
      error: '地址格式无效，请保持默认地址 http://127.0.0.1:18610',
    };
  }
}

/**
 * Computes real pixel coordinates for an Android ADB swipe scaled to the connected phone resolution.
 */
export function buildAdbSwipeCommand(
  config: TideConfig,
  screenWidth: number,
  screenHeight: number,
  seed: number
): AdbSwipeCommand {
  const w = Math.max(360, Math.round(screenWidth || 1080));
  const h = Math.max(640, Math.round(screenHeight || 2400));

  const r1 = seededFloat(seed + 3);
  const r2 = seededFloat(seed + 7);
  const r3 = seededFloat(seed + 13);
  const r4 = seededFloat(seed + 19);

  const jitter = config.humanBezierJitter;
  const startXPct = jitter ? 0.48 + r1 * 0.14 : 0.5;
  const startYPct = jitter ? 0.74 + r2 * 0.08 : 0.78;
  const endXPct = jitter ? Math.max(0.32, Math.min(0.68, startXPct + (r3 - 0.5) * 0.12)) : 0.5;
  const endYPct = jitter ? 0.2 + r4 * 0.09 : 0.24;

  const baseDuration = Math.max(200, Math.min(1200, Math.round(config.swipeDurationMs)));
  const durationJitter = jitter ? Math.round((r2 - 0.5) * 80) : 0;
  const durationMs = Math.max(200, Math.min(1200, baseDuration + durationJitter));

  return {
    x1: Math.round(w * startXPct),
    y1: Math.round(h * startYPct),
    x2: Math.round(w * endXPct),
    y2: Math.round(h * endYPct),
    durationMs,
    screenFraction: Math.round((startYPct - endYPct) * 100) / 100,
  };
}

/**
 * Generates a zero-dependency Node.js local ADB bridge script (tide-adb-bridge.mjs)
 * that BOTH exposes CORS/PNA API endpoints for the Tide web app AND serves a self-contained
 * local control console directly at http://127.0.0.1:18610/ (immune to Chrome iframe/HTTPS PNA blocks).
 */
export function generateLocalNodeBridgeScript(port = 18610, config?: Partial<TideConfig>): string {
  const initSwipeMs = Math.max(200, Math.min(1200, Math.round(config?.swipeDurationMs ?? 480)));
  const initMinDwell = Math.max(2, Math.min(20, Math.round(config?.minDwellSec ?? 3)));
  const initMaxDwell = Math.max(initMinDwell + 1, Math.min(35, Math.round(config?.maxDwellSec ?? 15)));
  const initJitter = config?.humanBezierJitter ?? true;
  const initKeyword = (config?.keywords?.[0]?.word || config?.niche || '家居收纳').replace(/['"`<>\\]/g, '');

  return `#!/usr/bin/env node
/**
 * 潮汐 (TIDE) 本机真机 ADB 桥接服务 — Node.js 零依赖版 v1.4
 *
 * 改进：
 * - 修复小米/HyperOS 开启 --compressed 仅返回 6 个节点导致误判的问题：优先执行完整 uiautomator dump
 * - 新增真机物理触屏监听 (getevent)：当用户亲自触摸手机屏幕接管时，自动上报 humanTouchDetected 暂停脚本，绝不跟人抢手机
 * - 精准上报前台 Activity（含作者主页/搜索用户栏识别），支持 /api/clear-takeover 恢复巡航
 */

import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const PORT = Number(process.env.TIDE_BRIDGE_PORT || ${port});
const HOST = '127.0.0.1';
const XHS_PACKAGE = 'com.xingin.xhs';

// Track agent-injected ADB input timestamps vs real physical finger touches per device serial
const lastAgentActionAt = new Map();
const lastHumanTouchAt = new Map();
const humanTakeoverActive = new Map();
const touchWatchers = new Map();

function markAgentAction(serial) {
  if (serial) lastAgentActionAt.set(serial, Date.now());
}

function ensureTouchWatcher(serial) {
  if (!serial || touchWatchers.has(serial)) return;
  try {
    const child = spawn('adb', ['-s', serial, 'shell', 'getevent', '-l'], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    touchWatchers.set(serial, child);
    let buf = '';
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split(/\\r?\\n/);
      buf = lines.pop() || '';
      for (const line of lines) {
        const isTouchDown =
          (line.includes('BTN_TOUCH') && line.includes('DOWN')) ||
          (line.includes('ABS_MT_TRACKING_ID') && !line.includes('ffffffff'));
        if (!isTouchDown) continue;
        const now = Date.now();
        const lastAgent = lastAgentActionAt.get(serial) || 0;
        // Ignore events triggered within 850ms of an ADB-injected tap/swipe/key
        if (now - lastAgent > 850) {
          lastHumanTouchAt.set(serial, now);
          humanTakeoverActive.set(serial, true);
        }
      }
    });
    const cleanup = () => {
      if (touchWatchers.get(serial) === child) {
        touchWatchers.delete(serial);
      }
    };
    child.on('exit', cleanup);
    child.on('error', cleanup);
  } catch {
    // Fallback cleanly if getevent is unavailable on this device
  }
}

const LOCAL_CONSOLE_HTML = \`<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>潮汐 TIDE · 本机真机直控台</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif; background: #F5F6F3; color: #17232E; }
  .wrap { max-width: 1120px; margin: 0 auto; padding: 20px; }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
  .brand { font-size: 20px; font-weight: 800; letter-spacing: 0.04em; }
  .badge { font-size: 12px; padding: 5px 10px; border-radius: 999px; background: #E4F4F0; color: #1E7A6B; font-weight: 600; }
  .grid { display: grid; grid-template-columns: 360px 1fr; gap: 20px; align-items: start; }
  @media (max-width: 900px) { .grid { grid-template-columns: 1fr; } }
  .phone { background: #141A20; border-radius: 36px; padding: 10px; box-shadow: 0 20px 50px rgba(23,35,46,.22); }
  .screen-box { background: #0B0F13; border-radius: 28px; overflow: hidden; height: 640px; display: flex; flex-direction: column; }
  .screen-bar { height: 34px; padding: 0 14px; display: flex; align-items: center; justify-content: space-between; font-size: 11px; color: #9FB0BC; border-bottom: 1px solid rgba(255,255,255,.08); }
  .screen-view { flex: 1; display: flex; align-items: center; justify-content: center; background: #000; position: relative; cursor: crosshair; overflow: hidden; }
  .screen-view img { width: 100%; height: 100%; object-fit: contain; display: block; }
  .placeholder { padding: 24px; text-align: center; color: #9FB0BC; font-size: 13px; line-height: 1.7; }
  .nav-bar { height: 42px; display: flex; align-items: center; justify-content: space-around; border-top: 1px solid rgba(255,255,255,.08); background: #0B0F13; }
  .nav-bar button { background: transparent; border: 0; color: #E6ECE8; font-size: 12px; cursor: pointer; padding: 6px 10px; border-radius: 8px; }
  .nav-bar button:hover { background: rgba(255,255,255,.1); }
  .card { background: #fff; border: 1px solid #E3E7E3; border-radius: 16px; padding: 18px; margin-bottom: 16px; }
  .card h2 { margin: 0 0 12px; font-size: 14px; }
  .row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
  .btn { height: 38px; padding: 0 14px; border-radius: 10px; border: 1px solid #E3E7E3; background: #F4F5F2; color: #17232E; font-size: 12px; font-weight: 600; cursor: pointer; }
  .btn:hover { background: #E9ECE8; }
  .btn.dark { background: #17232E; color: #fff; border-color: #17232E; }
  .btn.red { background: #FF2442; color: #fff; border-color: #FF2442; }
  .btn.teal { background: #1E7A6B; color: #fff; border-color: #1E7A6B; }
  .btn.danger { background: #fff; color: #D7263D; border-color: #F0C9CF; }
  .btn:disabled { opacity: .45; cursor: not-allowed; }
  select, input[type=text] { height: 38px; padding: 0 10px; border-radius: 10px; border: 1px solid #D9DFD9; background: #F8F9F7; font-size: 12px; font-family: ui-monospace, monospace; }
  .sliders { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 12px; }
  .slider-label { display: flex; justify-content: space-between; font-size: 12px; margin-bottom: 4px; }
  input[type=range] { width: 100%; accent-color: #D7263D; }
  .logs { max-height: 220px; overflow-y: auto; font-size: 12px; font-family: ui-monospace, monospace; line-height: 1.6; }
  .log-item { padding: 4px 0; border-bottom: 1px solid #F0F2F0; }
  .ok { color: #1E7A6B; } .warn { color: #B4690E; } .err { color: #D7263D; }
</style>
</head>
<body>
<div class="wrap">
  <div class="top">
    <div>
      <div class="brand">潮汐 TIDE · 本机真机 ADB 直控台</div>
      <div style="font-size:12px;color:#5D6C78;margin-top:3px;">同源直连 http://127.0.0.1:${port} · 免浏览器跨域/iframe 限制 · 直接操控你已登录账号的真实小红书</div>
    </div>
    <span id="statusBadge" class="badge">正在检测真机…</span>
  </div>
  <div class="grid">
    <div class="phone">
      <div class="screen-box">
        <div class="screen-bar">
          <span id="deviceTitle">未连接真机</span>
          <span id="runnerState">待机</span>
        </div>
        <div id="screenWrap" class="screen-view">
          <div class="placeholder" id="placeholder">请用 USB 连接已开启调试的安卓手机（或使用右侧无线 ADB 连接），然后点击「刷新真机列表」。</div>
          <img id="screenImg" style="display:none" alt="真机实时画面" />
        </div>
        <div class="nav-bar">
          <button onclick="sendKey('BACK')">返回</button>
          <button onclick="sendKey('HOME')">桌面</button>
          <button onclick="swipeOnce()" style="color:#5ED9BF;">真机上滑</button>
          <button onclick="refreshScreen()">刷新画面</button>
        </div>
      </div>
    </div>
    <div>
      <div class="card">
        <h2>1. 真机识别与控制</h2>
        <div class="row" style="margin-bottom:12px;">
          <select id="deviceSelect" style="flex:1;min-width:200px;"></select>
          <button class="btn dark" onclick="detectDevices()">刷新真机列表</button>
        </div>
        <div class="row" style="margin-bottom:12px;">
          <input id="wifiAddr" type="text" placeholder="可选无线 ADB，如 192.168.2.60:5555" style="flex:1;min-width:200px;" />
          <button class="btn" onclick="connectWifiAdb()">无线 adb connect</button>
        </div>
        <div class="row" style="margin-bottom:12px;">
          <input id="searchKw" type="text" value="${initKeyword}" placeholder="输入小红书赛道关键词，如 家居收纳" style="flex:1;min-width:180px;" />
          <button class="btn" id="btnSearch" onclick="searchKeyword()" disabled>搜索赛道词</button>
        </div>
        <div class="row">
          <button class="btn red" id="btnLaunch" onclick="launchXhs()" disabled>启动真机小红书</button>
          <button class="btn teal" id="btnAuto" onclick="toggleAuto()" disabled>开始真机自动刷屏</button>
          <button class="btn" id="btnSwipe" onclick="swipeOnce()" disabled>上滑下一条</button>
          <button class="btn" id="btnFlip" onclick="flipImageOnce()" disabled>图文横向翻页</button>
          <button class="btn" id="btnComment" onclick="scrollCommentsOnce()" disabled>下滑看评论</button>
          <button class="btn danger" id="btnStop" onclick="emergencyStop()" disabled>真机熔断</button>
        </div>
        <div class="sliders">
          <div>
            <div class="slider-label"><span>滑动耗时</span><strong id="swipeMsVal">${initSwipeMs} ms</strong></div>
            <input id="swipeMs" type="range" min="200" max="1200" step="20" value="${initSwipeMs}" oninput="document.getElementById('swipeMsVal').textContent=this.value+' ms'" />
          </div>
          <div>
            <div class="slider-label"><span>最大停留</span><strong id="maxDwellVal">${initMinDwell}s - ${initMaxDwell}s</strong></div>
            <input id="maxDwell" type="range" min="${initMinDwell + 1}" max="35" step="1" value="${initMaxDwell}" oninput="document.getElementById('maxDwellVal').textContent='${initMinDwell}s - '+this.value+'s'" />
          </div>
        </div>
      </div>
      <div class="card">
        <h2>2. 实时真机执行日志</h2>
        <div id="logs" class="logs"></div>
      </div>
    </div>
  </div>
</div>
<script>
const MIN_DWELL = ${initMinDwell};
const HUMAN_JITTER = ${initJitter ? 'true' : 'false'};
let devices = [];
let autoRunning = false;
let countdown = 2.0;
let swipeCount = 0;
let autoTimer = null;
let mirrorTimer = null;
let currentBlobUrl = null;

function log(msg, cls = '') {
  const el = document.getElementById('logs');
  const t = new Date().toTimeString().slice(0, 8);
  const div = document.createElement('div');
  div.className = 'log-item ' + cls;
  div.textContent = t + '  ' + msg;
  el.prepend(div);
  while (el.children.length > 40) el.removeChild(el.lastChild);
}

function getSelectedDevice() {
  const sel = document.getElementById('deviceSelect').value;
  return devices.find(d => d.serial === sel) || null;
}

function updateControls() {
  const dev = getSelectedDevice();
  const enabled = Boolean(dev);
  ['btnLaunch','btnAuto','btnSwipe','btnFlip','btnComment','btnSearch','btnStop'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.disabled = !enabled;
  });
  document.getElementById('deviceTitle').textContent = dev ? (dev.model + ' (' + dev.width + '×' + dev.height + ')') : '未连接真机';
  document.getElementById('statusBadge').textContent = dev ? ('已连接 ' + dev.model) : '未检测到在线真机';
}

async function detectDevices() {
  try {
    const res = await fetch('/api/health');
    const data = await res.json();
    if (!data.ok) {
      log('检测失败：' + (data.error || 'adb 不可用'), 'err');
      return;
    }
    const online = (data.devices || []).filter(d => d.state === 'device');
    devices = online;
    const sel = document.getElementById('deviceSelect');
    sel.innerHTML = '';
    if (online.length === 0) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = data.devices.length > 0 ? '手机未点击「允许 USB 调试」' : '未检测到安卓手机';
      sel.appendChild(opt);
      log(opt.textContent, 'warn');
    } else {
      online.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d.serial;
        opt.textContent = d.model + ' (' + d.serial + ') · ' + d.width + '×' + d.height;
        sel.appendChild(opt);
      });
      log('已发现真实安卓机：' + online[0].model + ' (' + online[0].serial + ')', 'ok');
      refreshScreen();
    }
    updateControls();
  } catch (e) {
    log('检测异常：' + e.message, 'err');
  }
}

async function connectWifiAdb() {
  const addr = document.getElementById('wifiAddr').value.trim();
  if (!addr) return;
  log('正在执行 adb connect ' + addr + ' …');
  const res = await fetch('/api/adb-connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ address: addr })
  });
  const data = await res.json();
  log(data.output || data.error || '完成', data.ok ? 'ok' : 'err');
  detectDevices();
}

async function refreshScreen() {
  const dev = getSelectedDevice();
  if (!dev) return;
  try {
    const res = await fetch('/api/screenshot?serial=' + encodeURIComponent(dev.serial) + '&t=' + Date.now());
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    if (currentBlobUrl) URL.revokeObjectURL(currentBlobUrl);
    currentBlobUrl = url;
    const img = document.getElementById('screenImg');
    img.src = url;
    img.style.display = 'block';
    document.getElementById('placeholder').style.display = 'none';
  } catch {}
}

async function postApi(path, body) {
  const dev = getSelectedDevice();
  if (!dev) return false;
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ serial: dev.serial, ...body })
  });
  const data = await res.json();
  if (!data.ok) {
    const raw = String(data.error || path);
    if (/INJECT_EVENTS|SecurityException/i.test(raw)) {
      if (autoRunning) toggleAuto();
      log('手机拒绝模拟点击(INJECT_EVENTS)：请到开发者选项开启「USB调试(安全设置)」(小米) / 「禁止权限监控」(OPPO/一加) / 「USB模拟点击」(vivo)', 'err');
    } else {
      log('指令失败：' + raw.slice(0, 180), 'err');
    }
  }
  return Boolean(data.ok);
}

async function launchXhs() {
  log('正在真机启动真实小红书 (com.xingin.xhs)…', 'ok');
  if (await postApi('/api/launch-xhs', {})) {
    setTimeout(refreshScreen, 1500);
  }
}

async function searchKeyword() {
  const kw = (document.getElementById('searchKw').value || '').trim();
  if (!kw) return;
  log('正在真机小红书直达搜索：「' + kw + '」…', 'ok');
  if (await postApi('/api/search-xhs', { keyword: kw })) {
    setTimeout(refreshScreen, 1800);
  }
}

async function flipImageOnce() {
  const dev = getSelectedDevice();
  if (!dev) return;
  const x1 = Math.round(dev.width * 0.84);
  const x2 = Math.round(dev.width * 0.16);
  const y = Math.round(dev.height * 0.4);
  if (await postApi('/api/swipe', { x1, y1: y, x2, y2: y, durationMs: 280 })) {
    log('图文笔记横向翻页：左滑看下一张图', 'ok');
    setTimeout(refreshScreen, 650);
  }
}

async function scrollCommentsOnce() {
  const dev = getSelectedDevice();
  if (!dev) return;
  const x = Math.round(dev.width * 0.5);
  const y1 = Math.round(dev.height * 0.74);
  const y2 = Math.round(dev.height * 0.36);
  if (await postApi('/api/swipe', { x1: x, y1, x2: x, y2, durationMs: 460 })) {
    log('已下滑浏览笔记正文与评论区', 'ok');
    setTimeout(refreshScreen, 700);
  }
}

async function swipeOnce() {
  const dev = getSelectedDevice();
  if (!dev) return;
  const ms = Number(document.getElementById('swipeMs').value || 480);
  const maxDwell = Number(document.getElementById('maxDwell').value || 15);
  const j = HUMAN_JITTER ? (Math.random() - 0.5) * 0.12 : 0;
  const x1 = Math.round(dev.width * (0.52 + j));
  const y1 = Math.round(dev.height * (0.78 + (HUMAN_JITTER ? Math.random() * 0.05 : 0)));
  const x2 = Math.round(dev.width * (0.50 - j * 0.5));
  const y2 = Math.round(dev.height * (0.23 + (HUMAN_JITTER ? Math.random() * 0.06 : 0)));
  if (await postApi('/api/swipe', { x1, y1, x2, y2, durationMs: ms })) {
    swipeCount++;
    countdown = Math.round((MIN_DWELL + Math.random() * Math.max(1, maxDwell - MIN_DWELL)) * 10) / 10;
    log('真机实滑 #' + swipeCount + '：(' + x1 + ',' + y1 + ')→(' + x2 + ',' + y2 + ') ' + ms + 'ms，下一停留 ' + countdown + 's', 'ok');
    setTimeout(refreshScreen, ms + 350);
  }
}

async function sendKey(key) {
  if (await postApi('/api/key', { key })) {
    log('已发送系统键：' + key);
    setTimeout(refreshScreen, 450);
  }
}

function toggleAuto() {
  autoRunning = !autoRunning;
  const btn = document.getElementById('btnAuto');
  btn.textContent = autoRunning ? '暂停真机刷屏' : '开始真机自动刷屏';
  btn.className = autoRunning ? 'btn dark' : 'btn teal';
  if (autoRunning) {
    countdown = 2.0;
    log('已开始真机自动刷屏', 'ok');
    autoTimer = setInterval(() => {
      countdown = Math.max(0, Math.round((countdown - 0.5) * 10) / 10);
      document.getElementById('runnerState').textContent = '自动刷屏 · ' + countdown.toFixed(1) + 's';
      if (countdown <= 0) {
        countdown = MIN_DWELL + 2;
        swipeOnce();
      }
    }, 500);
  } else {
    clearInterval(autoTimer);
    document.getElementById('runnerState').textContent = '已暂停';
    log('已暂停真机自动刷屏', 'warn');
  }
}

function emergencyStop() {
  if (autoRunning) toggleAuto();
  sendKey('HOME');
  log('已触发真机熔断并返回桌面', 'err');
}

document.getElementById('screenWrap').addEventListener('click', async (e) => {
  const dev = getSelectedDevice();
  const img = document.getElementById('screenImg');
  if (!dev || img.style.display === 'none') return;
  const rect = img.getBoundingClientRect();
  const x = Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)) * dev.width);
  const y = Math.round(Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)) * dev.height);
  if (await postApi('/api/tap', { x, y })) {
    log('真机点按 (' + x + ', ' + y + ')');
    setTimeout(refreshScreen, 450);
  }
});

detectDevices();
mirrorTimer = setInterval(refreshScreen, 2000);
</script>
</body>
</html>\`;

function setCorsHeaders(req, res) {
  const origin = req.headers.origin;
  res.setHeader('Access-Control-Allow-Origin', origin || '*');
  if (origin) {
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Tide-Serial, X-Tide-Filename');
  res.setHeader('Access-Control-Allow-Private-Network', 'true');
}

function sendJson(req, res, statusCode, payload) {
  setCorsHeaders(req, res);
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function runAdb(args, binary = false, timeout = 10000) {
  const { stdout } = await execFileAsync('adb', args, {
    encoding: binary ? 'buffer' : 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout,
    windowsHide: true,
  });
  return stdout;
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return {};
  }
}

async function readRawBody(req, maxBytes = 310 * 1024 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      throw new Error('APK 文件超过 300 MB 大小限制');
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function listConnectedDevices() {
  const raw = await runAdb(['devices', '-l'], false, 5000);
  const lines = raw
    .split(/\\r?\\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('List of devices') && !l.startsWith('* '));
  const devices = [];

  for (const line of lines) {
    const parts = line.split(/\\s+/);
    const serial = parts[0];
    const state = parts[1] || 'unknown';
    if (!serial || !state) continue;
    const modelPart = parts.find((p) => p.startsWith('model:'));
    const model = modelPart ? modelPart.replace('model:', '').replace(/_/g, ' ') : serial;

    let width = 1080;
    let height = 2400;

    if (state === 'device') {
      try {
        const sizeOut = await runAdb(['-s', serial, 'shell', 'wm', 'size'], false, 2500);
        const match = sizeOut.match(/(\\d+)x(\\d+)/);
        if (match) {
          width = Number(match[1]);
          height = Number(match[2]);
        }
      } catch {
        // fallback 1080x2400
      }
    }

    devices.push({ serial, model, state, width, height, foregroundPackage: '' });
  }
  return devices;
}

function assertValidSerial(serial) {
  if (!serial || !/^[A-Za-z0-9._:-]+$/.test(serial)) {
    throw new Error('无效的设备序列号');
  }
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    setCorsHeaders(req, res);
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url || '/', \`http://\${HOST}:\${PORT}\`);

  try {
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      setCorsHeaders(req, res);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(LOCAL_CONSOLE_HTML);
      return;
    }

    if (req.method === 'GET' && url.pathname === '/api/health') {
      try {
        const devices = await listConnectedDevices();
        const onlineCount = devices.filter((d) => d.state === 'device').length;
        const summary = devices.map((d) => \`\${d.serial}=\${d.state}\`).join(', ');
        console.log(\`[潮汐真机桥接 v1.4] 收到连接检测 -> 在线真机 \${onlineCount} 台 (总计 \${devices.length}\${summary ? ': ' + summary : ''})\`);
        return sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: '1.4.2',
          adbAvailable: true,
          devices,
        });
      } catch (err) {
        return sendJson(req, res, 200, {
          ok: false,
          bridgeVersion: '1.4.2',
          adbAvailable: false,
          devices: [],
          error: '未检测到 adb 命令，请先安装 Android Platform Tools 并加入 PATH：' + err.message,
        });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/reset-adb') {
      try {
        await runAdb(['kill-server'], false, 5000).catch(() => {});
        await runAdb(['start-server'], false, 8000);
        const devices = await listConnectedDevices();
        const summary = devices.map((d) => \`\${d.serial}=\${d.state}\`).join(', ');
        console.log(\`[潮汐真机桥接] 已重启 ADB 服务 -> 当前设备：\${summary || '无'}\`);
        return sendJson(req, res, 200, { ok: true, devices });
      } catch (err) {
        return sendJson(req, res, 500, { ok: false, error: err.message });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/clear-takeover') {
      const body = await readBody(req);
      assertValidSerial(body.serial);
      humanTakeoverActive.set(body.serial, false);
      markAgentAction(body.serial);
      return sendJson(req, res, 200, { ok: true });
    }

    async function getHardwareScreenState(serial) {
      let screenOff = false;
      let keyguardLocked = false;
      let imeVisible = false;
      const [powerRes, policyRes, imeRes] = await Promise.all([
        runAdb(['-s', serial, 'shell', 'dumpsys', 'power'], false, 2000).catch(() => ''),
        runAdb(['-s', serial, 'shell', 'dumpsys', 'window', 'policy'], false, 2000).catch(() => ''),
        runAdb(['-s', serial, 'shell', 'dumpsys', 'input_method'], false, 2000).catch(() => ''),
      ]);
      if (
        /mWakefulness=(?:Asleep|Dozing|Dreaming)/i.test(powerRes) ||
        /Display Power:\s*state=(?:OFF|DOZE|DOZE_SUSPEND)/i.test(powerRes) ||
        /mInteractive=false/i.test(powerRes)
      ) {
        screenOff = true;
      }
      if (
        /isStatusBarKeyguard=true/i.test(policyRes) ||
        /mShowingLockscreen=true/i.test(policyRes) ||
        /mKeyguardShowing=true/i.test(policyRes) ||
        /mInputRestricted=true/i.test(policyRes) ||
        /KeyguardServiceDelegate[\s\S]{0,220}showing=true/i.test(policyRes)
      ) {
        keyguardLocked = true;
      }
      if (/mInputShown=true|mIsInputViewShown=true/i.test(imeRes)) {
        imeVisible = true;
      }
      return { screenOff, keyguardLocked, imeVisible };
    }

    if (req.method === 'GET' && url.pathname === '/api/device-state') {
      const serial = url.searchParams.get('serial') || '';
      assertValidSerial(serial);
      ensureTouchWatcher(serial);
      const touchTs = lastHumanTouchAt.get(serial) || 0;
      const touchDetected = Boolean(humanTakeoverActive.get(serial));
      const msSinceHumanTouch = touchTs > 0 ? Math.max(0, Date.now() - touchTs) : null;
      const hw = await getHardwareScreenState(serial);
      return sendJson(req, res, 200, {
        ok: true,
        bridgeVersion: '1.4.2',
        screenOff: hw.screenOff,
        keyguardLocked: hw.keyguardLocked,
        imeVisible: hw.imeVisible,
        humanTouchDetected: touchDetected,
        lastHumanTouchAt: touchTs,
        msSinceHumanTouch,
      });
    }

    if (req.method === 'GET' && url.pathname === '/api/inspect') {
      const serial = url.searchParams.get('serial') || '';
      assertValidSerial(serial);
      ensureTouchWatcher(serial);

      const touchTs = lastHumanTouchAt.get(serial) || 0;
      const touchDetected = Boolean(humanTakeoverActive.get(serial));
      const msSinceHumanTouch = touchTs > 0 ? Math.max(0, Date.now() - touchTs) : null;

      // Fast hardware screen-off / keyguard / IME check (~60ms): immediately return without slow 6s uiautomator dump!
      const hw = await getHardwareScreenState(serial);
      if (hw.screenOff || hw.keyguardLocked) {
        return sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: '1.4.2',
          xml: '',
          activityName: 'com.android.systemui/.keyguard',
          idleBlocked: false,
          screenOff: hw.screenOff,
          keyguardLocked: hw.keyguardLocked,
          imeVisible: false,
          humanTouchDetected: touchDetected,
          lastHumanTouchAt: touchTs,
          msSinceHumanTouch,
        });
      }
      if (hw.imeVisible) {
        return sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: '1.4.2',
          xml: '',
          activityName: '',
          idleBlocked: false,
          screenOff: false,
          keyguardLocked: false,
          imeVisible: true,
          humanTouchDetected: touchDetected,
          lastHumanTouchAt: touchTs,
          msSinceHumanTouch,
        });
      }

      let activityName = '';
      try {
        const actOut = await runAdb(['-s', serial, 'shell', 'dumpsys', 'window', 'displays'], false, 2500);
        const m = actOut.match(/mCurrentFocus=Window\\{[^}]*\\s([A-Za-z0-9._]+\\/[A-Za-z0-9.$_]+)/);
        if (m) activityName = m[1];
      } catch {
        // ignore fast focus lookup error
      }
      if (!activityName) {
        try {
          const topOut = await runAdb(['-s', serial, 'shell', 'dumpsys', 'activity', 'activities'], false, 2500);
          const m = topOut.match(/(?:topResumedActivity|mResumedActivity)[^{]*\\{[^}]*\\s([A-Za-z0-9._]+\\/[A-Za-z0-9.$_]+)/);
          if (m) activityName = m[1];
        } catch {
          // ignore
        }
      }

      const dumpPath = '/data/local/tmp/tide_ui.xml';
      try {
        // Prefer FULL uncompressed dump first so Xiaomi/HyperOS does not drop Xiaohongshu card/tab nodes down to 6 nodes
        try {
          await runAdb(['-s', serial, 'shell', 'uiautomator', 'dump', dumpPath], false, 6500);
        } catch {
          await runAdb(['-s', serial, 'shell', 'uiautomator', 'dump', '--compressed', dumpPath], false, 6000);
        }
        const xml = await runAdb(['-s', serial, 'shell', 'cat', dumpPath], false, 4000);
        return sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: '1.4.2',
          xml,
          activityName,
          idleBlocked: false,
          screenOff: false,
          keyguardLocked: false,
          imeVisible: false,
          humanTouchDetected: touchDetected,
          lastHumanTouchAt: touchTs,
          msSinceHumanTouch,
        });
      } catch (dumpErr) {
        // Android uiautomator dump fails with "could not get idle state" while a video is actively playing.
        return sendJson(req, res, 200, {
          ok: true,
          bridgeVersion: '1.4.2',
          xml: '',
          activityName,
          idleBlocked: true,
          screenOff: false,
          keyguardLocked: false,
          imeVisible: false,
          humanTouchDetected: touchDetected,
          lastHumanTouchAt: touchTs,
          msSinceHumanTouch,
          dumpNote: dumpErr instanceof Error ? dumpErr.message : String(dumpErr),
        });
      }
    }

    if (req.method === 'POST' && url.pathname === '/api/search-xhs') {
      const body = await readBody(req);
      assertValidSerial(body.serial);
      const keyword = String(body.keyword || '').trim().slice(0, 40);
      if (!keyword) {
        return sendJson(req, res, 400, { ok: false, error: '关键词不能为空' });
      }
      markAgentAction(body.serial);
      const uri = \`xhsdiscover://search/result?keyword=\${encodeURIComponent(keyword)}\`;
      await runAdb([
        '-s',
        body.serial,
        'shell',
        'am',
        'start',
        '-a',
        'android.intent.action.VIEW',
        '-d',
        uri,
        XHS_PACKAGE,
      ], false, 8000);
      markAgentAction(body.serial);
      return sendJson(req, res, 200, { ok: true, keyword, uri });
    }

    if (req.method === 'POST' && url.pathname === '/api/adb-connect') {
      const body = await readBody(req);
      const address = String(body.address || '').trim();
      if (!/^[A-Za-z0-9.:-]+$/.test(address)) {
        return sendJson(req, res, 400, { ok: false, error: '无效的无线 ADB 地址，例如 192.168.2.60:5555' });
      }
      const output = await runAdb(['connect', address], false, 8000);
      return sendJson(req, res, 200, { ok: true, output: output.trim() });
    }

    if (req.method === 'GET' && url.pathname === '/api/screenshot') {
      const serial = url.searchParams.get('serial') || '';
      assertValidSerial(serial);
      const pngBuffer = await runAdb(['-s', serial, 'exec-out', 'screencap', '-p'], true, 10000);
      setCorsHeaders(req, res);
      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Cache-Control': 'no-store',
      });
      res.end(pngBuffer);
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/launch-xhs') {
      const body = await readBody(req);
      assertValidSerial(body.serial);
      markAgentAction(body.serial);
      await runAdb([
        '-s',
        body.serial,
        'shell',
        'monkey',
        '-p',
        XHS_PACKAGE,
        '-c',
        'android.intent.category.LAUNCHER',
        '1',
      ]);
      markAgentAction(body.serial);
      return sendJson(req, res, 200, { ok: true, package: XHS_PACKAGE });
    }

    if (req.method === 'POST' && url.pathname === '/api/swipe') {
      const body = await readBody(req);
      assertValidSerial(body.serial);
      const x1 = Math.round(Number(body.x1));
      const y1 = Math.round(Number(body.y1));
      const x2 = Math.round(Number(body.x2));
      const y2 = Math.round(Number(body.y2));
      const durationMs = Math.max(150, Math.min(2000, Math.round(Number(body.durationMs || 480))));
      if ([x1, y1, x2, y2].some((n) => !Number.isFinite(n) || n < 0 || n > 5000)) {
        return sendJson(req, res, 400, { ok: false, error: '无效的滑动坐标' });
      }
      markAgentAction(body.serial);
      await runAdb([
        '-s',
        body.serial,
        'shell',
        'input',
        'swipe',
        String(x1),
        String(y1),
        String(x2),
        String(y2),
        String(durationMs),
      ]);
      markAgentAction(body.serial);
      return sendJson(req, res, 200, { ok: true, x1, y1, x2, y2, durationMs });
    }

    if (req.method === 'POST' && url.pathname === '/api/tap') {
      const body = await readBody(req);
      assertValidSerial(body.serial);
      const x = Math.round(Number(body.x));
      const y = Math.round(Number(body.y));
      if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x > 5000 || y > 5000) {
        return sendJson(req, res, 400, { ok: false, error: '无效的点击坐标' });
      }
      markAgentAction(body.serial);
      await runAdb(['-s', body.serial, 'shell', 'input', 'tap', String(x), String(y)]);
      markAgentAction(body.serial);
      return sendJson(req, res, 200, { ok: true, x, y });
    }

    if (req.method === 'POST' && url.pathname === '/api/key') {
      const body = await readBody(req);
      assertValidSerial(body.serial);
      const keyMap = { BACK: '4', HOME: '3' };
      const code = keyMap[body.key];
      if (!code) return sendJson(req, res, 400, { ok: false, error: '不支持的按键' });
      markAgentAction(body.serial);
      await runAdb(['-s', body.serial, 'shell', 'input', 'keyevent', code]);
      markAgentAction(body.serial);
      return sendJson(req, res, 200, { ok: true, key: body.key });
    }

    if (req.method === 'POST' && url.pathname === '/api/install-apk') {
      const serial = String(req.headers['x-tide-serial'] || url.searchParams.get('serial') || '').trim();
      assertValidSerial(serial);
      const rawName = decodeURIComponent(String(req.headers['x-tide-filename'] || 'app.apk'));
      const safeName = rawName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80) || 'app.apk';
      const apkBuffer = await readRawBody(req);
      if (
        apkBuffer.length < 32 ||
        apkBuffer[0] !== 0x50 ||
        apkBuffer[1] !== 0x4b ||
        apkBuffer[2] !== 0x03 ||
        apkBuffer[3] !== 0x04
      ) {
        return sendJson(req, res, 400, {
          ok: false,
          error: '上传文件不是有效的安卓 APK 安装包（ZIP 魔数校验失败）',
        });
      }
      const tmpApk = path.join(os.tmpdir(), \`tide-\${Date.now()}-\${safeName.endsWith('.apk') ? safeName : safeName + '.apk'}\`);
      await fs.writeFile(tmpApk, apkBuffer);
      try {
        markAgentAction(serial);
        const output = await runAdb(['-s', serial, 'install', '-r', '-t', tmpApk], false, 120000);
        markAgentAction(serial);
        return sendJson(req, res, 200, {
          ok: true,
          fileName: rawName,
          sizeBytes: apkBuffer.length,
          output: String(output || '').trim() || 'Success',
        });
      } finally {
        await fs.unlink(tmpApk).catch(() => {});
      }
    }

    return sendJson(req, res, 404, { ok: false, error: 'Not Found' });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const isInjectDenied = /INJECT_EVENTS|SecurityException/i.test(rawMsg);
    return sendJson(req, res, 500, {
      ok: false,
      code: isInjectDenied ? 'INJECT_EVENTS_DENIED' : 'ADB_ERROR',
      error: isInjectDenied
        ? 'INJECT_EVENTS_DENIED: 手机系统拒绝了模拟滑动权限，请在开发者选项开启「USB 调试（安全设置）」（小米/红米）、「禁止权限监控」（OPPO/一加）或「USB 模拟点击」（vivo/iQOO）。'
        : rawMsg,
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(\`[潮汐真机桥接] 已启动：http://\${HOST}:\${PORT}\`);
  console.log(\`[潮汐真机桥接] 方式 A（最稳定，零浏览器拦截）：直接用电脑浏览器打开 http://\${HOST}:\${PORT}\`);
  console.log(\`[潮汐真机桥接] 方式 B：在潮汐网页端保持地址 http://\${HOST}:\${PORT}，点击「检测并连接真机」\`);
});
`;
}

/**
 * Generates a Python + uiautomator2 local bridge script (tide_adb_bridge.py)
 * supporting true Xiaohongshu app launching, screenshot streaming, and native touch control.
 */
export function generateLocalPythonBridgeScript(port = 18610): string {
  return `#!/usr/bin/env python3
"""
潮汐 (TIDE) 本机真机桥接服务 — Python + uiautomator2 版

依赖安装：
    pip install uiautomator2 pillow

启动命令：
    python tide_adb_bridge.py
"""

import io
import json
import re
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse
import uiautomator2 as u2

HOST = "127.0.0.1"
PORT = ${port}
XHS_PACKAGE = "com.xingin.xhs"
SERIAL_RE = re.compile(r"^[A-Za-z0-9._:-]+$")


def list_devices():
    out = subprocess.check_output(["adb", "devices", "-l"], text=True, timeout=10)
    devices = []
    for line in out.splitlines()[1:]:
        line = line.strip()
        if not line:
            continue
        parts = line.split()
        serial = parts[0]
        state = parts[1] if len(parts) > 1 else "unknown"
        model = serial
        for p in parts:
            if p.startswith("model:"):
                model = p.replace("model:", "").replace("_", " ")
        width, height, fg = 1080, 2400, ""
        if state == "device":
            try:
                d = u2.connect(serial)
                info = d.info
                width = int(info.get("displayWidth", 1080))
                height = int(info.get("displayHeight", 2400))
                fg = d.app_current().get("package", "")
            except Exception:
                pass
        devices.append({
            "serial": serial,
            "model": model,
            "state": state,
            "width": width,
            "height": height,
            "foregroundPackage": fg,
        })
    return devices


class TideBridgeHandler(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def _json(self, code, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.end_headers()
        self.wfile.write(body)

    def _read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}
        return json.loads(self.rfile.read(length).decode("utf-8"))

    def do_OPTIONS(self):
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            try:
                return self._json(200, {
                    "ok": True,
                    "bridgeVersion": "1.4.2-py",
                    "adbAvailable": True,
                    "devices": list_devices(),
                })
            except Exception as e:
                return self._json(200, {
                    "ok": False,
                    "bridgeVersion": "1.4.2-py",
                    "adbAvailable": False,
                    "devices": [],
                    "error": str(e),
                })

        if parsed.path == "/api/device-state":
            qs = parse_qs(parsed.query)
            serial = (qs.get("serial") or [""])[0]
            if not SERIAL_RE.match(serial):
                return self._json(400, {"ok": False, "error": "Invalid serial"})
            d = u2.connect(serial)
            screen_off = not bool(d.info.get("screenOn", True))
            policy_out = ""
            ime_out = ""
            try:
                policy_out = d.shell("dumpsys window policy").output or ""
            except Exception:
                policy_out = ""
            try:
                ime_out = d.shell("dumpsys input_method").output or ""
            except Exception:
                ime_out = ""
            keyguard_locked = bool(re.search(r"isStatusBarKeyguard=true|mShowingLockscreen=true|mKeyguardShowing=true", policy_out, re.I))
            ime_visible = bool(re.search(r"mInputShown=true|mIsInputViewShown=true", ime_out, re.I))
            return self._json(200, {"ok": True, "bridgeVersion": "1.4.2-py", "screenOff": screen_off, "keyguardLocked": keyguard_locked, "imeVisible": ime_visible, "humanTouchDetected": False})

        if parsed.path == "/api/inspect":
            qs = parse_qs(parsed.query)
            serial = (qs.get("serial") or [""])[0]
            if not SERIAL_RE.match(serial):
                return self._json(400, {"ok": False, "error": "Invalid serial"})
            d = u2.connect(serial)
            screen_off = not bool(d.info.get("screenOn", True))
            policy_out = ""
            ime_out = ""
            try:
                policy_out = d.shell("dumpsys window policy").output or ""
            except Exception:
                policy_out = ""
            try:
                ime_out = d.shell("dumpsys input_method").output or ""
            except Exception:
                ime_out = ""
            keyguard_locked = bool(re.search(r"isStatusBarKeyguard=true|mShowingLockscreen=true|mKeyguardShowing=true", policy_out, re.I))
            ime_visible = bool(re.search(r"mInputShown=true|mIsInputViewShown=true", ime_out, re.I))
            if screen_off or keyguard_locked:
                return self._json(200, {"ok": True, "bridgeVersion": "1.4.2-py", "xml": "", "activityName": "com.android.systemui/.keyguard", "idleBlocked": False, "screenOff": screen_off, "keyguardLocked": keyguard_locked, "imeVisible": False})
            if ime_visible:
                return self._json(200, {"ok": True, "bridgeVersion": "1.4.2-py", "xml": "", "activityName": "", "idleBlocked": False, "screenOff": False, "keyguardLocked": False, "imeVisible": True})
            cur = d.app_current()
            act = f"{cur.get('package', '')}/{cur.get('activity', '')}"
            try:
                xml = d.dump_hierarchy(compressed=False)
                return self._json(200, {"ok": True, "bridgeVersion": "1.4.2-py", "xml": xml, "activityName": act, "idleBlocked": False, "screenOff": False, "keyguardLocked": False, "imeVisible": False})
            except Exception as e:
                return self._json(200, {"ok": True, "bridgeVersion": "1.4.2-py", "xml": "", "activityName": act, "idleBlocked": True, "screenOff": False, "keyguardLocked": False, "imeVisible": False, "dumpNote": str(e)})

        if parsed.path == "/api/screenshot":
            qs = parse_qs(parsed.query)
            serial = (qs.get("serial") or [""])[0]
            if not SERIAL_RE.match(serial):
                return self._json(400, {"ok": False, "error": "Invalid serial"})
            d = u2.connect(serial)
            img = d.screenshot()
            buf = io.BytesIO()
            img.save(buf, format="PNG")
            self.send_response(200)
            self._cors()
            self.send_header("Content-Type", "image/png")
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(buf.getvalue())
            return

        return self._json(404, {"ok": False, "error": "Not Found"})

    def do_POST(self):
        parsed = urlparse(self.path)
        data = self._read_json()
        serial = str(data.get("serial", ""))
        if not SERIAL_RE.match(serial):
            return self._json(400, {"ok": False, "error": "Invalid serial"})
        d = u2.connect(serial)

        if parsed.path == "/api/launch-xhs":
            d.app_start(XHS_PACKAGE)
            return self._json(200, {"ok": True, "package": XHS_PACKAGE})

        if parsed.path == "/api/search-xhs":
            from urllib.parse import quote
            kw = str(data.get("keyword", "")).strip()[:40]
            if not kw:
                return self._json(400, {"ok": False, "error": "Empty keyword"})
            uri = f"xhsdiscover://search/result?keyword={quote(kw)}"
            d.open_url(uri)
            return self._json(200, {"ok": True, "keyword": kw, "uri": uri})

        if parsed.path == "/api/swipe":
            dur = max(0.15, min(2.0, float(data.get("durationMs", 480)) / 1000.0))
            d.swipe(int(data["x1"]), int(data["y1"]), int(data["x2"]), int(data["y2"]), duration=dur)
            return self._json(200, {"ok": True})

        if parsed.path == "/api/tap":
            d.click(int(data["x"]), int(data["y"]))
            return self._json(200, {"ok": True})

        if parsed.path == "/api/key":
            key = str(data.get("key", ""))
            if key == "BACK":
                d.press("back")
            elif key == "HOME":
                d.press("home")
            else:
                return self._json(400, {"ok": False, "error": "Unsupported key"})
            return self._json(200, {"ok": True, "key": key})

        return self._json(404, {"ok": False, "error": "Not Found"})


if __name__ == "__main__":
    print(f"[潮汐 Python 真机桥接] 已启动：http://{HOST}:{PORT}")
    ThreadingHTTPServer((HOST, PORT), TideBridgeHandler).serve_forever()
`;
}
