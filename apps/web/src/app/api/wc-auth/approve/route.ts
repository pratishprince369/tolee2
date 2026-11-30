import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateConsumerKey, generateConsumerSecret, hashSecret } from "@/lib/woocommerce";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const appName = String(body.app_name || "Bhunel");
    const scope = String(body.scope || "read_write");
    const userId = String(body.user_id || "");
    const returnUrl = String(body.return_url || "");
    const callbackUrl = String(body.callback_url || "");

    if (!userId) {
      return Response.json({ message: "user_id is required" }, { status: 400 });
    }
    if (!callbackUrl) {
      return Response.json({ message: "callback_url is required — Bhunel must send it" }, { status: 400 });
    }

    // 1. Generate standard WooCommerce keys
    const consumerKey = generateConsumerKey();
    const consumerSecret = generateConsumerSecret();
    const keyId = String(Date.now()); // unique id for this key

    // 2. Save safely — store ONLY the hash of the secret
    await prisma.wooCommerceIntegration.create({
      data: {
        appName,
        scope,
        bhunelUserId: userId,
        consumerKey,
        consumerSecretHash: hashSecret(consumerSecret),
        keyId,
        returnUrl: returnUrl || null,
        callbackUrl,
      },
    });

    // 3. Callback to Bhunel (server-to-server). THIS is how Bhunel gets the keys.
    // WooCommerce spec: POST JSON { consumer_key, consumer_secret, key_id, user_id }
    let callbackOk = false;
    try {
      const cb = await fetch(callbackUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consumer_key: consumerKey,
          consumer_secret: consumerSecret,
          key_id: keyId,
          user_id: userId,
        }),
        signal: AbortSignal.timeout(10000),
      });
      callbackOk = cb.ok;
      if (!cb.ok) {
        const t = await cb.text().catch(() => "");
        console.error("Bhunel callback failed:", cb.status, t.slice(0, 500));
      }
    } catch (e) {
      console.error("Bhunel callback error:", e);
    }

    if (!callbackOk) {
      // Return key info so caller knows Tolee created it, even if Bhunel callback had networking issue
      return Response.json(
        { success: false, message: "Connected in Tolee DB, but Bhunel callback failed. Check callback_url is reachable from Tolee server.", key_id: keyId },
        { status: 502 }
      );
    }

    return Response.json({ success: true, return_url: returnUrl, user_id: userId, key_id: keyId });
  } catch (e: any) {
    console.error("wc-auth approve error:", e);
    return Response.json({ message: e?.message || "Approve failed" }, { status: 500 });
  }
}
