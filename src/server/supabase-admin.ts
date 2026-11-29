import { PgQueryBuilder } from "@/lib/pg-client";
import {
  executePgQuery,
  executePgRpc,
  getAuthFromRequest,
  verifyJwtToken,
} from "@/server/pg-engine.server";

/**
 * PostgreSQL-backed drop-in replacement untuk getSupabaseAdmin() (Server Side).
 */
export function getSupabaseAdmin() {
  return {
    from(table: string) {
      return new PgQueryBuilder(table, (spec) => executePgQuery(spec));
    },

    async rpc(fnName: string, args?: Record<string, any>) {
      return executePgRpc(fnName, args ?? {});
    },

    auth: {
      async getUser(token?: string) {
        const verified = token ? verifyJwtToken(token) : getAuthFromRequest();
        if (!verified) {
          return { data: { user: null }, error: { message: "Token tidak valid." } };
        }
        return { data: { user: verified.user }, error: null };
      },

      admin: {
        async createUser(params: {
          email: string;
          password?: string;
          email_confirm?: boolean;
          user_metadata?: Record<string, any>;
        }) {
          const res = await executePgRpc("admin_create_user", {
            p_email: params.email,
            p_password: params.password || "isbalms",
            p_full_name: params.user_metadata?.["full_name"] || params.email,
            p_role: params.user_metadata?.["role"] || "guru",
          });
          if (res.error) {
            return { data: { user: null }, error: res.error };
          }
          return {
            data: {
              user: {
                id: res.data,
                email: params.email,
                user_metadata: params.user_metadata ?? {},
              },
            },
            error: null,
          };
        },

        async deleteUser(userId: string) {
          const res = await executePgRpc("admin_delete_user", { p_user_id: userId });
          return { data: null, error: res.error };
        },
      },
    },
  };
}
