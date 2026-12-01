// The 30 runhollow.xyz posts. Stills render one frame (scenes show their finished state); videos are 10–11 s at 30 fps.
import React from "react";
import { Composition, Still } from "remotion";
import * as P from "./posts";

export const STILLS = ["B01", "B03", "B05", "B07", "B09", "B11", "B13", "B15", "A02", "A04", "A06", "A08", "A10", "A12", "A14"] as const;
export const VIDEOS: Record<string, number> = { B02: 300, B04: 300, B06: 270, B08: 270, B10: 270, B12: 240, B14: 300, A01: 330, A03: 270, A05: 270, A07: 330, A09: 300, A11: 240, A13: 300, A15: 300 };
const size = { width: 1920, height: 1080 };

export const HollowPosts: React.FC = () => (
  <>
    {STILLS.map((id) => <Still key={id} id={`h-${id}`} component={(P as Record<string, React.FC>)[id]} {...size} />)}
    {Object.entries(VIDEOS).map(([id, d]) => <Composition key={id} id={`h-${id}`} component={(P as Record<string, React.FC>)[id]} durationInFrames={d} fps={30} {...size} />)}
  </>
);
