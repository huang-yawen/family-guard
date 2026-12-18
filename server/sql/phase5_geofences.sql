-- 阶段五迁移：电子围栏（对已存在的库执行一次；新库直接跑 sql/schema.sql 即含这些表）
-- 执行方式见 scripts/migrate.mts（幂等：CREATE TABLE IF NOT EXISTS）

CREATE TABLE IF NOT EXISTS geofences (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  family_id   BIGINT UNSIGNED NOT NULL,
  name        VARCHAR(64) NOT NULL,
  center_lat  DOUBLE NOT NULL,
  center_lng  DOUBLE NOT NULL,
  radius_m    DOUBLE NOT NULL,
  created_by  BIGINT UNSIGNED NOT NULL,
  created_at  BIGINT NOT NULL,
  KEY idx_geofences_family (family_id),
  CONSTRAINT fk_geofences_family FOREIGN KEY (family_id) REFERENCES families(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS geofence_state (
  geofence_id BIGINT UNSIGNED NOT NULL,
  device_id   BIGINT UNSIGNED NOT NULL,
  inside      TINYINT(1) NOT NULL,
  updated_at  BIGINT NOT NULL,
  PRIMARY KEY (geofence_id, device_id),
  CONSTRAINT fk_gs_fence  FOREIGN KEY (geofence_id) REFERENCES geofences(id) ON DELETE CASCADE,
  CONSTRAINT fk_gs_device FOREIGN KEY (device_id)   REFERENCES devices(id)   ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
