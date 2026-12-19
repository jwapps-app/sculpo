import { useEffect, useRef, useState } from "react";
import {
  AlignStartVertical,
  ArrowDownToLine,
  Copy,
  Eye,
  FilePlus2,
  FileUp,
  FlipHorizontal2,
  FolderOpen,
  Frame,
  Group as GroupIcon,
  Hand,
  Layers,
  Lock,
  LockOpen,
  Magnet,
  Move,
  Download,
  RotateCw,
  Ruler,
  Save,
  Scaling,
  ChevronDown,
  Ellipsis,
  Trash2,
  Undo2,
  Redo2,
  EyeOff,
  Ungroup as UngroupIcon,
  TriangleAlert,
  Radius,
} from "lucide-react";
import { APP_NAME } from "../constants/branding";
import { ThemeToggle } from "./ThemeToggle";
import { useEngineStatus } from "../lib/manifold";
import { AXIS_COLORS } from "../constants/ui";
import { SNAP_STEPS } from "../lib/units";
import { useScene, undo, redo } from "../state/store";
import type { TransformMode } from "../state/store";
import { isGroup } from "../types/scene";
import { exportSceneStl } from "../lib/exportStl";
import { saveProjectFile, parseProjectFile } from "../lib/projectFile";
import { CloudPanel } from "./CloudPanel";

// Common FDM build plates (mm). Sizes, not brand promises.
const BED_PRESETS: { label: string; size: [number, number] }[] = [
  { label: "180 × 180", size: [180, 180] },
  { label: "220 × 220", size: [220, 220] },
  { label: "250 × 210", size: [250, 210] },
  { label: "256 × 256", size: [256, 256] },
  { label: "300 × 300", size: [300, 300] },
  { label: "350 × 350", size: [350, 350] },
];

const MODES: { mode: TransformMode; label: string; key: string; icon: typeof Move }[] = [
  { mode: "translate", label: "Move", key: "G", icon: Move },
  { mode: "rotate", label: "Rotate", key: "R", icon: RotateCw },
  { mode: "scale", label: "Scale", key: "S", icon: Scaling },
];

function IconButton({
  label,
  title,
  onClick,
  icon: Icon,
  active,
  disabled,
  showLabel = true,
}: {
  label: string;
  title?: string;
  onClick: () => void;
  icon: typeof Move;
  active?: boolean;
  disabled?: boolean;
  showLabel?: boolean;
}) {
  const short = label.split(" (")[0].split(" —")[0].split(" /")[0];
  return (
    <button
      onClick={onClick}
      title={title ?? label}
      aria-label={short}
      aria-pressed={active}
      disabled={disabled}
      className="tool"
    >
      <Icon size={17} strokeWidth={1.8} />
      {showLabel && <span>{short}</span>}
    </button>
  );
}

function Divider() {
  return <div className="toolbar-divider mx-1.5 h-5 w-px bg-neutral-200" />;
}

const AXES = ["X", "Y", "Z"] as const;

function Popover({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <>
      <div className="fixed inset-0 z-10" onClick={onClose} />
      <div className="tool-menu absolute right-0 top-full z-20 mt-1 rounded-md border border-neutral-200 bg-white p-2 shadow-lg">
        {children}
      </div>
    </>
  );
}

/** Shown only if the boolean engine could not start. Cuts still work through
 *  the compatibility engine, but its output is not watertight, and that is
 *  the kind of failure nobody notices until a slicer complains. */
function EngineWarning() {
  const status = useEngineStatus();
  if (status !== "failed") return null;
  return (
    <span
      role="status"
      title="The boolean engine failed to load, so groups are cut with the compatibility engine. Exports of grouped shapes may not be watertight. Check the browser console for the reason."
      className="ml-1 inline-flex items-center gap-1 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800"
    >
      <TriangleAlert size={12} />
      <span className="hidden sm:inline">Engine fallback</span>
    </span>
  );
}

