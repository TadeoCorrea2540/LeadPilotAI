import { Fragment } from "react";

/**
 * An email address that wraps after "@" and before each dot of the domain,
 * instead of in the middle of a word. Pair it with `break-words`.
 */
export function EmailText({ value }: { value: string }) {
  const at = value.lastIndexOf("@");
  if (at < 0) return <>{value}</>;
  const [host, ...rest] = value.slice(at + 1).split(".");
  return (
    <>
      {value.slice(0, at + 1)}
      <wbr />
      {host}
      {rest.map((part, i) => (
        <Fragment key={i}>
          <wbr />.{part}
        </Fragment>
      ))}
    </>
  );
}
