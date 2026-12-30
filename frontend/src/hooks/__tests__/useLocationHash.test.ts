import { expect, it } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useLocationHash } from "../useLocationHash";

it("follows the location hash", () => {
  window.location.hash = "#/stream";
  const hook = renderHook(() => useLocationHash());
  try {
    expect(hook.result.current).toBe("#/stream");
    act(() => {
      window.location.hash = "#/visuals/flow";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(hook.result.current).toBe("#/visuals/flow");
  } finally {
    hook.unmount();
    window.location.hash = "";
  }
});
