import { GlobalRegistrator } from "@happy-dom/global-registrator";

const nativeHttp = {
  fetch,
  Request,
  Response,
  Headers,
  Blob,
  File,
  FormData,
  URL,
  URLSearchParams,
  AbortController,
  AbortSignal,
  ReadableStream,
  WritableStream,
  TransformStream,
};
GlobalRegistrator.register({ url: "https://app.example.com" });
Object.assign(globalThis, nativeHttp);
// Happy DOM does not load fonts. Supply the event source used by layout observers.
Object.defineProperty(document, "fonts", { value: new EventTarget(), configurable: true });
// This DOM has no animation engine, so there are no active layout animations.
Object.defineProperty(document, "getAnimations", { value: () => [], configurable: true });
