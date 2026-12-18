import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { ApiError } from '../api/client';
import { Button, Card, Field, Hint, Screen } from '../components/ui';
import { login, register } from '../session';

/** 登录 / 注册页 */
export function AuthScreen(props: { onLoggedIn: () => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  async function submit() {
    setError('');
    if (!username.trim() || !password) {
      setError('请输入用户名和密码');
      return;
    }
    if (mode === 'register') {
      if (password.length < 8) {
        setError('密码至少 8 位');
        return;
      }
      if (password !== confirm) {
        setError('两次输入的密码不一致');
        return;
      }
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(username.trim(), password);
      } else {
        await register(username.trim(), password);
      }
      props.onLoggedIn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : '未知错误');
    } finally {
      setLoading(false);
    }
  }

  return (
    <Screen>
      <View style={{ marginTop: 40, marginBottom: 20 }}>
        <Text style={{ color: '#f8fafc', fontSize: 26, fontWeight: '800' }}>家庭守护</Text>
        <Text style={{ color: '#94a3b8', fontSize: 13, marginTop: 6 }}>
          低功耗位置守护 · 守护模式采集，查看模式浏览
        </Text>
      </View>

      <Card title={mode === 'login' ? '登录' : '注册'}>
        <Field
          label="用户名"
          value={username}
          onChangeText={setUsername}
          placeholder="2-64 位字母/数字/下划线或中文"
        />
        <Field label="密码" value={password} onChangeText={setPassword} secure placeholder="至少 8 位" />
        {mode === 'register' && (
          <Field label="确认密码" value={confirm} onChangeText={setConfirm} secure />
        )}
        {error ? <Hint text={error} tone="error" /> : null}
        <Button
          title={mode === 'login' ? '登录' : '注册并登录'}
          onPress={submit}
          loading={loading}
        />
        <Button
          title={mode === 'login' ? '没有账号？去注册' : '已有账号？去登录'}
          variant="ghost"
          onPress={() => {
            setError('');
            setMode(mode === 'login' ? 'register' : 'login');
          }}
        />
      </Card>

      <Hint text="后端为阶段三 Node.js 服务（默认 http://10.0.2.2:8080，需先启动 server）" />
    </Screen>
  );
}
