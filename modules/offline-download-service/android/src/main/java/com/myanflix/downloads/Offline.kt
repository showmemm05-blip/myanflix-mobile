@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.myanflix.downloads

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.AesCipherDataSink
import androidx.media3.datasource.AesCipherDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.FileDataSource
import androidx.media3.datasource.cache.CacheDataSink
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.CacheKeyFactory
import androidx.media3.datasource.cache.NoOpCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.offline.DefaultDownloadIndex
import androidx.media3.exoplayer.offline.DefaultDownloaderFactory
import androidx.media3.exoplayer.offline.Download
import androidx.media3.exoplayer.offline.DownloadManager
import androidx.media3.exoplayer.scheduler.Requirements
import java.io.File
import java.security.KeyStore
import java.security.SecureRandom
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec

/**
 * The one owner of saved video on this phone.
 *
 * Everything written to disk is encrypted with a random key that is itself
 * wrapped by an Android Keystore key, so copied files are useless on any other
 * device. Signed link prefixes are removed from cache keys, so a fresh link
 * resumes the same download instead of starting it again.
 */
internal class Offline private constructor(private val context: Context) {
  val prefs = context.getSharedPreferences("myanflix_offline", Context.MODE_PRIVATE)
  private val database = StandaloneDatabaseProvider(context)
  private val secret: ByteArray by lazy { loadSecret() }
  val cache: SimpleCache by lazy {
    SimpleCache(File(context.filesDir, "offline-media"), NoOpCacheEvictor(), database)
  }
  val index = DefaultDownloadIndex(database)

  private val executor = ThreadPoolExecutor(
    SEGMENT_THREADS, SEGMENT_THREADS, 30, TimeUnit.SECONDS, LinkedBlockingQueue()
  ).apply { allowCoreThreadTimeOut(true) }

  /** Called on the main thread whenever a download changes. */
  var onChange: (() -> Unit)? = null

  private fun baseFactory() = CacheDataSource.Factory()
    .setCache(cache)
    .setCacheKeyFactory(KEY_FACTORY)
    .setCacheReadDataSourceFactory { AesCipherDataSource(secret, FileDataSource()) }

  /** Reads saved bytes only; a missing byte is an error, never a network call. */
  fun readFactory(): CacheDataSource.Factory = baseFactory()
    .setUpstreamDataSourceFactory(null)
    .setCacheWriteDataSinkFactory(null)

  private fun downloadFactory(): CacheDataSource.Factory = baseFactory()
    .setUpstreamDataSourceFactory(DefaultHttpDataSource.Factory())
    .setCacheWriteDataSinkFactory {
      AesCipherDataSink(
        secret,
        CacheDataSink(cache, CacheDataSink.DEFAULT_FRAGMENT_SIZE),
        ByteArray(64 * 1024)
      )
    }

  /** Must first be read on the main thread (DownloadManager's own thread). */
  val manager: DownloadManager by lazy {
    check(Looper.myLooper() == Looper.getMainLooper())
    DownloadManager(context, index, DefaultDownloaderFactory(downloadFactory(), executor)).apply {
      maxParallelDownloads = 1
      // Rides out about a minute and a half of a bad connection before giving up.
      minRetryCount = 20
      requirements = requirementsFor(wifiOnly)
      addListener(object : DownloadManager.Listener {
        override fun onDownloadChanged(
          downloadManager: DownloadManager,
          download: Download,
          finalException: Exception?
        ) {
          when (download.state) {
            Download.STATE_COMPLETED -> Notices.ready(context, download)
            Download.STATE_FAILED -> Notices.failed(context, download)
            Download.STATE_STOPPED -> Notices.paused(context, download)
            else -> Notices.clear(context, download.request.id)
          }
          changed()
        }

        override fun onDownloadRemoved(downloadManager: DownloadManager, download: Download) {
          Notices.clear(context, download.request.id)
          changed()
        }

        // "Use mobile data" with no network: still waiting, for something else now.
        override fun onRequirementsStateChanged(
          downloadManager: DownloadManager,
          requirements: Requirements,
          notMetRequirements: Int
        ) {
          if (downloadManager.isWaitingForRequirements) {
            Notices.refresh(context, downloadManager.currentDownloads, notMetRequirements)
          }
        }

        override fun onWaitingForRequirementsChanged(
          downloadManager: DownloadManager,
          waitingForRequirements: Boolean
        ) {
          Notices.waiting(context, waitingForRequirements && wifiOnly)
          changed()
        }
      })
    }
  }

