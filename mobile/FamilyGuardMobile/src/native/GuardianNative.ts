import { NativeModules, Platform } from 'react-native';

/**
 * 原生桥接（阶段四）。
 *
 * 复用阶段一/二的原生能力，通过一个轻量 NativeModule 暴露给 JS：
 *  - getDeviceId: 本地生成的稳定设备标识（对应阶段二 DeviceIdentity，无硬编码密钥）
 *  - getLocationOnce: 缓存优先单次定位（15min/≤500m 复用，否则主动定位 30s 熔断）
 *  - getBattery: 当前电量与充电状态
 *  - getStorage/setStorage: SharedPreferences 键值存取（保存登录 token）
 *
 * 若模块未链接（例如 JS-only 调试），返回 null/降级值，不抛异常导致界面崩溃。
 */

export interface NativeLocation {
  latitude: number;
  longitude: number;
  accuracyMeters: number | null;
  recordedAt: number;
  isCached: boolean;
  source: string;
}

interface GuardianNativeSpec {
  getDeviceId(): Promise<string>;
  getLocationOnce(timeoutMs?: number): Promise<NativeLocation>;
  getBattery(): Promise<{ level: number; isCharging: boolean }>;
  getStorage(key: string): Promise<string | null>;
  setStorage(key: string, value: string): Promise<void>;
  startGuard(intervalMinutes?: number): Promise<{ scheduled: boolean; message: string }>;
  stopGuard(): Promise<{ cancelled: number }>;
  getGuardStatus(): Promise<{ scheduled: number; lastRunAt: number | null; lastStatus: string | null }>;
}

const linked: GuardianNativeSpec | null =
  Platform.OS === 'android' && NativeModules.GuardianNative ? NativeModules.GuardianNative : null;

export function isNativeAvailable(): boolean {
  return linked !== null;
}

export const NativeGuardian: GuardianNativeSpec = {
  getDeviceId: async () => linked?.getDeviceId() ?? 'js-fallback-device',
  getLocationOnce: async (timeoutMs?: number) => {
    if (!linked) {
      throw new Error('原生定位模块未链接');
    }
    // RN 桥接要求参数确定存在，缺省时显式传默认值
    return linked.getLocationOnce(timeoutMs ?? 30000);
  },
  getBattery: async () => linked?.getBattery() ?? { level: -1, isCharging: false },
  getStorage: async (key: string) => linked?.getStorage(key) ?? null,
  setStorage: async (key: string, value: string) => {
    await linked?.setStorage(key, value);
  },
  startGuard: async (intervalMinutes?: number) =>
    linked?.startGuard(intervalMinutes ?? 30) ?? { scheduled: false, message: '原生模块未链接' },
  stopGuard: async () => linked?.stopGuard() ?? { cancelled: 0 },
  getGuardStatus: async () =>
    linked?.getGuardStatus() ?? { scheduled: 0, lastRunAt: null, lastStatus: null },
};
