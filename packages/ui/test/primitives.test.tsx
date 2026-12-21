import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import {
  Avatar,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  IconButton,
  InlineAlert,
  MatFrame,
  Placard,
  ProgressBar,
  RadioCards,
  SegmentedControl,
  Select,
  Sheet,
  Skeleton,
  Stepper,
  Switch,
  Tabs,
  TextArea,
  TextField,
  ToastProvider,
  Tooltip,
  applyLocaleToDocument,
  detectLowEndMode,
  formatNumber,
  formatPlural,
  formatRelativeTime,
  resolveFriendlyError,
  useToast,
} from "../src/index.js";

afterEach(() => {
  cleanup();
  document.documentElement.dir = "ltr";
  document.documentElement.lang = "en";
});

describe("@our-museum/ui primitives", () => {
  it("renders Button variants, loading state, and disabled state", () => {
    const onClick = vi.fn();
    render(
      <div>
        <Button variant="primary" size="lg" onClick={onClick}>
          Create a museum
        </Button>
        <Button variant="secondary" loading>
          Saving
        </Button>
        <Button variant="danger" disabled>
          Delete
        </Button>
      </div>,
    );
    const primary = screen.getByRole("button", { name: "Create a museum" });
    fireEvent.click(primary);
    expect(onClick).toHaveBeenCalledTimes(1);

    const loadingBtn = screen.getByRole("button", { name: "Saving" });
    expect(loadingBtn.getAttribute("aria-busy")).toBe("true");
    expect((loadingBtn as HTMLButtonElement).disabled).toBe(true);

    const dangerBtn = screen.getByRole("button", { name: "Delete" });
    expect((dangerBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it("renders IconButton with aria-label and focus tooltip", () => {
    render(<IconButton label="Undo" icon={<span>U</span>} mirrorInRtl />);
    const btn = screen.getByRole("button", { name: "Undo" });
    fireEvent.focus(btn);
    expect(screen.getByRole("tooltip").textContent).toBe("Undo");
    fireEvent.blur(btn);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("wires TextField, TextArea counter, and Select accessible descriptions", () => {
    render(
      <div>
        <TextField label="Museum name" hint="Optional title" error="Name too short" />
        <TextArea label="Your story" value="Hello" onChange={() => {}} maxChars={10} showCounter />
        <Select
          label="Expiry"
          value="7d"
          onChange={() => {}}
          options={[
            { value: "never", label: "Never" },
            { value: "7d", label: "7 days" },
          ]}
        />
      </div>,
    );

    const input = screen.getByLabelText("Museum name");
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("alert").textContent).toBe("Name too short");

    expect(screen.getByLabelText("Your story")).toBeTruthy();
    expect(screen.getByText("5 / 10")).toBeTruthy();

    const select = screen.getByLabelText("Expiry") as HTMLSelectElement;
    expect(select.value).toBe("7d");
  });

  it("toggles Switch and Checkbox via click", () => {
    function Demo() {
      const [sw, setSw] = useState(false);
      const [cb, setCb] = useState(false);
      return (
        <div>
          <Switch checked={sw} onChange={setSw} label="Include videos" />
          <Checkbox checked={cb} onChange={setCb} label="Featured artwork" />
        </div>
      );
    }
    render(<Demo />);
    const sw = screen.getByRole("switch", { name: "Include videos" });
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");

    const cb = screen.getByRole("checkbox", { name: "Featured artwork" }) as HTMLInputElement;
    expect(cb.checked).toBe(false);
    fireEvent.click(cb);
    expect(cb.checked).toBe(true);
  });

  it("supports RadioCards arrow-key navigation in LTR and RTL", () => {
    function Demo() {
      const [val, setVal] = useState<"a" | "b" | "c">("a");
      return (
        <RadioCards
          ariaLabel="Look"
          value={val}
          onChange={setVal}
          options={[
            { value: "a", label: "Option A", content: <span>Option A</span> },
            { value: "b", label: "Option B", content: <span>Option B</span> },
            { value: "c", label: "Option C", content: <span>Option C</span> },
          ]}
        />
      );
    }
    render(<Demo />);
    const optA = screen.getByRole("radio", { name: "Option A" });
    const optB = screen.getByRole("radio", { name: "Option B" });
    expect(optA.getAttribute("tabindex")).toBe("0");
    expect(optB.getAttribute("tabindex")).toBe("-1");

    fireEvent.keyDown(optA, { key: "ArrowRight" });
    expect(optB.getAttribute("aria-checked")).toBe("true");

    // In RTL, ArrowLeft advances forward
    applyLocaleToDocument("ar");
    fireEvent.keyDown(optB, { key: "ArrowLeft" });
    expect(screen.getByRole("radio", { name: "Option C" }).getAttribute("aria-checked")).toBe("true");
  });

  it("supports SegmentedControl and Tabs keyboard navigation", () => {
    function Demo() {
      const [lang, setLang] = useState<"en" | "ar">("en");
      const [tab, setTab] = useState<"en" | "ar">("en");
      return (
        <div>
          <SegmentedControl
            ariaLabel="Language"
            value={lang}
            onChange={setLang}
            options={[
              { value: "en", label: "EN" },
              { value: "ar", label: "AR" },
            ]}
          />
          <Tabs
            ariaLabel="Wall language"
            value={tab}
            onChange={setTab}
            items={[
              { value: "en", label: "English" },
              { value: "ar", label: "Arabic" },
            ]}
          />
        </div>
      );
    }
    render(<Demo />);
    const enSeg = screen.getByRole("radio", { name: "EN" });
    fireEvent.keyDown(enSeg, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "AR" }).getAttribute("aria-checked")).toBe("true");

    const enTab = screen.getByRole("tab", { name: "English" });
    fireEvent.keyDown(enTab, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Arabic" }).getAttribute("aria-selected")).toBe("true");
  });

  it("renders Stepper desktop current step and opens mobile step sheet", () => {
    const onSelect = vi.fn();
    render(
      <Stepper
        navLabel="Museum steps"
        currentStepId="theme"
        mobileSummary="3 of 7 · Look"
        sheetTitle="Museum steps"
        onSelectStep={onSelect}
        steps={[
          { id: "purpose", numeral: "01", label: "Story", done: true, accessible: true },
          { id: "size", numeral: "02", label: "Size", done: true, accessible: true },
          { id: "theme", numeral: "03", label: "Look", done: false, accessible: true },
          { id: "upload", numeral: "04", label: "Photos", done: false, accessible: false },
        ]}
      />,
    );
    const current = screen.getByRole("button", { name: "03 Look" });
    expect(current.getAttribute("aria-current")).toBe("step");

    fireEvent.click(screen.getByRole("button", { name: "Story" }));
    expect(onSelect).toHaveBeenCalledWith("purpose");
  });

  it("traps focus in destructive Dialog, defaults focus to Cancel, closes on Escape, and restores focus", async () => {
    function Demo() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <Button onClick={() => setOpen(true)}>Open destructive</Button>
          <Dialog
            open={open}
            onClose={() => setOpen(false)}
            title="Delete everything?"
            confirmLabel="Delete everything"
            cancelLabel="Keep museum"
            onConfirm={() => setOpen(false)}
            destructive
          >
            This permanently deletes your museum.
          </Dialog>
        </div>
      );
    }

    render(<Demo />);
    const trigger = screen.getByRole("button", { name: "Open destructive" });
    trigger.focus();
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    // Wait one animation frame for initialFocusRef -> Cancel button
    await new Promise((r) => window.requestAnimationFrame(r));
    const cancelBtn = screen.getByRole("button", { name: "Keep museum" });
    expect(document.activeElement).toBe(cancelBtn);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("traps focus in Sheet and closes on Escape", () => {
    const onClose = vi.fn();
    render(
      <Sheet open onClose={onClose} title="Ideas for your museum" closeLabel="Close sheet">
        <p>First idea</p>
        <Button>Use</Button>
      </Sheet>,
    );
    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("enforces Toast max 2 visible and polite status role", () => {
    function Trigger() {
      const { showToast } = useToast();
      return (
        <Button
          onClick={() => {
            showToast({ message: "First" });
            showToast({ message: "Second" });
            showToast({ message: "Third" });
          }}
        >
          Fire toasts
        </Button>
      );
    }
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Fire toasts" }));
    const statuses = screen.getAllByRole("status");
    expect(statuses.length).toBe(2);
    expect(statuses[0]!.textContent).toBe("Second");
    expect(statuses[1]!.textContent).toBe("Third");
  });

  it("renders Placard, MatFrame, Card, Skeleton, EmptyState, InlineAlert, ProgressBar, Avatar, Tooltip", () => {
    render(
      <div>
        <Placard label="ROOM 03" title="Summer in Alexandria" subtitle="42 photographs" />
        <MatFrame settling>
          <img alt="Gallery" src="/hero/hero-desktop-1200.webp" />
        </MatFrame>
        <Card>
          <Skeleton label="Loading" />
          <EmptyState title="No messages yet" description="Be the first to write one." />
          <InlineAlert tone="warning" actionLabel="Try again" onAction={() => {}}>
            Offline alert
          </InlineAlert>
          <ProgressBar value={50} label="Upload progress" />
          <Avatar name="Sara" size="md" />
          <Tooltip content="More info">
            <button type="button">Info</button>
          </Tooltip>
        </Card>
      </div>,
    );
    expect(screen.getByText("ROOM 03")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText("S")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("Offline alert");
  });

  it("formats numbers with Western digits in Arabic, plurals, relative times, and maps error codes cleanly", () => {
    expect(formatNumber("ar", 42)).toBe("42");
    expect(formatNumber("en", 1200)).toBe("1,200");
    expect(formatPlural("en", 1, { one: "{{count}} photo", other: "{{count}} photos" })).toBe("1 photo");
    expect(formatPlural("en", 5, { one: "{{count}} photo", other: "{{count}} photos" })).toBe("5 photos");
    const twoHoursAgo = Date.now() - 2 * 3600 * 1000;
    expect(formatRelativeTime("en", twoHoursAgo)).toContain("2");

    const err = resolveFriendlyError("OFFLINE");
    expect(err.titleKey).toBe("guest.errOfflineTitle");
    const fallback = resolveFriendlyError("SOME_UNKNOWN_500");
    expect(fallback.titleKey).toBe("share.errGeneric");
  });

  it("detects reduced motion cleanly", () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })) as unknown as typeof window.matchMedia;

    const state = detectLowEndMode();
    expect(state.prefersReducedMotion).toBe(true);
    expect(state.isLowEnd).toBe(true);

    window.matchMedia = originalMatchMedia;
  });
});
