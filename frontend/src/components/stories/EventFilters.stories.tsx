import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, within } from "storybook/test";
import { NO_FILTER } from "../../feedFilter";
import { EventFilters } from "../EventFilters";
import { fixture_summary } from "./fixtures";

const meta: Meta<typeof EventFilters> = {
  component: EventFilters,
  title: "github-webhook-relay/frontend/src/components/EventFilters",
  args: { summary: fixture_summary, filter: NO_FILTER, onChange: fn() },
};
export default meta;
type Story = StoryObj<typeof EventFilters>;

export const Unfiltered: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByRole("combobox", { name: "Repository" })).toHaveTextContent("All repositories");
    await userEvent.click(canvas.getByRole("combobox", { name: "Event" }));
    await userEvent.click(await page.findByRole("option", { name: "push" }));
    await expect(args.onChange).toHaveBeenCalledWith({ repository: "all", event: "push", action: "all" });
  },
};

export const EventChosen: Story = {
  args: { filter: { repository: "all", event: "issues", action: "all" } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole("combobox", { name: "Action" }));
    await expect(await page.findByRole("option", { name: "closed" })).toBeVisible();
    await expect(page.queryByRole("option", { name: "completed" })).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("option", { name: "opened" }));
    await expect(args.onChange).toHaveBeenCalledWith({ repository: "all", event: "issues", action: "opened" });
  },
};

export const SelectionNoLongerStored: Story = {
  args: { summary: undefined, filter: { repository: "example/retired", event: "all", action: "all" } },
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    const page = within(canvasElement.ownerDocument.body);
    await expect(canvas.getByRole("combobox", { name: "Repository" })).toHaveTextContent("example/retired");
    await userEvent.click(canvas.getByRole("combobox", { name: "Repository" }));
    await userEvent.click(await page.findByRole("option", { name: "All repositories" }));
    await expect(args.onChange).toHaveBeenCalledWith({ repository: "all", event: "all", action: "all" });
  },
};
