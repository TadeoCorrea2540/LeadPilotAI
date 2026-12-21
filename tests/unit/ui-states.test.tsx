// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import AppError from "@/app/app/error";
import RootError from "@/app/error";
import { EmailText } from "@/components/email-text";

afterEach(() => {
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("error pages", () => {
  it.each([
    ["app shell", AppError],
    ["root", RootError],
  ])("%s: explains, shows the reference and retries the load", (_name, ErrorPage) => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const retry = vi.fn();
    const error = Object.assign(new Error("secret detail"), { digest: "abc123" });
    render(<ErrorPage error={error} retry={retry} />);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/abc123/)).toBeTruthy();
    expect(screen.queryByText(/secret detail/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe("loading skeletons", () => {
  it("are announced: a labeled busy block needs a role", () => {
    const files = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".tsx"))
      .map((f) => join("src", f));
    const tags = files.flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/<div\b[^>]*aria-label=["{`]+Loading[^>]*>/g)].map(
        ([tag]) => ({ file, tag }),
      ),
    );
    expect(tags.length).toBeGreaterThan(5);
    expect(tags.filter(({ tag }) => !tag.includes('role="status"'))).toEqual([]);
  });
});

describe("EmailText", () => {
  it("keeps the address intact and offers breaks at @ and dots", () => {
    const { container } = render(<EmailText value="ana.ruiz@mail.acme.example" />);
    expect(container.textContent).toBe("ana.ruiz@mail.acme.example");
    expect(container.querySelectorAll("wbr")).toHaveLength(3);
  });
});
