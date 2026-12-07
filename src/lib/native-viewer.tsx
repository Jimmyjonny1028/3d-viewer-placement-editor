import { CadViewer, type CadViewport } from "@tscircuit/3d-viewer"
import type { AnyCircuitElement } from "circuit-json"
import type { ManifoldToplevel } from "manifold-3d"
import makeManifold from "manifold-3d/manifold.js"
import manifoldWasm from "manifold-3d/manifold.wasm"
import { createRoot } from "react-dom/client"
import * as THREE from "three"
import type { BoardSide } from "../types"
import { CadMeshSnapshot } from "./cad-mesh-snapshot"
import {
  createPlacementCamera,
  type PlacementCameraOptions,
  type Projection,
} from "./placement-camera"
import { createPlacementGrid } from "./placement-grid"
import type { Pose, PoseMap } from "./placement-types"
import type { PlacementBoard } from "./read-placement-board"

export type { Projection, ViewName } from "./placement-camera"

type GeometryEngine = "jscad" | "manifold"

type Options = PlacementCameraOptions & {
  signal: AbortSignal
  resolveStaticAsset?: (url: string) => string
  cameraType?: Projection
  onProgress?: (fraction: number) => void
  onGeometryChange?: (ids: string[]) => void
}

let engine: Promise<ManifoldToplevel> | undefined

function prepareManifold() {
  const host = window as Window & { ManifoldModule?: ManifoldToplevel }
  if (host.ManifoldModule?.setup) return Promise.resolve(host.ManifoldModule)
  engine ??= (async () => {
    // The distributed package embeds the WASM so hosts need no asset loader.
    // Vite's development server provides a regular same-origin asset URL.
    const wasmBinary = manifoldWasm.startsWith("data:")
      ? Uint8Array.from(atob(manifoldWasm.split(",")[1]), (byte) =>
          byte.charCodeAt(0),
        )
      : undefined
    const options = { locateFile: () => manifoldWasm, wasmBinary }
    const module = await makeManifold(options)
    module.setup()
    host.ManifoldModule = module
    return module
  })().catch((error) => {
    engine = undefined
    throw error
  })
  return engine
}

function nextFrame(signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason)
      return
    }
    const id = requestAnimationFrame(() => {
      signal.removeEventListener("abort", cancel)
      resolve()
    })
    function cancel() {
      cancelAnimationFrame(id)
      reject(signal.reason)
    }
    signal.addEventListener("abort", cancel, { once: true })
  })
}

