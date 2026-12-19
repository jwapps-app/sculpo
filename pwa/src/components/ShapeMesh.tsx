import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { ThreeEvent } from "@react-three/fiber";
import type { ShapeNode } from "../types/scene";
import { buildGeometry } from "../lib/primitives";
import { useManifoldLoaded } from "../lib/manifold";
import { workplaneFromHit } from "../lib/workplane";
import { worldNormal } from "../lib/transform";
import { gizmoState } from "../lib/gizmoState";
import { HOLE_COLOR, SELECTED_EDGE, SELECTED_GLOW, SURFACE } from "../constants/ui";
import { useScene } from "../state/store";

// Shared by shapes and groups: while the workplane tool is armed, a click on
// any face re-anchors the workplane instead of selecting.
export function handleMeshClick(e: ThreeEvent<MouseEvent>, nodeId: string) {
  const s = useScene.getState();
  // Rounding edges: faces are not targets, and the click must travel on to
  // the edge line it may also have landed on — the line and the face at an
  // edge are the same distance away, and either may be hit first.
  if (s.filletMode) return;
  e.stopPropagation();
  // A placement commit on top of this mesh also produces a click here; in
  // measure mode, clicks are measurement points, not selection.
  if (s.placing || s.measureMode || performance.now() - gizmoState.lastInteractionEnd < 300)
    return;
  if (s.workplaneArmed) {
    if (e.face) {
      s.setWorkplane(workplaneFromHit(e.point, worldNormal(e.face.normal, e.object.matrixWorld)));
    }
    return;
  }
  if (s.alignMode) {
    // Tinkercad's align: clicking a selected shape makes it the one the
    // others line up with, rather than collapsing the selection to it — which
    // used to drop out of align mode, since align needs two shapes.
    if (s.selection.includes(nodeId)) {
      s.toggleAlignAnchor(nodeId, e.shiftKey);
      return;
    }
    // Shift-click grows the selection without leaving align mode, so a third
    // shape can join two already lined up.
    if (e.shiftKey) {
      s.select(nodeId, true);
      return;
    }
    s.setAlignMode(false);
  }
  s.select(nodeId, e.shiftKey);
}

// Feature edges above this vertex count are skipped (imported meshes can be
// huge and organic scans have no meaningful edges anyway).
export const EDGE_VERTEX_LIMIT = 60_000;
export const EDGE_ANGLE = 30;

const OUTLINE_PX = 2.25;

