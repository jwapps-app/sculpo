// Matches the transform gizmo arrow colors: X red, Y green, Z blue. Used
// anywhere the UI labels an axis so they're visually tied to the arrows.
export const AXIS_COLORS = ["#dc2626", "#16a34a", "#2563eb"] as const;

// One surface finish for every solid: matte enough to read as printed
// plastic, with a little sheen from the studio light.
export const SURFACE = { roughness: 0.5, metalness: 0.02 };
export const HOLE_COLOR = "#9aa0a6";
// A selected shape keeps its own colour: an outline around it says it is
// selected, and the tint is only a slight lift.
export const SELECTED_EDGE = "#2f7cf6";
export const SELECTED_GLOW = 0.05;
