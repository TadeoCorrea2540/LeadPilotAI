/** Up to two initials for an avatar fallback. */
export function initialsOf(name: string | null | undefined): string {
  // For an email, use the part before the @ ("ana.lopez@…" → "AL").
  const local = (name ?? "").split("@")[0] ?? "";
  const parts = local
    .trim()
    .split(/[\s._-]+/)
    .filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]!.charAt(0);
  const second = parts.length > 1 ? parts[parts.length - 1]!.charAt(0) : "";
  return (first + second).toUpperCase();
}
