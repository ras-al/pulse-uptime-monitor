import type { CSSProperties } from "react";

/** Style for a `.pulse-tag` tinted with the given CSS color. */
export function tagStyle(color: string): CSSProperties {
  return { "--tag": color } as CSSProperties;
}
