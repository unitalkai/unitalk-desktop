// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router";
import { expect, it, vi } from "vitest";

import { ModelPickerDialog } from "./ModelPickerDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("rereads a warming catalog without losing the user's selection", async () => {
  vi.useFakeTimers();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const provider = { name: "Unitalk", slug: "unitalk", authenticated: true };
  const loader = vi.fn()
    .mockResolvedValueOnce({
      provider: "unitalk", model: "alpha-one",
      providers: [{ ...provider, models: ["alpha-one"], catalog_pending: true }],
    })
    .mockResolvedValue({
      provider: "unitalk", model: "alpha-one",
      providers: [{ ...provider, models: ["alpha-one", "beta-two"] }],
    });
  const onApply = vi.fn();

  try {
    await act(async () => {
      root.render(<MemoryRouter><ModelPickerDialog loader={loader} onApply={onApply} onClose={() => {}} /></MemoryRouter>);
    });
    const first = Array.from(document.querySelectorAll("span")).find((el) => el.textContent === "alpha-one");
    expect(first).toBeDefined();
    await act(async () => { first!.dispatchEvent(new MouseEvent("click", { bubbles: true })); });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });

    expect(document.body.textContent).toContain("beta-two");
    expect(loader).toHaveBeenCalledTimes(2);
    const confirm = Array.from(document.querySelectorAll("button")).find((el) => el.textContent?.includes("Switch"));
    expect(confirm?.disabled).toBe(false);
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.useRealTimers();
  }
});

it("does not let an older background read replace a manual refresh", async () => {
  vi.useFakeTimers();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const provider = { name: "Unitalk", slug: "unitalk", authenticated: true };
  let resolveOld!: (value: unknown) => void;
  const oldRead = new Promise((resolve) => { resolveOld = resolve; });
  const loader = vi.fn()
    .mockResolvedValueOnce({
      provider: "unitalk", model: "alpha",
      providers: [{ ...provider, models: ["alpha"], catalog_pending: true }],
    })
    .mockReturnValueOnce(oldRead)
    .mockResolvedValueOnce({
      provider: "unitalk", model: "alpha",
      providers: [{ ...provider, models: ["alpha", "fresh-model"] }],
    });

  try {
    await act(async () => {
      root.render(<MemoryRouter><ModelPickerDialog loader={loader} onApply={vi.fn()} onClose={() => {}} /></MemoryRouter>);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    const refresh = Array.from(document.querySelectorAll("button")).find((el) => el.textContent?.includes("Refresh Models"));
    await act(async () => { refresh!.click(); });
    await act(async () => {
      resolveOld({ provider: "unitalk", model: "alpha", providers: [{ ...provider, models: ["old-model"] }] });
      await oldRead;
    });
    expect(document.body.textContent).toContain("fresh-model");
    expect(document.body.textContent).not.toContain("old-model");
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.useRealTimers();
  }
});

it("stops rereading when a catalog remains unavailable", async () => {
  vi.useFakeTimers();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const loader = vi.fn().mockResolvedValue({
    provider: "unitalk", model: "alpha",
    providers: [{ name: "Unitalk", slug: "unitalk", authenticated: true, models: ["alpha"], catalog_pending: true }],
  });

  try {
    await act(async () => {
      root.render(<MemoryRouter><ModelPickerDialog loader={loader} onApply={vi.fn()} onClose={() => {}} /></MemoryRouter>);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(loader).toHaveBeenCalledTimes(6);
    expect(document.body.textContent).toContain("Refresh Models");
  } finally {
    await act(async () => { root.unmount(); });
    container.remove();
    vi.useRealTimers();
  }
});