  private fun changed() {
    onChange?.invoke()
  }

  val wifiOnly: Boolean get() = prefs.getBoolean("wifiOnly", true)

  fun saveWifiOnly(enabled: Boolean) {
    prefs.edit().putBoolean("wifiOnly", enabled).apply()
  }

  fun requirementsFor(wifiOnly: Boolean) =
    Requirements(if (wifiOnly) Requirements.NETWORK_UNMETERED else Requirements.NETWORK)

  /** Fewer parallel segments while the customer is streaming something. */
  fun throttle(active: Boolean) {
    if (active) {
      executor.corePoolSize = 1
      executor.maximumPoolSize = 1
    } else {
      executor.maximumPoolSize = SEGMENT_THREADS
      executor.corePoolSize = SEGMENT_THREADS
    }
  }

  // ---- Subtitles: small text files, encrypted the same way ----

  private fun subtitleDir(id: String) = File(context.filesDir, "offline-subtitles/${safe(id)}")

  fun saveSubtitle(id: String, language: String, text: String) {
    val cipher = Cipher.getInstance(GCM)
    cipher.init(Cipher.ENCRYPT_MODE, SecretKeySpec(secret, "AES"))
    val dir = subtitleDir(id).apply { mkdirs() }
    File(dir, safe(language)).writeBytes(cipher.iv + cipher.doFinal(text.toByteArray()))
  }

  fun readSubtitle(id: String, language: String): String? {
    val file = File(subtitleDir(id), safe(language))
    if (!file.exists()) return null
    val bytes = file.readBytes()
    val cipher = Cipher.getInstance(GCM)
    cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(secret, "AES"), GCMParameterSpec(128, bytes, 0, 12))
    return String(cipher.doFinal(bytes, 12, bytes.size - 12))
  }

  fun deleteSubtitles(id: String) {
    subtitleDir(id).deleteRecursively()
  }

  private fun safe(value: String) = value.replace(Regex("[^A-Za-z0-9_-]"), "_")

  // ---- Key ----

  private fun wrappingKey(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(KEY_ALIAS, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(
        KeyGenParameterSpec.Builder(
          KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .build()
      )
      generateKey()
    }
  }

  private fun loadSecret(): ByteArray {
    val wrapping = wrappingKey()
    prefs.getString("secret", null)?.let { stored ->
      val bytes = Base64.decode(stored, Base64.NO_WRAP)
      val cipher = Cipher.getInstance(GCM)
      cipher.init(Cipher.DECRYPT_MODE, wrapping, GCMParameterSpec(128, bytes, 0, 12))
      return cipher.doFinal(bytes, 12, bytes.size - 12)
    }
    val secret = ByteArray(16).also { SecureRandom().nextBytes(it) }
    val cipher = Cipher.getInstance(GCM)
    cipher.init(Cipher.ENCRYPT_MODE, wrapping)
    val stored = Base64.encodeToString(cipher.iv + cipher.doFinal(secret), Base64.NO_WRAP)
    check(prefs.edit().putString("secret", stored).commit())
    return secret
  }

  companion object {
    private const val KEY_ALIAS = "myanflix_offline_wrap"
    private const val GCM = "AES/GCM/NoPadding"
    private const val SEGMENT_THREADS = 4

    // /s/<expiry>/<signature>/[<tier>/]<bucket>/<key>
    private val SIGNED_PREFIX = Regex("/s/\\d+/[^/]+/(?:\\d+p/)?")

    fun stableKey(uri: Uri): String {
      val path = uri.encodedPath ?: return uri.toString()
      val match = SIGNED_PREFIX.find(path) ?: return uri.toString()
      return path.substring(match.range.last + 1)
    }

    private val KEY_FACTORY = CacheKeyFactory { spec -> spec.key ?: stableKey(spec.uri) }

    @Volatile private var instance: Offline? = null

    fun get(context: Context): Offline =
      instance ?: synchronized(this) {
        instance ?: Offline(context.applicationContext).also { instance = it }
      }

    fun onMain(block: () -> Unit) {
      if (Looper.myLooper() == Looper.getMainLooper()) block()
      else Handler(Looper.getMainLooper()).post(block)
    }
  }
}
