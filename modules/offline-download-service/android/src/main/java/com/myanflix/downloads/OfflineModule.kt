@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.myanflix.downloads

import android.content.Context
import android.net.Uri
import android.os.Build
import android.view.WindowManager
import androidx.media3.common.MimeTypes
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadRequest
import androidx.media3.exoplayer.offline.DownloadService
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/** The app's side of the native downloader. */
class OfflineModule : Module() {
  private val context: Context get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val offline get() = Offline.get(context)
  private val service = OfflineDownloadService::class.java

  private fun describe(download: Download) = mapOf(
    "id" to download.request.id,
    "state" to when (download.state) {
      Download.STATE_DOWNLOADING -> "downloading"
      Download.STATE_COMPLETED -> "ready"
      Download.STATE_STOPPED -> "paused"
      Download.STATE_FAILED -> "failed"
      Download.STATE_REMOVING -> "removing"
      else -> "queued"
    },
    "percent" to download.percentDownloaded.coerceAtLeast(0f).toDouble(),
    "bytes" to download.bytesDownloaded.toDouble(),
    "stopReason" to download.stopReason
  )

  override fun definition() = ModuleDefinition {
    Name("MyanFlixOffline")

    Events("onChange", "onOpen")

    OnCreate {
      appContext.reactContext?.let {
        Offline.get(it).onChange = { sendEvent("onChange", emptyMap<String, Any>()) }
      }
    }

    OnDestroy {
      // Downloads deliberately keep running without the app's screens.
      appContext.reactContext?.let { Offline.get(it).onChange = null }
    }

    OnNewIntent { intent ->
      intent.getStringExtra(Notices.EXTRA_ID)?.let {
        intent.removeExtra(Notices.EXTRA_ID)
        sendEvent("onOpen", mapOf("id" to it))
      }
    }

    // Decrypting while playing needs Android 8 (seekable proxy files).
    Function("isSupported") { Build.VERSION.SDK_INT >= Build.VERSION_CODES.O }

    AsyncFunction("configure") { texts: Map<String, String> ->
      offline.prefs.edit().putString("texts", JSONObject(texts as Map<*, *>).toString()).apply()
    }

    AsyncFunction("start") { id: String, url: String, title: String, bytes: Double ->
      val data = JSONObject().put("title", title).put("bytes", bytes.toLong()).toString()
      val request = DownloadRequest.Builder(id, Uri.parse(url))
        .setMimeType(MimeTypes.APPLICATION_M3U8)
        .setData(data.toByteArray())
        .build()
      // Foreground: a download that must wait for Wi-Fi keeps its service and message.
      DownloadService.sendAddDownload(context, service, request, Download.STOP_REASON_NONE, true)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("pause") { id: String, reason: Int ->
      DownloadService.sendSetStopReason(context, service, id, reason, false)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("resume") { id: String ->
      DownloadService.sendSetStopReason(context, service, id, Download.STOP_REASON_NONE, true)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("remove") { id: String ->
      DownloadService.sendRemoveDownload(context, service, id, false)
      offline.deleteSubtitles(id)
      Notices.clear(context, id)
    }.runOnQueue(Queues.MAIN)

    // Picks unfinished downloads back up after the app was closed.
    AsyncFunction("wake") {
      val pending = offline.manager.currentDownloads.any { it.state != Download.STATE_STOPPED }
      if (pending) DownloadService.startForeground(context, service)
      else DownloadService.start(context, service)
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("list") {
      val manager = offline.manager
      val live = manager.currentDownloads.associateBy { it.request.id }
      val items = mutableListOf<Map<String, Any>>()
      offline.index.getDownloads().use { cursor ->
        while (cursor.moveToNext()) {
          val saved = cursor.download
          items.add(describe(live[saved.request.id] ?: saved))
        }
      }
      mapOf(
        "waiting" to (manager.isWaitingForRequirements && offline.wifiOnly),
        "wifiOnly" to offline.wifiOnly,
        "items" to items
      )
    }.runOnQueue(Queues.MAIN)

    AsyncFunction("setWifiOnly") { enabled: Boolean ->
      offline.saveWifiOnly(enabled)
      offline.manager.requirements = offline.requirementsFor(enabled)
      if (!enabled) Notices.waiting(context, false)
    }.runOnQueue(Queues.MAIN)

    Function("setThrottled") { active: Boolean -> offline.throttle(active) }

    AsyncFunction("saveSubtitle") { id: String, language: String, text: String ->
      offline.saveSubtitle(id, language, text)
    }

    AsyncFunction("readSubtitle") { id: String, language: String ->
      offline.readSubtitle(id, language)
    }

    Function("playbackUri") { id: String ->
      "content://${context.packageName}.offline/${Uri.encode(id)}/index.m3u8"
    }

    AsyncFunction("usage") {
      mapOf(
        "used" to offline.cache.cacheSpace.toDouble(),
        "free" to context.filesDir.usableSpace.toDouble()
      )
    }

    // The notification that started or reopened the app, once.
    AsyncFunction("takeOpenRequest") {
      val intent = appContext.currentActivity?.intent
      val id = intent?.getStringExtra(Notices.EXTRA_ID)
      intent?.removeExtra(Notices.EXTRA_ID)
      id
    }.runOnQueue(Queues.MAIN)

    // Blocks screenshots and screen recording while saved video plays.
    AsyncFunction("setSecure") { enabled: Boolean ->
      appContext.currentActivity?.window?.let {
        if (enabled) it.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        else it.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
      }
      Unit
    }.runOnQueue(Queues.MAIN)
  }
}
