@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.myanflix.downloads

import android.app.Notification
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.offline.DownloadService
import androidx.media3.exoplayer.scheduler.PlatformScheduler
import androidx.media3.exoplayer.scheduler.Scheduler

/**
 * Downloads run here, not in JavaScript, so they carry on after the customer
 * leaves the app.
 */
class OfflineDownloadService : DownloadService(Notices.PROGRESS_ID, 1000L, null, 0, 0) {
  override fun getDownloadManager(): DownloadManager = Offline.get(this).manager

  override fun getScheduler(): Scheduler = PlatformScheduler(this, JOB_ID)

  override fun getForegroundNotification(
    downloads: MutableList<Download>,
    notMetRequirements: Int
  ): Notification = Notices.progress(this, downloads, notMetRequirements)

  private companion object {
    const val JOB_ID = 4180
  }
}
