import { useEffect, useState, type ReactNode } from "react";
import * as THREE from "three";
import {
  Box,
  Boxes,
  Eye,
  Layers,
  Link2,
  Lock,
  LockOpen,
  MousePointer2,
  Unlink2,
  type LucideIcon,
} from "lucide-react";
import { AXIS_COLORS } from "../constants/ui";
import { sceneApi } from "../lib/sceneApi";
import { FONT_NAMES, roundingSpec } from "../lib/primitives";
import { isRimEdge, parsePicks, parseSinks, pickEdges, RIM_TOP } from "../lib/rounding";
import {
  COUNT_PARAMS,
  FLAG_PARAMS,
  ZEROABLE_PARAMS,
  fromDisplay as mmFromDisplay,
  toDisplay as mmToDisplay,
  type Units,
} from "../lib/units";
import type { ShapeNode, Vec3 } from "../types/scene";
import { isGroup, nodeRole } from "../types/scene";
import { firstSolidColor } from "../lib/csg";
import { useScene } from "../state/store";

/** A number box with its unit written inside it, so a value never has to be
 *  read against a heading further up. Without a unit it is the bare input. */
function UnitField({ unit, children }: { unit?: string; children: ReactNode }) {
  if (!unit) return <>{children}</>;
  return (
    <div className="unit-field">
      {children}
      <small aria-hidden="true">{unit}</small>
    </div>
  );
}

function NumberField({
  label,
  value,
  onCommit,
  step = 1,
  labelColor,
  unit,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  step?: number;
  labelColor?: string;
  unit?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span
        className={`w-5 ${labelColor ? "font-bold" : "text-neutral-500"}`}
        style={labelColor ? { color: labelColor } : undefined}
      >
        {label}
      </span>
      <UnitField unit={unit}>
        <input
          type="number"
          step={step}
          value={Number(value.toFixed(3))}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onCommit(v);
          }}
          className="w-20 rounded border border-neutral-300 px-1.5 py-0.5 text-right text-sm"
        />
      </UnitField>
    </label>
  );
}

function VecFields({
  title,
  value,
  onCommit,
  step,
  toDisplay = (v) => v,
  fromDisplay = (v) => v,
  unit,
}: {
  title: string;
  value: Vec3;
  onCommit: (v: Vec3) => void;
  step?: number;
  unit?: string;
  toDisplay?: (v: number) => number;
  fromDisplay?: (v: number) => number;
}) {
  const axes = ["X", "Y", "Z"] as const;
  return (
    <details open className="space-y-1">
      <summary>{title}</summary>
      {axes.map((axis, i) => (
        <NumberField
          key={axis}
          label={axis}
          labelColor={AXIS_COLORS[i]}
          step={step}
          unit={unit}
          value={toDisplay(value[i])}
          onCommit={(v) => {
            const next = [...value] as Vec3;
            next[i] = fromDisplay(v);
            onCommit(next);
          }}
        />
      ))}
    </details>
  );
}

const SIZE_LOCK_KEY = "size-lock-proportions";

/**
 * Overall size of the selection — width, depth, height in the current units,
 * read from the live world bounds, so it works the same for a primitive, a
 * group, an import, or several things at once. Typing a new value scales the
 * selection to hit it; with proportions locked (the default) the other two
 * follow, so "make it 37 wide" keeps a complex part's shape.
 *
 * Scales about the bottom-centre of the bounds: the part stays centred where
 * it was and keeps its feet on the workplane, which is what you want for a
 * thing that is going to be printed.
 */
