import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampTapCoordinates,
  evaluateActionWatchdog,
  isSafeTapTarget,
  parseAndroidHardwareLockState,
  parseAndroidImeVisible,
  parseAndroidUiXml,
  pickRecoverySearchKeyword,
  resolveFeedSearchAnchor,
  shouldAutoResumeFromLockStandby,
  shouldResetTakeoverCountdown,
} from './realDeviceWorkflow';
import {
  ENTERPRISE_FMEA_MATRIX,
  buildRealDeviceTestReportMarkdown,
} from './fmeaGuardrails';
import { DEFAULT_TIDE_CONFIG } from './presets';

test('FMEA-15: parseAndroidUiXml prioritizes screen_locked over other_app to avoid spamming launch on locked phone', () => {
  const lockScreenXml = `
    <hierarchy rotation="0">
      <node text="向上滑动解锁" resource-id="com.android.systemui:id/keyguard_indication_text" package="com.android.systemui" class="android.widget.TextView" clickable="false" bounds="[260,2100][820,2180]" />
      <node text="紧急呼叫" package="com.android.systemui" class="android.widget.Button" clickable="true" bounds="[380,2240][700,2310]" />
    </hierarchy>
  `;
  const res = parseAndroidUiXml(
    lockScreenXml,
    1080,
    2400,
    DEFAULT_TIDE_CONFIG,
    'com.android.systemui',
    'com.android.systemui/.keyguard.KeyguardViewMediator'
  );
  assert.equal(res.pageType, 'screen_locked');
  assert.equal(res.cards.length, 0);
});

test('FMEA-16: parseAndroidUiXml detects network_error and extracts retry button target', () => {
  const offlineXml = `
    <hierarchy rotation="0">
      <node text="网络不给力，请检查网络连接" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[180,1080][900,1150]" />
      <node text="点击重试" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[360,1220][720,1320]" />
    </hierarchy>
  `;
  const res = parseAndroidUiXml(offlineXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'network_error');
  assert.ok(res.retryTarget);
  assert.equal(res.retryTarget?.label, '点击重试');
  assert.equal(res.retryTarget?.x, 540);
  assert.equal(res.retryTarget?.y, 1270);
});

