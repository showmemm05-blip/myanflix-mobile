@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.myanflix.downloads

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import androidx.media3.exoplayer.offline.Download
import org.json.JSONObject
import kotlin.math.ceil

/**
 * Every message about downloads in the phone's notification shade. The words
 * come from the app, in the language chosen inside MyanFlix.
 */
internal object Notices {
  const val PROGRESS_ID = 4180
  private const val WAITING_ID = 4181
  private const val RESULT_ID = 4182
  private const val PROGRESS_CHANNEL = "offline_downloads"
  private const val DONE_CHANNEL = "offline_done"
  private const val ACCENT = 0xFFE0181F.toInt()

  /** Intent extra carrying the download a notification is about. */
  const val EXTRA_ID = "myanflix.download"

  // Speed of the running download, for "2 min left".
  private var rateId: String? = null
  private var rateBytes = 0L
  private var rateAt = 0L
  private var rate = 0.0

  private fun words(context: Context, key: String, fallback: String, vararg values: Pair<String, Any>): String {
    val stored = Offline.get(context).prefs.getString("texts", null)
    var text = stored?.let { runCatching { JSONObject(it).optString(key) }.getOrNull() }
      ?.takeIf { it.isNotEmpty() } ?: fallback
    for ((name, value) in values) text = text.replace("{$name}", value.toString())
    return text
  }

  private fun data(download: Download): JSONObject =
    runCatching { JSONObject(String(download.request.data)) }.getOrDefault(JSONObject())

  private fun title(download: Download) = data(download).optString("title", "MyanFlix")

  private fun manager(context: Context) = context.getSystemService(NotificationManager::class.java)

