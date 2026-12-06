import { Mesh, type BufferGeometry, type Object3D } from "three"

// CAD can replace a mesh while keeping its parent and reusing its geometry.
export class CadMeshSnapshot {
  private roots: readonly Object3D[] = []
  private readonly meshes: { mesh: Mesh; geometry: BufferGeometry }[] = []

  get hasMeshes() {
    return this.meshes.length > 0
  }

  refresh(roots: readonly Object3D[]) {
    let changed =
      roots.length !== this.roots.length ||
      roots.some((root, i) => root !== this.roots[i])
    if (changed) this.roots = [...roots]
    let count = 0
    for (const root of roots)
      root.traverse((mesh) => {
        if (!(mesh instanceof Mesh)) return
        const entry = this.meshes[count]
        if (entry?.mesh !== mesh || entry.geometry !== mesh.geometry) {
          this.meshes[count] = { mesh, geometry: mesh.geometry }
          changed = true
        }
        count++
      })
    if (this.meshes.length !== count) {
      this.meshes.length = count
      changed = true
    }
    return changed
  }
}