function SizeFields({ ids, units }: { ids: string[]; units: Units }) {
  const nodes = useScene((s) => s.project.nodes);
  const [dims, setDims] = useState<Vec3 | null>(null);
  const [locked, setLocked] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIZE_LOCK_KEY) !== "off";
    } catch {
      return true;
    }
  });

  // A stable identity for the selection: the caller passes a fresh array
  // each render, and depending on it directly made the effect re-run on
  // every re-render for no reason.
  const key = ids.join("|");

  // Bounds come from the rendered scene, which lives in a separate React
  // root and may commit after this one. Measure now, and again on the next
  // macrotask, by which point both roots have flushed. A timeout rather than
  // an animation frame: frames stop entirely in a background tab, and a
  // measurement that silently never happens is worse than one a tick late.
  useEffect(() => {
    let alive = true;
    const measure = () => {
      if (!alive) return;
      const box = new THREE.Box3();
      let any = false;
      for (const id of key.split("|")) {
        const b = sceneApi.getNodeBounds(id);
        if (b && !b.isEmpty()) {
          box.union(b);
          any = true;
        }
      }
      setDims(any ? (box.getSize(new THREE.Vector3()).toArray() as Vec3) : null);
    };
    measure();
    const later = setTimeout(measure, 0);
    return () => {
      alive = false;
      clearTimeout(later);
    };
  }, [key, nodes]);

  const toggleLock = () => {
    const next = !locked;
    setLocked(next);
    try {
      localStorage.setItem(SIZE_LOCK_KEY, next ? "on" : "off");
    } catch {
      /* private mode etc. — the toggle still works for this session */
    }
  };

  const resize = (axis: 0 | 1 | 2, displayValue: number) => {
    // Measure at commit time rather than trusting state: the factor is a
    // ratio against the *current* size, and a stale reading compounds.
    const box = new THREE.Box3();
    for (const id of ids) {
      const b = sceneApi.getNodeBounds(id);
      if (b && !b.isEmpty()) box.union(b);
    }
    if (box.isEmpty()) return;
    const current = box.getSize(new THREE.Vector3()).getComponent(axis);
    const targetMm = mmFromDisplay(displayValue, units);
    if (!(targetMm > 0) || !(current > 0)) return;
    const f = targetMm / current;
    const factors: Vec3 = locked ? [f, f, f] : [1, 1, 1];
    if (!locked) factors[axis] = f;
    // Anchor: bottom-centre of the current bounds.
    const c = box.getCenter(new THREE.Vector3());
    sceneApi.scaleNodesAbout(ids, factors, [c.x, c.y, box.min.z]);
  };

  return (
    <details open className="space-y-1" data-dims={dims ? dims.map((v) => v.toFixed(3)).join(",") : ""}>
      <summary>Dimensions</summary>
      <div className="section-action">
        <button
          onClick={toggleLock}
          title={
            locked
              ? "Proportions locked — changing one dimension scales the others to match"
              : "Proportions unlocked — each dimension changes on its own"
          }
          aria-pressed={locked}
          className={`rounded p-1 ${
            locked ? "bg-neutral-800 text-white" : "text-neutral-500 hover:bg-neutral-100"
          }`}
        >
          {locked ? <Link2 size={13} /> : <Unlink2 size={13} />}
        </button>
      </div>
      {(["Width", "Depth", "Height"] as const).map((label, i) => (
        <DraftNumberField
          key={`${label}:${key}`}
          label={label}
          labelColor={AXIS_COLORS[i]}
          step={units === "in" ? 0.125 : 1}
          unit={units}
          value={dims ? mmToDisplay(dims[i], units) : 0}
          onCommit={(v) => resize(i as 0 | 1 | 2, v)}
        />
      ))}
    </details>
  );
}

/**
 * Like NumberField, but commits on Enter or blur rather than every keystroke.
 * A size is a ratio against the current size, so committing "2" on the way
 * to "25" would scale the part to 2mm and then 12.5x back up — each step a
 * fresh measurement, each one wrong.
 */
function DraftNumberField({
  label,
  value,
  onCommit,
  step = 1,
  labelColor,
  unit,
}: {
  label: string;
  value: number;
  onCommit: (v: number) => void;
  step?: number;
  labelColor?: string;
  unit?: string;
}) {
  const shown = Number(value.toFixed(3));
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    if (Number.isFinite(v) && v !== shown) onCommit(v);
  };
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span
        className={`w-5 ${labelColor ? "font-bold" : "text-neutral-500"}`}
        style={labelColor ? { color: labelColor } : undefined}
      >
        {label}
      </span>
      <UnitField unit={unit}>
        <input
          type="number"
          step={step}
          value={draft ?? shown}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") setDraft(null);
          }}
          className="w-20 rounded border border-neutral-300 px-1.5 py-0.5 text-right text-sm"
        />
      </UnitField>
    </label>
  );
}

