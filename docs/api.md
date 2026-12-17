# API 设计

> 状态：**阶段三编写**。以下为接口初步规划，可在不改变核心业务含义的前提下调整。

## 认证
- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`

## 家庭
- `POST /api/families`、`POST /api/families/join`、`GET /api/families`
- `GET /api/families/:id/members`

## 设备
- `POST /api/devices/bind`、`GET /api/devices`、`GET /api/devices/:id/status`

## 位置
- `POST /api/locations/batch`（批量上传，携带批次 ID 幂等去重）
- `GET /api/devices/:id/location/latest`
- `GET /api/devices/:id/locations`（分页）

## 状态 / 告警
- `POST /api/devices/:id/heartbeat`
- `GET /api/alerts`

## 通用要求
身份认证、家庭/设备权限校验（服务端）、入参校验、统一响应结构、统一错误处理、不泄露敏感信息。
