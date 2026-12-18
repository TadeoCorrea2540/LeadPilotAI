import { Fragment } from "react";

/**
 * Renders the small Markdown subset the agent is told to use: paragraphs,
 * "- " and "1. " lists, and **bold**. Everything else is plain text; React
 * escapes it, so model output can never inject markup or links.
 */
export function AgentMarkdown({ text }: { text: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return (
    <div className="grid gap-2 text-sm leading-relaxed">
      {blocks.map((block, i) => (
        <Block key={i} text={block} />
      ))}
    </div>
  );
}

const BULLET = /^\s*[-*•]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;

function Block({ text }: { text: string }) {
  const lines = text.split("\n").filter((l) => l.trim());
  if (!lines.length) return null;

  // A paragraph may introduce a list on the following lines.
  const firstList = lines.findIndex((l) => BULLET.test(l) || NUMBERED.test(l));
  if (firstList < 0) return <p className="whitespace-pre-wrap">{inline(lines.join("\n"))}</p>;

  const intro = lines.slice(0, firstList);
  const items = lines.slice(firstList);
  const ordered = NUMBERED.test(items[0]!);
  const List = ordered ? "ol" : "ul";
  return (
    <div className="grid gap-1">
      {intro.length ? <p className="whitespace-pre-wrap">{inline(intro.join("\n"))}</p> : null}
      <List className={ordered ? "ml-5 list-decimal space-y-1" : "ml-5 list-disc space-y-1"}>
        {items.map((l, i) => (
          <li key={i}>{inline(l.replace(BULLET, "").replace(NUMBERED, ""))}</li>
        ))}
      </List>
    </div>
  );
}

function inline(text: string) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") && part.length > 4 ? (
      <strong key={i} className="font-semibold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}
