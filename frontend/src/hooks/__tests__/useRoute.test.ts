import { expect, it } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useRoute } from "../useRoute";

it("follows the location hash", () => {
  window.location.hash = "";
  const hook = renderHook(() => useRoute());
  try {
    expect(hook.result.current).toBe("feed");
    act(() => {
      window.location.hash = "#/stream";
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(hook.result.current).toBe("stream");
  } finally {
    hook.unmount();
    window.location.hash = "";
  }
});
