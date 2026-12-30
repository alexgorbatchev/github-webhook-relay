import type { StorybookConfig } from "storybook-react-rsbuild";
import tailwindcss from "@tailwindcss/postcss";

const config: StorybookConfig = {
  stories: ["../frontend/src/**/*.stories.tsx"],
  framework: "storybook-react-rsbuild",
  rsbuildFinal: (config) => ({
    ...config,
    tools: { ...config.tools, postcss: { postcssOptions: { plugins: [tailwindcss()] } } },
  }),
};

export default config;
