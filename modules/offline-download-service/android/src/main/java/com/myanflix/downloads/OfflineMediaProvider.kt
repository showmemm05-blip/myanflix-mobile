@file:androidx.annotation.OptIn(androidx.media3.common.util.UnstableApi::class)

package com.myanflix.downloads

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.HandlerThread
import android.os.ParcelFileDescriptor
import android.os.ProxyFileDescriptorCallback
import android.os.storage.StorageManager
import android.system.ErrnoException
import android.system.OsConstants
import androidx.media3.common.C
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.cache.ContentMetadata
import androidx.media3.exoplayer.offline.Download
import java.io.FileNotFoundException
import java.io.IOException
import java.net.URI

/**
 * The only way saved video is read: content://<app>.offline/<id>/<file>.
 * The provider is not exported, so no other app can open it, and the bytes are
 * decrypted only as the player asks for them.
 */
class OfflineMediaProvider : ContentProvider() {
  private val reader by lazy { HandlerThread("offline-reader").apply { start() } }

  override fun onCreate() = true

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val context = context ?: throw FileNotFoundException()
    if (mode != "r" || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) throw FileNotFoundException()
    val segments = uri.pathSegments
    if (segments.size != 2 || !FILE.matches(segments[1])) throw FileNotFoundException()
    val offline = Offline.get(context)
    val download = offline.index.getDownload(segments[0])
    if (download == null || download.state != Download.STATE_COMPLETED) throw FileNotFoundException()

    // "index.m3u8" is the saved playlist; segment names sit beside it.
    val playlist = download.request.uri
    val source = if (segments[1] == PLAYLIST) playlist
    else Uri.parse(URI(playlist.toString()).resolve(segments[1]).toString())
    val key = Offline.stableKey(source)
    val length = ContentMetadata.getContentLength(offline.cache.getContentMetadata(key))
    if (length < 0 || !offline.cache.isCached(key, 0, length)) throw FileNotFoundException()

    val factory = offline.readFactory()
    return context.getSystemService(StorageManager::class.java).openProxyFileDescriptor(
      ParcelFileDescriptor.MODE_READ_ONLY,
      object : ProxyFileDescriptorCallback() {
        private var open: DataSource? = null
        private var position = 0L

        override fun onGetSize() = length

        override fun onRead(offset: Long, size: Int, data: ByteArray): Int {
          try {
            val current = open.takeIf { offset == position } ?: run {
              close()
              factory.createDataSource().also {
                it.open(DataSpec.Builder().setUri(source).setKey(key).setPosition(offset).build())
                open = it
                position = offset
              }
            }
            var total = 0
            while (total < size) {
              val read = current.read(data, total, size - total)
              if (read == C.RESULT_END_OF_INPUT) break
              total += read
            }
            position += total
            return total
          } catch (error: IOException) {
            close()
            throw ErrnoException("read", OsConstants.EIO)
          }
        }

        override fun onRelease() = close()

        private fun close() {
          runCatching { open?.close() }
          open = null
        }
      },
      Handler(reader.looper)
    )
  }

  override fun getType(uri: Uri) =
    if (uri.lastPathSegment == PLAYLIST) "application/vnd.apple.mpegurl" else "video/mp2t"

  override fun query(
    uri: Uri, projection: Array<out String>?, selection: String?,
    selectionArgs: Array<out String>?, sortOrder: String?
  ): Cursor? = null

  override fun insert(uri: Uri, values: ContentValues?): Uri? = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0

  override fun update(
    uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?
  ) = 0

  private companion object {
    const val PLAYLIST = "index.m3u8"
    val FILE = Regex("[A-Za-z0-9_-]+\\.(m3u8|ts)")
  }
}
