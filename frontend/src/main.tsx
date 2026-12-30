import "./styles.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { DensityProvider, ThemeProvider } from "@alexgorbatchev/shadcn";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./components/App";
import { createRelayClient } from "./trpc";

const queryClient = new QueryClient();
const client = createRelayClient(new URL("/trpc", window.location.href).href);
const element = document.getElementById("root");
if (!element) throw new Error("The page is missing its root element");

createRoot(element).render(
  <StrictMode>
    <ThemeProvider defaultTheme="system">
      <DensityProvider density="comfortable" touchOnMobile>
        <QueryClientProvider client={queryClient}>
          <App client={client} />
        </QueryClientProvider>
      </DensityProvider>
    </ThemeProvider>
  </StrictMode>,
);