// Params that hold encoded geometry/sketch data, not user-editable values.
const HIDDEN_PARAMS = new Set(["pos", "idx", "profile", "paths", "edges"]);

/** How many of a shape's edges are rounded, their radius, and the tool. */
function ShapeRounding({ node }: { node: ShapeNode }) {
  const units = useScene((s) => s.units);
  const filletMode = useScene((s) => s.filletMode);
  const setFilletMode = useScene((s) => s.setFilletMode);
  const setAllEdges = useScene((s) => s.setAllEdges);
  const setEdgesRadius = useScene((s) => s.setEdgesRadius);
  const spec = roundingSpec(node);
  const [draft, setDraft] = useState<string | null>(null);
  if (!spec) return null;
  const total = pickEdges(spec).length;
  const all = parsePicks(node.kind, node.params);
  const sinks = parseSinks(node.params);
  // The shape's own edges, and the rims a hole leaves in what it cuts.
  const picks = new Map([...all].filter(([id]) => !isRimEdge(id)));
  const rims = [...all].filter(([id]) => isRimEdge(id));
  const radii = [...picks].filter(([id]) => !sinks.has(id)).map(([, r]) => r);
  const same = radii.length > 0 && radii.every((r) => Math.abs(r - radii[0]) < 1e-6);
  const shown = same ? String(Number(mmToDisplay(radii[0], units).toFixed(3))) : "";
  const count =
    picks.size === 0
      ? "No edges rounded"
      : picks.size >= total
        ? `All ${total} edges`
        : `${picks.size} of ${total} edges`;
  const rimText = (id: string, size: number) => {
    const angle = sinks.get(id);
    const where = id === RIM_TOP ? "Top rim" : "Bottom rim";
    const len = `${Number(mmToDisplay(size, units).toFixed(3))} ${units}`;
    return angle === undefined ? `${where}: rounded, radius ${len}` : `${where}: countersunk, Ø${len} at ${angle}°`;
  };
  const small = "rounded border border-neutral-300 px-1.5 py-0.5 text-xs hover:bg-neutral-100";
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    if (Number.isFinite(v) && v > 0) setEdgesRadius(node.id, mmFromDisplay(v, units));
  };

  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
        Rounded edges
      </div>
      <button
        onClick={() => setFilletMode(!filletMode)}
        className={`w-full rounded border px-2 py-1 text-xs ${
          filletMode
            ? "border-neutral-700 bg-neutral-800 text-white"
            : "border-neutral-300 hover:bg-neutral-100"
        }`}
      >
        {filletMode ? "Done rounding" : "Round edges (E)"}
      </button>
      {filletMode && (
        <p className="text-[11px] leading-snug text-neutral-500">
          Click any edge in the scene to round it. Click a rounded edge to make it square again.
          {node.role === "hole" && node.kind === "cylinder" && " The rims this hole leaves in a grouped shape can be rounded or countersunk."}
        </p>
      )}
      {rims.map(([id, size]) => (
        <div key={id} className="text-xs text-neutral-600">
          {rimText(id, size)}
        </div>
      ))}
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-neutral-500">{count}</span>
        <span className="flex gap-1">
          <button className={small} disabled={!!node.locked} onClick={() => setAllEdges(node.id, true)}>
            All
          </button>
          <button className={small} disabled={!!node.locked} onClick={() => setAllEdges(node.id, false)}>
            None
          </button>
        </span>
      </div>
      {picks.size > 0 && (
        <label className="flex items-center justify-between gap-2 text-sm">
          <span className="text-neutral-500">radius</span>
          <input
            type="number"
            min={0}
            step={units === "mm" ? 0.5 : 0.0625}
            value={draft ?? shown}
            placeholder="mixed"
            title="Sets every rounded edge on this shape"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setDraft(null);
            }}
            className="w-20 rounded border border-neutral-300 px-1.5 py-0.5 text-right text-sm"
          />
        </label>
      )}
    </div>
  );
}

