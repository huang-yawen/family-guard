import { nowMs, pool } from './db';

/**
 * 告警生成规则（阶段五）。
 *
 * 规则（阈值全部来自环境变量，代码零硬编码业务参数以外的魔数）：
 * - low_battery：最新状态电量 ≤ ALERT_LOW_BATTERY_PCT 且未在充电 → 开告警；
 *   电量回升超过阈值或恢复充电 → 关闭（resolved_at）。
 * - offline：设备 last_seen_at 距今 > ALERT_OFFLINE_MIN 分钟 → 开告警；
 *   一旦有新上报（位置/心跳会刷新 last_seen_at）→ 关闭。
 *
 * 幂等：同一 (device, type) 同时只允许一条未关闭告警——重复评估不会刷屏。
 * 所有评估失败只记录日志，绝不影响主流程（上传/心跳接口的可用性优先）。
 */

export const ALERT_THRESHOLDS = {
  /** 低电量阈值（%），默认 20，可由 .env 覆盖 */
  lowBatteryPct: Number(process.env.ALERT_LOW_BATTERY_PCT ?? 20),
  /** 失联阈值（分钟），默认 30，可由 .env 覆盖 */
  offlineMinutes: Number(process.env.ALERT_OFFLINE_MIN ?? 30),
};

type AlertType = 'low_battery' | 'offline';

/** 单设备评估：开/关该设备的全部告警类型 */
export async function evaluateDeviceAlerts(deviceRowId: number): Promise<void> {
  const [dev] = await pool.query(
    'SELECT id, family_id, last_seen_at FROM devices WHERE id = ?',
    [deviceRowId],
  );
  const device = (dev as Array<{ id: number; family_id: number | null; last_seen_at: number | null }>)[0];
  if (!device || device.family_id == null) return; // 未绑定家庭的设备不产生告警

  const [st] = await pool.query(
    `SELECT battery_level, is_charging, recorded_at FROM device_status
     WHERE device_id = ? ORDER BY recorded_at DESC, id DESC LIMIT 1`,
    [deviceRowId],
  );
  const latest = (st as Array<{ battery_level: number; is_charging: number; recorded_at: number }>)[0];

  const now = nowMs();

  // --- 低电量：需要有状态记录才评估 ---
  if (latest) {
    const low = latest.battery_level <= ALERT_THRESHOLDS.lowBatteryPct && latest.is_charging === 0;
    await syncAlert({
      familyId: device.family_id,
      deviceRowId: device.id,
      type: 'low_battery',
      shouldOpen: low,
      message: `电量仅 ${latest.battery_level}%（阈值 ${ALERT_THRESHOLDS.lowBatteryPct}%）`,
      now,
    });
  }

  // --- 失联：基于 last_seen_at（位置/心跳都会刷新它） ---
  if (device.last_seen_at != null) {
    const offlineMs = ALERT_THRESHOLDS.offlineMinutes * 60_000;
    const silentMs = now - device.last_seen_at;
    await syncAlert({
      familyId: device.family_id,
      deviceRowId: device.id,
      type: 'offline',
      shouldOpen: silentMs > offlineMs,
      message: `已 ${Math.round(silentMs / 60_000)} 分钟无上报（阈值 ${ALERT_THRESHOLDS.offlineMinutes} 分钟）`,
      now,
    });
  }
}

interface SyncArgs {
  familyId: number;
  deviceRowId: number;
  type: AlertType;
  shouldOpen: boolean;
  message: string;
  now: number;
}

/** 幂等开/关一条告警：同 (device,type) 未关闭告警最多一条 */
async function syncAlert(a: SyncArgs): Promise<void> {
  const [openRows] = await pool.query(
    `SELECT id FROM alerts
     WHERE device_id = ? AND type = ? AND resolved_at IS NULL
     ORDER BY id DESC LIMIT 1`,
    [a.deviceRowId, a.type],
  );
  const open = (openRows as Array<{ id: number }>)[0];

  if (a.shouldOpen) {
    if (open) return; // 已有未关闭告警，不重复插入
    await pool.query(
      'INSERT INTO alerts (family_id, device_id, type, message, created_at, resolved_at) VALUES (?,?,?,?,?,NULL)',
      [a.familyId, a.deviceRowId, a.type, a.message.slice(0, 255), a.now],
    );
  } else if (open) {
    await pool.query('UPDATE alerts SET resolved_at = ? WHERE id = ?', [a.now, open.id]);
  }
}

/**
 * 全量扫描（周期任务入口）：覆盖「设备彻底静默、无人触发评估」的失联场景。
 * 调用方（index.ts）负责定时；单轮异常不中断下一轮。
 */
export async function sweepAlerts(): Promise<number> {
  const [rows] = await pool.query(
    'SELECT id FROM devices WHERE family_id IS NOT NULL',
  );
  let evaluated = 0;
  for (const r of rows as Array<{ id: number }>) {
    try {
      await evaluateDeviceAlerts(r.id);
      evaluated++;
    } catch (e) {
      console.error('[alerts] evaluate failed device=', r.id, e instanceof Error ? e.message : e);
    }
  }
  return evaluated;
}
