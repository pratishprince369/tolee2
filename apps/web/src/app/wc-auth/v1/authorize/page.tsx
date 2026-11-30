import { Suspense } from "react";
import AuthorizeClient from "./AuthorizeClient";

// Force dynamic: Bhunel passes ?app_name=&scope=&user_id=&return_url=&callback_url=
export const dynamic = "force-dynamic";

export default function AuthorizePage() {
  return (
    <Suspense fallback={<div style={{ padding: 40, textAlign: "center", color: "#666" }}>Loading Tolee Store Integration…</div>}>
      <AuthorizeClient />
    </Suspense>
  );
}
