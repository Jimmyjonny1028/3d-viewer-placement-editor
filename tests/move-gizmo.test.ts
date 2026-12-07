import { expect, test } from "bun:test"
import { Box3, Vector3 } from "three"
import {
  makeMoveGizmo,
  moveGizmoCenter,
  pickMoveHandle,
} from "../src/lib/move-gizmo"

const footprint = { x: 3, y: 1, z: 1 }

test("draws and picks the move handles halfway up the header above the PCB", () => {
  const header = new Box3(new Vector3(5, -4, -3), new Vector3(9, 0, 11))
  const center = moveGizmoCenter([header], footprint, "top")
  expect({ ...center }).toEqual({ x: 7, y: -2, z: 6 })
  expect(header.min.z).toBe(-3)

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

test("centers a bottom-side selection on the combined bounds below the PCB", () => {
  const header = new Box3(new Vector3(0, -4, -11), new Vector3(4, 0, 3))
  const resistor = new Box3(new Vector3(8, 2, -2), new Vector3(10, 4, -1))
  const center = moveGizmoCenter(
    [header, resistor, undefined],
    { ...footprint, z: -1 },
    "bottom",
  )
  expect({ ...center }).toEqual({ x: 5, y: 0, z: -6 })
})

test("centers a body with clearance above the board within its own bounds", () => {
  const body = new Box3(new Vector3(5, -4, 3), new Vector3(9, 0, 7))
  expect({ ...moveGizmoCenter([body], footprint, "top") }).toEqual({
    x: 7,
    y: -2,
    z: 5,
  })
})

test("uses the footprint position while model bounds are unavailable", () => {
  expect(moveGizmoCenter([undefined, new Box3()], footprint, "top")).toBe(
    footprint,
  )
})
