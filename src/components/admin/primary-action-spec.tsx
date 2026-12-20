import type { LucideIcon } from "lucide-react";
import type { AdminPageAction } from "./admin-chrome";

/**
 * What a page's primary action says and shows, defined once. The page builds
 * its action from it (`primaryActionOf`) and its route lists it as
 * `staticData.primaryAction`, so the phone top bar, which sits above the page
 * and learns of the page's own action only after an effect, can draw a still
 * copy of the button from the first frame and at the same size.
 */
export interface PrimaryActionSpec {
  /** A message function of paraglide: read when drawn, so it follows the language. */
  label: () => string;
  icon: LucideIcon;
  iconSize: number;
}

declare module "@tanstack/react-router" {
  interface StaticDataRouteOption {
    primaryAction?: PrimaryActionSpec;
  }
}

/** The page's action: the spec's label and icon, plus what only the page knows. */
export function primaryActionOf(
  spec: PrimaryActionSpec,
  rest: Omit<AdminPageAction, "label" | "icon"> & { label?: string },
): AdminPageAction {
  const Icon = spec.icon;
  return {
    ...rest,
    label: rest.label ?? spec.label(),
    icon: <Icon size={spec.iconSize} />,
  };
}
