package com.tide.xhs

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.Intent
import android.graphics.Color
import android.graphics.Path
import android.graphics.PixelFormat
import android.graphics.Rect
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.util.Calendar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.random.Random

/**
 * 潮汐 (TIDE) 原生独立无障碍引擎 v1.5
 * 脱离电脑与桥接，直接在手机端完成：
 * 1) 悬浮窗控制条（开始/临时接管/恢复/急停）
 * 2) 自动排除顶部 AI 回答卡片与问点点全屏页
 * 3) 防滑入作者主页 / 搜索用户栏自动重定向
 * 4) 图文页数识别与横向翻页 + 视频时长识别
 * 5) 两段式智能正文 vs 自适应短评论区（1屏到底即停，长文案不占评论段数）
 */
class TideAccessibilityService : AccessibilityService() {

    private val handler = Handler(Looper.getMainLooper())
    private var windowManager: WindowManager? = null
    private var overlayView: View? = null
    private var statusBadge: TextView? = null
    private var toggleBtn: Button? = null

    private var lastAgentGestureAt = 0L
    private var lastHumanTouchAt = 0L
    private var keywordIndex = 0
    private var notesSinceKeywordSwitch = 0

    // Note-level reading state machine
    private enum class NotePhase { IDLE, FLIPPING_IMAGES, READING_BODY, READING_COMMENTS }
    private var notePhase = NotePhase.IDLE
    private var remainingFlips = 0
    private var lastImagePage = 1
    private var bodyScrollsUsed = 0
    private var commentSegmentsUsed = 0
    private var commentSegmentsCap = 1
    private var lastViewportFp = ""

    companion object {
        @Volatile var instance: TideAccessibilityService? = null
        @Volatile var isRunning: Boolean = false
        @Volatile var isUserTakeover: Boolean = false
        @Volatile var statusText: String = "待机就绪"
        @Volatile var swipesToday: Int = 0
        @Volatile var notesToday: Int = 0
    }

    override fun onServiceConnected() {
        super.onServiceConnected()
        instance = this
        statusText = "无障碍服务已就绪"
        if (Settings.canDrawOverlays(this)) {
            showFloatingOverlay()
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        removeFloatingOverlay()
        handler.removeCallbacksAndMessages(null)
        if (instance === this) instance = null
    }

    override fun onInterrupt() {
        stopCruise("无障碍服务被系统中断")
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event == null || !isRunning) return
        if (event.eventType == AccessibilityEvent.TYPE_TOUCH_INTERACTION_START) {
            val now = System.currentTimeMillis()
            if (now - lastAgentGestureAt > 950L) {
                lastHumanTouchAt = now
                if (!isUserTakeover) {
                    isUserTakeover = true
                    updateStatus("人工接管中 · 不抢控")
                    if (TideConfig.TAKEOVER_RESUME_MODE == "auto_idle") {
                        scheduleIdleResumeCheck()
                    }
                }
            }
        }
    }

    fun startCruiseAndOpenXhs(deepLinkFirstKeyword: Boolean = true) {
        if (Settings.canDrawOverlays(this)) {
            showFloatingOverlay()
        }
        isRunning = true
        isUserTakeover = false
        resetNoteState()
        updateStatus("启动小红书 · ${TideConfig.NICHE}")
        if (deepLinkFirstKeyword) {
            openXhsSearchKeyword()
        } else {
            val launch = packageManager.getLaunchIntentForPackage("com.xingin.xhs")
            if (launch != null) {
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(launch)
            }
        }
        scheduleNextTick(2600L)
    }

    fun toggleTakeover() {
        if (!isRunning) {
            startCruiseAndOpenXhs(false)
            return
        }
        isUserTakeover = !isUserTakeover
        if (isUserTakeover) {
            updateStatus("人工接管中 · 点击恢复")
        } else {
            resetNoteState()
            updateStatus("已恢复巡航 · ${TideConfig.NICHE}")
            scheduleNextTick(900L)
        }
    }

    fun stopCruise(reason: String = "已安全停止") {
        isRunning = false
        isUserTakeover = false
        resetNoteState()
        handler.removeCallbacksAndMessages(null)
        updateStatus(reason)
    }

    private fun resetNoteState() {
        notePhase = NotePhase.IDLE
        remainingFlips = 0
        lastImagePage = 1
        bodyScrollsUsed = 0
        commentSegmentsUsed = 0
        commentSegmentsCap = 1
        lastViewportFp = ""
    }

