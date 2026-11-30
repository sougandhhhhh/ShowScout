type D1Database = any;

export interface Env {
  DB?: D1Database;
  INGESTION_API_KEY?: string;
  TMDB_API_KEY?: string;
  ADMIN_SECRET?: string;
  ALLOWED_ORIGINS?: string;
}
