// 서버 저장소 인터페이스. Supabase 구현과 시험용 메모리 구현이 같은 계약을 따른다.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CookSession, Recipe } from '../lib/types';

export interface RemoteRecipe {
  id: string;
  version: number;
  data: Recipe;
}
export interface RemoteSession {
  id: string;
  data: CookSession;
}

export interface Remote {
  insertRecipe(r: RemoteRecipe): Promise<'ok' | 'duplicate'>;
  /** expectedVersion과 서버 버전이 같을 때만 바꾼다. 바꿨으면 true */
  updateRecipe(r: RemoteRecipe, expectedVersion: number): Promise<boolean>;
  getRecipe(id: string): Promise<RemoteRecipe | null>;
  listRecipes(): Promise<RemoteRecipe[]>;
  insertSession(s: RemoteSession): Promise<'ok' | 'duplicate'>;
  getSession(id: string): Promise<RemoteSession | null>;
  listSessions(): Promise<RemoteSession[]>;
}

const DUPLICATE = '23505';

function check<T>(res: { data: T; error: { code?: string; message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

export function supabaseRemote(client: SupabaseClient, ownerId: string): Remote {
  const recipes = () => client.from('recipes');
  const sessions = () => client.from('cook_sessions');
  return {
    async insertRecipe(r) {
      const { error } = await recipes().insert({ owner_id: ownerId, id: r.id, version: r.version, data: r.data });
      if (error?.code === DUPLICATE) return 'duplicate';
      if (error) throw new Error(error.message);
      return 'ok';
    },
    async updateRecipe(r, expectedVersion) {
      const rows = check(
        await recipes()
          .update({ version: r.version, data: r.data, updated_at: new Date().toISOString() })
          .eq('owner_id', ownerId)
          .eq('id', r.id)
          .eq('version', expectedVersion)
          .select('id'),
      );
      return (rows ?? []).length === 1;
    },
    async getRecipe(id) {
      const row = check(await recipes().select('id, version, data').eq('owner_id', ownerId).eq('id', id).maybeSingle());
      return (row as RemoteRecipe | null) ?? null;
    },
    async listRecipes() {
      return (check(await recipes().select('id, version, data').eq('owner_id', ownerId)) ?? []) as RemoteRecipe[];
    },
    async insertSession(s) {
      const { error } = await sessions().insert({
        owner_id: ownerId,
        id: s.id,
        recipe_id: s.data.recipeId,
        completed_at: s.data.completedAt,
        data: s.data,
      });
      if (error?.code === DUPLICATE) return 'duplicate';
      if (error) throw new Error(error.message);
      return 'ok';
    },
    async getSession(id) {
      const row = check(await sessions().select('id, data').eq('owner_id', ownerId).eq('id', id).maybeSingle());
      return (row as RemoteSession | null) ?? null;
    },
    async listSessions() {
      return (check(await sessions().select('id, data').eq('owner_id', ownerId)) ?? []) as RemoteSession[];
    },
  };
}

export interface PublicRecipe extends RemoteRecipe {
  owner_id: string;
}

/** 로그인 없이 읽을 수 있는 공개 레시피(서버 규칙이 관리자 소유만 돌려준다) */
export async function listPublicRecipes(client: SupabaseClient): Promise<PublicRecipe[]> {
  return (check(await client.from('recipes').select('id, version, data, owner_id')) ?? []) as PublicRecipe[];
}

/** 시험용 메모리 서버 */
export function memoryRemote(): Remote & { recipes: Map<string, RemoteRecipe>; sessions: Map<string, RemoteSession>; offline: boolean } {
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
  const self = {
    recipes: new Map<string, RemoteRecipe>(),
    sessions: new Map<string, RemoteSession>(),
    offline: false,
    guard() {
      if (self.offline) throw new Error('네트워크 끊김');
    },
    async insertRecipe(r: RemoteRecipe) {
      self.guard();
      if (self.recipes.has(r.id)) return 'duplicate' as const;
      self.recipes.set(r.id, clone(r));
      return 'ok' as const;
    },
    async updateRecipe(r: RemoteRecipe, expectedVersion: number) {
      self.guard();
      const cur = self.recipes.get(r.id);
      if (!cur || cur.version !== expectedVersion) return false;
      self.recipes.set(r.id, clone(r));
      return true;
    },
    async getRecipe(id: string) {
      self.guard();
      return clone(self.recipes.get(id) ?? null);
    },
    async listRecipes() {
      self.guard();
      return clone([...self.recipes.values()]);
    },
    async insertSession(s: RemoteSession) {
      self.guard();
      if (self.sessions.has(s.id)) return 'duplicate' as const;
      self.sessions.set(s.id, clone(s));
      return 'ok' as const;
    },
    async getSession(id: string) {
      self.guard();
      return clone(self.sessions.get(id) ?? null);
    },
    async listSessions() {
      self.guard();
      return clone([...self.sessions.values()]);
    },
  };
  return self;
}
