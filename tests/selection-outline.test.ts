import { expect, test } from "bun:test"
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
} from "three"
import {
  createSelectionOutline,
  selectedMeshIds,
} from "../src/lib/selection-outline"

test("a multi-mesh component has one silhouette ID across material and group boundaries", () => {
  const material = new MeshStandardMaterial()
  const body = new Mesh(new BoxGeometry(), [material, material])
  const terminal = new Mesh(body.geometry, material)
  const nested = new Group().add(terminal)
  const placeholder = terminal.clone()
  placeholder.userData.placementLoading = true
  const resistor = new Group().add(body, nested, placeholder)
  const connector = terminal.clone()
  const roots = new Map<string, Object3D[]>([
    ["R2", [resistor]],
    ["J1", [connector]],
  ])
  const ids = selectedMeshIds(roots, ["R2", "J1"])
  expect(ids.get(body)).toBe(ids.get(terminal))
  expect(ids.get(terminal)).toBeGreaterThan(0)
  expect(ids.get(connector)).not.toBe(ids.get(body))
  expect(ids.has(placeholder)).toBe(false)
  expect(selectedMeshIds(roots, ["J1"]).has(body)).toBe(false)
  expect(body.material).toEqual([material, material])
  expect(connector.material).toBe(material)
})

test("clearing selection disables the render pass and disposing detaches it", () => {
  const scene = new Group()
  const part = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
  const outline = createSelectionOutline(
    new Map([["R2", [part]]]),
    (overlay) => {
      scene.add(overlay)
      return () => {
        scene.remove(overlay)
      }
    },
  )
  const pass = scene.children[0]
  const before = part.material
  expect(pass.visible).toBe(false)
  outline.update(["R2"])
  expect(pass.visible).toBe(true)
  expect(part.material).toBe(before)
  outline.update([])
  expect(pass.visible).toBe(false)
  outline.dispose()
  expect(scene.children).toHaveLength(0)
})
