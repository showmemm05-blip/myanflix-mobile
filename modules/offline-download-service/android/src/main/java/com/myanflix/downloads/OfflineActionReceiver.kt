@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.myanflix.downloads

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadService

/** The buttons on the download notifications. */
class OfflineActionReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val service = OfflineDownloadService::class.java
    val id = intent.getStringExtra(Notices.EXTRA_ID)
    val offline = Offline.get(context)
    when (intent.action) {
      PAUSE -> if (id != null) DownloadService.sendSetStopReason(context, service, id, STOP_PAUSED, true)
      RESUME -> if (id != null) {
        DownloadService.sendSetStopReason(context, service, id, Download.STOP_REASON_NONE, true)
      }
      CANCEL -> if (id != null) {
        DownloadService.sendRemoveDownload(context, service, id, true)
        offline.deleteSubtitles(id)
        Notices.clear(context, id)
      }
      MOBILE_DATA -> {
        offline.saveWifiOnly(false)
        DownloadService.sendSetRequirements(context, service, offline.requirementsFor(false), true)
        Notices.waiting(context, false)
      }
    }
  }

  companion object {
    const val PAUSE = "com.myanflix.downloads.PAUSE"
    const val RESUME = "com.myanflix.downloads.RESUME"
    const val CANCEL = "com.myanflix.downloads.CANCEL"
    const val MOBILE_DATA = "com.myanflix.downloads.MOBILE_DATA"

    /** Media3 stop reason: the customer pressed pause. */
    const val STOP_PAUSED = 1
  }
}