test('FMEA-03: parseAndroidUiXml detects wrong_bottom_tab (消息 / 我 / 市集) and extracts 首页 tap target', () => {
  const messagesTabXml = `
    <hierarchy rotation="0">
      <node text="消息" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[480,110][600,170]" />
      <node text="赞和收藏" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[80,260][280,340]" />
      <node text="新增关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[420,260][640,340]" />
      <node text="评论和@" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[760,260][980,340]" />
      <node text="首页" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2240][180,2340]" />
      <node text="市集" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[240,2240][380,2340]" />
      <node text="消息" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[680,2240][820,2340]" />
      <node text="我" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[900,2240][1040,2340]" />
    </hierarchy>
  `;
  const msgRes = parseAndroidUiXml(messagesTabXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(msgRes.pageType, 'wrong_bottom_tab');
  assert.equal(msgRes.wrongBottomTabName, '消息');
  assert.deepEqual(msgRes.homeTabTarget, { x: 110, y: 2290 });

  const myProfileTabXml = `
    <hierarchy rotation="0">
      <node text="小红书号：12345678" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[260,300][760,360]" />
      <node text="编辑资料" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[660,560][900,640]" />
      <node text="获赞与收藏" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[400,560][600,620]" />
      <node text="首页" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2240][180,2340]" />
      <node text="我" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[900,2240][1040,2340]" />
    </hierarchy>
  `;
  const meRes = parseAndroidUiXml(myProfileTabXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(meRes.pageType, 'wrong_bottom_tab');
  assert.equal(meRes.wrongBottomTabName, '我');
  assert.deepEqual(meRes.homeTabTarget, { x: 110, y: 2290 });
});

test('FMEA-10/11/12: parseAndroidUiXml intercepts publish_editor, draft dialog, share_sheet, and input_keyboard', () => {
  const publishXml = `
    <hierarchy rotation="0">
      <node text="所有照片" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[420,120][660,180]" />
      <node text="存草稿" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[60,2200][300,2310]" />
      <node text="发布笔记" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[360,2200][1020,2310]" />
    </hierarchy>
  `;
  assert.equal(parseAndroidUiXml(publishXml, 1080, 2400, DEFAULT_TIDE_CONFIG).pageType, 'publish_editor');

  const draftDialogXml = `
    <hierarchy rotation="0">
      <node text="是否保留草稿？" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[220,1040][860,1110]" />
      <node text="不保存" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[180,1240][500,1340]" />
      <node text="保存" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[580,1240][900,1340]" />
    </hierarchy>
  `;
  const draftRes = parseAndroidUiXml(draftDialogXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(draftRes.pageType, 'popup');
  assert.equal(draftRes.popupDismissTarget?.label, '不保存');

  const shareSheetXml = `
    <hierarchy rotation="0">
      <node text="分享到" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[440,1650][640,1710]" />
      <node text="微信好友" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[80,1820][260,1920]" />
      <node text="朋友圈" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[300,1820][480,1920]" />
      <node text="复制链接" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[520,1820][700,1920]" />
    </hierarchy>
  `;
  assert.equal(parseAndroidUiXml(shareSheetXml, 1080, 2400, DEFAULT_TIDE_CONFIG).pageType, 'share_sheet');

  const keyboardOpenXml = `
    <hierarchy rotation="0">
      <node text="说点什么..." package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[40,1340][780,1440]" />
      <node text="发送" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[840,1340][1040,1440]" />
    </hierarchy>
  `;
  assert.equal(parseAndroidUiXml(keyboardOpenXml, 1080, 2400, DEFAULT_TIDE_CONFIG).pageType, 'input_keyboard');
});

test('FMEA-14: isSafeTapTarget blocks forbidden destructive labels & system edge zones, and clampTapCoordinates stays inside bounds', () => {
  assert.equal(isSafeTapTarget(540, 1200, 1080, 2400, '家居收纳攻略').safe, true);
  assert.equal(isSafeTapTarget(540, 1200, 1080, 2400, '发布笔记').safe, false);
  assert.equal(isSafeTapTarget(540, 1200, 1080, 2400, '立即支付').safe, false);
  assert.equal(isSafeTapTarget(540, 1200, 1080, 2400, '发送').safe, false);
  // Top status bar, bottom gesture bar, and side back-gesture margins blocked
  assert.equal(isSafeTapTarget(540, 40, 1080, 2400, '首页').safe, false);
  assert.equal(isSafeTapTarget(540, 2380, 1080, 2400, '首页').safe, false);
  assert.equal(isSafeTapTarget(10, 1200, 1080, 2400, '卡片').safe, false);

  const clamped = clampTapCoordinates(5, 2395, 1080, 2400);
  assert.ok(clamped.x >= 40 && clamped.x <= 1040);
  assert.ok(clamped.y >= 140 && clamped.y <= 2280);
});

test('FMEA-19: evaluateActionWatchdog trips at threshold within sliding window and resets after expiry', () => {
  let history: { key: string; at: number }[] = [];
  for (let i = 0; i < 4; i++) {
    const step = evaluateActionWatchdog(history, 'author_profile_recover', 10000 + i * 2000, 45000, 5);
    assert.equal(step.tripped, false);
    history = step.nextHistory;
  }
  const fifth = evaluateActionWatchdog(history, 'author_profile_recover', 20000, 45000, 5);
  assert.equal(fifth.tripped, true);
  assert.equal(fifth.count, 5);

  // After window expires (60s later), old events are pruned so a single recovery does not trip
  const afterWindow = evaluateActionWatchdog(fifth.nextHistory, 'author_profile_recover', 80000, 45000, 5);
  assert.equal(afterWindow.tripped, false);
  assert.equal(afterWindow.count, 1);
});

test('FMEA-08: shouldResetTakeoverCountdown resets only while physical screen touches are recent', () => {
  assert.equal(shouldResetTakeoverCountdown(1200, 3500), true);
  assert.equal(shouldResetTakeoverCountdown(0, 3500), true);
  assert.equal(shouldResetTakeoverCountdown(5000, 3500), false);
  assert.equal(shouldResetTakeoverCountdown(null, 3500), false);
  assert.equal(shouldResetTakeoverCountdown(undefined, 3500), false);
});

test('buildRealDeviceTestReportMarkdown honestly separates automated coverage from manual real-device QA sign-off', () => {
  assert.equal(ENTERPRISE_FMEA_MATRIX.length, 19);
  const md = buildRealDeviceTestReportMarkdown({
    deviceLabel: '25113PN0EC (c6a404bc)',
    bridgeVersion: '1.4.0',
    automatedPassCount: 57,
    qaRecords: {
      'FMEA-01': { status: 'pass', note: '作者主页 2 秒内自动退回瀑布流' },
      'FMEA-15': { status: 'fail', note: '待复测熄屏权限' },
    },
    telemetrySnapshot: {
      videosWatched: 6,
      imageNotesRead: 14,
      adsSkipped: 5,
      driftRecoveries: 3,
      popupsClosed: 2,
    },
    generatedAt: '2026-12-24 22:00:00',
  });
  assert.ok(md.includes('25113PN0EC (c6a404bc)'));
  assert.ok(md.includes('通过 1 项 / 失败 1 项 / 待实测 17 项'));
  assert.ok(md.includes('✅ 真机通过'));
  assert.ok(md.includes('❌ 真机不通过'));
  assert.ok(md.includes('⏳ 待真机实测'));
  assert.ok(md.includes('阻断放行'));
});

test('Search Context Anchor: distinguishes search_results (with query extraction) from home_discover and re-anchors back to searched keyword instead of browsing Home Recommend', () => {
  const searchResultsXml = `
    <hierarchy rotation="0">
      <node text="新手养狗" resource-id="com.xingin.xhs:id/search_input" package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[140,140][960,230]" />
      <node text="全部" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="true" bounds="[40,260][180,330]" />
      <node text="图文" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[220,260][360,330]" />
      <node text="视频" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[400,260][540,330]" />
      <node text="用户" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[580,260][720,330]" />
      <node text="新手养狗必看清单与避坑指南" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,1040][560,1140]" />
      <node text="上班族新手养狗怎么选品种" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[640,1040][1180,1140]" />
    </hierarchy>
  `;
  const searchRes = parseAndroidUiXml(searchResultsXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(searchRes.pageType, 'feed');
  assert.equal(searchRes.feedSource, 'search_results');
  assert.equal(searchRes.detectedSearchQuery, '新手养狗');
  assert.equal(resolveFeedSearchAnchor(searchRes, '新手养狗', true).shouldReanchorSearch, false);

  // After backing out of a clicked user profile, Xiaohongshu pops back to Home Recommend/Discover
  const homeDiscoverXml = `
    <hierarchy rotation="0">
      <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[280,150][420,220]" />
      <node text="发现" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="true" bounds="[540,150][680,220]" />
      <node text="附近" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[800,150][940,220]" />
      <node text="今天做了一顿超好吃的家常菜" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,1040][560,1140]" />
      <node text="周末去海边拍照穿搭分享" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[640,1040][1180,1140]" />
      <node text="首页" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="true" bounds="[40,2480][200,2580]" />
      <node text="市集" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[280,2480][440,2580]" />
      <node text="消息" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[760,2480][920,2580]" />
      <node text="我" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[1000,2480][1160,2580]" />
    </hierarchy>
  `;
  const homeRes = parseAndroidUiXml(homeDiscoverXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(homeRes.pageType, 'feed');
  assert.equal(homeRes.feedSource, 'home_discover');

  const anchor = resolveFeedSearchAnchor(homeRes, '新手养狗', true);
  assert.equal(anchor.shouldReanchorSearch, true);
  assert.equal(anchor.targetKeyword, '新手养狗');

  // If no search keyword is anchored, allow browsing Home Discover normally
  assert.equal(resolveFeedSearchAnchor(homeRes, '', true).shouldReanchorSearch, false);
});

test('Search Wrong Tab & Recovery Keyword: detects selected 用户 tab with query extraction and preserves active search keyword on recovery', () => {
  const usersTabXml = `
    <hierarchy rotation="0">
      <node text="宠物用品与好物" resource-id="com.xingin.xhs:id/et_search" package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[140,140][960,230]" />
      <node text="综合" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[40,260][180,330]" />
      <node text="图文" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="false" bounds="[220,260][360,330]" />
      <node text="用户" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="true" bounds="[580,260][720,330]" />
      <node text="富贵儿的橘子" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[220,520][620,580]" />
      <node text="5563粉丝" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[220,590][420,640]" />
      <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[960,540][1160,620]" />
    </hierarchy>
  `;
  const res = parseAndroidUiXml(usersTabXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'search_wrong_tab');
  assert.equal(res.wrongSearchTabName, '用户');
  assert.equal(res.detectedSearchQuery, '宠物用品与好物');
  assert.deepEqual(res.allTabTarget, { x: 110, y: 295 });

  assert.equal(pickRecoverySearchKeyword('宠物用品与好物', DEFAULT_TIDE_CONFIG, 0), '宠物用品与好物');
  assert.ok(pickRecoverySearchKeyword('', DEFAULT_TIDE_CONFIG, 0).length > 0);
});

test('Pure Video Stream Bug Fix 1: scrolled search results with collapsed top tabs and inline AI summary card stay search_results feed (NEVER false-trigger ai_answer BACK)', () => {
  // Exact real Xiaomi 1220x2656 state after swiping up 0.5 screen on 新手养猫 search results:
  // top 「全部/用户/商品/图片/视频」 bar scrolled away, 「ai参考26篇笔记生成」 & 「综合/最新」 filter chips remain visible!
  const scrolledSearchXml = `
    <hierarchy rotation="0">
      <node text="新手养猫" resource-id="com.xingin.xhs:id/search_input" package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[140,140][960,230]" />
      <node text="搜索" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[1020,140][1180,230]" />
      <node text="ai参考26篇笔记生成" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[80,420][680,480]" />
      <node text="综合" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[60,560][180,630]" />
      <node text="最新" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[210,560][330,630]" />
      <node text="新手养猫必买清单与避坑教程" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,1480][560,1590]" />
      <node text="00:45" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[420,1320][540,1370]" />
    </hierarchy>
  `;
  const res = parseAndroidUiXml(scrolledSearchXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'feed');
  assert.equal(res.feedSource, 'search_results');
  assert.equal(res.hasAiSummaryCard, true);
  assert.equal(res.cards.length, 1);
  assert.equal(res.cards[0].type, 'video');
});

test('Pure Video Stream Bug Fix 2: 视频 tab occluded by sticky 问点点 button never produces a tap coordinate inside 问点点', () => {
  // Exact real Xiaomi 1220x2656 tab bar layout from screenshot: 视频 sits right under sticky 问点点!
  const occludedTabXml = `
    <hierarchy rotation="0">
      <node text="新手养猫" resource-id="com.xingin.xhs:id/search_input" package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[140,140][960,230]" />
      <node text="全部" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" selected="true" bounds="[40,260][180,330]" />
      <node text="用户" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[220,260][360,330]" />
      <node text="商品" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[400,260][540,330]" />
      <node text="图片" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[580,260][720,330]" />
      <node text="视频" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[860,260][1020,330]" />
      <node text="问点点" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[890,250][1190,340]" />
    </hierarchy>
  `;
  const res = parseAndroidUiXml(occludedTabXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'feed');
  assert.equal(res.videoTabTarget, undefined);
  assert.equal(res.videoTabNeedsScrollY, 295);
});

test('FMEA-15 Hardware Lock & Unlock Auto-Resume: parses dumpsys power/policy, overrides stale XHS XML, and unlocks cleanly', () => {
  const asleepState = parseAndroidHardwareLockState(
    'mWakefulness=Asleep\nDisplay Power: state=OFF\n',
    'isStatusBarKeyguard=true\nmShowingLockscreen=true\n'
  );
  assert.deepEqual(asleepState, { screenOff: true, keyguardLocked: true });
  assert.equal(shouldAutoResumeFromLockStandby(asleepState), false);

  // Even if stale Xiaohongshu XML is still returned, hardware screenOff overrides immediately to screen_locked!
  const staleXhsXml = `
    <hierarchy rotation="0">
      <node text="首页" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2480][200,2580]" />
      <node text="我" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[1000,2480][1160,2580]" />
    </hierarchy>
  `;
  const lockedRes = parseAndroidUiXml(
    staleXhsXml,
    1220,
    2656,
    DEFAULT_TIDE_CONFIG,
    'com.xingin.xhs',
    'com.xingin.xhs/.index.v2.IndexActivityV2',
    false,
    undefined,
    asleepState
  );
  assert.equal(lockedRes.pageType, 'screen_locked');

  const awakeUnlocked = parseAndroidHardwareLockState(
    'mWakefulness=Awake\nDisplay Power: state=ON\nmInteractive=true\n',
    'isStatusBarKeyguard=false\nmShowingLockscreen=false\n'
  );
  assert.deepEqual(awakeUnlocked, { screenOff: false, keyguardLocked: false });
  assert.equal(shouldAutoResumeFromLockStandby(awakeUnlocked), true);
});

test('FMEA-11 Video Comment Precision: commentTarget strictly ignores bottom-left input bar (写评论/发评论/EditText) and only targets right-side comment drawer icon', () => {
  const videoBarXml = `
    <hierarchy rotation="0">
      <node text="" resource-id="com.xingin.xhs:id/video_player" package="com.xingin.xhs" class="android.view.View" clickable="false" bounds="[0,100][1220,2350]" />
      <node text="发条友善的评论" content-desc="写评论" resource-id="com.xingin.xhs:id/comment_input_bar" package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[36,2420][490,2530]" />
      <node text="点赞 128" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[640,2420][780,2530]" />
      <node text="收藏 45" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[800,2420][940,2530]" />
      <node text="评论 23" resource-id="com.xingin.xhs:id/comment_icon" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[960,2420][1120,2530]" />
    </hierarchy>
  `;
  const res = parseAndroidUiXml(videoBarXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'video_detail');
  assert.ok(res.commentTarget);
  assert.ok(res.commentTarget.x > 900, 'Must tap right-side comment icon, NEVER left input bar');

  // When ONLY the bottom-left input bar is present (no right-side drawer icon), commentTarget MUST be undefined!
  const leftInputOnlyXml = `
    <hierarchy rotation="0">
      <node text="" resource-id="com.xingin.xhs:id/video_player" package="com.xingin.xhs" class="android.view.View" clickable="false" bounds="[0,100][1220,2350]" />
      <node text="发表评论" content-desc="发表评论" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[36,2420][490,2530]" />
      <node text="点赞 128" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[640,2420][780,2530]" />
    </hierarchy>
  `;
  const leftOnlyRes = parseAndroidUiXml(leftInputOnlyXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(leftOnlyRes.pageType, 'video_detail');
  assert.equal(leftOnlyRes.commentTarget, undefined);
});

test('FMEA-11 Soft Keyboard Silent Recovery: detects typed stray text ("55") + 发送, 9-key IME layout, and hardware dumpsys input_method even during video idleBlocked', () => {
  // 1. After stray digits "55" replaced placeholder "爱评论的人运气都不差"
  const typed55Xml = `
    <hierarchy rotation="0">
      <node text="55" package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[48,960][1160,1080]" />
      <node text="发送" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[980,1140][1160,1220]" />
    </hierarchy>
  `;
  const typedRes = parseAndroidUiXml(typed55Xml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(typedRes.pageType, 'input_keyboard');

  // 2. 9-key Sogou/Xiaomi IME nodes exposed in XML
  const nineKeyImeXml = `
    <hierarchy rotation="0">
      <node text="分词" package="com.sohu.inputmethod.sogou.xiaomi" class="android.widget.Button" clickable="true" bounds="[180,1520][390,1640]" />
      <node text="JKL" package="com.sohu.inputmethod.sogou.xiaomi" class="android.widget.Button" clickable="true" bounds="[430,1720][680,1860]" />
      <node text="重输" package="com.sohu.inputmethod.sogou.xiaomi" class="android.widget.Button" clickable="true" bounds="[960,1720][1180,1860]" />
    </hierarchy>
  `;
  const imeRes = parseAndroidUiXml(nineKeyImeXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(imeRes.pageType, 'input_keyboard');

  // 3. Hardware dumpsys input_method (mInputShown=true) overrides empty idleBlocked video dump immediately!
  assert.equal(parseAndroidImeVisible('mCurMethodId=com.sohu.inputmethod.sogou.xiaomi/.SogouIME\nmInputShown=true\n'), true);
  assert.equal(parseAndroidImeVisible('mInputShown=false\nmIsInputViewShown=false\n'), false);
  const hwImeRes = parseAndroidUiXml(
    '',
    1220,
    2656,
    DEFAULT_TIDE_CONFIG,
    'com.xingin.xhs',
    'com.xingin.xhs/.video.VideoDetailActivity',
    true,
    'video',
    { screenOff: false, keyguardLocked: false, imeVisible: true }
  );
  assert.equal(hwImeRes.pageType, 'input_keyboard');
});



