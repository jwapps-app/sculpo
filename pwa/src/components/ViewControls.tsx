import { useEffect, useRef, useState } from "react";
import { Box, Check, Maximize, Minus, Plus } from "lucide-react";
import { sceneApi, type ViewName } from "../lib/sceneApi";
import { useScene } from "../state/store";

const VIEWS: { view: ViewName; label: string; key: string }[] = [
  { view: "top", label: "Top", key: "1" },
  { view: "front", label: "Front", key: "2" },
  { view: "right", label: "Right", key: "3" },
  { view: "iso", label: "Iso", key: "4" },
];

// Zoom, fit and the named views share one stack in the corner, so the model
// has the rest of the viewport to itself. The view cube covers the same
// views by clicking its faces; this menu is the labelled way in.
export function ViewControls() {
  const ortho = useScene((s) => s.ortho);
  const setOrtho = useScene((s) => s.setOrtho);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    // Capture, so Escape closes the menu and leaves the selection alone.
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setOpen(false);
    };
    window.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      window.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  return (
    <div className="view-controls" ref={root}>
      {open && (
        <div className="view-menu" role="menu" aria-label="Views">
          {VIEWS.map(({ view, label, key }) => (
            <button
              key={view}
              role="menuitem"
              onClick={() => {
                sceneApi.setView(view);
                setOpen(false);
              }}
            >
              {label}
              <kbd>{key}</kbd>
            </button>
          ))}
          <button
            role="menuitemcheckbox"
            aria-checked={ortho}
            className="view-menu-toggle"
            title="Toggle orthographic projection"
            onClick={() => setOrtho(!ortho)}
          >
            Orthographic
            {ortho && <Check size={14} strokeWidth={2.4} />}
          </button>
        </div>
      )}
      <div className="zoom-buttons">
        <button aria-label="Zoom in" title="Zoom in" onClick={() => sceneApi.zoomBy(1.25)}>
          <Plus size={17} />
        </button>
        <button aria-label="Zoom out" title="Zoom out" onClick={() => sceneApi.zoomBy(0.8)}>
          <Minus size={17} />
        </button>
        <button aria-label="Zoom to fit" title="Zoom to fit (F)" onClick={() => sceneApi.zoomToFit()}>
          <Maximize size={15} />
        </button>
        <button
          aria-label="Views"
          title="Views"
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((o) => !o)}
        >
          <Box size={16} />
        </button>
      </div>
    </div>
  );
}
