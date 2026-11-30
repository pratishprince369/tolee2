"use client";

import { useSearchParams } from "next/navigation";
import { useState } from "react";

export default function AuthorizeClient() {
  const params = useSearchParams();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Bhunel sends these exact query params
  const appName = params?.get("app_name") || "Bhunel";
  const scope = params?.get("scope") || "read_write";
  const userId = params?.get("user_id") || "";
  const returnUrl = params?.get("return_url") || "";
  const callbackUrl = params?.get("callback_url") || "";

  async function approve() {
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/wc-auth/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          app_name: appName,
          scope,
          user_id: userId,
          return_url: returnUrl,
          callback_url: callbackUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.message || "Approve failed");

      // WooCommerce flow: redirect the USER to return_url with success=1
      // The KEYS themselves were already POSTed server-to-server to callback_url.
      if (returnUrl) {
        const sep = returnUrl.includes("?") ? "&" : "?";
        window.location.href = `${returnUrl}${sep}success=1&user_id=${encodeURIComponent(userId)}`;
      } else {
        alert("Connected to Tolee successfully.");
      }
    } catch (e: any) {
      setError(e?.message || "Approve failed. Please try again.");
      setLoading(false);
    }
  }

  function deny() {
    if (returnUrl) {
      const sep = returnUrl.includes("?") ? "&" : "?";
      window.location.href = `${returnUrl}${sep}success=0&user_id=${encodeURIComponent(userId)}`;
    }
  }

  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: "#f6f7f9", padding: 16 }}>
      <div style={{ background: "#fff", borderRadius: 16, padding: 32, maxWidth: 440, width: "100%", boxShadow: "0 10px 40px rgba(0,0,0,0.08)", textAlign: "center" }}>
        <div style={{ fontSize: 28, fontWeight: 800, color: "#0f766e" }}>Tolee</div>
        <p style={{ color: "#333", marginTop: 8, fontSize: 16 }}>
          <b>{appName}</b> wants to connect to your Tolee store
        </p>
        <div style={{ fontSize: 14, color: "#555", background: "#f6f7f9", padding: 16, borderRadius: 12, marginTop: 16, textAlign: "left", lineHeight: 1.6 }}>
          <div>Scope: <b>{scope === "read_write" ? "Read / Write" : scope}</b></div>
          <div>Store: <b>https://tolee.in</b></div>
          <div style={{ marginTop: 8, color: "#666", fontSize: 13 }}>
            This lets Bhunel push products to your Tolee Marketplace and sync orders.
          </div>
        </div>
        {error && <p style={{ color: "#dc2626", fontSize: 14, marginTop: 12 }}>{error}</p>}
        <button
          onClick={approve}
          disabled={loading}
          style={{ width: "100%", padding: 14, background: "#0d9488", color: "#fff", border: 0, borderRadius: 10, fontSize: 16, fontWeight: 700, cursor: loading ? "not-allowed" : "pointer", marginTop: 20 }}
        >
          {loading ? "Connecting…" : "Approve & Connect"}
        </button>
        <button
          onClick={deny}
          disabled={loading}
          style={{ width: "100%", padding: 12, background: "transparent", border: "1px solid #ddd", borderRadius: 10, fontSize: 14, cursor: "pointer", marginTop: 10, color: "#666" }}
        >
          Deny
        </button>
        <p style={{ fontSize: 12, color: "#999", marginTop: 16 }}>You can disconnect anytime from Bhunel → Sales Channels.</p>
      </div>
    </div>
  );
}
