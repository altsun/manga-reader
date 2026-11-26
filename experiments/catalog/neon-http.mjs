import { neon } from "@neondatabase/serverless";

/** CatalogQuery adapter for the experiment. The caller supplies the URL explicitly. */
export function createNeonCatalogQuery(connectionString, { timeoutMs = 5000 } = {}) {
  const sql = neon(connectionString);
  return (text, params) => sql.query(text, params, {
    fetchOptions: { cache: "no-store", signal: AbortSignal.timeout(timeoutMs) },
  });
}
