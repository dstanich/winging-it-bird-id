// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DailyPreviewCollage } from "@/components/daily-preview-collage";
import type { DailyPreviewItem } from "@/lib/daily-preview";

afterEach(cleanup);

const sampleItems: DailyPreviewItem[] = [
  { kind: "video", src: "/downloads/2026/12/28/1.jpg", label: "Northern Cardinal" },
  { kind: "audio", src: "/downloads/species/cyanocitta_cristata.jpg", label: "Blue Jay" },
  { kind: "video", src: "/downloads/2026/12/28/2.jpg", label: "House Sparrow" },
  { kind: "video", src: "/downloads/2026/12/28/3.jpg", label: "American Goldfinch" },
];

describe("DailyPreviewCollage", () => {
  it("renders nothing when items is empty", () => {
    const { container } = render(<DailyPreviewCollage items={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it("renders a single full-frame image with Art pending and preview labels", () => {
    const { container } = render(<DailyPreviewCollage items={sampleItems.slice(0, 1)} />);
    const grid = container.querySelector(".grid")!;
    expect(grid).toHaveClass("grid-cols-1", "grid-rows-1");

    const img = screen.getByRole("img", { name: "Preview photo of Northern Cardinal" });
    expect(img).toHaveAttribute("src", "/downloads/2026/12/28/1.jpg");
    expect(img).toHaveAttribute("title", "Northern Cardinal");

    expect(screen.getByText("Art pending")).toBeInTheDocument();
    expect(screen.getByText("Live preview")).toBeInTheDocument();
    expect(screen.getByText(/View feed/)).toBeInTheDocument();
  });

  it("renders a 2-column split for two items", () => {
    const { container } = render(<DailyPreviewCollage items={sampleItems.slice(0, 2)} />);
    const grid = container.querySelector(".grid")!;
    expect(grid).toHaveClass("grid-cols-2", "grid-rows-1");

    expect(screen.getByRole("img", { name: "Preview photo of Northern Cardinal" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Species illustration for Blue Jay" })).toBeInTheDocument();
  });

  it("renders a tall left tile and two stacked right tiles for three items", () => {
    const { container } = render(<DailyPreviewCollage items={sampleItems.slice(0, 3)} />);
    const grid = container.querySelector(".grid")!;
    expect(grid).toHaveClass("grid-cols-2", "grid-rows-2");
    expect(grid.children).toHaveLength(3);
    expect(grid.children[0]).toHaveClass("row-span-2");
    expect(grid.children[1]).not.toHaveClass("row-span-2");
  });

  it("renders a 2x2 grid capped at four items", () => {
    const extra: DailyPreviewItem[] = [
      ...sampleItems,
      { kind: "video", src: "/downloads/2026/12/28/4.jpg", label: "Mourning Dove" },
    ];
    const { container } = render(<DailyPreviewCollage items={extra} />);
    const grid = container.querySelector(".grid")!;
    expect(grid).toHaveClass("grid-cols-2", "grid-rows-2");
    expect(screen.getAllByRole("img")).toHaveLength(4);
    expect(screen.queryByAltText(/Mourning Dove/)).not.toBeInTheDocument();
  });
});
