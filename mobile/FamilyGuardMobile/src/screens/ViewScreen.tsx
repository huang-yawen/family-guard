import React, { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ApiError, request } from '../api/client';
import type { AlertRow, DeviceRow, LocationPage, LocationRow } from '../api/types';
import { MapPlaceholder } from '../components/MapPlaceholder';
import { Button, Card, Empty, Hint, Row, Screen } from '../components/ui';
import type { Nav } from '../nav';

/**
 * 查看模式：家人视角。
 * 展示设备最新位置（地图占位）、电量状态、位置历史、告警列表。
 * 只读角色可查看，但任何写操作由服务端拒绝（前端不依赖隐藏按钮）。
 */
export function ViewScreen(props: { nav: Nav; familyId: number }) {
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [latest, setLatest] = useState<LocationRow | null>(null);
  const [history, setHistory] = useState<LocationRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const [dev, al] = await Promise.all([
        request<DeviceRow[]>(`/api/families/${props.familyId}/devices`),
        request<AlertRow[]>(`/api/families/${props.familyId}/alerts?limit=20`),
      ]);
      setDevices(dev);
      setAlerts(al);
      const devId = selected ?? dev[0]?.device_id ?? null;
      setSelected(devId);
      if (devId) {
        const page = await request<LocationPage>(
          `/api/devices/${devId}/locations?limit=10`,
        );
        setLatest(page.list[0] ?? null);
        setHistory(page.list.slice(1));
      } else {
        setLatest(null);
        setHistory([]);
      }
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '加载失败');
    } finally {
      setLoading(false);
      setLoaded(true);
    }
  }, [props.familyId, selected]);

  React.useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.familyId]);

  const dev = devices.find((d) => d.device_id === selected) ?? null;

  return (
    <Screen>
      <Row style={{ marginBottom: 8 }}>
        <Button title="← 返回" variant="ghost" onPress={() => props.nav.goBack()} />
        <Text style={{ color: '#f8fafc', fontSize: 17, fontWeight: '800' }}>查看模式</Text>
        <Button title="刷新" onPress={refresh} loading={loading} />
      </Row>

      {error ? <Hint text={error} tone="error" /> : null}
      {!loaded ? <Hint text="加载中..." /> : null}

      <ScrollView showsVerticalScrollIndicator={false}>
        <Card title="设备">
          {devices.length === 0 ? (
            <Empty text="该家庭还没有绑定设备（先在守护模式绑定本机）" />
          ) : (
            <Row style={{ flexWrap: 'wrap' }}>
              {devices.map((d) => (
                <Button
                  key={d.id}
                  title={`${d.name || d.device_id}（${d.battery_level ?? '-'}%）`}
                  variant={selected === d.device_id ? 'primary' : 'ghost'}
                  onPress={() => {
                    setSelected(d.device_id);
                    setError('');
                  }}
                />
              ))}
            </Row>
          )}
        </Card>

        {selected ? (
          <>
            <MapPlaceholder
              latitude={latest?.latitude ?? null}
              longitude={latest?.longitude ?? null}
              accuracyMeters={latest?.accuracy_meters ?? null}
              recordedAt={latest?.recorded_at ?? null}
            />

            <Card title="设备状态">
              <Row>
                <Text style={s.k}>电量</Text>
                <Text style={s.v}>
                  {dev?.battery_level != null
                    ? `${dev.battery_level}%${dev.is_charging ? '（充电中）' : ''}`
                    : '暂无'}
                </Text>
              </Row>
              <Row>
                <Text style={s.k}>最近上报</Text>
                <Text style={s.v}>
                  {dev?.last_seen_at ? new Date(dev.last_seen_at).toLocaleString() : '无'}
                </Text>
              </Row>
              <Row>
                <Text style={s.k}>坐标系</Text>
                <Text style={s.v}>WGS-84（地图接入后转 GCJ-02）</Text>
              </Row>
              {latest ? (
                <Row>
                  <Text style={s.k}>recorded / received</Text>
                  <Text style={s.v}>
                    {new Date(latest.recorded_at).toLocaleTimeString()} /{' '}
                    {new Date(latest.received_at).toLocaleTimeString()}
                  </Text>
                </Row>
              ) : null}
            </Card>

            <Card title={`位置历史（${history.length} 条）`}>
              {history.length === 0 ? (
                <Empty text="暂无更多历史" />
              ) : (
                history.map((r) => (
                  <Row key={r.event_id} style={{ paddingVertical: 5, borderBottomWidth: 1, borderColor: '#263449' }}>
                    <Text style={{ color: '#94a3b8', fontSize: 12 }}>
                      {new Date(r.recorded_at).toLocaleString()}
                    </Text>
                    <Text style={{ color: '#64748b', fontSize: 11 }}>
                      {r.latitude.toFixed(4)}, {r.longitude.toFixed(4)}
                      {r.is_cached ? ' · 缓存' : ''}
                    </Text>
                  </Row>
                ))
              )}
            </Card>
          </>
        ) : null}

        <Card title={`告警（${alerts.length}）`}>
          {alerts.length === 0 ? (
            <Empty text="暂无告警（生成规则在阶段五实现）" />
          ) : (
            alerts.map((a) => (
              <View key={a.id} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: '#263449' }}>
                <Row>
                  <Text style={{ color: '#e2e8f0', fontSize: 13 }}>{a.type}</Text>
                  <Text style={{ color: '#64748b', fontSize: 11 }}>
                    {new Date(a.created_at).toLocaleString()}
                  </Text>
                </Row>
                <Text style={{ color: '#94a3b8', fontSize: 12 }}>{a.message}</Text>
              </View>
            ))
          )}
        </Card>
      </ScrollView>
    </Screen>
  );
}

const s = StyleSheet.create({
  k: { color: '#94a3b8', fontSize: 13 },
  v: { color: '#e2e8f0', fontSize: 13, maxWidth: '62%', textAlign: 'right' },
});
