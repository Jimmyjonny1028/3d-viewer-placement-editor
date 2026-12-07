import { expect, mock, test } from "bun:test"
import type { CadViewport } from "@tscircuit/3d-viewer"
import { OrthographicCamera, Vector3 } from "three"
import { placementBoard } from "../src/example-data/placement-board"
import { createPlacementCamera } from "../src/lib/placement-camera"
import { readPlacementBoard } from "../src/lib/read-placement-board"

test("notifies overlays when orthographic zoom changes on a stationary camera", () => {
  const camera = new OrthographicCamera(-10, 10, 8, -8)
  const canvas = Object.assign(new EventTarget(), {
    clientWidth: 1000,
    clientHeight: 800,
    style: {},
    getRootNode: () => new EventTarget(),
  }) as HTMLCanvasElement
  const requestRender = mock(() => {})
  const viewport: CadViewport = {
    camera,
    canvas,
    requestRender,
    setProjection: () => {},
    pickComponent: () => undefined,
    getComponentObjects: () => [],
    getBoardObjects: () => [],
    setComponentTransforms: () => {},
    addOverlay: () => () => {},
    subscribeFrame: () => () => {},
  }
  const { board } = readPlacementBoard(placementBoard)
  const navigation = createPlacementCamera(viewport, board, {})
  const projectedEdge = () =>
    new Vector3(board.width / 2, 0, board.thickness / 2).project(camera).x
  const originalEdge = projectedEdge()
  const onChange = mock(projectedEdge)
  navigation.controls.addEventListener("change", onChange)

  try {
    navigation.zoomBy(0.5)
    navigation.zoomBy(1.5)
    navigation.fit()

    expect(onChange).toHaveBeenCalledTimes(3)
    expect(onChange.mock.results[0].value).toBeCloseTo(originalEdge * 0.5, 8)
    expect(onChange.mock.results[1].value).toBeCloseTo(originalEdge * 0.75, 8)
    expect(onChange.mock.results[2].value).toBeCloseTo(originalEdge, 8)
    expect(requestRender).toHaveBeenCalledTimes(3)
  } finally {
    navigation.dispose()
  }
})
