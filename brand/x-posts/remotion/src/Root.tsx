import React from "react";
import { Composition } from "remotion";
import { WhatLeaves } from "./WhatLeaves";
import { FreeChat } from "./FreeChat";
import { Sealed } from "./Sealed";
import { LaunchCA, type LaunchProps } from "./LaunchCA";
import { HollowPosts } from "./h/HollowRoot";
import { BlackPosts } from "./h/black";

const base = { fps: 30, width: 1920, height: 1080 };
export const Root: React.FC = () => (
  <>
    <Composition id="v1-what-leaves" component={WhatLeaves} durationInFrames={600} {...base} />
    <Composition id="v2-chat" component={FreeChat} durationInFrames={450} {...base} />
    <Composition id="v3-launch-ca" component={LaunchCA as React.FC<LaunchProps>} durationInFrames={450} defaultProps={{ ca: "" }} {...base} />
    <Composition id="v4-sealed" component={Sealed} durationInFrames={600} {...base} />
    <HollowPosts />
    <BlackPosts />
  </>
);
