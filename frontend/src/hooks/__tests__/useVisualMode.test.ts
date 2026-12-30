import { expect, it } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useVisualMode } from "../useVisualMode";

it("reads the scene from the visuals hash", () => {
  window.location.hash = "#/visuals";
  const hook = renderHook(() => useVisualMode());
  try {
    expect(hook.result.current).toBe("ridgeline");
    act(() => {
      window.location.hash = "#/visuals/skyline";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(hook.result.current).toBe("skyline");
    act(() => {
      window.location.hash = "#/visuals/chamber";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(hook.result.current).toBe("chamber");
    act(() => {
      window.location.hash = "#/visuals/unknown";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(hook.result.current).toBe("ridgeline");
  } finally {
    hook.unmount();
    window.location.hash = "";
  }
});
