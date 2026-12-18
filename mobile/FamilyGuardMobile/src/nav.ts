/** 极简导航（无第三方导航依赖，避免额外原生依赖与构建风险） */

export type Route =
  | { name: 'auth' }
  | { name: 'home' }
  | { name: 'family'; familyId: number }
  | { name: 'view'; familyId: number }
  | { name: 'guard'; familyId: number };

export interface Nav {
  navigate(route: Route): void;
  goBack(): void;
  reset(route: Route): void;
  current: Route;
}