// The outline is the shape drawn again inside-out, pushed outwards on screen
// by a fixed number of pixels, so only a rim shows past the shape itself. It
// keeps its width at any zoom and needs no second render pass.
const outlineMaterial = new THREE.ShaderMaterial({
  uniforms: {
    color: { value: new THREE.Color(SELECTED_EDGE) },
    width: { value: OUTLINE_PX },
    resolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: `
    uniform float width;
    uniform vec2 resolution;
    void main() {
      vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      vec3 n = normalize(normalMatrix * normal);
      vec2 dir = (projectionMatrix * vec4(n, 0.0)).xy;
      float len = length(dir);
      if (len > 1e-6) clip.xy += (dir / len) * (2.0 * width / resolution) * clip.w;
      gl_Position = clip;
    }`,
  fragmentShader: `
    uniform vec3 color;
    void main() {
      gl_FragColor = vec4(color, 1.0);
      #include <colorspace_fragment>
    }`,
  side: THREE.BackSide,
});

export function SelectionOutline({ geometry }: { geometry: THREE.BufferGeometry }) {
  if (!geometry.getAttribute("normal")) return null;
  return (
    <mesh
      geometry={geometry}
      material={outlineMaterial}
      raycast={() => null}
      onBeforeRender={(renderer) => {
        renderer.getDrawingBufferSize(outlineMaterial.uniforms.resolution.value);
        outlineMaterial.uniforms.width.value = OUTLINE_PX * renderer.getPixelRatio();
      }}
    />
  );
}

// Edges are drawn in a darker shade of the surface they sit on, so a model
// reads as one lit object and not as a line drawing filled with colour.
const EDGE_SHADE = 0.42;

export function MeshEdges({
  geometry,
  color,
  faded = false,
  selected = false,
}: {
  geometry: THREE.BufferGeometry;
  color: string;
  faded?: boolean;
  selected?: boolean;
}) {
  const edges = useMemo(() => {
    if (geometry.getAttribute("position").count > EDGE_VERTEX_LIMIT) return null;
    return new THREE.EdgesGeometry(geometry, EDGE_ANGLE);
  }, [geometry]);
  useEffect(() => () => edges?.dispose(), [edges]);
  const shade = useMemo(
    () => (selected ? SELECTED_EDGE : `#${new THREE.Color(color).multiplyScalar(EDGE_SHADE).getHexString()}`),
    [color, selected],
  );
  if (!edges) return null;
  return (
    <lineSegments geometry={edges} raycast={() => null}>
      <lineBasicMaterial
        color={shade}
        transparent
        opacity={faded ? 0.14 : selected ? 0.95 : 0.6}
      />
    </lineSegments>
  );
}

export function ShapeMesh({ node, dimmed = false }: { node: ShapeNode; dimmed?: boolean }) {
  const selected = useScene((s) => s.selection.includes(node.id));
  // Boxes with picked rounded edges are built by the boolean engine and show
  // sharp until it loads; rebuild when it does.
  const engineReady = useManifoldLoaded();

  const geometry = useMemo(
    () => buildGeometry(node),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [node.kind, JSON.stringify(node.params), engineReady],
  );

  // A replaced geometry's GPU buffers are freed. Nothing else would: the
  // renderer frees on dispose, and nobody else holds this object.
  useEffect(() => () => geometry?.dispose(), [geometry]);

  // Resize handles and the gizmo move the mesh directly while dragging, then
  // commit to the store. A box's commit folds its scale into w/d/h, so its
  // scale prop reads [1, 1, 1] before and after — unchanged as far as the
  // renderer can tell, which would leave the drag's stretch on the mesh on
  // top of the new size. Re-apply the committed transform whenever the node
  // or its geometry changes.
  const meshRef = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => {
    const m = meshRef.current;
    if (!m) return;
    m.position.set(...node.position);
    m.rotation.set(...node.rotation);
    m.scale.set(...node.scale);
  }, [node.position, node.rotation, node.scale, geometry]);

  if (node.hidden || !geometry) return null;

  const isHole = node.role === "hole";

  return (
    <mesh
      ref={meshRef}
      castShadow={!isHole && !dimmed && !node.transparent}
      name={node.id}
      userData={dimmed ? {} : { nodeId: node.id }}
      geometry={geometry}
      position={node.position}
      rotation={node.rotation}
      scale={node.scale}
      raycast={dimmed ? () => null : undefined}
      onClick={dimmed ? undefined : (e) => handleMeshClick(e, node.id)}
      onDoubleClick={
        dimmed
          ? undefined
          : (e) => {
              // Sketch-based shapes reopen their 2D editor.
              const s = useScene.getState();
              if (s.workplaneArmed || s.cruiseMode || s.placing) return;
              if (["sketch", "revolve", "scribble"].includes(node.kind)) {
                e.stopPropagation();
                s.editSketch(node.id);
              }
            }
      }
    >
      <meshStandardMaterial
        color={isHole ? HOLE_COLOR : node.color}
        transparent={isHole || dimmed || !!node.transparent}
        opacity={dimmed ? 0.15 : isHole ? 0.4 : node.transparent ? 0.45 : 1}
        emissive={selected && !dimmed ? SELECTED_EDGE : "#000000"}
        emissiveIntensity={selected && !dimmed ? SELECTED_GLOW : 0}
        roughness={SURFACE.roughness}
        metalness={SURFACE.metalness}
        side={THREE.DoubleSide}
      />
      <MeshEdges
        geometry={geometry}
        color={isHole ? HOLE_COLOR : node.color}
        faded={dimmed || isHole}
        selected={selected && !dimmed}
      />
      {selected && !dimmed && <SelectionOutline geometry={geometry} />}
    </mesh>
  );
}
