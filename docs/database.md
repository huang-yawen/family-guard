# Family Guardian 数据库设计（阶段三）

- DBMS：MySQL 9.x（utf8mb4 / InnoDB），库名 `family_guardian`
- 建表脚本：`server/sql/schema.sql`
- 时间约定：所有时间为 **BIGINT 毫秒时间戳**；
  `recorded_at` = 客户端采集时间，`received_at` = 服务端接收时间（严格区分）
- 凭据约定：数据库账号密码、JWT 密钥只存于 `.env`（已 gitignore），代码零硬编码密钥

## 表结构

### users 用户
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AI | |
| username | VARCHAR(64) UK | 登录名 |
| password_hash | VARCHAR(100) | bcrypt（cost 10），不存明文 |
| display_name | VARCHAR(64) | 昵称 |
| created_at | BIGINT | 服务端毫秒 |

### families 家庭
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AI | |
| name | VARCHAR(64) | 家庭名称 |
| created_by | BIGINT FK→users | 创建者（初始 admin） |
| created_at | BIGINT | |

### family_members 成员（三角色）
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AI | |
| family_id | BIGINT FK→families | CASCADE |
| user_id | BIGINT FK→users | CASCADE |
| role | ENUM('admin','member','viewer') | **服务端强制校验** |
| created_at | BIGINT | |
| | UK(family_id,user_id) | 一个家庭每个用户只有一条 |

### devices 设备绑定
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AI | |
| device_id | VARCHAR(64) UK | 客户端生成的稳定设备标识（无硬编码密钥） |
| family_id | BIGINT FK NULL | NULL=未绑定；绑定后 ON DELETE SET NULL |
| name | VARCHAR(64) | 备注名（如「奶奶的手机」） |
| created_by | BIGINT FK→users | 绑定操作人 |
| created_at / last_seen_at | BIGINT | 最近一次上报时间 |

### location_records 位置记录（幂等核心）
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AI | |
| event_id | VARCHAR(64) **UK** | 客户端每条记录的 UUID，**唯一索引 → 单条幂等**（INSERT IGNORE） |
| batch_id | VARCHAR(64) | 所属批次（关联 upload_batches） |
| device_id | BIGINT FK→devices | CASCADE |
| family_id | BIGINT | 冗余家庭 ID，便于按家庭查询 |
| latitude / longitude | DOUBLE | WGS-84（地图纠偏在阶段四） |
| accuracy_meters | DOUBLE NULL | 精度 |
| recorded_at | BIGINT | **客户端采集时间** |
| received_at | BIGINT | **服务端接收时间** |
| is_cached | TINYINT(1) | 是否缓存位置 |
| source | VARCHAR(32) | gps/network/fused... |
| | KEY(device_id, recorded_at) | 分页查询索引 |
| | KEY(family_id, recorded_at) | |

### upload_batches 上传批次（整批幂等）
| 字段 | 类型 | 说明 |
|---|---|---|
| batch_id | VARCHAR(64) **PK** | 客户端批次 UUID → 同批重发直接返回已处理 |
| device_id | BIGINT FK→devices | |
| record_count | INT | 本批条数 |
| received_at | BIGINT | |

### device_status 设备状态（心跳）
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AI | |
| device_id | BIGINT FK→devices | |
| family_id | BIGINT | |
| battery_level | INT | 0-100（接口层校验） |
| is_charging | TINYINT(1) | |
| recorded_at / received_at | BIGINT | 采集 / 接收时间分开 |

### alerts 告警
| 字段 | 类型 | 说明 |
|---|---|---|
| id | BIGINT PK AI | |
| family_id / device_id | BIGINT FK | CASCADE |
| type | VARCHAR(32) | low_battery / offline / geofence...（阶段五生成） |
| message | VARCHAR(255) | |
| created_at / resolved_at | BIGINT NULL | |

## 幂等与一致性设计

1. **整批幂等**：`upload_batches.batch_id` 主键，事务内先插入批次，冲突则整批返回 `duplicated`；
2. **单条幂等**：`location_records.event_id` 唯一索引 + `INSERT IGNORE`，`affectedRows` 即真实入库数；
3. **事务**：批次头 + 记录明细 + `last_seen_at` 更新在同一事务，失败全回滚；
4. **查询隔离**：所有读接口先校验用户在设备所属家庭中的角色，非成员一律 403。

## 本地开发账号（不入库）

- 服务账号：`family_guardian`（仅该库 ALL 权限），密码见 `server/.env`
- root 仅用于初始化建库，应用不使用 root 连接