/** A parameter field that commits once, on Enter or blur — typing "25" is
 *  one edit and one undo step, not a "2" and then a "25", each rebuilding
 *  the shape and each a step in the history. */
function ParamField({
  label,
  value,
  step,
  onCommit,
}: {
  label: string;
  value: number;
  step: number;
  onCommit: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const v = Number(draft);
    setDraft(null);
    if (Number.isFinite(v) && v !== value) onCommit(v);
  };
  return (
    <label className="flex items-center justify-between gap-2 text-sm">
      <span className="text-neutral-500">{label}</span>
      <input
        type="number"
        step={step}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          if (e.key === "Escape") setDraft(null);
        }}
        className="w-20 rounded border border-neutral-300 px-1.5 py-0.5 text-right text-sm"
      />
    </label>
  );
}

function ShapeParams({ node }: { node: ShapeNode }) {
  const updateShape = useScene((s) => s.updateShape);
  const units = useScene((s) => s.units);
  // Rounding radii live in the Rounded edges section, per edge.
  const ownSection = (k: string) =>
    (node.kind === "box" && k === "radius") || (node.kind === "cylinder" && k === "bevel");
  const numericKeys = Object.keys(node.params).filter(
    (k) => typeof node.params[k] === "number" && !HIDDEN_PARAMS.has(k) && !ownSection(k),
  );
  const stringKeys = Object.keys(node.params).filter(
    (k) => typeof node.params[k] === "string" && !HIDDEN_PARAMS.has(k),
  );
  if (numericKeys.length === 0 && stringKeys.length === 0) return null;
  return (
    <div className="space-y-1">
      <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
        {node.kind} params ({units})
      </div>
      {stringKeys.map((key) =>
        key === "font" ? (
          <label key={key} className="flex items-center justify-between gap-2 text-sm">
            <span className="text-neutral-500">{key}</span>
            <select
              value={node.params[key] as string}
              onChange={(e) =>
                updateShape(node.id, { params: { ...node.params, [key]: e.target.value } })
              }
              className="w-28 rounded border border-neutral-300 px-1 py-0.5 text-sm"
            >
              {FONT_NAMES.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label key={key} className="flex items-center justify-between gap-2 text-sm">
            <span className="text-neutral-500">{key}</span>
            <input
              type="text"
              key={`${node.id}-${key}`}
              defaultValue={node.params[key] as string}
              onBlur={(e) =>
                updateShape(node.id, { params: { ...node.params, [key]: e.target.value } })
              }
              className="w-28 rounded border border-neutral-300 px-1.5 py-0.5 text-sm"
            />
          </label>
        ),
      )}
      {numericKeys.map((key) => {
        const raw = node.params[key] as number;
        if (FLAG_PARAMS.has(key)) {
          return (
            <label key={key} className="flex items-center justify-between gap-2 text-sm">
              <span className="text-neutral-500">{key}</span>
              <input
                type="checkbox"
                checked={raw > 0.5}
                onChange={(e) =>
                  updateShape(node.id, { params: { ...node.params, [key]: e.target.checked ? 1 : 0 } })
                }
                className="h-4 w-4"
              />
            </label>
          );
        }
        const isCount = COUNT_PARAMS.has(key);
        const u: Units = isCount ? "mm" : units; // counts pass through untouched
        return (
          <ParamField
            key={key}
            label={key}
            value={isCount ? raw : Number(mmToDisplay(raw, u).toFixed(3))}
            step={isCount || u === "mm" ? 1 : 0.125}
            onCommit={(v) => {
              // Rounding params are legitimately zero (= sharp edges).
              const minAllowed = ZEROABLE_PARAMS.has(key) ? 0 : Number.MIN_VALUE;
              if (!Number.isFinite(v) || v < minAllowed) return;
              updateShape(node.id, {
                params: { ...node.params, [key]: isCount ? v : mmFromDisplay(v, u) },
              });
            }}
          />
        );
      })}
    </div>
  );
}

const AXES = ["X", "Y", "Z"] as const;

// Relative rotation control: type or step degrees per world axis to rotate the
// selection by that much (about its center, like the gizmo), and Reset returns
// it to upright. Absolute Euler fields couple the axes confusingly, so we
// don't edit them directly.
function RotateControl() {
  const rotateSelectedBy = useScene((s) => s.rotateSelectedBy);
  const resetRotationSelected = useScene((s) => s.resetRotationSelected);
  const nudge = (axis: 0 | 1 | 2, deg: number) => {
    if (deg) rotateSelectedBy(axis, THREE.MathUtils.degToRad(deg));
  };
  return (
    <details open className="space-y-1">
      <summary>Rotation (°)</summary>
      <div className="section-action">
        <button
          onClick={resetRotationSelected}
          title="Return to upright (no rotation)"
          className="rounded border border-neutral-300 px-1.5 py-0.5 text-xs hover:bg-neutral-100"
        >
          Reset
        </button>
      </div>
      {AXES.map((axis, i) => (
        <div key={axis} className="flex items-center gap-2 text-sm">
          <span className="w-4 font-bold" style={{ color: AXIS_COLORS[i] }}>
            {axis}
          </span>
          <div className="flex overflow-hidden rounded border border-neutral-300">
            <button
              onClick={() => nudge(i as 0 | 1 | 2, -15)}
              title="Rotate -15°"
              className="px-1.5 hover:bg-neutral-100"
            >
              −
            </button>
            <input
              type="number"
              step={15}
              defaultValue={0}
              key={`${axis}-nudge`}
              title="Type degrees, press Enter to rotate by that much"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  nudge(i as 0 | 1 | 2, Number(e.currentTarget.value) || 0);
                  e.currentTarget.value = "0";
                  e.currentTarget.blur();
                }
              }}
              className="w-14 border-x border-neutral-300 px-1.5 py-0.5 text-right"
            />
            <button
              onClick={() => nudge(i as 0 | 1 | 2, 15)}
              title="Rotate +15°"
              className="px-1.5 hover:bg-neutral-100"
            >
              +
            </button>
          </div>
        </div>
      ))}
    </details>
  );
}

