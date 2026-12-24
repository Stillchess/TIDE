package com.tide.xhs

import android.content.Intent
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {

    private lateinit var permStatusText: TextView
    private lateinit var keywordsInput: EditText
    private lateinit var commentSwitch: Switch

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val scroll = ScrollView(this).apply {
            setBackgroundColor(Color.parseColor("#F7F6F3"))
        }

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(48, 72, 48, 64)
        }

        val title = TextView(this).apply {
            text = "${TideConfig.APP_NAME} (独立版)"
            textSize = 22f
            setTextColor(Color.parseColor("#17232E"))
        }

        val subtitle = TextView(this).apply {
            text = "免电脑 · 免桥接 · 原生无障碍悬浮窗直跑\n赛道：${TideConfig.NICHE} · 构建：${TideConfig.BUILD_TAG}"
            textSize = 13f
            setTextColor(Color.parseColor("#5B6B77"))
            setPadding(0, 12, 0, 28)
        }

        permStatusText = TextView(this).apply {
            textSize = 13f
            setTextColor(Color.parseColor("#17232E"))
            setPadding(32, 24, 32, 24)
            background = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = 24f
                setStroke(2, Color.parseColor("#E3E7E3"))
            }
        }

        val btnA11y = makeButton("1. 开启「无障碍服务」权限", "#17232E") {
            startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
        }

        val btnOverlay = makeButton("2. 开启「悬浮窗」控制条权限", "#2A3B49") {
            val intent = Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:$packageName")
            )
            startActivity(intent)
        }

        val btnBattery = makeButton("3. 加入「省电白名单」（防小米/OPPO杀后台）", "#4B5B67") {
            try {
                val intent = Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:$packageName")
                )
                startActivity(intent)
            } catch (_: Throwable) {
                startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
            }
        }

        val kwLabel = TextView(this).apply {
            text = "本机关键词库（逗号分隔，随时可改无需重新打包）"
            textSize = 13f
            setTextColor(Color.parseColor("#17232E"))
            setPadding(0, 32, 0, 12)
        }

        keywordsInput = EditText(this).apply {
            setText(TideConfig.loadKeywords(this@MainActivity).joinToString("，"))
            textSize = 14f
            setPadding(28, 22, 28, 22)
            background = GradientDrawable().apply {
                setColor(Color.WHITE)
                cornerRadius = 20f
                setStroke(2, Color.parseColor("#D6DCD7"))
            }
        }

        commentSwitch = Switch(this).apply {
            text = "评论区智能浏览（区分长文案 · 到底即停）"
            isChecked = TideConfig.isCommentReadEnabled(this@MainActivity)
            setPadding(0, 24, 0, 20)
            setOnCheckedChangeListener { _, checked ->
                TideConfig.setCommentReadEnabled(this@MainActivity, checked)
            }
        }

        val btnStart = makeButton("启动悬浮窗并打开小红书开始巡航", "#D7263D") {
            TideConfig.saveKeywords(this, keywordsInput.text.toString())
            val svc = TideAccessibilityService.instance
            if (svc == null) {
                Toast.makeText(this, "请先点击上方第 1 步开启「无障碍服务」", Toast.LENGTH_LONG).show()
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                return@makeButton
            }
            if (!Settings.canDrawOverlays(this)) {
                Toast.makeText(this, "请先开启悬浮窗权限以便随时接管/急停", Toast.LENGTH_LONG).show()
                startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                return@makeButton
            }
            svc.startCruiseAndOpenXhs(true)
        }

        val btnStop = makeButton("立即停止当前任务", "#6B7A85") {
            TideAccessibilityService.instance?.stopCruise("已在主界面停止")
            Toast.makeText(this, "已安全停止", Toast.LENGTH_SHORT).show()
        }

        root.addView(title)
        root.addView(subtitle)
        root.addView(permStatusText)
        root.addView(btnA11y)
        root.addView(btnOverlay)
        root.addView(btnBattery)
        root.addView(kwLabel)
        root.addView(keywordsInput)
        root.addView(commentSwitch)
        root.addView(btnStart)
        root.addView(btnStop)

        scroll.addView(root)
        setContentView(scroll)
    }

    override fun onResume() {
        super.onResume()
        refreshPermissionStatus()
    }

    private fun refreshPermissionStatus() {
        val a11yOk = TideAccessibilityService.instance != null
        val overlayOk = Settings.canDrawOverlays(this)
        val pm = getSystemService(POWER_SERVICE) as PowerManager
        val batteryOk = pm.isIgnoringBatteryOptimizations(packageName)
        permStatusText.text = buildString {
            appendLine("权限自检（全部绿勾即可脱离电脑独立运行）：")
            appendLine(if (a11yOk) "✓ 无障碍巡航服务：已开启" else "✕ 无障碍巡航服务：未开启")
            appendLine(if (overlayOk) "✓ 悬浮窗控制条：已开启" else "✕ 悬浮窗控制条：未开启")
            appendLine(if (batteryOk) "✓ 电池优化白名单：已加入" else "• 电池优化白名单：建议开启")
            append("合规锁：${if (TideConfig.INTERACTIONS_AUTHORIZED) "已授权互动" else "严格仅观看与搜索（锁定）"}")
        }
    }

    private fun makeButton(label: String, hexColor: String, onClick: () -> Unit): Button {
        return Button(this).apply {
            text = label
            setTextColor(Color.WHITE)
            textSize = 14f
            background = GradientDrawable().apply {
                setColor(Color.parseColor(hexColor))
                cornerRadius = 24f
            }
            val lp = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = 24
            }
            layoutParams = lp
            setPadding(24, 28, 24, 28)
            setOnClickListener { onClick() }
        }
    }
}
