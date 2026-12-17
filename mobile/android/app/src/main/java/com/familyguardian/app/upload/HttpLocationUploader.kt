package com.familyguardian.app.upload

import android.util.Log
import com.familyguardian.app.data.LocationRecordEntity
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * 基于 HttpURLConnection 的批量上传实现（零第三方依赖）。
 *
 * 协议（阶段三后端按此实现，见 docs/api.md）：
 *   POST {endpoint}
 *   Content-Type: application/json
 *   {
 *     "device_id": "...",
 *     "records": [
 *       {"event_id","latitude","longitude","accuracy","recorded_at",
 *        "source","provider","is_cached"} ...
 *     ]
 *   }
 * 幂等：服务端按 event_id 去重，客户端重试时 event_id 不变。
 *
 * 错误分类：
 * - 2xx           → Success
 * - 4xx（非408/429）→ Rejected（永久失败，不重试）
 * - 5xx / IO 异常 → Retryable（保留待上传，退避重试）
 */
class HttpLocationUploader : LocationUploader {

    override fun upload(deviceId: String, records: List<LocationRecordEntity>): UploadOutcome {
        val endpoint = UploadConfig.endpoint
        if (endpoint.isNullOrBlank()) return UploadOutcome.NotConfigured
        if (records.isEmpty()) return UploadOutcome.Success(0, System.currentTimeMillis())

        val body = buildJson(deviceId, records)
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = UploadConfig.CONNECT_TIMEOUT_MS
                readTimeout = UploadConfig.READ_TIMEOUT_MS
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
            }
            connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }

            val code = connection.responseCode
            when {
                code in 200..299 -> {
                    // 尝试解析服务端返回的接收时间；无则用本地时间兜底
                    val receivedAt = try {
                        val text = connection.inputStream.bufferedReader().use { it.readText() }
                        JSONObject(text).optLong("received_at", System.currentTimeMillis())
                    } catch (_: Exception) {
                        System.currentTimeMillis()
                    }
                    UploadOutcome.Success(records.size, receivedAt)
                }

                code == 408 || code == 429 -> UploadOutcome.Retryable("HTTP $code（可重试）")

                code >= 400 -> {
                    val msg = try {
                        connection.errorStream?.bufferedReader()?.use { it.readText() }?.take(300) ?: ""
                    } catch (_: Exception) {
                        ""
                    }
                    UploadOutcome.Rejected(code, msg)
                }

                else -> UploadOutcome.Retryable("HTTP $code")
            }
        } catch (e: IOException) {
            // 网络不可达/连接被拒等：保留数据待补传
            UploadOutcome.Retryable(e.javaClass.simpleName + ": " + (e.message ?: ""))
        } catch (e: Exception) {
            UploadOutcome.Retryable(e.javaClass.simpleName + ": " + (e.message ?: ""))
        } finally {
            connection?.disconnect()
        }
    }

    private fun buildJson(deviceId: String, records: List<LocationRecordEntity>): String {
        val root = JSONObject()
        root.put("device_id", deviceId)
        val arr = JSONArray()
        for (r in records) {
            arr.put(
                JSONObject().apply {
                    put("event_id", r.eventId)
                    put("latitude", r.latitude)
                    put("longitude", r.longitude)
                    put("accuracy", r.accuracyMeters.toDouble())
                    put("recorded_at", r.recordedAt)
                    put("source", r.source)
                    put("provider", r.provider)
                    put("is_cached", r.isCached)
                }
            )
        }
        root.put("records", arr)
        Log.d(TAG, "upload payload: device=$deviceId count=${records.size} bytes=${root.length()}")
        return root.toString()
    }

    companion object {
        private const val TAG = "FamilyGuardian"
    }
}