export function Toolbar() {
  const mode = useScene((s) => s.transformMode);
  const setMode = useScene((s) => s.setTransformMode);
  const workplaneArmed = useScene((s) => s.workplaneArmed);
  const workplaneSet = useScene((s) => s.workplane !== null);
  const setWorkplaneArmed = useScene((s) => s.setWorkplaneArmed);
  const cruiseMode = useScene((s) => s.cruiseMode);
  const setCruiseMode = useScene((s) => s.setCruiseMode);
  const measureMode = useScene((s) => s.measureMode);
  const setMeasureMode = useScene((s) => s.setMeasureMode);
  const rulerOn = useScene((s) => s.rulerOrigin !== null || s.rulerPlacing);
  const toggleRuler = useScene((s) => s.toggleRuler);
  const dropSelectedToWorkplane = useScene((s) => s.dropSelectedToWorkplane);
  const selection = useScene((s) => s.selection);
  const nodes = useScene((s) => s.project.nodes);
  const projectId = useScene((s) => s.project.id);
  const projectName = useScene((s) => s.project.name);
  const deleteSelected = useScene((s) => s.deleteSelected);
  const duplicateSelected = useScene((s) => s.duplicateSelected);
  const groupSelected = useScene((s) => s.groupSelected);
  const ungroupSelected = useScene((s) => s.ungroupSelected);
  const alignMode = useScene((s) => s.alignMode);
  const setAlignMode = useScene((s) => s.setAlignMode);
  const filletMode = useScene((s) => s.filletMode);
  const setFilletMode = useScene((s) => s.setFilletMode);
  const mirrorSelected = useScene((s) => s.mirrorSelected);
  const toggleLockSelected = useScene((s) => s.toggleLockSelected);
  const hideSelected = useScene((s) => s.hideSelected);
  const showAll = useScene((s) => s.showAll);
  const setProjectName = useScene((s) => s.setProjectName);
  const loadProject = useScene((s) => s.loadProject);
  const newProject = useScene((s) => s.newProject);
  const addImportedMesh = useScene((s) => s.addImportedMesh);
  const anyHidden = useScene((s) => Object.values(s.project.nodes).some((n) => n.hidden));

  const fileInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState<{ name: string; cancel: () => void } | null>(null);
  const [menu, setMenu] = useState<"mirror" | "export" | "more" | "file" | null>(null);
  useEffect(() => {
    if (!menu) return;
    // Ahead of the scene's shortcuts, and the only one to hear it: Escape
    // with a menu open closes the menu, and leaves the selection alone.
    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopImmediatePropagation();
      setMenu(null);
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [menu]);

  const hasSelection = selection.length > 0;
  const canGroup = selection.length >= 2;
  const canUngroup = selection.some((id) => {
    const n = nodes[id];
    return n && isGroup(n);
  });
  const anyLocked = selection.some((id) => nodes[id]?.locked);

  const onExport = (format: "stl" | "obj", selectionOnly: boolean) => {
    setMenu(null);
    const state = useScene.getState();
    const { exported, skippedHoles, failed } = exportSceneStl(state.project, {
      format,
      onlyIds: selectionOnly ? state.selection : undefined,
    });
    const missing =
      failed > 0
        ? `${failed} object(s) produced no geometry and ${exported === 0 ? "could not be exported" : "are NOT in the file"} — check the groups that show nothing in the view.`
        : "";
    if (exported === 0) {
      alert(
        missing ||
          (selectionOnly
            ? "Nothing to export — the selection has no solid geometry."
            : "Nothing to export — the scene has no solid geometry."),
      );
    } else if (skippedHoles > 0 || failed > 0) {
      const holes =
        skippedHoles > 0
          ? `Skipped ${skippedHoles} loose hole(s) — a hole only cuts when grouped with a solid.`
          : "";
      alert([`Exported ${exported} object(s).`, missing, holes].filter(Boolean).join(" "));
    }
  };

  const onOpenFile = async (file: File) => {
    try {
      loadProject(parseProjectFile(await file.text()));
    } catch (err) {
      alert(err instanceof Error ? err.message : "Could not read project file.");
    }
  };

  const onNewProject = () => {
    const s = useScene.getState();
    const kept = s.cloudProjectId
      ? "It stays in your library."
      : "It is not saved anywhere else — export it first if you want to keep it.";
    if (s.project.rootOrder.length === 0 || confirm(`Start a new project? ${kept}`)) {
      newProject();
    }
  };

  const FILE_ACTIONS = [
    { icon: FilePlus2, label: "New project", onClick: onNewProject },
    {
      icon: FileUp,
      label: "Import STL / OBJ / SVG",
      disabled: !!importing,
      onClick: () => importInput.current?.click(),
    },
    { icon: FolderOpen, label: "Open project file", onClick: () => fileInput.current?.click() },
    {
      icon: Save,
      label: "Save project as JSON",
      onClick: () => saveProjectFile(useScene.getState().project),
    },
  ];

  return (
    <header className="editor-header">
      <div className="project-bar">
        <div className="brand" title={`${APP_NAME} build ${__BUILD_ID__}`}>
          <img src="/icon.svg" alt="" />
          <span>{APP_NAME}</span>
        </div>
        <div className="relative file-menu">
          <button
            className="bar-action"
            aria-label="Project files"
            title="Project files"
            aria-expanded={menu === "file"}
            onClick={() => setMenu("file")}
          >
            <FolderOpen size={18} />
            <ChevronDown size={13} />
          </button>
          {menu === "file" && (
            <Popover onClose={() => setMenu(null)}>
              <div className="w-56 space-y-1">
                {FILE_ACTIONS.map(({ icon: Icon, label, onClick, disabled }) => (
                  <button
                    key={label}
                    disabled={disabled}
                    onClick={() => {
                      setMenu(null);
                      onClick();
                    }}
                    className="flex w-full items-center gap-2 rounded px-2 py-2 text-left text-sm text-neutral-700 hover:bg-neutral-100"
                  >
                    <Icon size={17} strokeWidth={1.8} />
                    {label}
                  </button>
                ))}
              </div>
            </Popover>
          )}
        </div>
        <input
          key={projectId + ":" + projectName}
          defaultValue={projectName}
          onBlur={(e) => {
            const name = e.target.value.trim() || "Untitled";
            e.target.value = name;
            if (name !== projectName) setProjectName(name);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.value = projectName;
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
          maxLength={200}
          aria-label="Project name"
          title="Project name"
          className="project-title"
        />
        <CloudPanel />
        <div className="flex-1" />
        <EngineWarning />
        <ThemeToggle />
        <button
          className="bar-action import-action"
          aria-label="Import"
          title="Import STL, OBJ or SVG"
          disabled={!!importing}
          onClick={() => importInput.current?.click()}
        >
          <FileUp size={17} />
          <span>Import</span>
        </button>
        <div className="relative">
          <button
            onClick={() => setMenu(menu === "export" ? null : "export")}
            title="Export for printing"
            aria-label="Export"
            className="export-action"
            aria-expanded={menu === "export"}
          >
            <Download size={16} />
            <span>Export</span>
            <ChevronDown size={14} />
          </button>
          {menu === "export" && (
            <Popover onClose={() => setMenu(null)}>
              <div className="w-44 space-y-1">
                <button
                  onClick={() => onExport("stl", false)}
                  className="w-full rounded border border-neutral-300 px-2 py-1 text-left text-xs hover:bg-neutral-100"
                >
                  STL — everything
                </button>
                <button
                  onClick={() => onExport("stl", true)}
                  disabled={!hasSelection}
                  className="w-full rounded border border-neutral-300 px-2 py-1 text-left text-xs hover:bg-neutral-100 disabled:opacity-40"
                >
                  STL — selection only
                </button>
                <button
                  onClick={() => onExport("obj", false)}
                  className="w-full rounded border border-neutral-300 px-2 py-1 text-left text-xs hover:bg-neutral-100"
                >
                  OBJ — everything
                </button>
                <button
                  onClick={() => onExport("obj", true)}
                  disabled={!hasSelection}
                  className="w-full rounded border border-neutral-300 px-2 py-1 text-left text-xs hover:bg-neutral-100 disabled:opacity-40"
                >
                  OBJ — selection only
                </button>
              </div>
            </Popover>
          )}
        </div>
      </div>
      <nav className="tools" aria-label="Modeling tools">
        <IconButton icon={Undo2} onClick={undo} label="Undo (⌘Z)" showLabel={false} />
        <IconButton icon={Redo2} onClick={redo} label="Redo (⇧⌘Z)" showLabel={false} />
        <Divider />
        {MODES.map(({ mode: m, label, key, icon }) => (
          <IconButton
            key={m}
            icon={icon}
            active={mode === m}
            onClick={() => setMode(m)}
            label={label}
            title={`${label} (${key})`}
            showLabel
          />
        ))}

        <Divider />

        <IconButton icon={GroupIcon} onClick={groupSelected} disabled={!canGroup} label="Group (⌘G)" />
        <IconButton
          icon={UngroupIcon}
          onClick={ungroupSelected}
          disabled={!canUngroup}
          label="Ungroup (⇧⌘G)"
        />

        <IconButton
          icon={AlignStartVertical}
          onClick={() => setAlignMode(!alignMode)}
          disabled={selection.length < 2 && !alignMode}
          active={alignMode}
          label="Align (L) — click a shape to align to it, then a colored dot"
        />
        <IconButton
          icon={Radius}
          onClick={() => setFilletMode(!filletMode)}
          active={filletMode}
          label="Round edges (E) — click any edge to round it"
        />

        <div className="relative">
          <IconButton
            icon={FlipHorizontal2}
            onClick={() => setMenu(menu === "mirror" ? null : "mirror")}
            disabled={!hasSelection}
            active={menu === "mirror"}
            label="Mirror / flip selection"
          />
          {menu === "mirror" && (
            <Popover onClose={() => setMenu(null)}>
              <div className="flex gap-1">
                {AXES.map((axis, i) => (
                  <button
                    key={axis}
                    onClick={() => {
                      mirrorSelected(i as 0 | 1 | 2);
                      setMenu(null);
                    }}
                    className="w-10 rounded border border-neutral-300 px-1 py-1 text-xs font-bold hover:bg-neutral-100"
                    style={{ color: AXIS_COLORS[i] }}
                  >
                    {axis}
                  </button>
                ))}
              </div>
            </Popover>
          )}
        </div>

        <Divider />

        <IconButton
          icon={Ruler}
          active={measureMode}
          onClick={() => setMeasureMode(!measureMode)}
          label="Measure (M) — click two points; corners and midpoints snap"
        />

        <div className="relative">
          <IconButton
            icon={Ellipsis}
            label="More tools"
            active={menu === "more" || cruiseMode || rulerOn || workplaneArmed || workplaneSet}
            showLabel={false}
            onClick={() => setMenu("more")}
          />
          {menu === "more" && (
            <Popover onClose={() => setMenu(null)}>
              <div
                className="more-tools"
                onClick={(e) => {
                  if ((e.target as Element).closest("button")) setMenu(null);
                }}
              >
                <IconButton
                  icon={Layers}
                  active={workplaneArmed || workplaneSet}
                  onClick={() => setWorkplaneArmed(!workplaneArmed)}
                  label="Workplane (W) — click a face to build on it; empty space resets"
                />
                <IconButton
                  icon={Hand}
                  active={cruiseMode}
                  onClick={() => setCruiseMode(!cruiseMode)}
                  label="Cruise (C) — drag a shape along other surfaces to place it"
                />
                <IconButton
                  icon={Frame}
                  active={rulerOn}
                  onClick={toggleRuler}
                  label="Ruler — drop a datum; the selection shows live sizes and offsets"
                />

                <IconButton
                  icon={Copy}
                  onClick={duplicateSelected}
                  disabled={!hasSelection}
                  label="Duplicate (⌘D) — repeat after moving a copy to make a pattern"
                />
                <IconButton
                  icon={ArrowDownToLine}
                  onClick={dropSelectedToWorkplane}
                  disabled={!hasSelection}
                  label="Drop to workplane (D) — seat the selection on the plane"
                />
                <IconButton
                  icon={Trash2}
                  onClick={deleteSelected}
                  disabled={!hasSelection}
                  label="Delete (⌫)"
                />
                <IconButton
                  icon={anyLocked ? LockOpen : Lock}
                  onClick={toggleLockSelected}
                  disabled={!hasSelection}
                  label={anyLocked ? "Unlock selection" : "Lock selection"}
                />
                <IconButton
                  icon={EyeOff}
                  onClick={hideSelected}
                  disabled={!hasSelection}
                  label="Hide selection"
                />
                <IconButton
                  icon={Eye}
                  onClick={showAll}
                  disabled={!anyHidden}
                  label="Show all hidden objects"
                />
              </div>
            </Popover>
          )}
        </div>
      </nav>
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onOpenFile(file);
          e.target.value = "";
        }}
      />
      {importing && (
        <div className="fixed left-1/2 top-14 z-30 flex -translate-x-1/2 items-center gap-3 rounded bg-neutral-800/95 px-3 py-1.5 text-xs text-white shadow-lg">
          <span className="h-2 w-2 animate-pulse rounded-full bg-amber-400" />
          Importing {importing.name}…
          <button
            onClick={() => {
              importing.cancel();
              setImporting(null);
            }}
            className="rounded bg-white/20 px-2 py-0.5 hover:bg-white/30"
          >
            Cancel
          </button>
        </div>
      )}
      <input
        ref={importInput}
        type="file"
        accept=".stl,.obj,.svg"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (!file) return;
          try {
            // The importer runs in a worker: parsing and decimating a big
            // scan no longer freezes the page, and it can be cancelled.
            const { importMesh } = await import("../lib/importClient");
            const handle = importMesh(file, (tris) =>
              confirm(
                `This mesh has ${tris.toLocaleString()} triangles.\n\n` +
                  `OK — simplify to ~250,000 for smooth editing (an estimate of the ` +
                  `surface deviation is reported).\n` +
                  `Cancel — keep the full resolution (booleans and saves will be slower).`,
              ),
            );
            setImporting({ name: file.name, cancel: handle.cancel });
            // The design this import is for. One opened while a big file was
            // still being read must not have the mesh land in it.
            const into = useScene.getState().docToken;
            let imported;
            try {
              imported = await handle.result;
            } finally {
              setImporting(null);
            }
            const { params, name, triangles, simplifiedFrom, deviationMm } = imported;
            if (useScene.getState().docToken !== into) {
              alert(
                `“${file.name}” finished importing after another design was opened, so it was not added. Import it again here if you want it.`,
              );
              return;
            }
            addImportedMesh(params, name);
            if (simplifiedFrom) {
              const dev =
                deviationMm !== undefined && deviationMm < 0.005
                  ? "under 0.005"
                  : (deviationMm ?? 0).toFixed(3);
              alert(
                `Imported. Simplified from ${simplifiedFrom.toLocaleString()} to ` +
                  `${triangles.toLocaleString()} triangles — estimated surface deviation ` +
                  `${dev} mm.`,
              );
            }
          } catch (err) {
            if (err instanceof DOMException && err.name === "AbortError") return; // cancelled
            alert(err instanceof Error ? err.message : "Could not import the file.");
          }
        }}
      />
    </header>
  );
}

