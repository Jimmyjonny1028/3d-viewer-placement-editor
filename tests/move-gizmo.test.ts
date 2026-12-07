import { expect, test } from "bun:test"
import { Box3, Vector3 } from "three"
import {
  makeMoveGizmo,
  moveGizmoCenter,
  pickMoveHandle,
} from "../src/lib/move-gizmo"

const footprint = { x: 3, y: 1, z: 1 }

test("draws and picks the move handles at the center of a tall model", () => {
  const header = new Box3(new Vector3(5, -4, 1), new Vector3(9, 0, 11))
  const center = moveGizmoCenter([header], footprint)
  expect({ ...center }).toEqual({ x: 7, y: -2, z: 6 })

  const projection = {
    project: (x: number, y: number, z: number) => ({
      x: 100 + 8 * x + 3 * z,
      y: 90 - 8 * y - 4 * z,
      z: 0,
    }),
  }
  const gizmo = makeMoveGizmo(center, projection, 88)
  const origin = projection.project(7, -2, 6)
  expect(gizmo?.origin).toEqual(origin)
  for (const [handle, x, y] of [
    ["center", origin.x, origin.y],
    ["X", origin.x + 88, origin.y],
    ["Y", origin.x, origin.y - 88],
  ] as const) {
    expect(pickMoveHandle(gizmo, { x, y, touch: false })).toEqual({
      handle,
      worldOrigin: center,
    })
  }
})

test("centers a bottom-side selection on the combined model bounds", () => {
  const header = new Box3(new Vector3(0, -4, -11), new Vector3(4, 0, -1))
  const resistor = new Box3(new Vector3(8, 2, -2), new Vector3(10, 4, -1))
  const center = moveGizmoCenter([header, resistor, undefined], footprint)
  expect({ ...center }).toEqual({ x: 5, y: 0, z: -6 })
})

test("uses the footprint position while model bounds are unavailable", () => {
  expect(moveGizmoCenter([undefined, new Box3()], footprint)).toBe(footprint)
})
