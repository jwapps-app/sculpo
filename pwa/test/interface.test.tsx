// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SignInGate } from "../src/components/SignInGate";
import { Toolbar, StatusBar } from "../src/components/Toolbar";
import { Inspector } from "../src/components/Inspector";
import { ProjectLibrary } from "../src/components/ProjectLibrary";
import { ViewControls } from "../src/components/ViewControls";
import { useScene } from "../src/state/store";
import { useAuth } from "../src/state/auth";
import { useDarkMode } from "../src/state/theme";

vi.mock("../src/lib/manifold", () => ({
  useEngineStatus: () => "ready",
  manifoldLoaded: () => false,
}));

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  useScene.getState().newProject();
  useAuth.setState({ status: "offline", user: null });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useDarkMode.setState(false);
  localStorage.clear();
  vi.unstubAllGlobals();
});

function mount(node: ReactNode) {
  act(() => root.render(node));
}
function click(name: string) {
  const button = [...host.querySelectorAll("button")].find(
    (el) => (el.getAttribute("aria-label") ?? el.textContent.trim()) === name,
  );
  if (!button) throw new Error("Missing control " + name);
  act(() => button.click());
}

it("keeps registration, admin setup and server options separate from sign-in", () => {
  mount(<SignInGate />);
  expect(host.querySelectorAll("form input")).toHaveLength(2);
  click("Show password");
  expect(host.querySelector("input[autocomplete=current-password]")?.getAttribute("type")).toBe("text");
  click("Create account");
  expect(host.querySelector("form")?.textContent).toContain("Invite code");
  click("Back to sign in");
  click("Set up admin account");
  expect(host.querySelector("form")?.textContent).toContain("Admin setup secret");
  expect(host.querySelector("form")?.textContent).not.toContain("Invite code");
  click("Server settings");
  expect(host.querySelector("form input[inputmode=url]")).toBeNull();
  expect(host.querySelector("input[inputmode=url]")).toBeTruthy();
});

it("switches themes without touching the design and persists the choice", () => {
  const project = useScene.getState().project;
  mount(<Toolbar />);
  click("Switch to dark mode");
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("editor-theme")).toBe("dark");
  click("Switch to light mode");
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(useScene.getState().project).toBe(project);
});

it("routes toolbar, overflow and status controls to the scene", () => {
  mount(
    <>
      <Toolbar />
      <StatusBar />
    </>,
  );
  click("Rotate");
  expect(useScene.getState().transformMode).toBe("rotate");
  click("More tools");
  click("Cruise");
  expect(useScene.getState().cruiseMode).toBe(true);
  expect(host.querySelector(".more-tools")).toBeNull();
  const snap = useScene.getState().snap;
  click("Snap to grid");
  expect(useScene.getState().snap).toBe(!snap);
  const units = host.querySelector<HTMLSelectElement>('select[title="Measurement units"]')!;
  act(() => {
    units.value = "in";
    units.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(useScene.getState().units).toBe("in");
  click("Export");
  expect(host.textContent).toContain("OBJ — selection only");
});

it("renders collapsible measurements for a selected solid", () => {
  useScene.getState().addShapeWithParams("box", { w: 10, h: 10, d: 10, radius: 0 });
  mount(<Inspector />);
  const dimensions = host.querySelector("details[data-dims]")!;
  expect(dimensions.textContent).toContain("Width");
  act(() => dimensions.querySelector("summary")!.click());
  expect(dimensions.hasAttribute("open")).toBe(false);
});

it("filters the library by name and opens the matching project", () => {
  const open = vi.fn();
  const projects = ["Bracket", "Plate"].map((name) => ({
    name,
    id: name,
    revision: 1,
    thumbnail_at: null,
    created_at: "2026-01-01",
    updated_at: "2026-01-01",
  }));
  mount(
    <ProjectLibrary
      projects={projects}
      currentId={null}
      busy={false}
      notice={null}
      onOpen={open}
      onClose={vi.fn()}
      onDelete={vi.fn()}
    />,
  );
  const search = host.querySelector("input")!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(search, "BRACK");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(host.textContent).not.toContain("Plate");
  act(() => host.querySelector<HTMLButtonElement>(".group button")!.click());
  expect(open).toHaveBeenCalledWith("Bracket");
});

it("writes the unit inside each measurement and follows a change of units", () => {
  // Units are a preference, not part of a project, so an earlier test's
  // choice is still in force here.
  useScene.getState().setUnits("mm");
  useScene.getState().addShapeWithParams("box", { w: 10, h: 10, d: 10, radius: 0 });
  mount(<Inspector />);
  const units = () => [...host.querySelectorAll(".unit-field small")].map((el) => el.textContent);
  // Three sizes and three positions; scale and rotation carry no length.
  expect(units()).toEqual(Array(6).fill("mm"));
  act(() => useScene.getState().setUnits("in"));
  expect(units()).toEqual(Array(6).fill("in"));
  act(() => useScene.getState().setUnits("mm"));
});

it("locks and unlocks from the inspector header, which a lock never disables", () => {
  useScene.getState().addShapeWithParams("box", { w: 10, h: 10, d: 10, radius: 0 });
  const id = useScene.getState().selection[0];
  mount(<Inspector />);
  click("Lock");
  expect(useScene.getState().project.nodes[id].locked).toBe(true);
  expect(host.querySelector("fieldset")!.disabled).toBe(true);
  // The padlock is outside the disabled fields, or a lock could not be undone.
  expect(host.querySelector("fieldset button[aria-label=Unlock]")).toBeNull();
  click("Unlock");
  expect(useScene.getState().project.nodes[id].locked).toBeFalsy();
});

it("shows a group the colour it is drawn in when it has none of its own", () => {
  const s = useScene.getState();
  s.addShapeWithParams("box", { w: 10, h: 10, d: 10, radius: 0 });
  const a = useScene.getState().selection[0];
  s.addShapeWithParams("cylinder", { r: 5, h: 10, segments: 24, bevel: 0 });
  const b = useScene.getState().selection[0];
  s.setSelection([a, b]);
  s.groupSelected();
  mount(<Inspector />);
  const first = useScene.getState().project.nodes[a] as { color: string };
  expect(host.querySelector<HTMLInputElement>("input[type=color]")!.value).toBe(first.color);
});

it("keeps the selection when Escape closes the views menu", () => {
  useScene.getState().addShapeWithParams("box", { w: 10, h: 10, d: 10, radius: 0 });
  const cleared = vi.fn();
  // Stands in for the app's own Escape handler, which clears the selection.
  window.addEventListener("keydown", cleared);
  mount(<ViewControls />);
  expect(host.querySelector("[role=menu]")).toBeNull();
  click("Views");
  expect(host.querySelector("[role=menu]")!.textContent).toContain("Top");
  click("Orthographic");
  expect(useScene.getState().ortho).toBe(true);
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  });
  expect(host.querySelector("[role=menu]")).toBeNull();
  expect(cleared).not.toHaveBeenCalled();
  window.removeEventListener("keydown", cleared);
  useScene.getState().setOrtho(false);
});
