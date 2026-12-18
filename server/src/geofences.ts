import { nowMs, pool } from './db';

/**
 * 电子围栏评估（阶段五）。
 *
 * 设计：
 * - 围栏 = 圆心 + 半径（米），服务端在位置上传成功后评估（客户端不做围栏判断，规则集中）；
 * - 幂等核心是 geofence_state（每 设备×围栏 一行）：只有「内↔外」状态翻转才产生告警，
 *   重复上传同一位置不会刷屏；告警为事件型（geofence_enter / geofence_exit，落库不覆盖）；
 * - 距离用 Haversine 公式（WGS-84 球面近似，米级精度对围栏半径足够；
 *   地图接入后若坐标系为 GCJ-02 需先纠偏——见 README 遗留问题）；
 * - 评估失败只记日志，绝不影响上传主流程。
 */

const EARTH_RADIUS_M = 6371000;

/** Haversine 球面距离（米） */
export function distanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(a));
}

interface GeofenceRow {
  id: number;
  name: string;
  center_lat: number;
  center_lng: number;
  radius_m: number;
}

/**
 * 用最新坐标评估设备所属家庭的全部围栏：
 * 状态翻转 → 写 geofence_state + 插入事件告警；未翻转 → 只刷新 updated_at。
 */
export async function evaluateGeofences(
  deviceRowId: number,
  latitude: number,
  longitude: number,
): Promise<void> {
  const [dev] = await pool.query(
    'SELECT id, family_id FROM devices WHERE id = ?',
    [deviceRowId],
  );
  const device = (dev as Array<{ id: number; family_id: number | null }>)[0];
  if (!device || device.family_id == null) return;

  const [fenceRows] = await pool.query(
    'SELECT id, name, center_lat, center_lng, radius_m FROM geofences WHERE family_id = ?',
    [device.family_id],
  );
  const fences = fenceRows as GeofenceRow[];
  if (fences.length === 0) return;

  const [stateRows] = await pool.query(
    'SELECT geofence_id, inside FROM geofence_state WHERE device_id = ?',
    [deviceRowId],
  );
  const prevState = new Map<number, boolean>(
    (stateRows as Array<{ geofence_id: number; inside: number }>).map((r) => [
      r.geofence_id,
      r.inside === 1,
    ]),
  );

  const now = nowMs();
  for (const f of fences) {
    const inside = distanceMeters(latitude, longitude, f.center_lat, f.center_lng) <= f.radius_m;
    const prev = prevState.get(f.id);

    if (prev === undefined) {
      // 首次见到该 设备×围栏：记录基线状态，不产生告警（避免绑定即误报）
      await pool.query(
        'INSERT INTO geofence_state (geofence_id, device_id, inside, updated_at) VALUES (?,?,?,?)',
        [f.id, deviceRowId, inside ? 1 : 0, now],
      );
      continue;
    }

    if (prev === inside) {
      await pool.query(
        'UPDATE geofence_state SET updated_at = ? WHERE geofence_id = ? AND device_id = ?',
        [now, f.id, deviceRowId],
      );
      continue;
    }

    // 状态翻转：先更新状态（幂等闸门），再插事件告警
    await pool.query(
      'UPDATE geofence_state SET inside = ?, updated_at = ? WHERE geofence_id = ? AND device_id = ?',
      [inside ? 1 : 0, now, f.id, deviceRowId],
    );
    const type = inside ? 'geofence_enter' : 'geofence_exit';
    const message = inside
      ? `进入围栏「${f.name}」`
      : `离开围栏「${f.name}」（半径 ${Math.round(f.radius_m)}m）`;
    await pool.query(
      'INSERT INTO alerts (family_id, device_id, type, message, created_at, resolved_at) VALUES (?,?,?,?,?,NULL)',
      [device.family_id, deviceRowId, type, message.slice(0, 255), now],
    );
    console.log(`[geofence] device=${deviceRowId} ${type} fence=${f.id}(${f.name})`);
  }
}
