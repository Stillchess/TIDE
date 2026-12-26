import { AuthScopes, TideConfig } from './types';

export type ExportRuntime = 'autoxjs' | 'uiautomator2';

export function generateAutoXScript(config: TideConfig, authScopes: AuthScopes): string {
  const keywordsJson = JSON.stringify(config.keywords.map((k) => k.word));
  const excludeJson = JSON.stringify(config.excludeWords);
  const allowLike = authScopes.interact && config.interactions.like.enabled;
  const allowCollect = authScopes.interact && config.interactions.collect.enabled;

  return `// 潮汐 (TIDE) · 小红书观看自动化脚本 (AutoX.js / AutoJs6)
// 模式: 个人自用 · 账号: ${config.accountHandle} · 赛道: ${config.niche}

const CONFIG = {
  niche: ${JSON.stringify(config.niche)},
  keywords: ${keywordsJson},
  excludeWords: ${excludeJson},
  videoRatio: ${config.videoRatio},
  swipeDurationMs: ${Math.round(config.swipeDurationMs)},
  humanBezierJitter: ${config.humanBezierJitter},
  minDwellSec: ${config.minDwellSec},
  maxDwellSec: ${config.maxDwellSec},
  dailyMaxHours: ${config.dailyMaxHours},
  dailyMaxSwipes: ${config.dailyMaxSwipes},
  skipLiveAndAds: ${config.skipLiveAndAds},
  interactionsAuthorized: ${authScopes.interact},
  likeEnabled: ${allowLike},
  likeProbability: ${config.interactions.like.probability},
  collectEnabled: ${allowCollect},
  collectProbability: ${config.interactions.collect.probability},
};

auto.waitFor();
console.show();
log("[潮汐] 任务启动 | 个人自用模式 | 滑动上限: " + (CONFIG.dailyMaxSwipes > 0 ? CONFIG.dailyMaxSwipes + " 次" : "不限"));

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function humanSwipeUp() {
  const w = device.width;
  const h = device.height;
  const x1 = Math.floor(w * 0.52) + (CONFIG.humanBezierJitter ? Math.round(rand(-32, 32)) : 0);
  const x2 = x1 + (CONFIG.humanBezierJitter ? Math.round(rand(-22, 22)) : 0);
  const y1 = Math.floor(h * 0.78) + Math.round(rand(-24, 24));
  const y2 = Math.floor(h * 0.22) + Math.round(rand(-24, 24));
  const duration = Math.round(CONFIG.swipeDurationMs * (CONFIG.humanBezierJitter ? rand(0.85, 1.15) : 1));
  gesture(duration, [x1, y1], [Math.round((x1 + x2) / 2) + 10, Math.round((y1 + y2) / 2)], [x2, y2]);
  log("[滑动] 耗时 " + duration + "ms");
}

function dismissPopups() {
  const teenBtn = text("我知道了").findOne(300);
  if (teenBtn) { teenBtn.click(); log("[恢复] 自动关闭青少年模式提示"); }
  const skipBtn = text("暂不更新").findOne(200);
  if (skipBtn) { skipBtn.click(); log("[恢复] 自动跳过版本更新弹窗"); }
}

for (let i = 1; CONFIG.dailyMaxSwipes <= 0 || i <= CONFIG.dailyMaxSwipes; i++) {
  dismissPopups();
  const dwell = Math.round(rand(CONFIG.minDwellSec, CONFIG.maxDwellSec) * 10) / 10;
  log("[停留] 第 " + i + " 条 · 计划停留 " + dwell + " 秒");
  sleep(dwell * 1000);

  if (CONFIG.interactionsAuthorized && CONFIG.likeEnabled && Math.random() * 100 < CONFIG.likeProbability) {
    const likeBtn = descContains("点赞").findOne(500);
    if (likeBtn) { likeBtn.click(); log("[互动] 随机点赞已记录"); }
  }

  if (CONFIG.interactionsAuthorized && CONFIG.collectEnabled && Math.random() * 100 < CONFIG.collectProbability) {
    const favBtn = descContains("收藏").findOne(500);
    if (favBtn) { favBtn.click(); log("[互动] 随机收藏已记录"); }
  }

  humanSwipeUp();
  sleep(Math.round(rand(${config.swipeIntervalMinSec}, ${config.swipeIntervalMaxSec}) * 1000));
}

log("[潮汐] 已达单日上限，任务自动安全停止。");
`;
}

export function generatePythonScript(config: TideConfig, authScopes: AuthScopes): string {
  const kwList = `[${config.keywords.map((k) => JSON.stringify(k.word)).join(', ')}]`;
  const allowLike = authScopes.interact && config.interactions.like.enabled;

  return `# 潮汐 (TIDE) · 小红书观看自动化脚本 (Python + uiautomator2)
# 模式: 个人自用 · 账号: ${config.accountHandle} · 赛道: ${config.niche}

import random
import time
import uiautomator2 as u2

CONFIG = {
    "niche": ${JSON.stringify(config.niche)},
    "keywords": ${kwList},
    "video_ratio": ${config.videoRatio},
    "swipe_duration_ms": ${Math.round(config.swipeDurationMs)},
    "human_bezier_jitter": ${config.humanBezierJitter ? 'True' : 'False'},
    "min_dwell_sec": ${config.minDwellSec},
    "max_dwell_sec": ${config.maxDwellSec},
    "daily_max_swipes": ${config.dailyMaxSwipes},
    "interactions_authorized": ${authScopes.interact ? 'True' : 'False'},
    "like_enabled": ${allowLike ? 'True' : 'False'},
    "like_probability": ${config.interactions.like.probability},
}


def human_swipe_up(d: u2.Device) -> int:
    w, h = d.window_size()
    x1 = int(w * 0.52) + (random.randint(-30, 30) if CONFIG["human_bezier_jitter"] else 0)
    x2 = x1 + (random.randint(-20, 20) if CONFIG["human_bezier_jitter"] else 0)
    y1 = int(h * 0.78) + random.randint(-20, 20)
    y2 = int(h * 0.22) + random.randint(-20, 20)
    factor = random.uniform(0.85, 1.15) if CONFIG["human_bezier_jitter"] else 1.0
    ms = int(CONFIG["swipe_duration_ms"] * factor)
    d.swipe(x1, y1, x2, y2, duration=ms / 1000.0)
    return ms


def main():
    d = u2.connect()
    print(f"[潮汐] 已连接 {d.serial} | 个人自用模式")

    idx = 0
    while CONFIG["daily_max_swipes"] <= 0 or idx < CONFIG["daily_max_swipes"]:
        idx += 1
        if d(text="我知道了").exists:
            d(text="我知道了").click()
            print("[恢复] 已自动关闭青少年模式弹窗")

        dwell = round(random.uniform(CONFIG["min_dwell_sec"], CONFIG["max_dwell_sec"]), 1)
        cap_label = str(CONFIG["daily_max_swipes"]) if CONFIG["daily_max_swipes"] > 0 else "不限"
        print(f"[{idx}/{cap_label}] 停留 {dwell}s")
        time.sleep(dwell)

        if CONFIG["interactions_authorized"] and CONFIG["like_enabled"]:
            if random.uniform(0, 100) < CONFIG["like_probability"]:
                btn = d(descriptionContains="点赞")
                if btn.exists:
                    btn.click()
                    print("  -> [互动] 随机点赞已记录")

        ms = human_swipe_up(d)
        print(f"  -> [滑动] 上滑完成 ({ms}ms)")
        time.sleep(random.uniform(${config.swipeIntervalMinSec}, ${config.swipeIntervalMaxSec}))


if __name__ == "__main__":
    main()
`;
}
