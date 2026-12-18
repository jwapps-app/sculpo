// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";

vi.mock("../src/lib/manifold", () => ({
  manifoldLoaded: () => false,
  manifoldLib: () => null,
  manifoldReady: Promise.resolve(false),
  engineStatus: () => "failed",
  useEngineStatus: () => "failed",
  useManifoldLoaded: () => false,
  filletedBox: () => null,
  cutGroup: () => null,
  cutGroupRims: () => null,
  toManifold: () => null,
  fromManifold: () => null,
  weldCoincident: () => null,
  repairExtrusion: () => null,
  isClosedSolid: () => false,
  isFlatExtrusion: () => false,
  asClosedSolid: (g: unknown) => g,
}));

import { composeMatrix } from "../src/lib/transform";
import type { GroupNode } from "../src/types/scene";

async function fresh() {
  vi.resetModules();
  localStorage.clear();
  return await import("../src/state/store");
}

let store: Awaited<ReturnType<typeof fresh>>;
const st = () => store.useScene.getState();
const box = () => st().addShapeWithParams("box", { w: 10, d: 10, h: 10, radius: 0 });

beforeEach(async () => {
  store = await fresh();
});

/** Where a child of a group sits in the world. */
function worldPosition(groupId: string, childId: string): THREE.Vector3 {
  const g = st().project.nodes[groupId];
  const c = st().project.nodes[childId];
  const m = composeMatrix(g.position, g.rotation, g.scale).multiply(
    composeMatrix(c.position, c.rotation, c.scale),
  );
  return new THREE.Vector3().setFromMatrixPosition(m);
}

function groupOfTwo(): string {
  box();
  box();
  st().selectAll();
  st().groupSelected();
  return st().selection[0];
}

describe("placing a shape while editing a group", () => {
  it("lands where the preview showed it, in a group that has been moved", () => {
    const gid = groupOfTwo();
    const g = st().project.nodes[gid];
    st().setTransform(gid, [100, 0, 0], g.rotation, g.scale);
    st().setEditingGroup(gid);
    st().placeShapeAt("cylinder", [120, 30, 10], [0, 0, 0]);
    const placed = st().selection[0];
    expect((st().project.nodes[gid] as GroupNode).childIds).toContain(placed);
    const at = worldPosition(gid, placed);
    expect(at.x).toBeCloseTo(120, 6);
    expect(at.y).toBeCloseTo(30, 6);
    expect(at.z).toBeCloseTo(10, 6);
  });

  it("lands where the preview showed it, in a group that has been turned and scaled", () => {
    const gid = groupOfTwo();
    st().setTransform(gid, [40, -20, 5], [0, 0, Math.PI / 2], [2, 2, 2]);
    st().setEditingGroup(gid);
    st().placeShapeAt("cylinder", [10, 15, 20], [0, 0, 0]);
    const at = worldPosition(gid, st().selection[0]);
    expect(at.x).toBeCloseTo(10, 6);
    expect(at.y).toBeCloseTo(15, 6);
    expect(at.z).toBeCloseTo(20, 6);
  });
});

describe("locks", () => {
  it("do not come off by grouping: a group around a locked shape is not deleted", () => {
    box();
    const locked = st().selection[0];
    st().updateShape(locked, { locked: true });
    box();
    st().selectAll();
    st().groupSelected();
    st().deleteSelected();
    expect(st().project.nodes[locked]).toBeDefined();
    expect(st().project.rootOrder).toHaveLength(1);
  });
});

describe("undo", () => {
  it("does not leave a group that no longer exists selected", () => {
    box();
    box();
    st().selectAll();
    st().groupSelected();
    const gid = st().selection[0];
    store.undo();
    expect(st().project.nodes[gid]).toBeUndefined();
    expect(st().selection.every((id) => st().project.nodes[id])).toBe(true);
  });
});
