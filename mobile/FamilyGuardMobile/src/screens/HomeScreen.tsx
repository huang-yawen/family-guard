import React, { useCallback, useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { ApiError, request } from '../api/client';
import type { FamilyRole, MeResult, UserFamily } from '../api/types';
import { Button, Card, Empty, Field, Hint, Row, Screen } from '../components/ui';
import type { Nav } from '../nav';
import { getSession, logout } from '../session';

const ROLE_LABEL: Record<FamilyRole, string> = {
  admin: '管理员',
  member: '普通成员',
  viewer: '只读',
};

/** 首页：家庭列表 + 创建家庭 + 退出登录 */
export function HomeScreen(props: { nav: Nav; onLoggedOut: () => void }) {
  const [me, setMe] = useState<MeResult | null>(null);
  const [error, setError] = useState('');
  const [newFamily, setNewFamily] = useState('');
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const data = await request<MeResult>('/api/auth/me');
      setMe(data);
      setError('');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '加载失败');
    } finally {
      setLoaded(true);
    }
  }, []);

  React.useEffect(() => {
    refresh();
  }, [refresh]);

  async function createFamily() {
    if (!newFamily.trim()) {
      setError('请输入家庭名称');
      return;
    }
    setBusy(true);
    try {
      await request('/api/families', {
        method: 'POST',
        body: { name: newFamily.trim() },
      });
      setNewFamily('');
      await refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '创建失败');
    } finally {
      setBusy(false);
    }
  }

  async function doLogout() {
    await logout();
    props.onLoggedOut();
  }

  return (
    <Screen>
      <Row style={{ marginBottom: 12 }}>
        <Text style={{ color: '#f8fafc', fontSize: 20, fontWeight: '800' }}>
          你好，{me?.username ?? getSession()?.username ?? '...'}
        </Text>
        <Button title="退出" variant="ghost" onPress={doLogout} />
      </Row>

      {error ? <Hint text={error} tone="error" /> : null}

      <ScrollView showsVerticalScrollIndicator={false}>
        <Card title="我的家庭">
          {!loaded ? (
            <Hint text="加载中..." />
          ) : (me?.families ?? []).length === 0 ? (
            <Empty text="还没有家庭，先创建一个（创建者自动成为管理员）" />
          ) : (
            (me?.families ?? []).map((f: UserFamily) => (
              <View
                key={f.id}
                style={{
                  borderWidth: 1,
                  borderColor: '#334155',
                  borderRadius: 10,
                  padding: 12,
                  marginBottom: 8,
                }}
              >
                <Row>
                  <Text style={{ color: '#e2e8f0', fontSize: 15, fontWeight: '700' }}>
                    {f.name}
                  </Text>
                  <Text style={{ color: '#64748b', fontSize: 12 }}>{ROLE_LABEL[f.role]}</Text>
                </Row>
                <Row style={{ marginTop: 4 }}>
                  <Button
                    title="管理"
                    variant="ghost"
                    onPress={() => props.nav.navigate({ name: 'family', familyId: f.id })}
                  />
                  <Button
                    title="查看模式"
                    onPress={() => props.nav.navigate({ name: 'view', familyId: f.id })}
                  />
                  <Button
                    title="守护模式"
                    onPress={() => props.nav.navigate({ name: 'guard', familyId: f.id })}
                  />
                </Row>
              </View>
            ))
          )}
        </Card>

        <Card title="创建家庭">
          <Field
            label="家庭名称"
            value={newFamily}
            onChangeText={setNewFamily}
            placeholder="例如：我的家"
          />
          <Button title="创建" onPress={createFamily} loading={busy} />
          <Hint text="角色模型：管理员可管理成员/绑定设备；普通成员可上报位置；只读成员仅可查看（服务端强制校验）。" />
        </Card>
      </ScrollView>
    </Screen>
  );
}