  private fun builder(context: Context, channel: String): Notification.Builder {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager(context).createNotificationChannel(
        NotificationChannel(
          PROGRESS_CHANNEL,
          words(context, "channelProgress", context.getString(R.string.myanflix_download_channel)),
          NotificationManager.IMPORTANCE_LOW
        )
      )
      manager(context).createNotificationChannel(
        NotificationChannel(
          DONE_CHANNEL,
          words(context, "channelDone", context.getString(R.string.myanflix_done_channel)),
          NotificationManager.IMPORTANCE_DEFAULT
        )
      )
      return Notification.Builder(context, channel).setColor(ACCENT)
    }
    @Suppress("DEPRECATION")
    return Notification.Builder(context).setColor(ACCENT)
  }

  private fun open(context: Context, id: String?): PendingIntent? {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    if (id != null) intent.putExtra(EXTRA_ID, id)
    return PendingIntent.getActivity(
      context, (id ?: "").hashCode(), intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
  }

  private fun action(context: Context, action: String, id: String?, label: String): Notification.Action {
    val intent = Intent(context, OfflineActionReceiver::class.java).setAction(action).putExtra(EXTRA_ID, id)
    val pending = PendingIntent.getBroadcast(
      context, (action + id).hashCode(), intent,
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
    )
    @Suppress("DEPRECATION")
    return Notification.Action.Builder(0, label, pending).build()
  }

  private fun minutesLeft(download: Download): Int? {
    val now = SystemClock.elapsedRealtime()
    val bytes = download.bytesDownloaded
    if (rateId != download.request.id || bytes < rateBytes) {
      rateId = download.request.id
      rateBytes = bytes
      rateAt = now
      rate = 0.0
      return null
    }
    val elapsed = now - rateAt
    if (elapsed >= 900) {
      val latest = (bytes - rateBytes) * 1000.0 / elapsed
      rate = if (rate > 0) (rate * 3 + latest) / 4 else latest
      rateBytes = bytes
      rateAt = now
    }
    val total = data(download).optLong("bytes", 0)
    if (rate <= 0 || total <= bytes) return null
    return ceil((total - bytes) / rate / 60).toInt()
  }

  /** The ongoing notification with the progress bar. */
  fun progress(context: Context, downloads: List<Download>, notMetRequirements: Int): Notification {
    if (notMetRequirements != 0) {
      if (Offline.get(context).wifiOnly) return waitingForWifi(context)
      return builder(context, PROGRESS_CHANNEL)
        .setSmallIcon(android.R.drawable.stat_sys_download)
        .setContentTitle(words(context, "waitingNetwork", "Waiting for internet"))
        .setOnlyAlertOnce(true)
        .setContentIntent(open(context, null))
        .build()
    }
    val current = downloads.firstOrNull { it.state == Download.STATE_DOWNLOADING }
    val waiting = downloads.count { it.state == Download.STATE_QUEUED }
    val builder = builder(context, PROGRESS_CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setContentIntent(open(context, current?.request?.id))
    if (current == null) {
      return builder
        .setContentTitle(words(context, "preparing", context.getString(R.string.myanflix_download_preparing)))
        .setProgress(100, 0, true)
        .build()
    }
    val percent = current.percentDownloaded.toInt()
    val details = mutableListOf<String>()
    if (percent >= 0) details.add("$percent%")
    minutesLeft(current)?.let { details.add(words(context, "minutesLeft", "{minutes} min left", "minutes" to it)) }
    if (waiting > 0) details.add(words(context, "more", "{count} more waiting", "count" to waiting))
    return builder
      .setContentTitle(words(context, "downloading", "Downloading {title}", "title" to title(current)))
      .setContentText(details.joinToString(" · "))
      .setProgress(100, percent.coerceIn(0, 100), percent < 0)
      .addAction(action(context, OfflineActionReceiver.PAUSE, current.request.id, words(context, "pause", "Pause")))
      .addAction(action(context, OfflineActionReceiver.CANCEL, current.request.id, words(context, "cancel", "Cancel")))
      .build()
  }

  private fun result(context: Context, download: Download, icon: Int, heading: String, body: String) {
    val notification = builder(context, DONE_CHANNEL)
      .setSmallIcon(icon)
      .setContentTitle(heading)
      .setContentText(body)
      .setAutoCancel(true)
      .setContentIntent(open(context, download.request.id))
      .build()
    manager(context).notify(download.request.id, RESULT_ID, notification)
  }

  /** Stays in the shade so a paused download can be picked up from there. */
  fun paused(context: Context, download: Download) {
    val id = download.request.id
    val notification = builder(context, PROGRESS_CHANNEL)
      .setSmallIcon(R.drawable.myanflix_paused)
      .setContentTitle(words(context, "paused", "{title} is paused", "title" to title(download)))
      .setOnlyAlertOnce(true)
      .setContentIntent(open(context, id))
      .addAction(action(context, OfflineActionReceiver.RESUME, id, words(context, "resume", "Resume")))
      .addAction(action(context, OfflineActionReceiver.CANCEL, id, words(context, "cancel", "Cancel")))
      .build()
    manager(context).notify(id, RESULT_ID, notification)
  }

  fun ready(context: Context, download: Download) = result(
    context, download, android.R.drawable.stat_sys_download_done,
    words(context, "ready", "{title} is ready to watch", "title" to title(download)),
    words(context, "readyBody", "Tap to play it offline")
  )

  fun failed(context: Context, download: Download) = result(
    context, download, android.R.drawable.stat_notify_error,
    words(context, "failed", "{title} did not finish", "title" to title(download)),
    words(context, "failedBody", "Tap to try again")
  )

  /**
   * Android 12 and newer keep the download service running while it waits, so
   * its own notification (see [progress]) says so. Older versions stop the
   * service, and need this separate message.
   */
  fun waiting(context: Context, active: Boolean) {
    if (!active || Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      manager(context).cancel(WAITING_ID)
      return
    }
    manager(context).notify(WAITING_ID, waitingForWifi(context))
  }

  /** Rewrites the running service's notification. */
  fun refresh(context: Context, downloads: List<Download>, notMetRequirements: Int) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    manager(context).notify(PROGRESS_ID, progress(context, downloads, notMetRequirements))
  }

  private fun waitingForWifi(context: Context): Notification =
    builder(context, PROGRESS_CHANNEL)
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setContentTitle(words(context, "waiting", "Waiting for Wi-Fi"))
      .setContentText(words(context, "waitingBody", "Your download will continue on its own"))
      .setOnlyAlertOnce(true)
      .setContentIntent(open(context, null))
      .addAction(action(context, OfflineActionReceiver.MOBILE_DATA, null, words(context, "useMobile", "Use mobile data")))
      .build()

  fun clear(context: Context, id: String) = manager(context).cancel(id, RESULT_ID)
}
