import type { CatalogSnapshot, CatalogState, CatalogStore } from "./catalog-transaction";

/** Inject an existing Neon HTTP sql.query wrapper; no environment/connection access here. */
export type CatalogQuery = (text: string, params: unknown[]) => Promise<Record<string, unknown>[]>;

export function createPostgresCatalogStore(query: CatalogQuery): CatalogStore {
  return {
    async read(): Promise<CatalogSnapshot> {
      const rows = await query("SELECT revision::text AS revision, state FROM manga_catalog_experiment WHERE singleton = true", []);
      if (rows.length !== 1) throw new Error("Catalog not initialized; refusing to fall back to Drive");
      const row = rows[0];
      if (typeof row.revision !== "string" || !/^\d+$/.test(row.revision)) throw new Error("Invalid catalog revision");
      const state = row.state as CatalogState | undefined;
      if (!state || state.index?.version !== 1 || !Array.isArray(state.index.mangas) || !Array.isArray(state.retirements)
          || (state.uploads !== undefined && !Array.isArray(state.uploads))) {
        throw new Error("Invalid catalog state");
      }
      return { ...state, revision: row.revision };
    },
    async compareAndSwap(expectedRevision, next): Promise<boolean> {
      const rows = await query(
        "UPDATE manga_catalog_experiment SET revision = revision + 1, state = $2::jsonb WHERE singleton = true AND revision = $1::bigint RETURNING revision::text AS revision",
        [expectedRevision, JSON.stringify(next)],
      );
      return rows.length === 1;
    },
  };
}
