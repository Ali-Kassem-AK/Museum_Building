import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GuideSheet, Hint, InvitationSeal, StatusLine } from "../src/index.js";

describe("Phase 10 — New Quiet-Gallery Primitives (Hint, GuideSheet, InvitationSeal, StatusLine)", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders inline Hint as non-focus-stealing region with Got it and optional Hide all guides", () => {
    const onDismiss = vi.fn();
    const onHideAll = vi.fn();
    render(
      <Hint
        regionLabel="Guide"
        placardLabel="GUIDE · 01"
        text="Write a memory or two. A few lines are enough."
        dismissLabel="Got it"
        hideAllLabel="Hide all guides"
        imageSrc="./guide/step-story-en.webp"
        onDismiss={onDismiss}
        onHideAll={onHideAll}
        testId="creator-hint-story"
      />,
    );

    const region = screen.getByRole("region", { name: "Guide" });
    expect(region).toBeTruthy();
    expect(document.activeElement).not.toBe(region);

    fireEvent.click(screen.getByTestId("creator-hint-story-dismiss"));
    expect(onDismiss).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("hint-hide-all-btn"));
    expect(onHideAll).toHaveBeenCalledTimes(1);
  });

  it("renders InvitationSeal aria-hidden, skips on click, and keeps letter O LTR inside RTL", () => {
    const { container } = render(
      <div dir="rtl">
        <InvitationSeal animate testId="seal-rtl" />
      </div>,
    );
    const seal = screen.getByTestId("seal-rtl");
    expect(seal.getAttribute("aria-hidden")).toBe("true");
    expect(seal.getAttribute("data-animated")).toBe("true");

    const letter = container.querySelector(".om-seal-letter");
    expect(letter?.textContent).toBe("O");
    expect(letter?.getAttribute("dir")).toBe("ltr");

    fireEvent.click(seal);
    expect(seal.getAttribute("data-skipped")).toBe("true");
    expect(seal.getAttribute("data-animated")).toBe("false");
  });

  it("renders GuideSheet with items, feedback slot, and Show hints again reset button", () => {
    const onClose = vi.fn();
    const onReset = vi.fn();
    render(
      <GuideSheet
        open
        onClose={onClose}
        placardLabel="GUIDE"
        title="Guide"
        closeLabel="Close"
        items={[
          { id: "story", placardLabel: "GUIDE · 01", text: "Write a memory or two." },
          { id: "size", placardLabel: "GUIDE · 02", text: "More pictures means more rooms." },
        ]}
        resetLabel="Show hints again"
        onResetHints={onReset}
        feedbackSection={<div data-testid="fb-slot">Feedback prefs</div>}
      />,
    );

    expect(screen.getByTestId("guide-row-story")).toBeTruthy();
    expect(screen.getByTestId("guide-row-size")).toBeTruthy();
    expect(screen.getByTestId("fb-slot")).toBeTruthy();

    fireEvent.click(screen.getByTestId("guide-reset-hints-btn"));
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("renders StatusLine as polite live status region", () => {
    render(<StatusLine message="Undone" testId="status-line" />);
    const el = screen.getByTestId("status-line");
    expect(el.getAttribute("role")).toBe("status");
    expect(el.getAttribute("aria-live")).toBe("polite");
    expect(el.textContent).toBe("Undone");
  });
});
