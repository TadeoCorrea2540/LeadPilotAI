// @vitest-environment happy-dom
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AgentMarkdown } from "@/features/agent/markdown";

describe("AgentMarkdown", () => {
  it("renders paragraphs, lists and bold", () => {
    const { container } = render(
      <AgentMarkdown
        text={"Start with these:\n- **Dana** (Northwind)\n- Ines\n\n1. first\n2. second"}
      />,
    );
    expect(container.querySelectorAll("ul > li")).toHaveLength(2);
    expect(container.querySelectorAll("ol > li")).toHaveLength(2);
    expect(container.querySelector("strong")?.textContent).toBe("Dana");
    expect(container.querySelector("p")?.textContent).toBe("Start with these:");
  });

  it("never turns model output into markup or links", () => {
    const { container } = render(
      <AgentMarkdown
        text={'<img src=x onerror="alert(1)"> [click](https://evil.example) <script>x</script>'}
      />,
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("<img src=x");
  });
});
