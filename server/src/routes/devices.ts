import { Router } from 'express';
import { evaluateDeviceAlerts } from '../alerts';
import { nowMs, pool } from '../db';
import { HttpError, h, ok } from '../http';
import { requireAuth, requireFamilyRole } from '../middleware/auth';

export const devicesRouter = Router();

/**
 * POST /api/families/:familyId/devices  绑定设备（admin/member；viewer 只读不能绑定）
 */
devicesRouter.post(
  '/families/:familyId/devices',
  requireFamilyRole(['admin', 'member']),
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const deviceId = String(req.body?.deviceId ?? '').trim();
    const name = String(req.body?.name ?? '').trim();
    if (!deviceId || deviceId.length > 64) throw new HttpError(400, 'deviceId 需为 1-64 字');
    const [dup] = await pool.query('SELECT id, family_id FROM devices WHERE device_id = ?', [deviceId]);
    const existing = (dup as Array<{ id: number; family_id: number | null }>)[0];
    if (existing) {
      if (existing.family_id === familyId) {
        ok(res, { deviceId, alreadyBound: true }); // 幂等：重复绑定同一家庭直接成功
        return;
      }
      throw new HttpError(409, '该设备已绑定其他家庭');
    }
    const r = await pool.query(
      'INSERT INTO devices (device_id, family_id, name, created_by, created_at) VALUES (?,?,?,?,?)',
      [deviceId, familyId, name, req.user!.id, nowMs()],
    );
    ok(res, { deviceId, deviceRowId: Number((r[0] as unknown as { insertId: number }).insertId) }, 201);
  }),
);

/** GET /api/families/:familyId/devices  家庭设备列表 + 最新状态（成员可见） */
devicesRouter.get(
  '/families/:familyId/devices',
  requireFamilyRole(['viewer', 'member', 'admin']),
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const [rows] = await pool.query(
      `SELECT d.id, d.device_id, d.name, d.last_seen_at,
              s.battery_level, s.is_charging, s.recorded_at AS status_recorded_at
       FROM devices d
       LEFT JOIN device_status s ON s.id = (
         SELECT id FROM device_status WHERE device_id = d.id ORDER BY recorded_at DESC, id DESC LIMIT 1
       )
       WHERE d.family_id = ? ORDER BY d.id`,
      [familyId],
    );
    ok(res, rows);
  }),
);

/**
 * POST /api/devices/:deviceId/status  设备心跳（电量/充电），viewer 不能上报
 * 路径不带 familyId，权限基于「设备已绑定的家庭」判定。
 */
devicesRouter.post(
  '/devices/:deviceId/status',
  requireAuth,
  h(async (req, res) => {
    const { batteryLevel, isCharging, recordedAt } = req.body ?? {};
    if (typeof batteryLevel !== 'number' || batteryLevel < 0 || batteryLevel > 100) {
      throw new HttpError(400, 'batteryLevel 需为 0-100');
    }
    const device = await requireWritableDevice(String(req.params.deviceId), req.user!.id);
    await pool.query(
      `INSERT INTO device_status (device_id, family_id, battery_level, is_charging, recorded_at, received_at)
       VALUES (?,?,?,?,?,?)`,
      [
        device.id,
        device.family_id,
        Math.round(batteryLevel),
        isCharging ? 1 : 0,
        Number(recordedAt) || nowMs(),
        nowMs(),
      ],
    );
    await pool.query('UPDATE devices SET last_seen_at = ? WHERE id = ?', [nowMs(), device.id]);
    // 心跳后评估告警（低电量即时开/关）；失败不影响心跳本身
    evaluateDeviceAlerts(device.id).catch((e) =>
      console.error('[alerts] after status failed:', e instanceof Error ? e.message : e),
    );
    ok(res, null, 201);
  }),
);

/** GET /api/devices/:deviceId/status  最近 N 条状态（成员可见） */
devicesRouter.get(
  '/devices/:deviceId/status',
  requireAuth,
  h(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 20, 1), 100);
    const device = await readableDevice(String(req.params.deviceId), req.user!.id);
    const [rows] = await pool.query(
      `SELECT battery_level, is_charging, recorded_at, received_at
       FROM device_status WHERE device_id = ? ORDER BY recorded_at DESC, id DESC LIMIT ?`,
      [device.id, limit],
    );
    ok(res, rows);
  }),
);

interface DeviceRow {
  id: number;
  device_id: string;
  family_id: number | null;
}

/** 校验设备存在、已绑定，且调用者在绑定家庭中；写操作要求 admin/member */
async function requireWritableDevice(deviceKey: string, userId: number): Promise<DeviceRow> {
  const device = await loadDevice(deviceKey);
  if (!device.family_id) throw new HttpError(409, '设备尚未绑定家庭');
  const role = await roleInFamily(userId, device.family_id);
  if (!role) throw new HttpError(403, '您不是该设备所属家庭的成员');
  if (role === 'viewer') throw new HttpError(403, '只读角色不能上报设备状态');
  return device;
}

/** 读取设备：调用者须为绑定家庭的成员（viewer 可读） */
async function readableDevice(deviceKey: string, userId: number): Promise<DeviceRow> {
  const device = await loadDevice(deviceKey);
  if (!device.family_id) throw new HttpError(409, '设备尚未绑定家庭');
  const role = await roleInFamily(userId, device.family_id);
  if (!role) throw new HttpError(403, '您不是该设备所属家庭的成员');
  return device;
}

async function loadDevice(deviceKey: string): Promise<DeviceRow> {
  const key = /^\d+$/.test(deviceKey) ? Number(deviceKey) : deviceKey;
  const [rows] = await pool.query(
    'SELECT id, device_id, family_id FROM devices WHERE id = ? OR device_id = ?',
    [key, deviceKey],
  );
  const device = (rows as DeviceRow[])[0];
  if (!device) throw new HttpError(404, '设备不存在');
  return device;
}

async function roleInFamily(userId: number, familyId: number): Promise<string | null> {
  const [rows] = await pool.query(
    'SELECT role FROM family_members WHERE family_id = ? AND user_id = ?',
    [familyId, userId],
  );
  return ((rows as Array<{ role: string }>)[0]?.role as string) ?? null;
}
