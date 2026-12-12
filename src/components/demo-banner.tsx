import Link from "next/link";
import { Sparkles } from "lucide-react";

/** Shown only inside a demo workspace: says it is sample data and offers a real account. */
export function DemoBanner() {
  return (
    <aside className="demo-banner" role="note" aria-label="You are in the demo workspace">
      <Sparkles size={14} aria-hidden="true" />
      <span><strong>Demo workspace.</strong> Sample data only, removed after 24 hours.</span>
      <Link href="/signup">Create a free account</Link>
    </aside>
  );
}
