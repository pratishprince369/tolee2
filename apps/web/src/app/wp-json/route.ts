import { WC_VERSION, WP_VERSION } from "@/lib/woocommerce";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(
    {
      name: "Tolee",
      description: "Tolee – The Social Network for Communities, People & Businesses",
      url: "https://tolee.in",
      home: "https://tolee.in",
      gmt_offset: "5.5",
      timezone_string: "Asia/Kolkata",
      namespaces: ["wp/v2", "wc/v3", "wc-auth/v1"],
      authentication: [],
      routes: {
        "/": { namespace: "", methods: ["GET"], endpoints: [{ methods: ["GET"], args: {} }] },
        "/wp/v2": { namespace: "wp/v2", methods: ["GET"], endpoints: [{ methods: ["GET"], args: {} }] },
        "/wc/v3": { namespace: "wc/v3", methods: ["GET"], endpoints: [{ methods: ["GET"], args: {} }] },
        "/wc/v3/products": { namespace: "wc/v3", methods: ["GET", "POST"], endpoints: [{ methods: ["GET", "POST"], args: {} }] },
        "/wc/v3/system_status": { namespace: "wc/v3", methods: ["GET"], endpoints: [{ methods: ["GET"], args: {} }] },
      },
      _links: { self: [{ href: "https://tolee.in/wp-json" }] },
    },
    {
      headers: {
        "Content-Type": "application/json",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
      },
    }
  );
}

export async function OPTIONS() {
  return new Response(null, {
    status: 204,
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Authorization, Content-Type",
    },
  });
}
