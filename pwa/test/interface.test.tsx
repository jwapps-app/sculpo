// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SignInGate } from "../src/components/SignInGate";
import { Toolbar, StatusBar } from "../src/components/Toolbar";
import { Inspector } from "../src/components/Inspector";
import { ProjectLibrary } from "../src/components/ProjectLibrary";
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
