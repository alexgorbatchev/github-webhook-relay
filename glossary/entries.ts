import type { IAppLink, IEntry, ISize } from "./types";

export const title = "GitHub Webhook Relay Glossary";
export const intro = "Refer to a dashboard part by name or code when proposing a change.";
export const app: IAppLink = { name: "GitHub Webhook Relay" };
export const size: ISize = { width: 600, height: 360 };
export const groups: Readonly<Record<string, string>> = {
  D: "Dashboard",
  F: "Feed",
  S: "Subscribers and Stream",
  V: "Visuals",
};
export const retired: readonly string[] = [];

export const entries: readonly IEntry[] = [
  {
    code: "D01",
    name: "Dashboard tabs",
    description: "Feed, Subscribers, Stream, and Visuals select the current view. The theme control sits beside them.",
    adjustments: [["Placement", "The tabs sit in the header and wrap below the title on narrow screens."]],
    keywords: "navigation theme light dark",
  },
  {
    code: "F01",
    name: "Feed filters",
    description: "Repository, Event, and Action narrow the list beneath them.",
    adjustments: [["Filter options", "Menus group deliveries into repositories, event types, and actions."]],
    keywords: "filter dropdown search",
  },
  {
    code: "F02",
    name: "Delivery rows",
    description: "The feed lists recent deliveries newest first. Select a summary to inspect that event.",
    adjustments: [["Columns", "Narrow screens wrap the summary, put the repository and event below it, and hide the sender."]],
    keywords: "event feed table timeline",
  },
  {
    code: "F03",
    name: "Payload inspector",
    description: "An event opens a panel with its subject, stream sequence, headers, and formatted payload.",
    adjustments: [["Width", "The right panel leaves a dimmed view of the feed on wider screens."]],
    keywords: "raw JSON sheet drawer details",
  },
  {
    code: "S01",
    name: "Subscriber table",
    description: "One row per consumer shows its filter, delivery status, and pending or unacknowledged messages.",
    adjustments: [["Columns", "Narrow screens keep the application and status, with delivery details below the name."]],
    keywords: "clients workers backlog ack lag",
  },
  {
    code: "S02",
    name: "Stream health",
    description: "Storage, retention, and the delivery range are shown above the counts grouped by repository, event, and action.",
    adjustments: [["Grouping", "Usage and retention appear together, with event breakdowns below."]],
    keywords: "JetStream limits storage retention statistics",
  },
  {
    code: "V01",
    name: "Visualisation switcher",
    description: "Choose how to draw live deliveries. The selected view's caption describes what the animation represents.",
    adjustments: [["Overflow", "Narrow screens scroll the choices horizontally to keep the selected option visible."]],
    keywords: "animation scene ridgeline flow field skyline cloud chamber ferrofluid orb optical bench crystal bed flip-dot wall",
  },
];
