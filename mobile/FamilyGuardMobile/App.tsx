import React, { useCallback, useEffect, useState } from 'react';
import { StatusBar } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { API_BASE } from './src/config';
import { NativeGuardian } from './src/native/GuardianNative';
import type { Nav, Route } from './src/nav';
import { AuthScreen } from './src/screens/AuthScreen';
import { FamilyScreen } from './src/screens/FamilyScreen';
import { GuardScreen } from './src/screens/GuardScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { ViewScreen } from './src/screens/ViewScreen';
import { restoreSession } from './src/session';

/**
 * 阶段四入口：极简栈导航（auth → home → family/view/guard）。
 * 冷启动先尝试恢复 token（/auth/me 校验），失败进入登录页。
 */
export default function App() {
  const [stack, setStack] = useState<Route[]>([{ name: 'auth' }]);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    // 把后端地址同步给原生层（周期守护 Worker 上传时读取）
    NativeGuardian.setStorage('fg_api_base', API_BASE).catch(() => {});
    (async () => {
      const ok = await restoreSession();
      if (alive) {
        setStack([{ name: ok ? 'home' : 'auth' }]);
        setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const nav: Nav = React.useMemo(
    () => ({
      current: stack[stack.length - 1],
      navigate: (route: Route) => setStack((s) => [...s, route]),
      goBack: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
      reset: (route: Route) => setStack([route]),
    }),
    [stack],
  );

  const onLoggedIn = useCallback(() => nav.reset({ name: 'home' }), [nav]);
  const onLoggedOut = useCallback(() => nav.reset({ name: 'auth' }), [nav]);

  if (!ready) {
    return (
      <SafeAreaProvider>
        <StatusBar barStyle="light-content" />
      </SafeAreaProvider>
    );
  }

  const route = stack[stack.length - 1];

  let screen: React.ReactNode;
  switch (route.name) {
    case 'auth':
      screen = <AuthScreen onLoggedIn={onLoggedIn} />;
      break;
    case 'home':
      screen = <HomeScreen nav={nav} onLoggedOut={onLoggedOut} />;
      break;
    case 'family':
      screen = <FamilyScreen nav={nav} familyId={route.familyId} />;
      break;
    case 'view':
      screen = <ViewScreen nav={nav} familyId={route.familyId} />;
      break;
    case 'guard':
      screen = <GuardScreen nav={nav} familyId={route.familyId} />;
      break;
    default:
      screen = <HomeScreen nav={nav} onLoggedOut={onLoggedOut} />;
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="light-content" />
      {screen}
    </SafeAreaProvider>
  );
}
