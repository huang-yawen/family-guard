import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

/**
 * 地图占位组件（阶段四诚实占位）。
 *
 * 计划使用高德地图（AMap，GCJ-02 坐标系），但 **API Key 尚未申请**，
 * 按项目规则不伪造、不硬编码任何 Key，因此：
 *  - 当前展示坐标卡片（WGS-84 原始坐标，来自阶段三后端）；
 *  - 接入真实地图时：申请 Key → 引入 react-native-amap3d 或 WebView JS API →
 *    WGS-84 → GCJ-02 纠偏后展示（纠偏算法在接入时实现并单测）。
 */
export function MapPlaceholder(props: {
  latitude: number | null;
  longitude: number | null;
  accuracyMeters: number | null;
  recordedAt: number | null;
}) {
  const { latitude, longitude, accuracyMeters, recordedAt } = props;
  const hasFix = latitude != null && longitude != null;

  return (
    <View style={s.box}>
      <View style={s.grid}>
        {Array.from({ length: 5 }).map((_, i) => (
          <View key={`h${i}`} style={[s.lineH, { top: `${(i + 1) * 16.6}%` }]} />
        ))}
        {Array.from({ length: 5 }).map((_, i) => (
          <View key={`v${i}`} style={[s.lineV, { left: `${(i + 1) * 16.6}%` }]} />
        ))}
        {hasFix ? (
          <View style={s.pin}>
            <View style={s.pinDot} />
          </View>
        ) : null}
      </View>

      <View style={s.badge}>
        <Text style={s.badgeTitle}>{hasFix ? '最新位置' : '暂无位置'}</Text>
        <Text style={s.badgeText}>
          {hasFix
            ? `纬度 ${latitude!.toFixed(6)}\n经度 ${longitude!.toFixed(6)}`
            : '尚无采集记录（守护模式运行后出现）'}
        </Text>
        {hasFix && accuracyMeters != null ? (
          <Text style={s.badgeSub}>精度 ±{Math.round(accuracyMeters)}m</Text>
        ) : null}
        {recordedAt ? (
          <Text style={s.badgeSub}>采集时间 {new Date(recordedAt).toLocaleString()}</Text>
        ) : null}
      </View>

      <Text style={s.note}>
        地图待接入：高德地图 API Key 未申请（按规则不伪造 Key）。接入后展示 GCJ-02 坐标，
        当前显示为后端存储的 WGS-84 原始坐标。
      </Text>
    </View>
  );
}

const s = StyleSheet.create({
  box: {
    backgroundColor: '#132033',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    overflow: 'hidden',
    marginBottom: 12,
  },
  grid: { height: 190, width: '100%', backgroundColor: '#0d1a2b' },
  lineH: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: '#1e3a5f' },
  lineV: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: '#1e3a5f' },
  pin: {
    position: 'absolute',
    top: '44%',
    left: '48%',
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: 'rgba(37,99,235,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinDot: { width: 12, height: 12, borderRadius: 6, backgroundColor: '#3b82f6' },
  badge: { position: 'absolute', top: 10, left: 10, backgroundColor: 'rgba(15,23,42,0.85)', borderRadius: 8, padding: 8 },
  badgeTitle: { color: '#e2e8f0', fontSize: 12, fontWeight: '700', marginBottom: 2 },
  badgeText: { color: '#94a3b8', fontSize: 11, lineHeight: 15 },
  badgeSub: { color: '#64748b', fontSize: 10, marginTop: 2 },
  note: { color: '#64748b', fontSize: 11, padding: 10, lineHeight: 16 },
});
