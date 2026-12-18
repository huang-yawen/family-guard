-- Family Guardian 后端数据库结构（阶段三）
-- 约定：时间戳统一用 BIGINT 毫秒（客户端 recorded_at 与服务端 received_at 分开存储）

CREATE TABLE IF NOT EXISTS users (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  username      VARCHAR(64)  NOT NULL,
  password_hash VARCHAR(100) NOT NULL,          -- bcrypt，不存明文
  display_name  VARCHAR(64)  NOT NULL DEFAULT '',
  created_at    BIGINT       NOT NULL,          -- 服务端毫秒
  UNIQUE KEY uk_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS families (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(64) NOT NULL,
  created_by  BIGINT UNSIGNED NOT NULL,          -- 创建者（初始管理员）
  created_at  BIGINT NOT NULL,
  KEY idx_families_created_by (created_by),
  CONSTRAINT fk_families_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 成员角色：admin（管理）/ member（普通）/ viewer（只读），服务端强制校验
CREATE TABLE IF NOT EXISTS family_members (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  family_id  BIGINT UNSIGNED NOT NULL,
  user_id    BIGINT UNSIGNED NOT NULL,
  role       ENUM('admin','member','viewer') NOT NULL DEFAULT 'viewer',
  created_at BIGINT NOT NULL,
  UNIQUE KEY uk_member (family_id, user_id),
  KEY idx_member_user (user_id),
  CONSTRAINT fk_member_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
  CONSTRAINT fk_member_user   FOREIGN KEY (user_id)   REFERENCES users(id)   ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 设备绑定：deviceId 为手机端生成的稳定标识（不硬编码密钥）
CREATE TABLE IF NOT EXISTS devices (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  device_id    VARCHAR(64) NOT NULL,             -- 客户端设备标识
  family_id    BIGINT UNSIGNED NULL,             -- NULL = 未绑定
  name         VARCHAR(64) NOT NULL DEFAULT '',
  created_by   BIGINT UNSIGNED NOT NULL,         -- 绑定操作人
  created_at   BIGINT NOT NULL,
  last_seen_at BIGINT NULL,                      -- 最近一次上报
  UNIQUE KEY uk_devices_device_id (device_id),
  KEY idx_devices_family (family_id),
  CONSTRAINT fk_devices_family  FOREIGN KEY (family_id)  REFERENCES families(id) ON DELETE SET NULL,
  CONSTRAINT fk_devices_creator FOREIGN KEY (created_by) REFERENCES users(id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 位置记录：event_id 客户端生成 UUID，唯一索引保证上传幂等
CREATE TABLE IF NOT EXISTS location_records (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  event_id        VARCHAR(64) NOT NULL,          -- 客户端幂等键
  batch_id        VARCHAR(64) NOT NULL,          -- 批次幂等键
  device_id       BIGINT UNSIGNED NOT NULL,
  family_id       BIGINT UNSIGNED NULL,
  latitude        DOUBLE NOT NULL,
  longitude       DOUBLE NOT NULL,
  accuracy_meters DOUBLE NULL,
  recorded_at     BIGINT NOT NULL,               -- 客户端采集时间
  received_at     BIGINT NOT NULL,               -- 服务端接收时间（与采集时间严格区分）
  is_cached       TINYINT(1) NOT NULL DEFAULT 0,
  source          VARCHAR(32) NOT NULL DEFAULT '',
  UNIQUE KEY uk_location_event (event_id),
  KEY idx_location_device_time (device_id, recorded_at),
  KEY idx_location_family_time (family_id, recorded_at),
  CONSTRAINT fk_location_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 上传批次：整批幂等（同 batch_id 重发直接返回已处理）
CREATE TABLE IF NOT EXISTS upload_batches (
  batch_id     VARCHAR(64) NOT NULL PRIMARY KEY,
  device_id    BIGINT UNSIGNED NOT NULL,
  record_count INT NOT NULL,
  received_at  BIGINT NOT NULL,
  CONSTRAINT fk_batch_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 设备状态（心跳：电量/充电）
CREATE TABLE IF NOT EXISTS device_status (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  device_id     BIGINT UNSIGNED NOT NULL,
  family_id     BIGINT UNSIGNED NULL,
  battery_level INT NOT NULL,
  is_charging   TINYINT(1) NOT NULL DEFAULT 0,
  recorded_at   BIGINT NOT NULL,                 -- 客户端采集时间
  received_at   BIGINT NOT NULL,                 -- 服务端接收时间
  KEY idx_status_device_time (device_id, recorded_at),
  CONSTRAINT fk_status_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 电子围栏（阶段五）：圆心 + 半径，服务端在位置上传后评估入围/出围
CREATE TABLE IF NOT EXISTS geofences (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  family_id   BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(64) NOT NULL,
  center_lat  DOUBLE NOT NULL,
  center_lng  DOUBLE NOT NULL,
  radius_m    DOUBLE NOT NULL,                   -- 半径（米）
  created_by  BIGINT UNSIGNED NOT NULL,          -- 创建操作人
  created_at  BIGINT NOT NULL,
  KEY idx_geofences_family (family_id),
  CONSTRAINT fk_geofences_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 围栏状态（每 设备×围栏 一行）：记录当前是否在内，仅状态翻转时产生告警（幂等核心）
CREATE TABLE IF NOT EXISTS geofence_state (
  geofence_id BIGINT UNSIGNED NOT NULL,
  device_id   BIGINT UNSIGNED NOT NULL,
  inside      TINYINT(1) NOT NULL,
  updated_at  BIGINT NOT NULL,
  PRIMARY KEY (geofence_id, device_id),
  CONSTRAINT fk_gs_fence  FOREIGN KEY (geofence_id) REFERENCES geofences(id) ON DELETE CASCADE,
  CONSTRAINT fk_gs_device FOREIGN KEY (device_id)   REFERENCES devices(id)   ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 告警（阶段三先落库 + 查询接口，生成策略在阶段五完善）
CREATE TABLE IF NOT EXISTS alerts (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  family_id   BIGINT UNSIGNED NOT NULL,
  device_id   BIGINT UNSIGNED NOT NULL,
  type        VARCHAR(32) NOT NULL,              -- low_battery / offline / geofence_enter / geofence_exit
  message     VARCHAR(255) NOT NULL DEFAULT '',
  created_at  BIGINT NOT NULL,
  resolved_at BIGINT NULL,
  KEY idx_alerts_family_time (family_id, created_at),
  CONSTRAINT fk_alerts_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE,
  CONSTRAINT fk_alerts_device FOREIGN KEY (device_id) REFERENCES devices(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
