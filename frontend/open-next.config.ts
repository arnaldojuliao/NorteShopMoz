import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

/**
 * Configuração do @opennextjs/cloudflare — modo sem R2 / sem Durable Objects.
 *
 * O incrementalCache usa os Workers Static Assets (somente leitura): as
 * páginas pré-geradas no build são servidas diretamente do bundle, sem R2 nem
 * Durable Objects e sem custos/ativação extra na conta Cloudflare.
 *
 * Trade-off: não há revalidação ISR automática em runtime (sitemap/páginas
 * pré-geradas só mudam num novo build/deploy). A API, Supabase e Upstash
 * continuam a servir os dados dinâmicos normalmente via proxy same-origin.
 *
 * Para ativar ISR/revalidação automática mais tarde: usar r2IncrementalCache +
 * doQueue (ver README) e adicionar os bindings R2/DO/migrations ao
 * wrangler.jsonc.
 */
export default defineCloudflareConfig({
  incrementalCache: staticAssetsIncrementalCache,
  enableCacheInterception: true,
});
