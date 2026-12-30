import type { Meta, StoryObj } from "@storybook/react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { PayloadSheet } from "../PayloadSheet";
import { factory_client, fixture_events } from "./fixtures";
import { withQueryClient } from "./helpers";

const meta: Meta<typeof PayloadSheet> = {
  component: PayloadSheet,
  title: "github-webhook-relay/frontend/src/components/PayloadSheet",
  decorators: [withQueryClient],
  args: { client: factory_client(), event: fixture_events[0], onClose: fn() },
};
export default meta;
type Story = StoryObj<typeof PayloadSheet>;

export const Open: Story = {
  play: async ({ args, canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await expect((await page.findByLabelText("Payload")).textContent).toContain('"number": 42');
    await expect(page.getByRole("dialog")).toHaveAttribute("data-sized");
    const delivery = page.getByText("delivery-8");
    await expect(delivery).toBeVisible();
    await expect(delivery).toHaveRole("definition");
    await expect(page.getByText("Subject github.example.field-notes.issues.opened · #8 in the stream")).toBeVisible();
    await expect(page.getByRole("link", { name: "Open on GitHub" })).toHaveAttribute(
      "href",
      "https://github.com/example/field-notes/issues/42",
    );
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(args.onClose).toHaveBeenCalled());
  },
};

export const RawPayload: Story = {
  args: { client: factory_client({ rawPayload: "not json" }), event: fixture_events.at(-1) },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await expect((await page.findByLabelText("Payload")).textContent).toBe("not json");
    await expect(page.queryByRole("link", { name: "Open on GitHub" })).not.toBeInTheDocument();
  },
};

export const NoLongerStored: Story = {
  args: { client: factory_client({ failures: { "events.payload": "This event is no longer in the stream." } }) },
  play: async ({ canvasElement }) => {
    const page = within(canvasElement.ownerDocument.body);
    await expect(await page.findByRole("alert")).toHaveTextContent(
      "Could not load the payloadThis event is no longer in the stream.",
    );
  },
};

export const Closed: Story = {
  args: { event: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement.ownerDocument.body).queryByRole("dialog")).not.toBeInTheDocument();
  },
};
