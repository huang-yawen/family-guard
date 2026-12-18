import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { ApiError, request } from '../api/client';
import type { LocationPage } from '../api/types';
import { Button, Card, Field, Hint, Row, Screen } from '../components/ui';
import { isNativeAvailable, NativeGuardian, type NativeLocation } from '../native/GuardianNative';
import type { Nav } from '../nav';

/**
 * 守护模式：奶奶的手机视角（本机采集 + 周期上传）。
 *
 * - 绑定本机设备到当前家庭；
 * - 单次定位（复用阶段一/二缓存策略：15min 内且 ≤500m 直接复用，否则 30s 熔断主动定位）；
 * - 启动/停止周期守护（原生 WorkManager 调度，约 30 分钟一轮，非精确定时）；
 * - 手动上报一次位置到后端（幂等 event_id 由原生层生成）。
 */
export function GuardScreen(props: { nav: Nav; familyId: number }) {
  const [deviceId, setDeviceId] = useState('');
  const [loc, setLoc] = useState<NativeLocation | null>(null);
  const [battery, setBattery] = useState<{ level: number; isCharging: boolean } | null>(null);
  const [guard, setGuard] = useState<{ scheduled: number; lastRunAt: number | null; lastStatus: string | null } | null>(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [deviceName, setDeviceName] = useState('本机（RN）');

  const refresh = useCallback(async () => {
    try {
      const id = await NativeGuardian.getDeviceId();
      setDeviceId(id);
      const [b, g] = await Promise.all([NativeGuardian.getBattery(), NativeGuardian.getGuardStatus()]);
      setBattery(b);
      setGuard(g);
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '读取原生状态失败');
    }
  }, []);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  async function bind() {
    setBusy(true);
    setMsg('');
    try {
      const r = await request<{ deviceId: string; alreadyBound?: boolean }>(
        `/api/families/${props.familyId}/devices`,
        { method: 'POST', body: { deviceId, name: deviceName } },
      );
      setMsg(r.alreadyBound ? '设备已在本家庭（幂等成功）' : '绑定成功');
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : '绑定失败');
    } finally {
      setBusy(false);
    }
  }

  async function locate() {
    setBusy(true);
    setMsg('');
    try {
      const r = await NativeGuardian.getLocationOnce(30000);
      setLoc(r);
      setMsg(r.isCached ? '命中缓存（15 分钟内 & ≤500m，零功耗复用）' : '主动定位完成（单次，30s 熔断）');
    } catch (e) {
      setMsg((e as Error).message || '定位失败');
    } finally {
      setBusy(false);
    }
  }

  async function uploadOnce() {
    if (!loc) {
      setMsg('请先定位');
      return;
    }
    setBusy(true);
    setMsg('');
    try {
      // 单条上报：batchId/eventId 由原生 UUID 语义在 JS 侧生成（每次点击唯一）
      const batchId = `rn-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
      const r = await request<{ inserted: number; duplicated: boolean }>('/api/locations/batch', {
        method: 'POST',
        body: {
          deviceId,
          batchId,
          records: [
            {
              eventId: batchId,
              latitude: loc.latitude,
              longitude: loc.longitude,
              accuracyMeters: loc.accuracyMeters,
              recordedAt: loc.recordedAt,
              isCached: loc.isCached,
              source: loc.source,
            },
          ],
        },
      });
      setMsg(r.duplicated ? '服务端识别为重复批次（幂等）' : `上传成功 inserted=${r.inserted}`);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : '上传失败');
    } finally {
      setBusy(false);
    }
  }

  async function startGuard() {
    setBusy(true);
    try {
      const r = await NativeGuardian.startGuard(30);
      setMsg(r.message);
      await refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function stopGuard() {
    setBusy(true);
    try {
      const r = await NativeGuardian.stopGuard();
      setMsg(`已取消 ${r.cancelled} 个守护任务`);
      await refresh();
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Row style={{ marginBottom: 8 }}>
        <Button title="← 返回" variant="ghost" onPress={() => props.nav.goBack()} />
        <Text style={{ color: '#f8fafc', fontSize: 17, fontWeight: '800' }}>守护模式</Text>
        <ViewSpacer />
      </Row>

      {error ? <Hint text={error} tone="error" /> : null}
      {!isNativeAvailable() ? (
        <Hint text="原生模块未链接：定位/守护功能不可用（仅 UI 演示）" tone="warn" />
      ) : null}

      <ScrollView showsVerticalScrollIndicator={false}>
        <Card title="本机设备">
          <Field label="设备 ID（本地生成，无硬编码密钥）" value={deviceId} onChangeText={() => {}} />
          <Field label="备注名" value={deviceName} onChangeText={setDeviceName} />
          <Button title={`绑定到当前家庭（#${props.familyId}）`} onPress={bind} loading={busy} />
        </Card>

        <Card title="状态">
          <Row>
            <Text style={s.k}>电量</Text>
            <Text style={s.v}>
              {battery && battery.level >= 0
                ? `${battery.level}%${battery.isCharging ? '（充电中）' : ''}`
                : '读取中...'}
            </Text>
          </Row>
          <Row>
            <Text style={s.k}>守护任务</Text>
            <Text style={s.v}>
              {guard
                ? guard.scheduled > 0
                  ? `${guard.scheduled} 个已调度 · 上次 ${guard.lastStatus ?? '-'}${
                      guard.lastRunAt ? ` @ ${new Date(guard.lastRunAt).toLocaleTimeString()}` : ''
                    }`
                  : '未启动'
                : '...'}
            </Text>
          </Row>
        </Card>

        <Card title="定位与上报">
          <Button title="获取当前位置（缓存优先）" onPress={locate} loading={busy} />
          <Button title="上传一条位置到后端" onPress={uploadOnce} loading={busy} disabled={!loc} />
          {loc ? (
            <Hint
              text={`纬度 ${loc.latitude.toFixed(6)} · 经度 ${loc.longitude.toFixed(6)} · 精度 ${
                loc.accuracyMeters != null ? Math.round(loc.accuracyMeters) : '-'
              }m · ${loc.isCached ? '缓存' : '主动定位'} · ${loc.source}`}
            />
          ) : null}
        </Card>

        <Card title="周期守护（WorkManager）">
          <Button title="启动守护（约 30 分钟/轮）" onPress={startGuard} loading={busy} />
          <Button title="停止守护" variant="danger" onPress={stopGuard} loading={busy} />
          <Hint text="周期任务由 WorkManager 调度，系统 Doze 会影响实际间隔（明确非精确定时）；进程被杀后任务仍在，重启应用自动恢复。" />
        </Card>

        {msg ? <Hint text={msg} tone={msg.includes('失败') || msg.includes('超时') ? 'error' : 'info'} /> : null}
      </ScrollView>
    </Screen>
  );
}

function ViewSpacer() {
  return <Text style={{ width: 60 }} />;
}

const s = StyleSheet.create({
  k: { color: '#94a3b8', fontSize: 13 },
  v: { color: '#e2e8f0', fontSize: 13, maxWidth: '62%', textAlign: 'right' },
});
