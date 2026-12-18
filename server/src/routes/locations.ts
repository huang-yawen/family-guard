import { Router } from 'express';
import { evaluateDeviceAlerts } from '../alerts';
import { nowMs, pool } from '../db';
import { evaluateGeofences } from '../geofences';
import { HttpError, h, ok } from '../http';
import { requireAuth } from '../middleware/auth';

export const locationsRouter = Router();

interface IncomingRecord {
  eventId?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number | null;
  recordedAt?: number;
  isCached?: boolean;
  source?: string;
}

/**
 * POST /api/locations/batch  批量上传位置（admin/member 才能上报，viewer 只读被拒）
 * 幂等设计（双保险）：
 *  1) batchId 命中 upload_batches → 整批已处理，直接返回（不重复入库）；
 *  2) eventId 唯一索引 → 重复记录 INSERT IGNORE，返回真实入库数。
 * recordedAt（客户端采集）与 receivedAt（服务端接收）分开存储。
 */
locationsRouter.post(
  '/locations/batch',
  requireAuth,
  h(async (req, res) => {
    const { deviceId, batchId, records } = req.body ?? {};
    if (typeof deviceId !== 'string' || !deviceId) throw new HttpError(400, '缺少 deviceId');
    if (typeof batchId !== 'string' || !batchId) throw new HttpError(400, '缺少 batchId');
    if (!Array.isArray(records) || records.length === 0) {
      throw new HttpError(400, 'records 不能为空');
    }
    if (records.length > 500) throw new HttpError(400, '单批最多 500 条');

    const [devRows] = await pool.query(
      'SELECT id, family_id FROM devices WHERE device_id = ?',
      [deviceId],
    );
    const device = (devRows as Array<{ id: number; family_id: number | null }>)[0];
    if (!device) throw new HttpError(409, '设备未注册/未绑定');
    if (!device.family_id) throw new HttpError(409, '设备尚未绑定家庭');
    const role = await myRole(req.user!.id, device.family_id);
    if (!role) throw new HttpError(403, '您不是该设备所属家庭的成员');
    if (role === 'viewer') throw new HttpError(403, '只读角色不能上传位置');

    // 整批幂等：同 batchId 重发
    const [batchRows] = await pool.query('SELECT batch_id FROM upload_batches WHERE batch_id = ?', [
      batchId,
    ]);
    if ((batchRows as unknown[]).length > 0) {
      ok(res, { duplicated: true, inserted: 0, received: records.length });
      return;
    }

    const receivedAt = nowMs();
    let inserted = 0;
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(
        'INSERT INTO upload_batches (batch_id, device_id, record_count, received_at) VALUES (?,?,?,?)',
        [batchId, device.id, records.length, receivedAt],
      );
      for (const r of records as IncomingRecord[]) {
        validateRecord(r);
        const [result] = await conn.query(
          `INSERT IGNORE INTO location_records
           (event_id, batch_id, device_id, family_id, latitude, longitude,
            accuracy_meters, recorded_at, received_at, is_cached, source)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
          [
            r.eventId,
            batchId,
            device.id,
            device.family_id,
            r.latitude,
            r.longitude,
            r.accuracyMeters ?? null,
            Number(r.recordedAt) || receivedAt,
            receivedAt,
            r.isCached ? 1 : 0,
            String(r.source ?? ''),
          ],
        );
        inserted += (result as { affectedRows: number }).affectedRows;
      }
      await conn.query('UPDATE devices SET last_seen_at = ? WHERE id = ?', [receivedAt, device.id]);
      await conn.commit();
    } catch (e) {
      await conn.rollback();
      throw e;
    } finally {
      conn.release();
    }
    // 上报成功后评估告警（失联恢复即关闭）；失败不影响上传结果
    evaluateDeviceAlerts(device.id).catch((e) =>
      console.error('[alerts] after upload failed:', e instanceof Error ? e.message : e),
    );
    // 电子围栏：用本批最新采集的一条坐标评估（入围/出围事件）；失败同样不影响上传
    const latest = (records as IncomingRecord[])
      .slice()
      .sort((a, b) => (Number(b.recordedAt) || 0) - (Number(a.recordedAt) || 0))[0];
    if (latest && typeof latest.latitude === 'number' && typeof latest.longitude === 'number') {
      evaluateGeofences(device.id, latest.latitude, latest.longitude).catch((e) =>
        console.error('[geofence] after upload failed:', e instanceof Error ? e.message : e),
      );
    }
    ok(res, { duplicated: false, inserted, received: records.length }, 201);
  }),
);

/**
 * GET /api/devices/:deviceId/locations?before=<recordedAt>&limit=50  位置分页
 * 游标分页：按 recorded_at 倒序，before 传上一页最后一条的 recordedAt。
 */
locationsRouter.get(
  '/devices/:deviceId/locations',
  requireAuth,
  h(async (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const before = req.query.before ? Number(req.query.before) : null;
    if (req.query.before && !Number.isFinite(before)) throw new HttpError(400, 'before 需为毫秒时间戳');

    const [devRows] = await pool.query('SELECT id, family_id FROM devices WHERE device_id = ?', [
      String(req.params.deviceId),
    ]);
    const device = (devRows as Array<{ id: number; family_id: number | null }>)[0];
    if (!device) throw new HttpError(404, '设备不存在');
    if (!device.family_id) throw new HttpError(409, '设备尚未绑定家庭');
    const role = await myRole(req.user!.id, device.family_id);
    if (!role) throw new HttpError(403, '您不是该设备所属家庭的成员');

    const params: unknown[] = [device.id];
    let sql = `SELECT event_id, latitude, longitude, accuracy_meters,
                      recorded_at, received_at, is_cached, source
               FROM location_records WHERE device_id = ?`;
    if (before !== null && Number.isFinite(before)) {
      sql += ' AND recorded_at < ?';
      params.push(before);
    }
    sql += ' ORDER BY recorded_at DESC, id DESC LIMIT ?';
    params.push(limit);
    const [rows] = await pool.query(sql, params);
    const list = rows as Array<{ recorded_at: number }>;
    ok(res, {
      list,
      nextBefore: list.length === limit ? list[list.length - 1].recorded_at : null,
    });
  }),
);

/** GET /api/families/:familyId/alerts  告警列表（成员可见） */
locationsRouter.get(
  '/families/:familyId/alerts',
  requireAuth,
  h(async (req, res) => {
    const familyId = Number(req.params.familyId);
    const role = await myRole(req.user!.id, familyId);
    if (!role) throw new HttpError(403, '您不是该家庭成员');
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);
    const [rows] = await pool.query(
      `SELECT id, device_id, type, message, created_at, resolved_at
       FROM alerts WHERE family_id = ? ORDER BY created_at DESC LIMIT ?`,
      [familyId, limit],
    );
    ok(res, rows);
  }),
);

function validateRecord(r: IncomingRecord): void {
  if (typeof r.eventId !== 'string' || !r.eventId || r.eventId.length > 64) {
    throw new HttpError(400, '每条记录需有 eventId（幂等键）');
  }
  if (typeof r.latitude !== 'number' || r.latitude < -90 || r.latitude > 90) {
    throw new HttpError(400, 'latitude 无效');
  }
  if (typeof r.longitude !== 'number' || r.longitude < -180 || r.longitude > 180) {
    throw new HttpError(400, 'longitude 无效');
  }
  if (r.recordedAt !== undefined && typeof r.recordedAt !== 'number') {
    throw new HttpError(400, 'recordedAt 需为毫秒时间戳');
  }
}

async function myRole(userId: number, familyId: number): Promise<string | null> {
  const [rows] = await pool.query(
    'SELECT role FROM family_members WHERE family_id = ? AND user_id = ?',
    [familyId, userId],
  );
  return ((rows as Array<{ role: string }>)[0]?.role as string) ?? null;
}
