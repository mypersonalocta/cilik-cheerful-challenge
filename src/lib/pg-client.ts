import {
  pgGetSessionServerFn,
  pgQueryServerFn,
  pgRpcServerFn,
  pgSignInServerFn,
  pgSignOutServerFn,
  pgUpdateUserServerFn,
} from "./pg-bridge.functions";
import type { AuthSession, AuthUser, PgFilter, PgQuerySpec } from "@/server/pg-engine.server";

const STORAGE_KEY = "ujian_pg_session";

type AuthListener = (event: "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED", session: AuthSession | null) => void;
const authListeners = new Set<AuthListener>();

export function getStoredSession(): AuthSession | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthSession;
    if (!parsed?.access_token || !parsed?.user?.id) return null;
    if (parsed.expires_at && parsed.expires_at <= Math.floor(Date.now() / 1000)) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function setStoredSession(session: AuthSession | null): void {
  if (typeof window === "undefined") return;
  try {
    if (session) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function notifyAuthListeners(event: "SIGNED_IN" | "SIGNED_OUT" | "USER_UPDATED", session: AuthSession | null) {
  for (const listener of authListeners) {
    try {
      listener(event, session);
    } catch (e) {
      console.error("Auth listener error:", e);
    }
  }
}

export class PgQueryBuilder implements PromiseLike<{ data: any; error: any; count?: number | null }> {
  private spec: PgQuerySpec;
  private runner: (spec: PgQuerySpec) => Promise<{ data: any; error: any; count?: number | null }>;

  constructor(
    table: string,
    runner: (spec: PgQuerySpec) => Promise<{ data: any; error: any; count?: number | null }>,
  ) {
    this.spec = {
      table,
      action: "select",
      select: "*",
      filters: [],
      orders: [],
    };
    this.runner = runner;
  }

  select(columns = "*", opts?: { count?: "exact"; head?: boolean }): this {
    this.spec.select = columns;
    if (opts?.count) this.spec.count = opts.count;
    if (opts?.head !== undefined) this.spec.head = opts.head;
    return this;
  }

  insert(values: any): this {
    this.spec.action = "insert";
    this.spec.values = values;
    return this;
  }

  update(values: any): this {
    this.spec.action = "update";
    this.spec.values = values;
    return this;
  }

  upsert(values: any, opts?: { onConflict?: string }): this {
    this.spec.action = "upsert";
    this.spec.values = values;
    if (opts?.onConflict) this.spec.onConflict = opts.onConflict;
    return this;
  }

  delete(): this {
    this.spec.action = "delete";
    return this;
  }

  private addFilter(f: PgFilter): this {
    if (!this.spec.filters) this.spec.filters = [];
    this.spec.filters.push(f);
    return this;
  }

  eq(col: string, val: any): this {
    return this.addFilter({ op: "eq", col, val });
  }

  neq(col: string, val: any): this {
    return this.addFilter({ op: "neq", col, val });
  }

  gt(col: string, val: any): this {
    return this.addFilter({ op: "gt", col, val });
  }

  gte(col: string, val: any): this {
    return this.addFilter({ op: "gte", col, val });
  }

  lt(col: string, val: any): this {
    return this.addFilter({ op: "lt", col, val });
  }

  lte(col: string, val: any): this {
    return this.addFilter({ op: "lte", col, val });
  }

  ilike(col: string, val: string): this {
    return this.addFilter({ op: "ilike", col, val });
  }

  is(col: string, val: any): this {
    return this.addFilter({ op: "is", col, val });
  }

  in(col: string, val: any[]): this {
    return this.addFilter({ op: "in", col, val });
  }

  match(query: Record<string, any>): this {
    for (const [k, v] of Object.entries(query)) {
      this.eq(k, v);
    }
    return this;
  }

  order(col: string, opts?: { ascending?: boolean }): this {
    if (!this.spec.orders) this.spec.orders = [];
    this.spec.orders.push({ col, ascending: opts?.ascending !== false });
    return this;
  }

  limit(n: number): this {
    this.spec.limit = n;
    return this;
  }

  single(): this {
    this.spec.single = "single";
    return this;
  }

  maybeSingle(): this {
    this.spec.single = "maybeSingle";
    return this;
  }

  then<TResult1 = { data: any; error: any; count?: number | null }, TResult2 = never>(
    onfulfilled?:
      | ((value: { data: any; error: any; count?: number | null }) => TResult1 | PromiseLike<TResult1>)
      | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.runner(this.spec).then(onfulfilled, onrejected);
  }
}

class PgRealtimeChannel {
  private callbacks: Array<() => void> = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  on(_type: string, _filter: any, callback: (payload: any) => void): this {
    this.callbacks.push(() => callback({ eventType: "UPDATE", new: {}, old: {} }));
    return this;
  }

  subscribe(): this {
    if (typeof window !== "undefined" && this.callbacks.length > 0 && !this.timer) {
      this.timer = setInterval(() => {
        for (const cb of this.callbacks) {
          try {
            cb();
          } catch {
            // ignore
          }
        }
      }, 8000);
    }
    return this;
  }

  unsubscribe(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const supabase = {
  from(table: string) {
    return new PgQueryBuilder(table, async (spec) => {
      const token = getStoredSession()?.access_token ?? null;
      return pgQueryServerFn({ data: { spec, token } });
    });
  },

  async rpc(fnName: string, args?: Record<string, any>) {
    const token = getStoredSession()?.access_token ?? null;
    return pgRpcServerFn({ data: { fnName, args: args ?? {}, token } });
  },

  channel(_name: string) {
    return new PgRealtimeChannel();
  },

  removeChannel(ch: any) {
    if (ch && typeof ch.unsubscribe === "function") {
      ch.unsubscribe();
    }
  },

  storage: {
    from(_bucket: string) {
      return {
        async upload(_path: string, _file: any, _opts?: any) {
          // ImageUploader.tsx automatically falls back to compressed WebP DataURL
          return { data: null, error: { message: "Using local canvas compression" } };
        },
        getPublicUrl(_path: string) {
          return { data: { publicUrl: "" } };
        },
      };
    },
  },

  auth: {
    async signInWithPassword({ email, password }: { email: string; password: string }) {
      const res = await pgSignInServerFn({ data: { email, password } });
      if (res.data?.session) {
        setStoredSession(res.data.session);
        notifyAuthListeners("SIGNED_IN", res.data.session);
      }
      return res;
    },

    async signOut() {
      setStoredSession(null);
      await pgSignOutServerFn();
      notifyAuthListeners("SIGNED_OUT", null);
      return { error: null };
    },

    async getSession() {
      const local = getStoredSession();
      if (local) {
        return { data: { session: local }, error: null };
      }
      const res = await pgGetSessionServerFn({ data: { token: null } });
      if (res.data?.session) {
        setStoredSession(res.data.session);
      }
      return { data: { session: res.data?.session ?? null }, error: res.error };
    },

    async getUser(explicitToken?: string) {
      const local = getStoredSession();
      if (!explicitToken && local?.user) {
        return { data: { user: local.user }, error: null };
      }
      const res = await pgGetSessionServerFn({
        data: { token: explicitToken ?? local?.access_token ?? null },
      });
      if (res.data?.session && !explicitToken) {
        setStoredSession(res.data.session);
      }
      return { data: { user: (res.data?.user as AuthUser | null) ?? null }, error: res.error };
    },

    async updateUser({ password }: { password: string }) {
      const token = getStoredSession()?.access_token ?? null;
      const res = await pgUpdateUserServerFn({ data: { password, token } });
      return res;
    },

    onAuthStateChange(callback: AuthListener) {
      authListeners.add(callback);
      return {
        data: {
          subscription: {
            unsubscribe() {
              authListeners.delete(callback);
            },
          },
        },
      };
    },
  },
};
