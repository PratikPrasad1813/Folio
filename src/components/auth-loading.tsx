import { LoaderCircle } from "lucide-react";
import { Logo } from "@/components/ui";

/**
 * Shown the moment someone opens Sign in or Sign up, while the page checks whether they are already
 * signed in. It lets the browser switch screens straight away instead of waiting on the server.
 */
export function AuthLoading({ label }: { label: string }) {
  return (
    <main
      role="status"
      aria-live="polite"
      style={{ minHeight: "100dvh", display: "grid", placeItems: "center", background: "var(--background)", color: "var(--text)" }}
    >
      <div style={{ display: "grid", justifyItems: "center", gap: 18 }}>
        <Logo />
        <span style={{ display: "inline-flex", alignItems: "center", gap: 9, fontSize: 14, color: "var(--muted)" }}>
          <LoaderCircle size={16} className="spin" aria-hidden="true" />
          {label}
        </span>
      </div>
    </main>
  );
}
