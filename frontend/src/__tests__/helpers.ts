import { beforeEach } from "bun:test";
import "@testing-library/react";

// bunfig.toml preloads this module, so the setup below holds for every test file whatever order they run in. Importing
// Testing Library here registers its automatic cleanup for the whole run; imported first by a test file instead, bun
// bound that cleanup, and its act environment switch, to that one file only.
//
// Tests wait on what the person sees, as the Storybook browser runner does, so they run outside React's act environment,
// as in the browser. Inside it, base-ui's internal timers and observers and the updates after each async render, which
// no test awaits, warned or stayed quiet depending on which file ran first. `act()` called by a test still works:
// Testing Library switches the environment on around it.
beforeEach(() => {
  Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", false);
});
