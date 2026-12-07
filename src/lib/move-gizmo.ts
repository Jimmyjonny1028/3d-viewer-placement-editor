import { Box3, Vector3 } from "three"
import type { BoardSide } from "../types"
import type { Point, Point3 } from "./placement-types"
import type { ViewportProjection } from "./viewport-projection"

export type BoardAxis = "X" | "Y"
export const BOARD_AXES: Readonly<Record<BoardAxis, Point>> = {
  X: { x: 1, y: 0 },
  Y: { x: 0, y: 1 },
}
export type MoveHandle = BoardAxis | "center"

interface GizmoAxis {
  axis: BoardAxis
  ux: number
  uy: number
  length: number
  tip: Point
  label: Point
}

interface MoveGizmo {
  worldOrigin: Point3
  origin: Point3
  axes: GizmoAxis[]
}

const colors = {
  X: { shaft: "#e74841", text: "#aa2824" },
  Y: { shaft: "#25ad64", text: "#08743c" },
}
const activeColor = "#ffd34c"

export function moveGizmoCenter(
  boxes: readonly (Box3 | undefined)[],
  surfaceOrigin: Point3,
  side: BoardSide,
): Point3 {
  const bounds = new Box3()
  const body = new Box3()
  for (const box of boxes) {
    if (!box) continue
    body.copy(box)
    // Through-hole pin tails across the board surface can skew the body's center.
    if (side === "top") body.min.z = Math.max(body.min.z, surfaceOrigin.z)
    else body.max.z = Math.min(body.max.z, surfaceOrigin.z)
    if (!body.isEmpty()) bounds.union(body)
  }
  return bounds.isEmpty() ? surfaceOrigin : bounds.getCenter(new Vector3())
}

// Both arrows share a viewport scale to preserve foreshortening while orbiting.
export function makeMoveGizmo(
  worldOrigin: Point3,
  projection: Pick<ViewportProjection, "project">,
  size: number,
): MoveGizmo | null {
  const origin = projection.project(worldOrigin.x, worldOrigin.y, worldOrigin.z)
  const vectors = (["X", "Y"] as const).map((axis) => {
    const direction = BOARD_AXES[axis]
    const p = projection.project(
      worldOrigin.x + direction.x,
      worldOrigin.y + direction.y,
      worldOrigin.z,
    )
    return { axis, x: p.x - origin.x, y: p.y - origin.y }
  })
  const pxPerUnit = Math.max(...vectors.map((v) => Math.hypot(v.x, v.y)))
  if (!Number.isFinite(pxPerUnit) || pxPerUnit < 1e-6 || Math.abs(origin.z) > 1)
    return null
  const scale = size / pxPerUnit
  const axes: GizmoAxis[] = []
  for (const vector of vectors) {
    const { axis } = vector,
      x = vector.x * scale,
      y = vector.y * scale,
      length = Math.hypot(x, y)
    if (length < 15) continue
    const ux = x / length,
      uy = y / length
    const tip = { x: origin.x + x, y: origin.y + y }
    axes.push({
      axis,
      ux,
      uy,
      length,
      tip,
      label: { x: tip.x + ux * 11, y: tip.y + uy * 11 },
    })
  }
  return { worldOrigin, origin, axes }
}

export function pickMoveHandle(
  gizmo: MoveGizmo | null,
  point: Point & { touch: boolean },
): { handle: MoveHandle; worldOrigin: Point3 } | null {
  if (!gizmo) return null
  const { worldOrigin, origin, axes } = gizmo
  const dx = point.x - origin.x,
    dy = point.y - origin.y
  if (Math.hypot(dx, dy) <= (point.touch ? 9 : 6))
    return { handle: "center", worldOrigin }
  let nearest: BoardAxis | null = null,
    best = Infinity
  for (const h of axes) {
    const along = dx * h.ux + dy * h.uy
    const t = Math.max(8, Math.min(h.length, along))
    const shaftDistance = Math.hypot(dx - t * h.ux, dy - t * h.uy)
    const labelDistance = Math.hypot(point.x - h.label.x, point.y - h.label.y)
    const tolerance = (point.touch ? 12 : 6.5) + (t > h.length - 15 ? 2 : 0)
    const distance = Math.min(
      shaftDistance / tolerance,
      labelDistance / (point.touch ? 15 : 10),
    )
    if (distance <= 1 && distance < best) {
      nearest = h.axis
      best = distance
    }
  }
  return nearest ? { handle: nearest, worldOrigin } : null
}

export function drawMoveGizmo(
  ctx: CanvasRenderingContext2D,
  gizmo: MoveGizmo | null,
  active: MoveHandle | null,
) {
  if (!gizmo) return
  const { origin, axes } = gizmo
  ctx.save()
  ctx.lineJoin = "round"
  ctx.lineCap = "round"
  for (const h of axes) {
    const { axis, ux, uy, tip, label } = h
    const color = active === axis ? activeColor : colors[axis].shaft
    ctx.beginPath()
    ctx.moveTo(origin.x, origin.y)
    ctx.lineTo(tip.x, tip.y)
    ctx.strokeStyle = "rgba(255,255,255,.94)"
    ctx.lineWidth = 6
    ctx.stroke()
    ctx.strokeStyle = color
    ctx.lineWidth = 3.5
    ctx.stroke()
    const head = Math.min(15, h.length * 0.43),
      width = head * 0.43
    ctx.beginPath()
    ctx.moveTo(tip.x, tip.y)
    ctx.lineTo(tip.x - head * ux - uy * width, tip.y - head * uy + ux * width)
    ctx.lineTo(tip.x - head * ux + uy * width, tip.y - head * uy - ux * width)
    ctx.closePath()
    ctx.strokeStyle = "rgba(255,255,255,.94)"
    ctx.lineWidth = 2.4
    ctx.stroke()
    ctx.fillStyle = color
    ctx.fill()
    ctx.font = "bold 13px system-ui, sans-serif"
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.strokeStyle = "rgba(255,255,255,.95)"
    ctx.lineWidth = 3.5
    ctx.strokeText(axis, label.x, label.y)
    ctx.fillStyle = active === axis ? "#8c6003" : colors[axis].text
    ctx.fillText(axis, label.x, label.y)
  }
  ctx.fillStyle = active === "center" ? activeColor : "#f5f8fb"
  ctx.strokeStyle = "#414d5a"
  ctx.lineWidth = 1.5
  ctx.fillRect(origin.x - 3.5, origin.y - 3.5, 7, 7)
  ctx.strokeRect(origin.x - 3.5, origin.y - 3.5, 7, 7)
  ctx.restore()
}