function LockedNote() {
  return (
    <p className="rounded border border-neutral-200 bg-neutral-50 px-2 py-1 text-xs text-neutral-500">
      Locked — unlock with the padlock above to edit.
    </p>
  );
}

/** What is selected, with the two things done to a selection as a whole:
 *  locking it and hiding it. It sits outside the fields a lock disables, so
 *  a locked shape can always be unlocked. */
function SelectionHeader({ icon: Icon, title }: { icon: LucideIcon; title: string }) {
  const toggleLockSelected = useScene((s) => s.toggleLockSelected);
  const hideSelected = useScene((s) => s.hideSelected);
  const anyLocked = useScene((s) => s.selection.some((id) => s.project.nodes[id]?.locked));
  return (
    <div className="selection-head">
      <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
      <strong>{title}</strong>
      <button
        onClick={toggleLockSelected}
        aria-pressed={anyLocked}
        aria-label={anyLocked ? "Unlock" : "Lock"}
        title={anyLocked ? "Unlock" : "Lock — keep it from being moved, edited or deleted"}
      >
        {anyLocked ? <Lock size={16} /> : <LockOpen size={16} />}
      </button>
      <button onClick={hideSelected} aria-label="Hide" title="Hide">
        <Eye size={16} />
      </button>
    </div>
  );
}

function TransparentRow() {
  const toggleTransparentSelected = useScene((s) => s.toggleTransparentSelected);
  const anyTransparent = useScene((s) =>
    s.selection.some((id) => s.project.nodes[id]?.transparent),
  );
  return (
    <button
      onClick={toggleTransparentSelected}
      title="See-through, for checking internal fits (display only)"
      className={`rounded border px-2 py-1 text-xs ${
        anyTransparent
          ? "border-neutral-700 bg-neutral-800 text-white"
          : "border-neutral-300 hover:bg-neutral-100"
      }`}
    >
      {anyTransparent ? "Transparent: on" : "Transparent"}
    </button>
  );
}

