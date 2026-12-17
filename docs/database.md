# 数据库设计（MySQL）

> 状态：**阶段三编写**。以下为按需求预规划的核心表，字段/索引/约束将在阶段三结合业务流程最终确定。

| 表 | 用途 |
|---|---|
| users | 用户账号（密码使用安全哈希，如 bcrypt/argon2） |
| families | 家庭信息 |
| family_members | 成员与角色（管理员 / 普通成员 / 只读成员） |
| devices | 设备信息 |
| device_bindings | 设备绑定关系（守护设备与家庭） |
| location_records | 历史位置（含 recorded_at 实际采集时间、received_at 服务器接收时间、批次/事件 ID 幂等去重） |
| device_status | 最新设备状态（电量、最后心跳、最后有效定位时间，与位置历史分表） |
| alert_records | 异常提醒（低电量、长时间失联等） |

约束原则：位置历史分页查询、家庭/设备/位置建索引、跨家庭数据隔离由服务端强制。
