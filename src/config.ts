// Supabase 연결 정보. 공개해도 되는 값(Project URL, publishable key)만 둔다.
// 빌드 시 VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY 로 바꿀 수 있다.
export const SUPABASE_URL: string = import.meta.env.VITE_SUPABASE_URL ?? 'https://ezrxicatlrfetirjqqrv.supabase.co';
export const SUPABASE_KEY: string =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_BrzaAGNShLpyzUGdVxJL5w_idTKe008';
export const SYNC_ENABLED = Boolean(SUPABASE_URL && SUPABASE_KEY);