function FlipRow() {
  const mirrorSelected = useScene((s) => s.mirrorSelected);
  return (
    <div className="space-y-1">
      <div className="text-xs font-semibold uppercase tracking-wide text-neutral-500">
        Flip
      </div>
      <div className="flex gap-1">
        {AXES.map((axis, i) => (
          <button
            key={axis}
            onClick={() => mirrorSelected(i as 0 | 1 | 2)}
            className="flex-1 rounded border border-neutral-300 px-2 py-1 text-xs font-bold hover:bg-neutral-100"
            style={{ color: AXIS_COLORS[i] }}
          >
            {axis}
          </button>
        ))}
      </div>
    </div>
  );
}

function AlignPanel() {
  const alignMode = useScene((s) => s.alignMode);
  const setAlignMode = useScene((s) => s.setAlignMode);
  const anchorCount = useScene((s) => s.alignAnchors.length);
  return (
    <div className="flex flex-col gap-1">
      <button
        onClick={() => setAlignMode(!alignMode)}
        className={`rounded border px-2 py-1 text-xs ${
          alignMode
            ? "border-neutral-700 bg-neutral-800 text-white"
            : "border-neutral-300 hover:bg-neutral-100"
        }`}
      >
        {alignMode ? "Align: click the colored dots" : "Align (L)"}
      </button>
      {alignMode && (
        <p className="text-[11px] leading-snug text-neutral-500">
          {anchorCount === 0
            ? "Click a shape to keep it still and line the others up with it."
            : anchorCount === 1
              ? "The outlined shape stays put. Click it again to clear, shift-click to add more."
              : `The ${anchorCount} outlined shapes stay put; the rest line up with them.`}
        </p>
      )}
    </div>
  );
}

// How each kind is named in the header; the rest read well enough as they are.
const KIND_LABELS: Partial<Record<ShapeNode["kind"], string>> = {
  hemisphere: "Half sphere",
  mesh: "Imported mesh",
  revolve: "Revolved sketch",
  sketch: "Extruded sketch",
};