    private fun scheduleIdleResumeCheck() {
        handler.postDelayed({
            if (!isRunning || !isUserTakeover) return@postDelayed
            val idleMs = System.currentTimeMillis() - lastHumanTouchAt
            if (idleMs >= TideConfig.TAKEOVER_IDLE_SEC * 1000L) {
                isUserTakeover = false
                resetNoteState()
                updateStatus("无触控自动恢复巡航")
                scheduleNextTick(900L)
            } else {
                scheduleIdleResumeCheck()
            }
        }, 2000L)
    }

    private fun scheduleNextTick(delayMs: Long) {
        handler.removeCallbacksAndMessages(null)
        handler.postDelayed({
            if (!isRunning || isUserTakeover) return@postDelayed
            if (swipesToday >= TideConfig.DAILY_MAX_SWIPES) {
                stopCruise("已达单日上限 (${TideConfig.DAILY_MAX_SWIPES})")
                return@postDelayed
            }
            if (isWithinQuietHours()) {
                updateStatus("夜间静默时段 · 暂停中")
                scheduleNextTick(30_000L)
                return@postDelayed
            }
            runSmartStep()
        }, delayMs)
    }

    private fun openXhsSearchKeyword() {
        val keywords = TideConfig.loadKeywords(this)
        val kw = keywords[keywordIndex % keywords.size]
        keywordIndex += 1
        notesSinceKeywordSwitch = 0
        try {
            val intent = Intent(
                Intent.ACTION_VIEW,
                Uri.parse("xhsdiscover://search/result?keyword=${Uri.encode(kw)}")
            ).apply {
                setPackage("com.xingin.xhs")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            startActivity(intent)
            updateStatus("搜索「$kw」")
        } catch (_: Throwable) {
            val fallback = packageManager.getLaunchIntentForPackage("com.xingin.xhs")
            if (fallback != null) {
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                startActivity(fallback)
            }
        }
    }

    private data class NodeInfo(val text: String, val bounds: Rect, val clickable: Boolean, val node: AccessibilityNodeInfo)

    private fun collectNodes(root: AccessibilityNodeInfo, out: MutableList<NodeInfo>) {
        val label = (root.text?.toString() ?: root.contentDescription?.toString() ?: "").trim()
        val rect = Rect()
        root.getBoundsInScreen(rect)
        if (label.isNotEmpty() || root.isClickable) {
            out.add(NodeInfo(label, rect, root.isClickable, root))
        }
        for (i in 0 until root.childCount) {
            val child = root.getChild(i) ?: continue
            collectNodes(child, out)
        }
    }

    private fun runSmartStep() {
        val root = rootInActiveWindow ?: run {
            scheduleNextTick(1500L)
            return
        }
        val pkg = root.packageName?.toString() ?: ""
        if (pkg.isNotEmpty() && pkg != "com.xingin.xhs") {
            updateStatus("等待切回小红书…")
            scheduleNextTick(2500L)
            return
        }

        val dm = resources.displayMetrics
        val w = dm.widthPixels
        val h = dm.heightPixels
        val nodes = mutableListOf<NodeInfo>()
        collectNodes(root, nodes)
        val labels = nodes.mapNotNull { it.text.takeIf { s -> s.isNotEmpty() } }

        // 0. Dismiss known popups
        val popupTarget = nodes.firstOrNull {
            it.clickable && (it.text == "我知道了" || it.text == "暂不更新" || it.text == "以后再说" || it.text == "跳过")
        }
        if (popupTarget != null) {
            popupTarget.node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            updateStatus("已关闭弹窗")
            scheduleNextTick(1200L)
            return
        }

        // 1. Exclude full-screen "问点点" AI answer page
        val isAiAnswer = labels.any { it.contains("问点点") } &&
            (labels.any { it.contains("ai参考", ignoreCase = true) || it.contains("继续追问") })
        if (isAiAnswer) {
            resetNoteState()
            updateStatus("排除 AI 回答页 · 返回")
            performGlobalAction(GLOBAL_ACTION_BACK)
            scheduleNextTick(1100L)
            return
        }

        // 2. Anti-drift: author profile page -> immediate BACK
        if (labels.any { it == "发私信" || it.contains("TA还没有") }) {
            resetNoteState()
            updateStatus("防偏航：退出作者主页")
            performGlobalAction(GLOBAL_ACTION_BACK)
            scheduleNextTick(1200L)
            return
        }

        // 3. Anti-drift: search "用户" tab -> tap "图片" or "全部"
        if (labels.any { it.contains("小红书号:") } && labels.any { it == "用户" }) {
            resetNoteState()
            val tab = nodes.firstOrNull { it.clickable && (it.text == "全部" || it.text == "图片") }
            if (tab != null) {
                tab.node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                updateStatus("防偏航：切回笔记列表")
                scheduleNextTick(1400L)
                return
            }
        }

        // 4. Detect Note Detail Page (has bottom comment bar "说点什么..." or "共 X 条评论")
        val isNoteDetail = labels.any {
            it.contains("说点什么") || Regex("""^共\s*[\d.]+[万wW]?\s*条评论$""").matches(it)
        }
        val hasSeekBar = nodes.any { it.node.className?.toString()?.contains("SeekBar") == true }

        if (isNoteDetail && !hasSeekBar) {
            handleImageNoteDetail(nodes, labels, w, h)
            return
        }
        if (isNoteDetail && hasSeekBar) {
            handleVideoDetail(labels)
            return
        }

        // 5. Waterfall Feed / Search Result Page
        resetNoteState()
        if (notesSinceKeywordSwitch >= 5 && TideConfig.loadKeywords(this).size > 1) {
            openXhsSearchKeyword()
            scheduleNextTick(2600L)
            return
        }

        // Exclude top AI summary card area on search results
        val aiDisclaimerY = nodes.firstOrNull {
            it.text.contains("ai参考", ignoreCase = true) || it.text.contains("以下内容由AI", ignoreCase = true)
        }?.bounds?.bottom ?: 0
        val minCardY = max((h * 0.16f).toInt(), aiDisclaimerY + 120)

        val candidateCards = nodes.filter { n ->
            n.clickable &&
                n.text.length >= 6 &&
                n.bounds.top >= minCardY &&
                n.bounds.bottom <= (h * 0.90f).toInt() &&
                !TideConfig.EXCLUDE_WORDS.any { ex -> ex.isNotBlank() && n.text.contains(ex, ignoreCase = true) } &&
                !(TideConfig.SKIP_LIVE_AND_ADS && (n.text.contains("直播中") || n.text.contains("广告") || n.text.contains("赞助")))
        }

        if (candidateCards.isNotEmpty() && Random.nextFloat() < 0.72f) {
            val pick = candidateCards[Random.nextInt(min(candidateCards.size, 4))]
            notesSinceKeywordSwitch += 1
            notesToday += 1
            updateStatus("打开笔记：${pick.text.take(8)}…")
            tapPoint(pick.bounds.centerX().toFloat(), pick.bounds.centerY().toFloat())
            scheduleNextTick(2200L)
            return
        }

        // Otherwise scroll waterfall feed
        performSwipeUp()
        swipesToday += 1
        updateStatus("浏览列表 · 已滑 $swipesToday 次")
        scheduleNextTick(Random.nextLong(1800L, 3200L))
    }

    private fun handleVideoDetail(labels: List<String>) {
        // Parse total video duration if visible (e.g., "00:12 / 01:45")
        val combinedRegex = Regex("""(\d{1,2}:\d{2})\s*/\s*(\d{1,2}:\d{2})""")
        var totalSec: Int? = null
        for (txt in labels) {
            val m = combinedRegex.find(txt)
            if (m != null) {
                totalSec = parseClockSeconds(m.groupValues[2])
                break
            }
        }
        val watchSec = when {
            TideConfig.VIDEO_WATCH_POLICY == "full" && totalSec != null ->
                min(totalSec, TideConfig.VIDEO_FULL_WATCH_MAX_SEC).coerceAtLeast(4)
            TideConfig.VIDEO_WATCH_POLICY == "percent" && totalSec != null ->
                min((totalSec * TideConfig.VIDEO_WATCH_PERCENT / 100.0).roundToInt(), TideConfig.VIDEO_FULL_WATCH_MAX_SEC).coerceAtLeast(4)
            else -> {
                val minMs = TideConfig.MIN_DWELL_MS.coerceAtLeast(1000L)
                val maxMs = max(minMs + 1000L, TideConfig.MAX_DWELL_MS + 1L)
                (Random.nextLong(minMs, maxMs) / 1000L).toInt()
            }
        }
        notesToday += 1
        updateStatus("观看视频 · 停留 ${watchSec}s")
        handler.postDelayed({
            if (!isRunning || isUserTakeover) return@postDelayed
            performSwipeUp()
            swipesToday += 1
            scheduleNextTick(1500L)
        }, watchSec * 1000L)
    }

    private fun handleImageNoteDetail(nodes: List<NodeInfo>, labels: List<String>, w: Int, h: Int) {
        // Parse page indicator "1/6" or "第2张，共8张"
        val pagePair = parseImageProgress(labels)
        if (notePhase == NotePhase.IDLE) {
            val cur = pagePair?.first ?: 1
            val total = pagePair?.second ?: 1
            lastImagePage = cur
            remainingFlips = when {
                total <= 1 -> 0
                TideConfig.IMAGE_READ_POLICY == "full" -> max(0, total - cur)
                TideConfig.IMAGE_READ_POLICY == "percent" -> {
                    val target = max(1, (total * TideConfig.IMAGE_READ_PERCENT / 100.0).roundToInt())
                    max(0, min(total, target) - cur)
                }
                else -> {
                    val minFlips = TideConfig.IMAGE_FLIP_MIN.coerceAtLeast(0)
                    val maxFlipsExclusive = max(minFlips + 1, TideConfig.IMAGE_FLIP_MAX + 1)
                    min(max(0, total - cur), Random.nextInt(minFlips, maxFlipsExclusive))
                }
            }
            notePhase = if (remainingFlips > 0) NotePhase.FLIPPING_IMAGES else NotePhase.READING_BODY
            updateStatus("图文第 $cur/${max(total, 1)} 页")
            scheduleNextTick(Random.nextLong(2200L, 3600L))
            return
        }

        if (notePhase == NotePhase.FLIPPING_IMAGES) {
            if (pagePair != null && pagePair.first >= pagePair.second) {
                remainingFlips = 0
            }
            if (remainingFlips <= 0) {
                notePhase = NotePhase.READING_BODY
                scheduleNextTick(700L)
                return
            }
            remainingFlips -= 1
            performHorizontalFlip(w, h)
            swipesToday += 1
            updateStatus("翻看图文 · 剩余 $remainingFlips 页")
            scheduleNextTick(Random.nextLong(2000L, 3400L))
            return
        }

        val commentsEnabled = TideConfig.isCommentReadEnabled(this)
        if (!commentsEnabled) {
            finishCurrentImageNote()
            return
        }

        // Compute middle-screen text fingerprint to detect bottom-of-scroll stagnation
        val fp = nodes.filter {
            it.text.isNotEmpty() && it.bounds.top >= (h * 0.14f).toInt() && it.bounds.bottom <= (h * 0.88f).toInt()
        }.take(10).joinToString("|") { it.text.take(18) }

        val commentHeader = nodes.firstOrNull { Regex("""^共\s*[\d.]+[万wW]?\s*条评论$""").matches(it.text) }
        val commentCount = parseCommentCount(labels)
        val hasReachedEnd = labels.any { it.contains("到底了") || it.contains("没有更多评论") }
        val hasReplyRows = labels.any { it.contains("回复") || it == "首评" || it.contains("展开") }
        val commentHeaderInMainView = commentHeader != null && commentHeader.bounds.centerY() <= (h * 0.66f).toInt()
        val inCommentsZone = hasReachedEnd || hasReplyRows || commentHeaderInMainView

        if (notePhase == NotePhase.READING_BODY) {
            if (bodyScrollsUsed == 0) {
                // First vertical scroll off gallery
                bodyScrollsUsed += 1
                lastViewportFp = fp
                performSwipeUp()
                swipesToday += 1
                updateStatus("下滑查看正文与评论…")
                scheduleNextTick(1200L)
                return
            }

            if (inCommentsZone) {
                // Entered real comment section! Transition cleanly to Phase B
                if (commentCount == 0) {
                    updateStatus("暂无评论 · 返回")
                    finishCurrentImageNote()
                    return
                }
                notePhase = NotePhase.READING_COMMENTS
                lastViewportFp = fp
                if (hasReachedEnd) {
                    // 1 screen already covers all comments -> dwell ONCE and exit!
                    commentSegmentsUsed = 1
                    commentSegmentsCap = 1
                    updateStatus("评论区 1 段已全览（到底了）")
                    scheduleNextTick(TideConfig.COMMENT_SCROLL_DWELL_MS)
                    return
                }
                val adaptiveExtra = when {
                    commentCount != null && commentCount <= 4 -> 1
                    commentCount != null && commentCount <= 10 -> min(TideConfig.COMMENT_SCROLL_COUNT - 1, 2)
                    else -> max(0, TideConfig.COMMENT_SCROLL_COUNT - 1)
                }
                commentSegmentsCap = 1 + max(0, adaptiveExtra)
                commentSegmentsUsed = 1
                updateStatus("阅读评论区 1/$commentSegmentsCap 段")
                scheduleNextTick(TideConfig.COMMENT_SCROLL_DWELL_MS)
                return
            }

            // Still in long post body copy (e.g. numbered caption + hashtags + "共 X 条评论" peeking at bottom)
            if (bodyScrollsUsed >= 4 || (fp.isNotEmpty() && fp == lastViewportFp)) {
                finishCurrentImageNote()
                return
            }
            lastViewportFp = fp
            bodyScrollsUsed += 1
            performSwipeUp()
            swipesToday += 1
            updateStatus("阅读长文案正文（第 $bodyScrollsUsed 段）")
            scheduleNextTick(2200L)
            return
        }

        // Phase B: Adaptive Comment Reading
        if (commentSegmentsUsed >= commentSegmentsCap || hasReachedEnd || (fp.isNotEmpty() && fp == lastViewportFp && commentSegmentsUsed > 1)) {
            finishCurrentImageNote()
            return
        }
        lastViewportFp = fp
        commentSegmentsUsed += 1
        performSwipeUp()
        swipesToday += 1
        updateStatus("阅读评论区 $commentSegmentsUsed/$commentSegmentsCap 段")
        scheduleNextTick(TideConfig.COMMENT_SCROLL_DWELL_MS)
    }

    private fun finishCurrentImageNote() {
        resetNoteState()
        updateStatus("本篇阅读完成 · 返回列表")
        performGlobalAction(GLOBAL_ACTION_BACK)
        scheduleNextTick(1400L)
    }

    private fun parseImageProgress(labels: List<String>): Pair<Int, Int>? {
        val slash = Regex("""^(\d{1,2})\s*/\s*(\d{1,2})$""")
        val cn = Regex("""第\s*(\d{1,2})\s*[张页].*?共\s*(\d{1,2})\s*[张页]""")
        for (l in labels) {
            val m1 = slash.find(l)
            if (m1 != null) {
                val c = m1.groupValues[1].toIntOrNull() ?: continue
                val t = m1.groupValues[2].toIntOrNull() ?: continue
                if (t in 2..30 && c in 1..t) return Pair(c, t)
            }
            val m2 = cn.find(l)
            if (m2 != null) {
                val c = m2.groupValues[1].toIntOrNull() ?: continue
                val t = m2.groupValues[2].toIntOrNull() ?: continue
                if (t in 2..30 && c in 1..t) return Pair(c, t)
            }
        }
        return null
    }

    private fun parseCommentCount(labels: List<String>): Int? {
        for (l in labels) {
            if (l.contains("暂无评论") || l.contains("抢首评")) return 0
            val m = Regex("""共\s*(\d+(?:\.\d+)?)\s*([万wW])?\s*条评论""").find(l)
            if (m != null) {
                val n = m.groupValues[1].toDoubleOrNull() ?: continue
                val mult = if (m.groupValues[2].isNotEmpty()) 10000 else 1
                return (n * mult).roundToInt()
            }
        }
        return null
    }

    private fun parseClockSeconds(clock: String): Int? {
        val parts = clock.split(":").mapNotNull { it.toIntOrNull() }
        return when (parts.size) {
            2 -> parts[0] * 60 + parts[1]
            3 -> parts[0] * 3600 + parts[1] * 60 + parts[2]
            else -> null
        }
    }

    private fun isWithinQuietHours(): Boolean {
        if (!TideConfig.QUIET_HOURS_ENABLED) return false
        val cal = Calendar.getInstance()
        val nowMin = cal.get(Calendar.HOUR_OF_DAY) * 60 + cal.get(Calendar.MINUTE)
        val sParts = TideConfig.QUIET_START.split(":")
        val eParts = TideConfig.QUIET_END.split(":")
        val startMin = (sParts.getOrNull(0)?.toIntOrNull() ?: 23) * 60 + (sParts.getOrNull(1)?.toIntOrNull() ?: 0)
        val endMin = (eParts.getOrNull(0)?.toIntOrNull() ?: 7) * 60 + (eParts.getOrNull(1)?.toIntOrNull() ?: 0)
        return if (startMin <= endMin) nowMin in startMin until endMin else (nowMin >= startMin || nowMin < endMin)
    }

    private fun tapPoint(x: Float, y: Float) {
        val path = Path().apply { moveTo(x, y) }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, 65L))
            .build()
        lastAgentGestureAt = System.currentTimeMillis()
        dispatchGesture(gesture, null, null)
    }

    private fun performSwipeUp() {
        val dm = resources.displayMetrics
        val w = dm.widthPixels.toFloat()
        val h = dm.heightPixels.toFloat()
        val x1 = w * Random.nextDouble(0.46, 0.56).toFloat()
        val y1 = h * Random.nextDouble(0.74, 0.81).toFloat()
        val x2 = x1 + Random.nextInt(-22, 22)
        val y2 = h * Random.nextDouble(0.24, 0.32).toFloat()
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

    private fun performHorizontalFlip(w: Int, h: Int) {
        val x1 = w * Random.nextDouble(0.75, 0.81).toFloat()
        val x2 = w * Random.nextDouble(0.19, 0.25).toFloat()
        val y = h * Random.nextDouble(0.42, 0.49).toFloat()
        val path = Path().apply {
            moveTo(x1, y)
            lineTo(x2, y + Random.nextInt(-10, 10))
        }
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0L, Random.nextLong(260L, 360L)))
            .build()
        lastAgentGestureAt = System.currentTimeMillis()
        dispatchGesture(gesture, null, null)
    }

    private fun updateStatus(text: String) {
        statusText = text
        handler.post {
            statusBadge?.text = text
            toggleBtn?.text = when {
                !isRunning -> "开始"
                isUserTakeover -> "恢复"
                else -> "接管"
            }
        }
    }

    fun showFloatingOverlay() {
        if (overlayView != null || !Settings.canDrawOverlays(this)) return
        windowManager = getSystemService(WINDOW_SERVICE) as WindowManager

        val container = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(24, 14, 18, 14)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#EE17232E"))
                cornerRadius = 40f
                setStroke(2, Color.parseColor("#334756"))
            }
        }

        val label = TextView(this).apply {
            text = statusText
            setTextColor(Color.parseColor("#5ED9BF"))
            textSize = 12f
            setPadding(0, 0, 16, 0)
            maxWidth = 380
            isSingleLine = true
        }
        statusBadge = label

        val btnToggle = Button(this).apply {
            text = if (!isRunning) "开始" else if (isUserTakeover) "恢复" else "接管"
            textSize = 11f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#1E7A6B"))
                cornerRadius = 24f
            }
            setPadding(20, 8, 20, 8)
            minHeight = 0
            minimumHeight = 0
            minWidth = 0
            minimumWidth = 0
            setOnClickListener { toggleTakeover() }
        }
        toggleBtn = btnToggle

        val btnStop = Button(this).apply {
            text = "急停"
            textSize = 11f
            setTextColor(Color.WHITE)
            background = GradientDrawable().apply {
                setColor(Color.parseColor("#D7263D"))
                cornerRadius = 24f
            }
            setPadding(20, 8, 20, 8)
            minHeight = 0
            minimumHeight = 0
            minWidth = 0
            minimumWidth = 0
            setOnClickListener { stopCruise("已通过悬浮窗急停") }
        }

        val spacer = View(this).apply {
            layoutParams = LinearLayout.LayoutParams(12, 1)
        }

        container.addView(label)
        container.addView(btnToggle)
        container.addView(spacer)
        container.addView(btnStop)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.START
            x = 28
            y = 180
        }

        // Allow dragging the floating bar vertically/horizontally so it never blocks Xiaohongshu buttons
        var initX = 0
        var initY = 0
        var touchX = 0f
        var touchY = 0f
        container.setOnTouchListener { _, ev ->
            when (ev.action) {
                MotionEvent.ACTION_DOWN -> {
                    initX = params.x
                    initY = params.y
                    touchX = ev.rawX
                    touchY = ev.rawY
                    false
                }
                MotionEvent.ACTION_MOVE -> {
                    val dx = (ev.rawX - touchX).toInt()
                    val dy = (ev.rawY - touchY).toInt()
                    if (abs(dx) > 6 || abs(dy) > 6) {
                        params.x = initX + dx
                        params.y = initY + dy
                        windowManager?.updateViewLayout(container, params)
                    }
                    true
                }
                else -> false
            }
        }

        overlayView = container
        try {
            windowManager?.addView(container, params)
        } catch (_: Throwable) {
            overlayView = null
        }
    }

    private fun removeFloatingOverlay() {
        overlayView?.let {
            try {
                windowManager?.removeView(it)
            } catch (_: Throwable) {
            }
        }
        overlayView = null
    }
}
