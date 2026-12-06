import { expect, test } from "bun:test"
import { CadMeshSnapshot } from "../src/lib/cad-mesh-snapshot"
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
} from "three"
import {
  createSelectionOutline,
  SelectionMeshCache,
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
  const ids = selectedMeshIds(
    roots,
    new Map([
      ["R2", "direct"],
      ["J1", "child"],
    ]),
  )
  expect(ids.get(body)).toBe(ids.get(terminal))
  expect(ids.get(terminal)).toBeGreaterThan(0)
  expect(ids.get(connector)).not.toBe(ids.get(body))
  const inherited = selectedMeshIds(
    roots,
    new Map([
      ["R2", "child"],
      ["J1", "child"],
    ]),
  )
  expect(inherited.get(body)).not.toBe(ids.get(body))
  expect(inherited.get(connector)).toBe(ids.get(connector))
  expect(ids.has(placeholder)).toBe(false)
  expect(selectedMeshIds(roots, new Map([["J1", "direct"]])).has(body)).toBe(
    false,
  )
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
  outline.update(new Map([["R2", "direct"]]))
  expect(pass.visible).toBe(true)
  expect(part.material).toBe(before)
  outline.update(new Map())
  expect(pass.visible).toBe(false)
  outline.dispose()
  expect(scene.children).toHaveLength(0)
})

test("a selected part's outline follows its CAD meshes without reselecting", () => {
  const original = new Mesh(new BoxGeometry())
  const root = new Group().add(original)
  const scene = new Group()
  const outline = createSelectionOutline(new Map([["R2", [root]]]), (pass) => {
    scene.add(pass)
    return () => {
      scene.remove(pass)
    }
  })
  const pass = scene.children[0]
  outline.update(new Map([["R2", "direct"]]))
  expect(pass.visible).toBe(true)

  const placeholder = original.clone()
  placeholder.userData.placementLoading = true
  root.remove(original).add(placeholder)
  outline.refreshGeometry(["R2"])
  expect(pass.visible).toBe(false)

  const loaded = original.clone()
  root.remove(placeholder).add(loaded)
  outline.refreshGeometry(["J1"])
  expect(pass.visible).toBe(false)
  outline.refreshGeometry(["R2"])
  expect(pass.visible).toBe(true)

  outline.update(new Map())
  outline.refreshGeometry(["R2"])
  expect(pass.visible).toBe(false)
  outline.dispose()
})

test("a CAD replacement inherits the retired mesh's mask ID while the selection is unchanged", () => {
  const original = new Mesh(new BoxGeometry())
  const root = new Group().add(original)
  const child = original.clone()
  const cache = new SelectionMeshCache(
    new Map<string, Object3D[]>([
      ["R2", [root]],
      ["J1", [child]],
    ]),
  )
  const snapshot = new CadMeshSnapshot()
  snapshot.refresh([root])
  cache.update(
    new Map([
      ["R2", "direct"],
      ["J1", "child"],
    ]),
  )
  const directId = cache.byMesh.get(original)
  const childId = cache.byMesh.get(child)
  expect(directId).toBeDefined()
  expect(childId).toBeDefined()
  expect(directId).not.toBe(childId)

  const loaded = original.clone()
  expect(loaded.geometry).toBe(original.geometry)
  root.remove(original).add(loaded)
  if (snapshot.refresh([root])) cache.refreshGeometry(["R2"])
  expect(cache.byMesh.get(loaded)).toBe(directId)
  expect(cache.byMesh.has(original)).toBe(false)
  expect(cache.byMesh.get(child)).toBe(childId)
  expect(snapshot.refresh([root])).toBe(false)
  loaded.geometry = new BoxGeometry()
  expect(snapshot.refresh([root])).toBe(true)
  root.remove(loaded)
  expect(snapshot.refresh([root])).toBe(true)
  expect(snapshot.hasMeshes).toBe(false)
})