export async function createNativeViewer(
  container: HTMLElement,
  circuit: readonly AnyCircuitElement[],
  { board, parts, cadByPart }: PlacementBoard,
  callbacks: Options,
) {
  const { signal } = callbacks
  const geometryEngine = await prepareManifold().then<
    GeometryEngine,
    GeometryEngine
  >(
    () => "manifold",
    () => "jscad",
  )
  signal.throwIfAborted()

  const mount = document.createElement("div")
  const surface =
    getComputedStyle(container).getPropertyValue("--canvas-surface").trim() ||
    "#e6e8ea"
  Object.assign(mount.style, {
    position: "absolute",
    inset: "0",
    overflow: "hidden",
    background: surface,
  })
  container.append(mount)
  let sceneError: unknown
  const root = createRoot(mount, {
    onUncaughtError(error) {
      sceneError = error
    },
  })
  let unmounted = false
  function unmount() {
    if (unmounted) return
    unmounted = true
    signal.removeEventListener("abort", unmount)
    // The host can dispose the viewer during React effect cleanup.
    queueMicrotask(() => {
      root.unmount()
      mount.remove()
    })
  }
  signal.addEventListener("abort", unmount, { once: true })

  const circuitJson = structuredClone(
    circuit.map((item) =>
      item.type === "pcb_board"
        ? {
            ...item,
            width: board.width,
            height: board.height,
            center: board.center,
          }
        : item,
    ),
  )
  const mounted = { viewport: null as CadViewport | null }
  const onViewportReady = (viewport: CadViewport | null) => {
    mounted.viewport = viewport
  }
  root.render(
    <CadViewer
      circuitJson={circuitJson}
      geometryEngine={geometryEngine}
      cameraType={callbacks.cameraType ?? "orthographic"}
      interactionMode="external"
      renderMode="demand"
      foldPcbs={false}
      showGrid={false}
      resolveStaticAsset={callbacks.resolveStaticAsset}
      onViewportReady={onViewportReady}
    />,
  )

  const initializationDeadline = performance.now() + 20_000
  let readyViewport: CadViewport | null
  try {
    while (true) {
      if (sceneError) throw sceneError
      readyViewport = mounted.viewport
      if (
        readyViewport &&
        readyViewport
          .getBoardObjects(board.pcb_board_id)
          .some((root) => root.getObjectByProperty("isMesh", true))
      )
        break
      if (performance.now() > initializationDeadline)
        throw new Error("The CAD viewport could not create a PCB mesh.")
      await nextFrame(signal)
    }
  } catch (error) {
    unmount()
    throw error
  }

  const viewport = readyViewport
  const { canvas, addOverlay, requestRender, subscribeFrame } = viewport
  const getBoardObjects = () => viewport.getBoardObjects(board.pcb_board_id)
  const navigation = createPlacementCamera(viewport, board, callbacks)
  const grid = createPlacementGrid(board.width, board.height)
  const removeGrid = addOverlay(grid)
  function setGrid(visible: boolean) {
    if (grid.visible === visible) return
    grid.visible = visible
    requestRender()
  }
  const thickness = board.thickness || 1.6
  const roots = new Map<string, THREE.Object3D[]>()
  const originals = new Map<string, Pose>(
    parts.map(({ id, x, y, rot, side }) => [id, { x, y, rot, side }]),
  )
  const fallbacks = new Map<
    string,
    {
      mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>
      material: THREE.MeshStandardMaterial
      original: THREE.Matrix4
      detach: () => void
    }
  >()
  const watchedModels = new Map<string, CadMeshSnapshot>()

  for (const part of parts) {
    const groups = viewport.getComponentObjects(part.id)
    const meshes = new CadMeshSnapshot()
    meshes.refresh(groups)
    const models = cadByPart.get(part.id) ?? []
    const objects = [...groups]
    if (!meshes.hasMeshes) {
      // Unmodelled footprints remain selectable through an editor-owned envelope.
      const zSize = models[0]?.size?.z || Math.min(1.2, Math.max(0.35, part.h))
      const sign = part.side === "bottom" ? -1 : 1
      const material = new THREE.MeshStandardMaterial({
        color: "#859a96",
        roughness: 0.82,
      })
      const mesh = new THREE.Mesh(
        new THREE.BoxGeometry(part.w, part.h, zSize),
        material,
      )
      mesh.name = part.reference + " footprint envelope"
      mesh.userData.placementPartId = part.id
      mesh.position.set(
        part.nativePcb.center.x,
        part.nativePcb.center.y,
        (sign * (thickness + zSize)) / 2,
      )
      mesh.rotation.z = THREE.MathUtils.degToRad(part.rot)
      mesh.updateMatrix()
      mesh.matrixAutoUpdate = false
      const detach = addOverlay(mesh)
      fallbacks.set(part.id, {
        mesh,
        material,
        original: mesh.matrix.clone(),
        detach,
      })
      objects.push(mesh)
    }
    roots.set(part.id, objects)
    if (models.length || groups.length) watchedModels.set(part.id, meshes)
  }
  callbacks.onProgress?.(1)

  function removeFallback(id: string) {
    const fallback = fallbacks.get(id)
    if (!fallback) return
    fallback.detach()
    fallback.mesh.geometry.dispose()
    fallback.material.dispose()
    fallbacks.delete(id)
  }

  // Scene-graph changes schedule a demand frame, even if a remote model loads late.
  function refreshModels() {
    const changed: string[] = []
    for (const [id, meshes] of watchedModels) {
      const groups = viewport.getComponentObjects(id)
      if (!meshes.refresh(groups)) continue
      if (meshes.hasMeshes) removeFallback(id)
      const fallback = fallbacks.get(id)?.mesh
      roots.set(id, fallback ? [...groups, fallback] : [...groups])
      changed.push(id)
    }
    if (changed.length) callbacks.onGeometryChange?.(changed)
  }
  const stopWatchingModels = watchedModels.size
    ? subscribeFrame(refreshModels)
    : undefined

  const sideSign = (side: BoardSide) => (side === "bottom" ? -1 : 1)
  const rotation = new THREE.Matrix4()

  // CadViewport accepts a world-space delta from the loaded component pose.
  function applyPoses(poses: PoseMap) {
    const transforms = new Map<string, THREE.Matrix4>()
    for (const [id, original] of originals) {
      const pose = poses[id]
      if (
        !pose ||
        (pose.x === original.x &&
          pose.y === original.y &&
          pose.rot === original.rot &&
          pose.side === original.side)
      )
        continue
      const placement = new THREE.Matrix4()
        .makeTranslation(pose.x, pose.y, (sideSign(pose.side) * thickness) / 2)
        .multiply(rotation.makeRotationZ(THREE.MathUtils.degToRad(pose.rot)))
      if (pose.side !== original.side)
        placement.multiply(rotation.makeRotationX(Math.PI))
      placement
        .multiply(
          rotation.makeRotationZ(-THREE.MathUtils.degToRad(original.rot)),
        )
        .multiply(
          rotation.makeTranslation(
            -original.x,
            -original.y,
            (-sideSign(original.side) * thickness) / 2,
          ),
        )
      transforms.set(id, placement)
    }
    viewport.setComponentTransforms(transforms)
    for (const [id, { mesh, original }] of fallbacks) {
      const transform = transforms.get(id)
      mesh.matrix.copy(original)
      if (transform) mesh.matrix.premultiply(transform)
      mesh.updateWorldMatrix(true, false)
    }
  }

  let destroyed = false
  function destroy() {
    if (destroyed) return
    destroyed = true
    navigation.dispose()
    stopWatchingModels?.()
    for (const id of fallbacks.keys()) removeFallback(id)
    removeGrid()
    grid.geometry.dispose()
    grid.material.dispose()
    unmount()
  }
  return {
    THREE,
    canvas,
    roots,
    getBoardObjects,
    addOverlay,
    getPixelRatio: () => canvas.width / Math.max(1, canvas.clientWidth),
    get camera() {
      return navigation.camera
    },
    controls: navigation.controls,
    setView: navigation.setView,
    zoomBy: navigation.zoomBy,
    fit: navigation.fit,
    getProjection: navigation.getProjection,
    setProjection: navigation.setProjection,
    toggleProjection: navigation.toggleProjection,
    stopCameraMotion: navigation.stopCameraMotion,
    applyPoses,
    setGrid,
    destroy,
    requestRender,
    subscribeFrame,
  }
}

export type NativeViewer = Awaited<ReturnType<typeof createNativeViewer>>
