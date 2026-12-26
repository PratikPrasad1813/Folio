import { NotFoundScreen } from "@/components/not-found-screen";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";

export const metadata = NOT_FOUND_METADATA;

/** Shown for every address Folio does not have. */
export default function NotFound() {
  return <NotFoundScreen />;
}
