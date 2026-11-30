import { prisma } from "@/lib/prisma";
import { parseWcAuth, hashSecret, timingSafeEqual, wcError, WC_VERSION, WP_VERSION } from "@/lib/woocommerce";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  // Bhunel calls this WITH the keys after connect to verify the store.
  // If no auth is sent, return a minimal public version (do NOT 403 with HTML).
  const auth = parseWcAuth(req);
  if (auth) {
    const row = await prisma.wooCommerceIntegration.findUnique({ where: { consumerKey: auth.consumerKey } });
    if (!row || !timingSafeEqual(row.consumerSecretHash, hashSecret(auth.consumerSecret))) {
      return wcError("woocommerce_rest_cannot_view", "Sorry, you cannot list resources.", 401);
    }
  }

  return Response.json({
    environment: {
      home_url: "https://tolee.in",
      site_url: "https://tolee.in",
      version: WP_VERSION,
      wc_version: WC_VERSION,
      log_directory: "/tmp/logs",
      log_directory_writable: true,
      wp_multisite: false,
      wp_memory_limit: 256,
      wp_debug_mode: false,
      wp_cron: true,
      language: "en_US",
      server_info: "Next.js",
      php_version: "8.2",
      mysql_version: "8.0",
      max_upload_size: 67108864,
      default_timezone: "Asia/Kolkata",
    },
    database: { wc_database_version: WC_VERSION, database_prefix: "wp_", maxmind_geoip_database: "" },
    active_plugins: [],
    theme: { name: "Tolee", version: "1.0.0" },
    settings: { api_enabled: true, force_ssl: true, currency: "INR", currency_symbol: "₹", currency_position: "left" },
    pages: [],
    post_type_counts: { product: 0 },
  }, {
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    }
  });
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    },
  });
}
