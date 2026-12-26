import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCommentScrollCommand,
  buildHorizontalFlipCommand,
  chooseNextFeedCard,
  computeAdaptiveCommentLimit,
  computeCommentScrollPlan,
  computePlannedImageFlips,
  computePlannedWatchSeconds,
  detectFeedStuck,
  evaluateFeedCards,
  formatSecondsToClock,
  isWithinQuietHours,
  parseAndroidUiXml,
  parseCommentTotalCount,
  parseDurationToSeconds,
  pickActiveKeyword,
  resolveAuthorProfileRecoveryAction,
  shouldAllowHorizontalFlip,
} from './realDeviceWorkflow';
import { DEFAULT_TIDE_CONFIG } from './presets';

const SAMPLE_FEED_XML = `
<hierarchy rotation="0">
  <node text="发现" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[380,90][500,150]" />
  <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[200,90][320,150]" />
  <node text="00:42" resource-id="com.xingin.xhs:id/video_duration" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,780][160,820]" />
  <node text="玄关柜这样分区，家居收纳省出一半空间" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[24,840][510,940]" />
  <node text="衣柜换季整理尺寸清单，小户型直接抄作业" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[560,840][1056,940]" />
  <node text="赞助" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,1450][140,1490]" />
  <node text="某品牌厨具大促广告限时特价" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[24,1520][510,1620]" />
  <node text="首页" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2240][180,2350]" />
  <node text="我" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[900,2240][1040,2350]" />
</hierarchy>
`;

const SAMPLE_SEARCH_FEED_XML = `
<hierarchy rotation="0">
  <node text="全部" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,240][160,310]" />
  <node text="图文" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[200,240][320,310]" />
  <node text="视频" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[360,240][480,310]" />
  <node text="00:35" resource-id="com.xingin.xhs:id/video_duration" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,780][160,820]" />
  <node text="家居收纳爆款视频教程" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[24,840][510,940]" />
  <node text="小户型卧室床底收纳图文攻略" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[560,840][1056,940]" />
</hierarchy>
`;

const SAMPLE_VIDEO_ONLY_FEED_XML = `
<hierarchy rotation="0">
  <node text="发现" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[380,90][500,150]" />
  <node text="01:15" resource-id="com.xingin.xhs:id/video_duration" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,780][160,820]" />
  <node text="家居收纳视频分享第一集" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[24,840][510,940]" />
</hierarchy>
`;

const SAMPLE_MISCLICK_SHEET_XML = `
<hierarchy rotation="0">
  <node text="减少此类推荐" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[80,1800][500,1900]" />
  <node text="举报该笔记" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[540,1800][980,1900]" />
</hierarchy>
`;

const SAMPLE_IMAGE_NOTE_XML = `
<hierarchy rotation="0">
  <node text="1/6" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[940,180][1040,230]" />
  <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2220][520,2320]" />
  <node text="" content-desc="点赞 2451" package="com.xingin.xhs" class="android.widget.ImageView" clickable="true" bounds="[640,2220][720,2320]" />
  <node text="" content-desc="收藏 890" package="com.xingin.xhs" class="android.widget.ImageView" clickable="true" bounds="[760,2220][840,2320]" />
</hierarchy>
`;

const SAMPLE_VIDEO_DETAIL_XML = `
<hierarchy rotation="0">
  <node text="" class="android.widget.SeekBar" package="com.xingin.xhs" clickable="true" bounds="[40,2140][1040,2180]" />
  <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2220][520,2320]" />
  <node text="" content-desc="点赞 1.2万" package="com.xingin.xhs" class="android.widget.ImageView" clickable="true" bounds="[920,1400][1040,1520]" />
  <node text="" content-desc="收藏 5200" package="com.xingin.xhs" class="android.widget.ImageView" clickable="true" bounds="[920,1580][1040,1700]" />
</hierarchy>
`;

const SAMPLE_POPUP_XML = `
<hierarchy rotation="0">
  <node text="青少年模式提示" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[200,900][880,980]" />
  <node text="我知道了" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[300,1300][780,1420]" />
</hierarchy>
`;

const SAMPLE_CAPTCHA_XML = `
<hierarchy rotation="0">
  <node text="请完成安全验证" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[200,800][880,880]" />
  <node text="向右滑动拼图验证" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[200,1200][880,1280]" />
</hierarchy>
`;

test('parseAndroidUiXml detects waterfall feed cards, distinguishes video vs image, and tags ads/keywords', () => {
  const res = parseAndroidUiXml(SAMPLE_FEED_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'feed');
  assert.equal(res.cards.length, 3);

  const videoCard = res.cards.find((c) => c.title.includes('玄关柜'));
  assert.ok(videoCard);
  assert.equal(videoCard.type, 'video');
  assert.equal(videoCard.matchedKeyword, '家居收纳');
  assert.equal(videoCard.isAdOrLive, false);

  const imageCard = res.cards.find((c) => c.title.includes('衣柜换季'));
  assert.ok(imageCard);
  assert.equal(imageCard.type, 'image');
  assert.equal(imageCard.isAdOrLive, false);

  const adCard = res.cards.find((c) => c.title.includes('大促广告'));
  assert.ok(adCard);
  assert.equal(adCard.isAdOrLive, true);
  assert.equal(adCard.excludedReason, '广告');
});

