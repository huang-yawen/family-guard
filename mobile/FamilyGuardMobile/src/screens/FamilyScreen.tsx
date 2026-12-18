import React, { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { ApiError, request } from '../api/client';
import type { DeviceRow, FamilyDetail, FamilyRole } from '../api/types';
import { Button, Card, Empty, Field, Hint, Row, Screen } from '../components/ui';
import { NativeGuardian } from '../native/GuardianNative';
import type { Nav } from '../nav';

const ROLE_LABEL: Record<FamilyRole, string> = {
  admin: '管理员',
  member: '普通成员',
  viewer: '只读',
};

/** 家庭管理页：成员管理（仅 admin）、设备绑定、入口按钮 */
export function FamilyScreen(props: { nav: Nav; familyId: number }) {
  const [detail, setDetail] = useState<FamilyDetail | null>(null);
  const [devices, setDevices] = useState<DeviceRow[]>([]);
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const [addUsername, setAddUsername] = useState('');
  const [addRole, setAddRole] = useState<FamilyRole>('member');
  const [busy, setBusy] = useState(false);
  const [bindMsg, setBindMsg] = useState('');

  const refresh = useCallback(async () => {
    try {
      const [d, dev] = await Promise.all([
        request<FamilyDetail>(`/api/families/${props.familyId}`),
        request<DeviceRow[]>(`/api/families/${props.familyId}/devices`),
      ]);
      setDetail(d);
      setDevices(dev);
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '加载失败');
    } finally {
      setLoaded(true);
    }
  }, [props.familyId]);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  const isAdmin = detail?.myRole === 'admin';
  const canReport = detail?.myRole === 'admin' || detail?.myRole === 'member';

  async function addMember() {
    if (!addUsername.trim()) {
      setError('请输入要添加的用户名（对方需已注册）');
      return;
    }
    setBusy(true);
    try {
      await request(`/api/families/${props.familyId}/members`, {
        method: 'POST',
        body: { username: addUsername.trim(), role: addRole },
      });
      setAddUsername('');
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '添加失败');
    } finally {
      setBusy(false);
    }
  }

  async function removeMember(userId: number) {
    setBusy(true);
    try {
      await request(`/api/families/${props.familyId}/members/${userId}`, { method: 'DELETE' });
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '移除失败');
    } finally {
      setBusy(false);
    }
  }

  async function bindThisDevice() {
    setBindMsg('');
    try {
      const deviceId = await NativeGuardian.getDeviceId();
      const r = await request<{ deviceId: string; alreadyBound?: boolean }>(
        `/api/families/${props.familyId}/devices`,
        { method: 'POST', body: { deviceId, name: '本机（RN）' } },
      );
      setBindMsg(r.alreadyBound ? `设备已绑定本家庭：${deviceId}` : `绑定成功：${deviceId}`);
      await refresh();
    } catch (e) {
      setBindMsg(e instanceof ApiError ? e.message : '绑定失败');
    }
  }

  if (!loaded && !detail) {
    return (
      <Screen>
        <Hint text="加载中..." />
      </Screen>
    );
  }

  return (
    <Screen>
      <Row style={{ marginBottom: 8 }}>
        <Button title="← 返回" variant="ghost" onPress={() => props.nav.goBack()} />
        <Text style={{ color: '#f8fafc', fontSize: 17, fontWeight: '800' }}>
          {detail?.name ?? '家庭'}
        </Text>
        <View style={{ width: 70 }} />
      </Row>

      {error ? <Hint text={error} tone="error" /> : null}

      <ScrollView showsVerticalScrollIndicator={false}>
        <Card title={`成员（${detail?.members.length ?? 0}）`}>
          {(detail?.members ?? []).map((m) => (
            <Row key={m.id} style={{ paddingVertical: 6, borderBottomWidth: 1, borderColor: '#263449' }}>
              <View>
                <Text style={{ color: '#e2e8f0', fontSize: 14 }}>{m.username}</Text>
                <Text style={{ color: '#64748b', fontSize: 11 }}>{ROLE_LABEL[m.role]}</Text>
              </View>
              {isAdmin && m.id !== detail?.created_by && (
                <Button title="移除" variant="danger" onPress={() => removeMember(m.id)} />
              )}
            </Row>
          ))}

          {isAdmin ? (
            <View style={{ marginTop: 8 }}>
              <Field
                label="添加成员（用户名）"
                value={addUsername}
                onChangeText={setAddUsername}
                placeholder="对方需已注册"
              />
              <Row>
                {(['admin', 'member', 'viewer'] as FamilyRole[]).map((r) => (
                  <Button
                    key={r}
                    title={ROLE_LABEL[r]}
                    variant={addRole === r ? 'primary' : 'ghost'}
                    onPress={() => setAddRole(r)}
                  />
                ))}
              </Row>
              <Button title="添加" onPress={addMember} loading={busy} />
            </View>
          ) : (
            <Hint text="仅管理员可添加/移除成员（服务端强制校验）" />
          )}
        </Card>

        <Card title={`设备（${devices.length}）`}>
          {devices.length === 0 ? (
            <Empty text="还没有绑定设备" />
          ) : (
            devices.map((d) => (
              <View
                key={d.id}
                style={{
                  borderWidth: 1,
                  borderColor: '#334155',
                  borderRadius: 10,
                  padding: 12,
                  marginBottom: 8,
                }}
              >
                <Row>
                  <Text style={{ color: '#e2e8f0', fontSize: 14, fontWeight: '600' }}>
                    {d.name || d.device_id}
                  </Text>
                  <Text style={{ color: '#94a3b8', fontSize: 12 }}>
                    {d.battery_level != null ? `电量 ${d.battery_level}%${d.is_charging ? '⚡' : ''}` : '暂无状态'}
                  </Text>
                </Row>
                <Text style={{ color: '#64748b', fontSize: 11, marginTop: 4 }}>
                  ID: {d.device_id}
                  {d.last_seen_at ? ` · 上报 ${new Date(d.last_seen_at).toLocaleString()}` : ''}
                </Text>
              </View>
            ))
          )}

          {canReport ? (
            <>
              <Button title="绑定本机为守护设备" onPress={bindThisDevice} loading={busy} />
              {bindMsg ? <Hint text={bindMsg} tone={bindMsg.includes('失败') || bindMsg.includes('4') ? 'error' : 'info'} /> : null}
            </>
          ) : (
            <Hint text="只读角色不能绑定设备" />
          )}
        </Card>

        <Card title="下一步">
          <Button
            title="进入查看模式"
            onPress={() => props.nav.navigate({ name: 'view', familyId: props.familyId })}
          />
          <Button
            title="进入守护模式（本机采集上传）"
            onPress={() => props.nav.navigate({ name: 'guard', familyId: props.familyId })}
          />
        </Card>
      </ScrollView>
    </Screen>
  );
}
