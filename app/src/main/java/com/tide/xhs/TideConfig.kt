package com.tide.xhs

import android.content.Context

object TideConfig {
    const val BUILD_TAG = "v1.5.0-306660"
    const val APP_NAME = "潮汐小红书巡航"
    const val AUTH_CODE = "AUTH-2026-1201"
    const val NICHE = "宠物"
    val DEFAULT_KEYWORDS: List<String> = listOf("宠物用品与好物", "新手养猫", "新手养狗", "猫咪用品", "狗狗用品", "猫粮推荐", "狗粮推荐", "猫砂推荐", "宠物驱虫", "猫咪乱尿", "狗狗定点大小便", "猫咪掉毛", "宠物除臭", "宠物零食", "猫罐头", "宠物玩具", "猫咪呕吐", "狗狗拉稀", "养猫避坑", "养狗避坑", "宠物医院避坑")
    val EXCLUDE_WORDS: List<String> = listOf("避雷", "踩坑", "广告", "推广")
    const val VIDEO_RATIO = 60
    const val VIDEO_WATCH_POLICY = "full"
    const val VIDEO_WATCH_PERCENT = 80
    const val VIDEO_FULL_WATCH_MAX_SEC = 180
    const val IMAGE_READ_POLICY = "full"
    const val IMAGE_READ_PERCENT = 100
    const val IMAGE_FLIP_MIN = 1
    const val IMAGE_FLIP_MAX = 4
    const val COMMENT_READ_ENABLED = true
    const val COMMENT_SCROLL_COUNT = 3
    const val COMMENT_SCROLL_DWELL_MS = 3500L
    const val TAKEOVER_RESUME_MODE = "auto_idle"
    const val TAKEOVER_IDLE_SEC = 10
    const val SWIPE_DURATION_MS = 480L
    const val MIN_DWELL_MS = 3000L
    const val MAX_DWELL_MS = 15000L
    const val DAILY_MAX_SWIPES = 400
    const val SKIP_LIVE_AND_ADS = true
    const val QUIET_HOURS_ENABLED = true
    const val QUIET_START = "23:00"
    const val QUIET_END = "07:00"
    const val INTERACTIONS_AUTHORIZED = true

    private const val PREFS_NAME = "tide_runtime_prefs"
    private const val KEY_KEYWORDS = "custom_keywords"
    private const val KEY_COMMENTS_ON = "comments_enabled"

    fun loadKeywords(context: Context): List<String> {
        val raw = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_KEYWORDS, null)
        if (raw.isNullOrBlank()) return DEFAULT_KEYWORDS
        val parsed = raw.split(Regex("[,，、\n]+"))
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
