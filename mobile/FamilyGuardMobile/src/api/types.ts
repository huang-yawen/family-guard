/** 后端统一响应结构（见 docs/api.md） */
export interface ApiOk<T> {
  code: 0;
  message: 'ok';
  data: T;
}

export interface ApiErr {
  code: number;
  message: string;
  data: null;
}

export type ApiResponse<T> = ApiOk<T> | ApiErr;

export type FamilyRole = 'admin' | 'member' | 'viewer';

export interface UserFamily {
  id: number;
  name: string;
  role: FamilyRole;
}

export interface AuthResult {
  userId: number;
  token: string;
}

export interface MeResult {
  id: number;
  username: string;
  families: UserFamily[];
}

export interface FamilyMember {
  id: number;
  username: string;
  display_name: string;
  role: FamilyRole;
}

export interface FamilyDetail {
  id: number;
  name: string;
  created_by: number;
  myRole: FamilyRole;
  members: FamilyMember[];
}

export interface DeviceRow {
  id: number;
  device_id: string;
  name: string;
  last_seen_at: number | null;
  battery_level: number | null;
  is_charging: number | null;
  status_recorded_at: number | null;
}

export interface StatusRow {
  battery_level: number;
  is_charging: number;
  recorded_at: number;
  received_at: number;
}

export interface LocationRow {
  event_id: string;
  latitude: number;
  longitude: number;
  accuracy_meters: number | null;
  recorded_at: number;
  received_at: number;
  is_cached: number;
  source: string;
}

export interface LocationPage {
  list: LocationRow[];
  nextBefore: number | null;
}

export interface AlertRow {
  id: number;
  device_id: number;
  type: string;
  message: string;
  created_at: number;
  resolved_at: number | null;
}
