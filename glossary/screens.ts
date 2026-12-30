// Written by refresh.ts from `screens` in captures.ts.
import type { IScreenRecord } from "./types";

export const screens: readonly IScreenRecord[] = [
  {
    "name": "Feed",
    "file": "feed.webp",
    "width": 1280,
    "height": 820,
    "parts": [
      {
        "code": "D01",
        "x": 778,
        "y": 24,
        "width": 414,
        "height": 28
      },
      {
        "code": "F01",
        "x": 88,
        "y": 60,
        "width": 1104,
        "height": 53
      },
      {
        "code": "F02",
        "x": 105,
        "y": 146,
        "width": 1070,
        "height": 152
      }
    ]
  },
  {
    "name": "Payload",
    "file": "payload.webp",
    "width": 1280,
    "height": 820,
    "parts": [
      {
        "code": "F03",
        "x": 512,
        "y": 0,
        "width": 768,
        "height": 820
      }
    ]
  },
  {
    "name": "Subscribers",
    "file": "subscribers.webp",
    "width": 1280,
    "height": 820,
    "parts": [
      {
        "code": "D01",
        "x": 778,
        "y": 24,
        "width": 414,
        "height": 28
      },
      {
        "code": "S01",
        "x": 105,
        "y": 77,
        "width": 1070,
        "height": 121
      }
    ]
  },
  {
    "name": "Stream",
    "file": "stream.webp",
    "width": 1280,
    "height": 820,
    "parts": [
      {
        "code": "D01",
        "x": 778,
        "y": 24,
        "width": 414,
        "height": 28
      },
      {
        "code": "S02",
        "x": 88,
        "y": 60,
        "width": 1104,
        "height": 360
      }
    ]
  },
  {
    "name": "Visuals",
    "file": "visuals.webp",
    "width": 1280,
    "height": 820,
    "parts": [
      {
        "code": "D01",
        "x": 778,
        "y": 24,
        "width": 414,
        "height": 28
      },
      {
        "code": "V01",
        "x": 88,
        "y": 60,
        "width": 880,
        "height": 28
      }
    ]
  }
];
