package com.myanflix.downloads

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class OfflineDownloadServiceModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("MyanFlixOfflineDownloadService")

    Function("start") { title: String ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val intent = Intent(context, OfflineDownloadService::class.java).putExtra("title", title)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
      Unit
    }

    Function("stop") {
      appContext.reactContext?.let { context ->
        context.stopService(Intent(context, OfflineDownloadService::class.java))
      }
      Unit
    }

    Function("update") { title: String, percent: Int ->
      OfflineDownloadService.update(title, percent)
    }

    OnDestroy {
      appContext.reactContext?.let { context ->
        context.stopService(Intent(context, OfflineDownloadService::class.java))
      }
    }
  }
}

/** Gives the native file transfer foreground priority while the user leaves MyanFlix. */
class OfflineDownloadService : Service() {
  companion object {
    private const val CHANNEL_ID = "offline_downloads"
    private const val NOTIFICATION_ID = 4180
    private val main = Handler(Looper.getMainLooper())
    private var active: OfflineDownloadService? = null

    fun update(title: String, percent: Int) {
      main.post { active?.updateNotification(title, percent) }
    }
  }

  private val manager by lazy { getSystemService(NotificationManager::class.java) }
  private lateinit var notification: Notification.Builder

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onCreate() {
    super.onCreate()
    notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager?.createNotificationChannel(
        NotificationChannel(
          CHANNEL_ID,
          getString(R.string.myanflix_download_channel),
          NotificationManager.IMPORTANCE_LOW
        )
      )
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION")
      Notification.Builder(this)
    }
    notification
      .setSmallIcon(android.R.drawable.stat_sys_download)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
    packageManager.getLaunchIntentForPackage(packageName)?.let { target ->
      notification.setContentIntent(
        PendingIntent.getActivity(this, 0, target, PendingIntent.FLAG_IMMUTABLE)
      )
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra("title") ?: "MyanFlix"
    startForeground(NOTIFICATION_ID, buildNotification(title, -1))
    active = this
    return START_NOT_STICKY
  }

  private fun buildNotification(title: String, percent: Int): Notification =
    notification
      .setContentTitle(title)
      .setContentText(
        if (percent < 0) getString(R.string.myanflix_download_preparing)
        else getString(R.string.myanflix_download_progress, percent)
      )
      .setProgress(100, percent.coerceIn(0, 100), percent < 0)
      .build()

  private fun updateNotification(title: String, percent: Int) {
    if (manager?.areNotificationsEnabled() == true) {
      manager?.notify(NOTIFICATION_ID, buildNotification(title, percent))
    }
  }

  override fun onTimeout(startId: Int, fgsType: Int) {
    stopSelf(startId)
  }

  override fun onDestroy() {
    if (active === this) active = null
    stopForeground(STOP_FOREGROUND_REMOVE)
    super.onDestroy()
  }
}