export function Inspector() {
  const selection = useScene((s) => s.selection);
  const nodes = useScene((s) => s.project.nodes);
  const updateShape = useScene((s) => s.updateShape);
  const setTransform = useScene((s) => s.setTransform);
  const setNodeColor = useScene((s) => s.setNodeColor);
  const units = useScene((s) => s.units);

  const selected = selection.map((id) => nodes[id]).filter((n) => !!n);

  if (selected.length === 0) {
    return (
      <div className="w-56 border-l border-neutral-200 bg-white p-3 text-sm text-neutral-400">
        <div className="empty-selection">
          <MousePointer2 size={24} />
          <strong>Nothing selected</strong>
          <p>Select a shape to edit its size, position and appearance.</p>
        </div>
      </div>
    );
  }

  if (selected.length > 1) {
    return (
      <div className="flex w-56 flex-col gap-4 overflow-y-auto border-l border-neutral-200 bg-white p-3">
        <SelectionHeader icon={Layers} title={`${selected.length} objects selected`} />
        <fieldset disabled={selected.every((n) => n.locked)} className="contents">
          <SizeFields ids={selection} units={units} />
          <AlignPanel />
          <FlipRow />
        </fieldset>
        <TransparentRow />
      </div>
    );
  }

  if (isGroup(selected[0])) {
    const group = selected[0];
    const holeGroup = nodeRole(group, nodes) === "hole";
    // With no colour of its own a group takes its first solid's, which is
    // what the swatch shows: the colour on screen, not a stand-in grey.
    const groupColor = group.color ?? firstSolidColor(group, nodes);
    return (
      <div className="flex w-56 flex-col gap-4 overflow-y-auto border-l border-neutral-200 bg-white p-3">
        <div>
          <SelectionHeader icon={Boxes} title={holeGroup ? "Hole group" : "Group"} />
          <p className="selection-sub">
            {group.childIds.length} {group.childIds.length === 1 ? "shape" : "shapes"} inside
          </p>
          {holeGroup && (
            <p className="mt-1 text-[11px] leading-snug text-neutral-500">
              These holes act as one. Group it with a solid to cut them all at once.
            </p>
          )}
          {group.locked && <LockedNote />}
        </div>
        <fieldset disabled={!!group.locked} className="contents">
        {!holeGroup && (
        <label className="flex items-center justify-between gap-2 text-sm">
          <span className="text-neutral-500">Color</span>
          <span className="flex items-center gap-1">
            <code className="color-code">{groupColor.toUpperCase()}</code>
            <input
              type="color"
              value={groupColor}
              onChange={(e) =>
                setNodeColor(group.id, e.target.value)
              }
              className="h-7 w-14 cursor-pointer rounded border border-neutral-300"
            />
            <button
              onClick={() => setNodeColor(group.id, undefined)}
              title="Inherit from the first solid inside"
              aria-pressed={group.color === undefined}
              className={`rounded border px-1.5 py-1 text-xs ${
                group.color === undefined
                  ? "border-neutral-700 bg-neutral-800 text-white"
                  : "border-neutral-300 hover:bg-neutral-100"
              }`}
            >
              Auto
            </button>
          </span>
        </label>
        )}
        <SizeFields ids={[group.id]} units={units} />
        <VecFields
          title="Position"
          unit={units}
          value={group.position}
          step={units === "in" ? 0.125 : 1}
          toDisplay={(v) => mmToDisplay(v, units)}
          fromDisplay={(v) => mmFromDisplay(v, units)}
          onCommit={(v) => setTransform(group.id, v, group.rotation, group.scale)}
        />
        <RotateControl />
        <VecFields
          title="Scale"
          value={group.scale}
          step={0.1}
          onCommit={(v) => setTransform(group.id, group.position, group.rotation, v)}
        />
        <FlipRow />
        </fieldset>
        <TransparentRow />
        <p className="text-xs text-neutral-400">
          Double-click to edit the shapes inside; ⇧⌘G to ungroup.
        </p>
      </div>
    );
  }

  const node = selected[0] as ShapeNode;

  return (
    <div className="flex w-56 flex-col gap-4 overflow-y-auto border-l border-neutral-200 bg-white p-3">
      <div>
        <SelectionHeader icon={Box} title={KIND_LABELS[node.kind] ?? node.kind} />
        {node.locked && <LockedNote />}
      </div>
      <fieldset disabled={!!node.locked} className="contents">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="text-neutral-500">Type</span>
        <div className="flex overflow-hidden rounded-md border border-neutral-300 text-xs">
          {(["solid", "hole"] as const).map((role) => (
            <button
              key={role}
              onClick={() => updateShape(node.id, { role })}
              className={`px-2 py-1 capitalize ${
                node.role === role
                  ? "bg-neutral-800 text-white"
                  : "bg-white text-neutral-600 hover:bg-neutral-100"
              }`}
            >
              {role}
            </button>
          ))}
        </div>
      </div>

      <label className="flex items-center justify-between gap-2 text-sm">
        <span className="text-neutral-500">Color</span>
        <span className="flex items-center gap-1">
          <code className="color-code">{node.color.toUpperCase()}</code>
          <input
            type="color"
            value={node.color}
            onChange={(e) => updateShape(node.id, { color: e.target.value })}
            className="h-7 w-14 cursor-pointer rounded border border-neutral-300"
          />
        </span>
      </label>

      <SizeFields ids={[node.id]} units={units} />
      <VecFields
        title="Position"
        unit={units}
        value={node.position}
        step={units === "in" ? 0.125 : 1}
        toDisplay={(v) => mmToDisplay(v, units)}
        fromDisplay={(v) => mmFromDisplay(v, units)}
        onCommit={(v) => updateShape(node.id, { position: v })}
      />
      <RotateControl />
      <VecFields
        title="Scale"
        value={node.scale}
        step={0.1}
        onCommit={(v) => updateShape(node.id, { scale: v })}
      />
      <ShapeParams node={node} />
      <ShapeRounding node={node} />
      {["sketch", "revolve", "scribble"].includes(node.kind) && (
        <button
          onClick={() => useScene.getState().editSketch(node.id)}
          className="rounded border border-neutral-300 px-2 py-1 text-xs hover:bg-neutral-100"
        >
          Edit sketch (or double-click the shape)
        </button>
      )}
      <FlipRow />
      </fieldset>
      <TransparentRow />
    </div>
  );
}
