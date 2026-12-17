package com.familyguardian.app.data

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

/**
 * Room 数据库：阶段二仅包含后台任务所需的三张表。
 * 迁移策略：当前版本 1，尚无线上用户；后续升级必须提供 Migration，
 * 禁止在有数据的设备上使用 destructive migration。
 */
@Database(
    entities = [LocationRecordEntity::class, DeviceStatusEntity::class, TaskLogEntity::class],
    version = 1,
    exportSchema = false
)
abstract class GuardianDatabase : RoomDatabase() {
    abstract fun locationDao(): LocationDao
    abstract fun deviceStatusDao(): DeviceStatusDao
    abstract fun taskLogDao(): TaskLogDao

    companion object {
        @Volatile
        private var instance: GuardianDatabase? = null

        /** 单例获取（进程内共享，避免多开连接） */
        fun get(context: Context): GuardianDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    GuardianDatabase::class.java,
                    "guardian.db"
                ).build().also { instance = it }
            }
        }
    }
}
