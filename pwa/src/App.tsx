import { PanelLeft, PanelRight } from "lucide-react";
import { useEffect, useState } from "react";
import { Toolbar, StatusBar } from "./components/Toolbar";
import { Palette } from "./components/Palette";
import { Viewport } from "./components/Viewport";
import { Inspector } from "./components/Inspector";
import { SketchDialog } from "./components/SketchDialog";
import { SignInGate } from "./components/SignInGate";
import { useShortcuts } from "./hooks/useShortcuts";
import { useAuth } from "./state/auth";
import { startCloudSync } from "./state/cloudSync";

export default function App() {
  useShortcuts();
  const [left, setLeft] = useState(true);
  const [right, setRight] = useState(() => window.innerWidth >= 900);
  // A window narrowed past the point where both panels fit keeps one: the
  // shapes, which is the one a new design needs.
  useEffect(() => {
    const narrow = window.matchMedia?.("(max-width: 719px)");
    if (!narrow) return;
    const settle = () => {
      if (narrow.matches && left) setRight(false);
    };
    narrow.addEventListener("change", settle);
    return () => narrow.removeEventListener("change", settle);
  }, [left]);
  const status = useAuth((s) => s.status);

  useEffect(() => {
    useAuth.getState().init();
    return startCloudSync();
  }, []);

  // With a backend present, the workspace sits behind sign-in. Without one
  // ("offline"), the standalone tool is open as always.
  if (status === "checking") {
    return <div className="h-screen bg-neutral-100" />;
  }
  if (status === "signed-out" || status === "unreachable") {
    return <SignInGate />;
  }

  return (
    <div className="editor">
      <Toolbar />
      <main className="workspace">
        {left && <Palette />}
        <div className="min-w-0 flex-1">
          <Viewport />
        </div>
        {right && (
          <aside className="inspector">
            <h2>Inspector</h2>
            <Inspector />
          </aside>
        )}
      </main>
      <div className="bottom-bar">
        <button
          aria-label="Toggle shapes"
          title="Toggle shapes"
          aria-expanded={left}
          onClick={() => {
            setLeft(!left);
            if (!left && window.innerWidth < 720) setRight(false);
          }}
        >
          <PanelLeft size={17} />
        </button>
        <StatusBar />
        <button
          aria-label="Toggle inspector"
          title="Toggle inspector"
          aria-expanded={right}
          onClick={() => {
            setRight(!right);
            if (!right && window.innerWidth < 720) setLeft(false);
          }}
        >
          <PanelRight size={17} />
        </button>
      </div>
      <SketchDialog />
    </div>
  );
}
