package com.familyguardian.app.upload

/**
 * 上传配置。
 *
 * - 阶段二：debug 包默认指向宿主机测试服务（10.0.2.2 为模拟器访问宿主机的固定地址），
 *   用于验证批量上传与断网补传；release 包默认为空（不配置不得上传）。
 * - 阶段三：接入登录/绑定后，由服务端下发正式地址，禁止在客户端硬编码任何密钥。
 * - 此处只放非敏感的 URL，任何 token/密钥一律不进入客户端代码。
 */
object UploadConfig {
    /** 位置批量上传地址；null/空 表示未配置，上传任务跳过并保持待上传状态 */
    @Volatile
    var endpoint: String? = null

    fun isConfigured(): Boolean = !endpoint.isNullOrBlank()

    /** 单次批量上传最大条数（防止单请求过大） */
    const val BATCH_LIMIT = 100

    /** 连接超时 / 读取超时（毫秒） */
    const val CONNECT_TIMEOUT_MS = 10_000
    const val READ_TIMEOUT_MS = 15_000
}
