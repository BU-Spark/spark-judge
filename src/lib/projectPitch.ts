/**
 * A short plain-text pitch from a Markdown project description, for cards
 * that link to the full page. Skips headings, takes the first paragraph with
 * real text, and drops Markdown syntax so cards never show raw `**` or link
 * targets.
 */
export function projectPitch(description: string | undefined, maxLength = 220): string {
  if (!description) return "";
  const paragraphs = description
    .replace(/\r\n?/g, "\n")
    .replace(/```[\s\S]*?```/g, "")
    // Headings such as "## Inspiration" label sections; they are not a pitch.
    .replace(/^\s{0,3}#{1,6}\s.*$/gm, "")
    .split(/\n\s*\n/)
    .map((paragraph) =>
      paragraph
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
        .replace(/<[^>]+>/g, "")
        .replace(/^\s{0,3}(>|[-*+]|\d+[.)])\s+/gm, "")
        .replace(/(\*\*|__|\*|_|`|~~)(.+?)\1/g, "$2")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter((paragraph) => /[\p{L}\p{N}]/u.test(paragraph));
  const first = paragraphs[0] ?? "";
  if (first.length <= maxLength) return first;
  const cut = first.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > maxLength * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:–—-]+$/, "")}…`;
}
