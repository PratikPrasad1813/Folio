import { AudioLines, Brain, FileText, Image as ImageIcon } from "lucide-react";
import type { ModelInfo } from "@/lib/folio-ai/model-info";

/** What a model can take, as small marks with names for screen readers. */
export function ModelBadges({ model, words = false }: { model: ModelInfo; words?: boolean }) {
  const badges = [
    model.images && { label: "Pictures", icon: ImageIcon },
    model.pdf && { label: "PDF", icon: FileText },
    model.audio && { label: "Sound", icon: AudioLines },
    model.thinking && { label: "Thinking levels", icon: Brain },
  ].filter(Boolean) as { label: string; icon: typeof Brain }[];
  if (!badges.length) return null;
  return (
    <span className="fa2-badges">
      {badges.map(({ label, icon: Icon }) => (
        <span className="fa2-badge" key={label} title={label}>
          <Icon size={words ? 12 : 13} aria-hidden="true" />
          <span className={words ? "" : "sr-only"}>{label}</span>
        </span>
      ))}
    </span>
  );
}