export function StatusBar() {
  const snap = useScene((s) => s.snap);
  const setSnap = useScene((s) => s.setSnap);
  const snapStep = useScene((s) => s.snapStep);
  const setSnapStep = useScene((s) => s.setSnapStep);
  const units = useScene((s) => s.units);
  const setUnits = useScene((s) => s.setUnits);
  const bed = useScene((s) => s.bed);
  const setBed = useScene((s) => s.setBed);
  const count = useScene((s) => s.selection.length);
  const selectClass = "status-select";
  const SETTINGS = [
    {
      label: "Snap grid",
      node: (
        <select
          value={snapStep}
          onChange={(e) => setSnapStep(Number(e.target.value))}
          title={`Snap grid size (${units})`}
          className={selectClass}
        >
          {SNAP_STEPS[units].map(({ value, label }) => (
            <option key={value} value={value}>
              {label} {units}
            </option>
          ))}
        </select>
      ),
    },
    {
      label: "Units",
      node: (
        <select
          value={units}
          onChange={(e) => setUnits(e.target.value as "mm" | "in")}
          title="Measurement units"
          className={selectClass}
        >
          <option value="mm">mm</option>
          <option value="in">in</option>
        </select>
      ),
    },
    {
      label: "Build plate",
      node: (
        <select
          value={bed ? `${bed[0]}x${bed[1]}` : ""}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return setBed(null);
            const [w, d] = v.split("x").map(Number);
            setBed([w, d]);
          }}
          title="Build plate — show your printer's footprint"
          className={selectClass}
        >
          <option value="">No plate</option>
          {BED_PRESETS.map((b) => (
            <option key={b.label} value={`${b.size[0]}x${b.size[1]}`}>
              {b.label} mm
            </option>
          ))}
        </select>
      ),
    },
  ];

  return (
    <footer className="status-bar">
      <button
        title="Snap to grid"
        aria-label="Snap to grid"
        aria-pressed={snap}
        onClick={() => setSnap(!snap)}
      >
        <Magnet size={16} />
        {snap ? "Snap" : "Off"}
      </button>
      {SETTINGS.map(({ label, node }) => (
        <label key={label}>
          <span className={label === "Snap grid" ? "sr-only" : ""}>{label}</span>
          {node}
        </label>
      ))}
      <span className="ml-auto">{count} selected</span>
    </footer>
  );
}