test('chooseNextFeedCard strictly filters image_notes and video_stream modes even when wrong-type card matches keyword', () => {
  const feed = parseAndroidUiXml(SAMPLE_FEED_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);

  // Even though videoCard matches keyword "家居收纳" and imageCard doesn't,
  // image_notes mode MUST strictly pick the image card and NEVER pick the video card!
  const pickImageStrict = chooseNextFeedCard(feed.cards, DEFAULT_TIDE_CONFIG, 'image_notes', [], 1);
  assert.ok(pickImageStrict);
  assert.equal(pickImageStrict.type, 'image');
  assert.equal(pickImageStrict.isAdOrLive, false);

  // When only videos exist on screen, image_notes mode MUST return null (forcing a feed swipe)
  const videoOnlyFeed = parseAndroidUiXml(SAMPLE_VIDEO_ONLY_FEED_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  const pickFromVideoOnly = chooseNextFeedCard(videoOnlyFeed.cards, DEFAULT_TIDE_CONFIG, 'image_notes', [], 1);
  assert.equal(pickFromVideoOnly, null);

  // Conversely, video_stream mode strictly picks video cards and returns null when video is already visited
  const pickVideo = chooseNextFeedCard(feed.cards, DEFAULT_TIDE_CONFIG, 'video_stream', [], 1);
  assert.ok(pickVideo);
  assert.equal(pickVideo.type, 'video');

  const pickVideoAfterVisited = chooseNextFeedCard(
    feed.cards,
    DEFAULT_TIDE_CONFIG,
    'video_stream',
    [pickVideo.title],
    2
  );
  assert.equal(pickVideoAfterVisited, null);
});

test('parseAndroidUiXml extracts search result 图文/视频 tabs and detects misclick sheets', () => {
  const searchRes = parseAndroidUiXml(SAMPLE_SEARCH_FEED_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(searchRes.pageType, 'feed');
  assert.ok(searchRes.imageTabTarget);
  assert.equal(searchRes.imageTabTarget?.x, 260);
  assert.ok(searchRes.videoTabTarget);
  assert.equal(searchRes.videoTabTarget?.x, 420);

  const misclick = parseAndroidUiXml(SAMPLE_MISCLICK_SHEET_XML, 1080, 2400, {
    ...DEFAULT_TIDE_CONFIG,
    undoMisclick: true,
  });
  assert.equal(misclick.pageType, 'popup');
  assert.equal(misclick.isMisclickSheet, true);
});

test('parseAndroidUiXml accurately classifies image_note, video_detail, popup, and captcha screens', () => {
  const imgNote = parseAndroidUiXml(SAMPLE_IMAGE_NOTE_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(imgNote.pageType, 'image_note');
  assert.deepEqual(imgNote.imageProgress, { current: 1, total: 6 });
  assert.ok(imgNote.likeTarget);

  const vidNote = parseAndroidUiXml(SAMPLE_VIDEO_DETAIL_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(vidNote.pageType, 'video_detail');
  assert.ok(vidNote.likeTarget);
  assert.ok(vidNote.collectTarget);

  const popup = parseAndroidUiXml(SAMPLE_POPUP_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(popup.pageType, 'popup');
  assert.equal(popup.popupDismissTarget?.label, '我知道了');
  assert.equal(popup.popupDismissTarget?.x, 540);

  const captcha = parseAndroidUiXml(SAMPLE_CAPTCHA_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(captcha.pageType, 'captcha');
});

test('horizontal flip, comment scroll, watch duration, and keyword rotation stay within safe bounds', () => {
  const flip = buildHorizontalFlipCommand(1200, 2670, true, 3);
  assert.ok(flip.x1 > flip.x2);
  assert.ok(flip.x1 > 900 && flip.x2 < 350);

  const comment = buildCommentScrollCommand(1200, 2670, true, 4);
  assert.ok(comment.y1 > comment.y2);

  const flips = computePlannedImageFlips(DEFAULT_TIDE_CONFIG, 3, 5);
  assert.ok(flips >= 1 && flips <= 2);

  const watchSec = computePlannedWatchSeconds(DEFAULT_TIDE_CONFIG, true, 6);
  assert.ok(watchSec >= DEFAULT_TIDE_CONFIG.minWatchSec && watchSec <= DEFAULT_TIDE_CONFIG.maxDwellSec);

  assert.equal(pickActiveKeyword(DEFAULT_TIDE_CONFIG, 0), '家居收纳');
  assert.equal(pickActiveKeyword(DEFAULT_TIDE_CONFIG, 1), '收纳技巧');
});

test('parseAndroidUiXml handles v1.3 idleBlocked video/Live-Photo playback and activityName fallback cleanly', () => {
  const activeVideo = parseAndroidUiXml(
    '',
    1080,
    2400,
    DEFAULT_TIDE_CONFIG,
    'com.xingin.xhs',
    'com.xingin.xhs/com.xingin.matrix.detail.activity.DetailFeedActivity',
    true
  );
  assert.equal(activeVideo.pageType, 'video_detail');

  // Live-Photo / BGM image note opened from waterfall card should stay image_note when idleBlocked
  const livePhotoImageNote = parseAndroidUiXml(
    '',
    1080,
    2400,
    DEFAULT_TIDE_CONFIG,
    'com.xingin.xhs',
    'com.xingin.xhs/com.xingin.matrix.detail.activity.DetailFeedActivity',
    true,
    'image'
  );
  assert.equal(livePhotoImageNote.pageType, 'image_note');

  const activeImage = parseAndroidUiXml(
    '',
    1080,
    2400,
    DEFAULT_TIDE_CONFIG,
    'com.xingin.xhs',
    'com.xingin.xhs/com.xingin.matrix.notedetail.NoteDetailActivity',
    true
  );
  assert.equal(activeImage.pageType, 'image_note');

  const otherApp = parseAndroidUiXml(
    '',
    1080,
    2400,
    DEFAULT_TIDE_CONFIG,
    'com.xingin.xhs',
    'com.miui.home/.launcher.Launcher',
    true
  );
  assert.equal(otherApp.pageType, 'other_app');
});

test('isWithinQuietHours handles overnight and daytime ranges accurately', () => {
  // Overnight quiet hours 23:00 -> 07:00
  assert.equal(isWithinQuietHours('23:00', '07:00', new Date(2026, 0, 1, 23, 30)), true);
  assert.equal(isWithinQuietHours('23:00', '07:00', new Date(2026, 0, 1, 2, 15)), true);
  assert.equal(isWithinQuietHours('23:00', '07:00', new Date(2026, 0, 1, 14, 0)), false);
  assert.equal(isWithinQuietHours('23:00', '07:00', new Date(2026, 0, 1, 7, 0)), false);

  // Same-day quiet hours 01:00 -> 06:00
  assert.equal(isWithinQuietHours('01:00', '06:00', new Date(2026, 0, 1, 3, 0)), true);
  assert.equal(isWithinQuietHours('01:00', '06:00', new Date(2026, 0, 1, 12, 0)), false);
});

const SAMPLE_SEARCH_WITH_AI_SUMMARY_XML = `
<hierarchy rotation="0">
  <node text="宠物用品与好物" package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[120,120][860,210]" />
  <node text="全部" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[60,260][180,330]" />
  <node text="用户" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[220,260][340,330]" />
  <node text="商品" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[380,260][500,330]" />
  <node text="图片" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[540,260][660,330]" />
  <node text="视频" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[700,260][820,330]" />
  <node text="问点点" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[860,260][1020,330]" />
  <node text="🛍️ 莆田宝藏宠物店" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[80,620][460,680]" />
  <node text="• 宠物部落：这家店在莆田万象汇" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[80,820][560,900]" />
  <node text="ai参考81篇笔记生成" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[80,1080][490,1150]" />
  <node text="综合" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[60,1240][180,1310]" />
  <node text="最新" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[210,1240][330,1310]" />
  <node text="新手入门" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[360,1240][560,1310]" />
  <node text="3:23" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[380,1960][490,2010]" />
  <node text="小ok的第一个测评视频#比熊" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2060][510,2190]" />
  <node text="换季养护不难！我选早干晚湿喂猫法 东北现..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[560,2060][1040,2190]" />
</hierarchy>
`;

const SAMPLE_AI_ANSWER_DETAIL_XML = `
<hierarchy rotation="0">
  <node text="问点点" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[400,120][680,190]" />
  <node text="ai参考81篇笔记生成" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[80,1800][520,1860]" />
  <node text="继续追问..." package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[60,2200][920,2310]" />
</hierarchy>
`;

test('parseAndroidUiXml excludes top Xiaohongshu AI summary card & filter chips and only extracts real notes below', () => {
  const res = parseAndroidUiXml(SAMPLE_SEARCH_WITH_AI_SUMMARY_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'feed');
  assert.equal(res.hasAiSummaryCard, true);
  assert.equal(res.cards.length, 2);

  // Must NEVER include AI summary headings, bullets, disclaimer, or filter chips
  assert.equal(
    res.cards.some((c) => /莆田宝藏|宠物部落|ai参考|新手入门/i.test(c.title)),
    false
  );

  // Must capture the 2 real waterfall notes pushed to the bottom half of the screen
  const videoNote = res.cards.find((c) => c.title.includes('小ok的第一个测评视频'));
  const imageNote = res.cards.find((c) => c.title.includes('早干晚湿喂猫法'));
  assert.ok(videoNote);
  assert.equal(videoNote.type, 'video');
  assert.ok(videoNote.cy > 1350); // Tap lands strictly below AI card & filter bar!

  assert.ok(imageNote);
  assert.equal(imageNote.type, 'image');
  assert.ok(imageNote.cy > 1350);
});

test('parseAndroidUiXml detects full-screen 问点点 AI answer page as ai_answer so runner exits immediately', () => {
  const aiPage = parseAndroidUiXml(SAMPLE_AI_ANSWER_DETAIL_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(aiPage.pageType, 'ai_answer');
  assert.equal(aiPage.hasAiSummaryCard, true);
  assert.equal(aiPage.cards.length, 0);
});

test('parseDurationToSeconds and formatSecondsToClock parse and format video lengths accurately', () => {
  assert.equal(parseDurationToSeconds('3:23'), 203);
  assert.equal(parseDurationToSeconds('00:42'), 42);
  assert.equal(parseDurationToSeconds('1:05:10'), 3910);
  assert.equal(parseDurationToSeconds('2分15秒'), 135);
  assert.equal(parseDurationToSeconds('45秒'), 45);
  assert.equal(parseDurationToSeconds('invalid'), null);

  assert.equal(formatSecondsToClock(42), '00:42');
  assert.equal(formatSecondsToClock(203), '03:23');
  assert.equal(formatSecondsToClock(3665), '1:01:05');
});

test('parseAndroidUiXml extracts video duration on waterfall cards and inside video_detail, plus Chinese total pages on image_note', () => {
  // Waterfall card with "3:23" badge
  const searchFeed = parseAndroidUiXml(SAMPLE_SEARCH_WITH_AI_SUMMARY_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  const videoCard = searchFeed.cards.find((c) => c.title.includes('小ok的第一个测评视频'));
  assert.ok(videoCard);
  assert.equal(videoCard.durationSec, 203);
  assert.equal(videoCard.durationLabel, '03:23');

  // Video detail with combined "00:12 / 01:45" timestamp
  const combinedVideoXml = `
    <hierarchy rotation="0">
      <node text="" class="android.widget.SeekBar" package="com.xingin.xhs" clickable="true" bounds="[40,2140][1040,2180]" />
      <node text="00:12 / 01:45" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,2080][280,2130]" />
      <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2220][520,2320]" />
    </hierarchy>
  `;
  const vidCombined = parseAndroidUiXml(combinedVideoXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(vidCombined.pageType, 'video_detail');
  assert.deepEqual(vidCombined.videoDuration, { currentSec: 12, totalSec: 105, label: '01:45' });

  // Video detail with separate left/right SeekBar timestamps ("00:08" and "00:52")
  const splitVideoXml = `
    <hierarchy rotation="0">
      <node text="21:30" package="com.android.systemui" class="android.widget.TextView" clickable="false" bounds="[40,20][140,70]" />
      <node text="00:08" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,2130][140,2180]" />
      <node text="" class="android.widget.SeekBar" package="com.xingin.xhs" clickable="true" bounds="[160,2140][900,2180]" />
      <node text="00:52" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[920,2130][1040,2180]" />
      <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2220][520,2320]" />
    </hierarchy>
  `;
  const vidSplit = parseAndroidUiXml(splitVideoXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(vidSplit.pageType, 'video_detail');
  assert.deepEqual(vidSplit.videoDuration, { currentSec: 8, totalSec: 52, label: '00:52' });

  // Image note with accessibility content-desc "第2张，共8张"
  const cnImageXml = `
    <hierarchy rotation="0">
      <node text="" content-desc="第2张，共8张" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[900,180][1040,230]" />
      <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2220][520,2320]" />
    </hierarchy>
  `;
  const imgCn = parseAndroidUiXml(cnImageXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(imgCn.pageType, 'image_note');
  assert.deepEqual(imgCn.imageProgress, { current: 2, total: 8 });
});

test('computePlannedWatchSeconds and computePlannedImageFlips honor full, percent, and partial/range policies', () => {
  // Video: full watch respects videoFullWatchMaxSec cap
  const fullCfg = { ...DEFAULT_TIDE_CONFIG, videoWatchPolicy: 'full' as const, videoFullWatchMaxSec: 120 };
  assert.equal(computePlannedWatchSeconds(fullCfg, true, 1, 45), 45);
  assert.equal(computePlannedWatchSeconds(fullCfg, true, 1, 203), 120);

  // Video: percent watch (50% of 100s = 50s)
  const pctCfg = { ...DEFAULT_TIDE_CONFIG, videoWatchPolicy: 'percent' as const, videoWatchPercent: 50, videoFullWatchMaxSec: 180 };
  assert.equal(computePlannedWatchSeconds(pctCfg, true, 1, 100), 50);

  // Video: unknown duration falls back cleanly to configured minDwellSec..maxDwellSec range
  const fallbackSec = computePlannedWatchSeconds(fullCfg, true, 1, undefined);
  assert.ok(fallbackSec >= fullCfg.minWatchSec && fallbackSec <= fullCfg.maxDwellSec);

  // Image: full read flips all remaining pages (1/6 -> 5 flips; 2/8 -> 6 flips; 1/1 -> 0 flips)
  const imgFullCfg = { ...DEFAULT_TIDE_CONFIG, imageReadPolicy: 'full' as const };
  assert.equal(computePlannedImageFlips(imgFullCfg, 6, 1, 1), 5);
  assert.equal(computePlannedImageFlips(imgFullCfg, 8, 1, 2), 6);
  assert.equal(computePlannedImageFlips(imgFullCfg, 1, 1, 1), 0);

  // Image: percent read (50% of 8 pages = target page 4 -> 3 flips from page 1)
  const imgPctCfg = { ...DEFAULT_TIDE_CONFIG, imageReadPolicy: 'percent' as const, imageReadPercent: 50 };
  assert.equal(computePlannedImageFlips(imgPctCfg, 8, 1, 1), 3);
});

const SAMPLE_AUTHOR_PROFILE_XML = `
<hierarchy rotation="0">
  <node text="亲身喂过 需要的小伙伴们赶紧下手吧" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,340][860,400]" />
  <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,560][520,660]" />
  <node text="发私信" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[560,560][980,660]" />
  <node text="笔记" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[60,760][180,830]" />
  <node text="收藏" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[220,760][340,830]" />
  <node text="TA还没有收藏任何笔记哦" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[240,1480][840,1540]" />
</hierarchy>
`;

const SAMPLE_SEARCH_USERS_TAB_XML = `
<hierarchy rotation="0">
  <node text="宠物用品与好物" package="com.xingin.xhs" class="android.widget.EditText" clickable="true" bounds="[120,120][860,210]" />
  <node text="全部" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[60,260][180,330]" />
  <node text="用户" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[220,260][340,330]" />
  <node text="商品" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[380,260][500,330]" />
  <node text="图片" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[540,260][660,330]" />
  <node text="视频" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[700,260][820,330]" />
  <node text="宠物的好物" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[220,420][620,490]" />
  <node text="小红书号: 26765612466" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[220,495][640,545]" />
  <node text="粉丝 48" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[220,550][400,600]" />
  <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[860,460][1040,550]" />
  <node text="优宠好物优选" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[220,740][620,810]" />
  <node text="小红书号: 95188272855" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[220,815][640,865]" />
  <node text="粉丝 1138" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[220,870][420,920]" />
  <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[860,780][1040,870]" />
</hierarchy>
`;

const SAMPLE_SPARSE_6_NODE_XML = `
<hierarchy rotation="0">
  <node text="" package="com.xingin.xhs" class="android.widget.FrameLayout" clickable="false" bounds="[0,0][1220,2656]" />
  <node text="" package="com.xingin.xhs" class="android.widget.LinearLayout" clickable="false" bounds="[0,0][1220,2656]" />
  <node text="" package="com.xingin.xhs" class="android.view.ViewGroup" clickable="false" bounds="[0,100][1220,2500]" />
  <node text="" package="com.xingin.xhs" class="android.widget.FrameLayout" clickable="false" bounds="[0,100][1220,2500]" />
  <node text="" package="com.xingin.xhs" class="android.view.View" clickable="false" bounds="[0,100][1220,2500]" />
  <node text="" package="com.xingin.xhs" class="android.widget.FrameLayout" clickable="false" bounds="[0,2500][1220,2656]" />
</hierarchy>
`;

test('parseAndroidUiXml detects author_profile drift both from UI nodes and sparse 6-node HyperOS fallback', () => {
  const profile = parseAndroidUiXml(SAMPLE_AUTHOR_PROFILE_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(profile.pageType, 'author_profile');
  assert.equal(profile.cards.length, 0);

  // Sparse 6-node Xiaomi HyperOS dump with ProfileActivity must also classify as author_profile!
  const sparseProfile = parseAndroidUiXml(
    SAMPLE_SPARSE_6_NODE_XML,
    1220,
    2656,
    DEFAULT_TIDE_CONFIG,
    'com.xingin.xhs',
    'com.xingin.xhs/com.xingin.profile.UserProfileActivity',
    false
  );
  assert.equal(sparseProfile.pageType, 'author_profile');
  assert.equal(sparseProfile.nodeCount, 6);
});

test('parseAndroidUiXml detects search_wrong_tab (用户栏) and extracts 全部 & 图片 tabs for instant redirect', () => {
  const usersTab = parseAndroidUiXml(SAMPLE_SEARCH_USERS_TAB_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(usersTab.pageType, 'search_wrong_tab');
  assert.equal(usersTab.wrongSearchTabName, '用户');
  assert.equal(usersTab.cards.length, 0);
  assert.ok(usersTab.allTabTarget);
  assert.equal(usersTab.allTabTarget?.x, 120);
  assert.ok(usersTab.imageTabTarget);
  assert.equal(usersTab.imageTabTarget?.x, 600);
  assert.ok(usersTab.videoTabTarget);
  assert.equal(usersTab.videoTabTarget?.x, 760);
});

test('parseAndroidUiXml detects comment end sentinel and video comment button target', () => {
  const noteWithEndXml = `
    <hierarchy rotation="0">
      <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2220][520,2320]" />
      <node text="- 到底了 -" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[380,1920][700,1980]" />
      <node text="" content-desc="评论 128" package="com.xingin.xhs" class="android.widget.ImageView" clickable="true" bounds="[860,2220][960,2320]" />
    </hierarchy>
  `;
  const note = parseAndroidUiXml(noteWithEndXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(note.pageType, 'image_note');
  assert.equal(note.hasReachedCommentsEnd, true);
  assert.ok(note.commentTarget);
  assert.equal(note.commentTarget?.x, 910);
});

test('computeCommentScrollPlan respects toggle, scroll segment bounds, and dwell jitter', () => {
  const disabled = computeCommentScrollPlan({ ...DEFAULT_TIDE_CONFIG, commentReadEnabled: false }, 1);
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.scrolls, 0);

  const plan = computeCommentScrollPlan(
    { ...DEFAULT_TIDE_CONFIG, commentReadEnabled: true, commentScrollCount: 4, commentScrollDwellSec: 5 },
    2
  );
  assert.equal(plan.enabled, true);
  assert.equal(plan.scrolls, 4);
  assert.ok(plan.perScrollDwellSec >= 4.2 && plan.perScrollDwellSec <= 6.2);

  const clamped = computeCommentScrollPlan(
    { ...DEFAULT_TIDE_CONFIG, commentReadEnabled: true, commentScrollCount: 99, commentScrollDwellSec: 0.2 },
    3
  );
  assert.equal(clamped.scrolls, 8);
  assert.ok(clamped.perScrollDwellSec >= 1.5);
});

const SAMPLE_SHORT_COMMENTS_NOTE_XML = `
<hierarchy rotation="0">
  <node text="10月22日 山东" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,380][320,430]" />
  <node text="不喜欢" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[860,380][1040,430]" />
  <node text="共 3 条评论" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,510][320,560]" />
  <node text="留下你的想法吧" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[140,610][820,690]" />
  <node text="这么多步骤呢" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[140,800][560,860]" />
  <node text="12-15 河北 回复" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[140,870][440,920]" />
  <node text="首评" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[140,1220][230,1260]" />
  <node text="10-31 北京 回复" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[240,1720][540,1770]" />
  <node text="- 到底了 -" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[400,1920][680,1970]" />
  <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2240][520,2340]" />
</hierarchy>
`;

const SAMPLE_LONG_BODY_NOTE_XML = `
<hierarchy rotation="0">
  <node text="13. 请给我理解命令的时间，多给我点耐心我能学的更快" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,360][1020,460]" />
  <node text="14. 经常和我说说话吧，我能认得你的声音" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,480][1020,540]" />
  <node text="18. 我没有锁骨，所以头能钻进去的地方身子也就可以，很神奇对不对" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,860][1020,960]" />
  <node text="20. 我不爱喝水的话，水里给我放点猫薄荷我会更爱喝，肾脏健健康康才能陪你更久呀" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,1140][1020,1280]" />
  <node text="#猫咪健康 #猫咪日常 #新手养猫 #金渐层" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,1410][860,1470]" />
  <node text="大家都在发 猫咪日常" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,1510][520,1570]" />
  <node text="9月19日 河南" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,1640][320,1690]" />
  <node text="不喜欢" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[860,1640][1040,1690]" />
  <node text="共 13 条评论" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,1830][340,1890]" />
  <node text="让大家听到你的声音" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[140,1960][820,2040]" />
  <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2240][520,2340]" />
</hierarchy>
`;

test('parseAndroidUiXml separates long post body text from real comment section and detects short-comment end', () => {
  // Screenshot 1 scenario: "共 3 条评论" + "- 到底了 -" already visible -> comments zone + hasReachedCommentsEnd
  const shortComments = parseAndroidUiXml(SAMPLE_SHORT_COMMENTS_NOTE_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(shortComments.pageType, 'image_note');
  assert.equal(shortComments.noteScrollZone, 'comments');
  assert.equal(shortComments.commentTotalCount, 3);
  assert.equal(shortComments.hasReachedCommentsEnd, true);
  assert.ok(shortComments.viewportFingerprint && shortComments.viewportFingerprint.length > 10);

  // Screenshot 2 scenario: long body paragraphs filling 75% of screen with "共 13 条评论" peeking at y=77% -> body_text zone!
  const longBody = parseAndroidUiXml(SAMPLE_LONG_BODY_NOTE_XML, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(longBody.pageType, 'image_note');
  assert.equal(longBody.noteScrollZone, 'body_text');
  assert.equal(longBody.hasLongBodyText, true);
  assert.equal(longBody.commentTotalCount, 13);
  assert.equal(longBody.hasReachedCommentsEnd, false);
});

test('parseCommentTotalCount and computeAdaptiveCommentLimit stop early for empty or short comment sections', () => {
  assert.equal(parseCommentTotalCount(['共 3 条评论']), 3);
  assert.equal(parseCommentTotalCount(['共 1.2万 条评论']), 12000);
  assert.equal(parseCommentTotalCount(['暂无评论']), 0);
  assert.equal(parseCommentTotalCount(['抢首评']), 0);
  assert.equal(parseCommentTotalCount(['普通标题文本']), undefined);

  // Already reached "- 到底了 -" -> 0 additional scrolls!
  assert.equal(computeAdaptiveCommentLimit(5, 3, true), 0);
  // Zero comments -> 0 scrolls
  assert.equal(computeAdaptiveCommentLimit(5, 0, false), 0);
  // Short 3-comment thread -> capped to at most 1 scroll
  assert.equal(computeAdaptiveCommentLimit(5, 3, false), 1);
  // Medium 8-comment thread -> capped to at most 2 scrolls
  assert.equal(computeAdaptiveCommentLimit(5, 8, false), 2);
  // Long 50-comment thread -> honors configured max (5)
  assert.equal(computeAdaptiveCommentLimit(5, 50, false), 5);
});

test('parseAndroidUiXml intercepts commerce/brand-cooperation cards, full shop pages, and live search tabs', () => {
  const commerceFeedXml = `
    <hierarchy rotation="0">
      <node text="发现" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[380,90][500,150]" />
      <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[200,90][320,150]" />
      <node text="品牌合作" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,760][180,805]" />
      <node text="旗舰店猫粮券后直降99元" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[24,840][510,940]" />
      <node text="家居收纳抽屉分隔盒实测好用" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[560,840][1056,940]" />
      <node text="今天天气真不错日常随拍" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[24,1520][510,1620]" />
      <node text="首页" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2240][180,2350]" />
      <node text="我" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[900,2240][1040,2350]" />
    </hierarchy>
  `;
  const feed = parseAndroidUiXml(commerceFeedXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(feed.pageType, 'feed');
  assert.equal(feed.cards.length, 3);
  assert.equal(feed.cards[0].isAdOrLive, true);
  assert.equal(feed.cards[0].adReason, '广告/推广/带货卡');

  // Strict keyword mode filters out non-matching generic card & reports explicit skip reasons
  const strictCfg = { ...DEFAULT_TIDE_CONFIG, strictKeywordMatch: true };
  const evaluated = evaluateFeedCards(feed.cards, strictCfg, 'smart_mixed', []);
  assert.equal(evaluated.eligible.length, 1);
  assert.equal(evaluated.eligible[0].matchedKeyword, '家居收纳');
  assert.equal(evaluated.skipped.length, 2);
  assert.equal(evaluated.skipped.some((s) => s.kind === 'ad'), true);
  assert.equal(evaluated.skipped.some((s) => s.kind === 'no_keyword'), true);

  // Full-screen shopping product detail page -> ad_or_live so runner presses BACK immediately
  const shopDetailXml = `
    <hierarchy rotation="0">
      <node text="¥89.0" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,1400][240,1480]" />
      <node text="已售 2345" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[780,1400][1020,1480]" />
      <node text="店铺" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2220][140,2320]" />
      <node text="加入购物车" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[460,2220][740,2320]" />
      <node text="立即购买" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[760,2220][1040,2320]" />
    </hierarchy>
  `;
  const shopRes = parseAndroidUiXml(shopDetailXml, 1080, 2400, DEFAULT_TIDE_CONFIG);
  assert.equal(shopRes.pageType, 'ad_or_live');
});

test('detectFeedStuck triggers rotation after consecutive identical feed fingerprints', () => {
  const s1 = detectFeedStuck('a|b', 'a|b', 0, 2);
  assert.equal(s1.nextCount, 1);
  assert.equal(s1.isStuck, false);

  const s2 = detectFeedStuck('a|b', 'a|b', s1.nextCount, 2);
  assert.equal(s2.nextCount, 2);
  assert.equal(s2.isStuck, true);

  const s3 = detectFeedStuck('a|b', 'c|d', s2.nextCount, 2);
  assert.equal(s3.nextCount, 0);
  assert.equal(s3.isStuck, false);
});

test('parseAndroidUiXml detects author_profile even when Xiaohongshu keeps underlying note comment bar & pinned cards in XML', () => {
  // Exact real-device screenshot scenario (1220x2656 Xiaomi):
  // Author profile ("富贵儿的橘子", 小红书号, 关注/粉丝/获赞与收藏, 发私信, 笔记 + 2 pinned videos)
  // overlaid on top of a previous image note whose comment bar ("说点什么...") & "共 13 条评论" still linger in XML!
  const overlaidAuthorProfileXml = `
    <hierarchy rotation="0">
      <node text="1/5" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[-180,180][-60,230]" />
      <node text="富贵儿的橘子" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[320,250][780,320]" />
      <node text="小红书号：95009598147" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[320,330][820,385]" />
      <node text="IP：四川" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[320,390][520,440]" />
      <node text="10" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[60,520][140,575]" />
      <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[60,580][150,625]" />
      <node text="5563" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[240,520][370,575]" />
      <node text="粉丝" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[240,580][340,625]" />
      <node text="3.5万" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[460,520][610,575]" />
      <node text="获赞与收藏" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[460,580][690,625]" />
      <node text="关注" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[60,1040][560,1150]" />
      <node text="发私信" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[590,1040][1040,1150]" />
      <node text="笔记" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[60,1260][180,1330]" />
      <node text="喵的一生有那么多事，为什么一定要有意义？" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[30,2180][590,2310]" />
      <node text="耶~是谁家小猫这么可爱呀，原来是我家的" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[630,2180][1190,2310]" />
      <node text="共 13 条评论" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,2100][340,2160]" />
      <node text="说点什么..." resource-id="com.xingin.xhs:id/comment_input" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2460][520,2580]" />
    </hierarchy>
  `;
  const res = parseAndroidUiXml(overlaidAuthorProfileXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'author_profile');
  assert.equal(res.cards.length, 0);

  // Even without 发私信 button, 小红书号 + 粉丝 + 获赞与收藏 still reliably detects author_profile over lingering comment bar
  const noDmProfileXml = overlaidAuthorProfileXml.replace('text="发私信"', 'text="店铺"');
  const resNoDm = parseAndroidUiXml(noDmProfileXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(resNoDm.pageType, 'author_profile');
});

test('parseAndroidUiXml ignores offscreen ViewPager profile nodes and does not false-trigger on note captions', () => {
  // Active image note where adjacent ViewPager sibling holds offscreen 发私信 at x >= 1220
  // and caption casually mentions "私信" / "小红书号"
  const activeNoteWithOffscreenProfileXml = `
    <hierarchy rotation="0">
      <node text="2/6" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[1040,180][1160,235]" />
      <node text="养猫7年挖到的神仙好物，有疑问欢迎私信交流，小红书号持续更新" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[40,1480][1160,1620]" />
      <node text="说点什么..." package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[40,2460][560,2580]" />
      <node text="发私信" package="com.xingin.xhs" class="android.widget.TextView" clickable="true" bounds="[1420,1040][1860,1150]" />
      <node text="小红书号：95009598147" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[1400,330][1900,385]" />
      <node text="获赞与收藏" package="com.xingin.xhs" class="android.widget.TextView" clickable="false" bounds="[1480,580][1710,625]" />
    </hierarchy>
  `;
  const res = parseAndroidUiXml(activeNoteWithOffscreenProfileXml, 1220, 2656, DEFAULT_TIDE_CONFIG);
  assert.equal(res.pageType, 'image_note');
  assert.deepEqual(res.imageProgress, { current: 2, total: 6 });
});

test('resolveAuthorProfileRecoveryAction escalates cleanly and shouldAllowHorizontalFlip blocks non-carousel zones', () => {
  const step1 = resolveAuthorProfileRecoveryAction(0, true);
  assert.deepEqual(step1, {
    action: 'press_back',
    nextAttempts: 1,
    markRecoveredFromAuthor: true,
  });

  const step2 = resolveAuthorProfileRecoveryAction(step1.nextAttempts, true);
  assert.deepEqual(step2, {
    action: 'press_back',
    nextAttempts: 2,
    markRecoveredFromAuthor: true,
  });

  const step3WithSearch = resolveAuthorProfileRecoveryAction(step2.nextAttempts, true);
  assert.deepEqual(step3WithSearch, {
    action: 'reanchor_search',
    nextAttempts: 0,
    markRecoveredFromAuthor: false,
  });

  const step3NoSearch = resolveAuthorProfileRecoveryAction(step2.nextAttempts, false);
  assert.deepEqual(step3NoSearch, {
    action: 'relaunch_xhs',
    nextAttempts: 0,
    markRecoveredFromAuthor: false,
  });

  // Horizontal flip only permitted on image_note carousel, NEVER in body_text or comments or author_profile
  assert.equal(shouldAllowHorizontalFlip({ pageType: 'image_note', noteScrollZone: 'carousel' }), true);
  assert.equal(shouldAllowHorizontalFlip({ pageType: 'image_note', noteScrollZone: undefined }), true);
  assert.equal(shouldAllowHorizontalFlip({ pageType: 'image_note', noteScrollZone: 'body_text' }), false);
  assert.equal(shouldAllowHorizontalFlip({ pageType: 'image_note', noteScrollZone: 'comments' }), false);
  assert.equal(shouldAllowHorizontalFlip({ pageType: 'author_profile', noteScrollZone: 'carousel' }), false);
});

