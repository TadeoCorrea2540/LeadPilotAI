import { notFound } from "next/navigation";

/** Unknown URLs under /app keep the shell: this page only hands over to `not-found.tsx`. */
export default function MissingPage() {
  notFound();
}
