import * as THREE from "three"

export function createPlacementGrid(width: number, height: number) {
  const geometry = new THREE.PlaneGeometry(1000, 1000)
  const material = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    depthTest: false,
    depthWrite: false,
    // Blend in the opaque pass so the grid is a backdrop even at grazing
    // angles, where the world XY plane projects in front of the board wall.
    blending: THREE.CustomBlending,
    blendSrc: THREE.SrcAlphaFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor,
    blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      sectionSize: { value: Math.max(1.5 * Math.max(width, height), 10) },
      gridColor: { value: new THREE.Color("#eeeeee") },
      sectionColor: { value: new THREE.Color("#ccccff") },
    },
    vertexShader: `
      varying vec2 gridXY;
      void main() {
        gridXY = position.xy + cameraPosition.xy;
        gl_Position = projectionMatrix * viewMatrix * vec4(gridXY, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 gridXY;
      uniform float sectionSize;
      uniform vec3 gridColor;
      uniform vec3 sectionColor;

      float gridLine(float size) {
        vec2 cell = gridXY / size;
        vec2 distanceToLine = abs(fract(cell - 0.5) - 0.5);
        vec2 line = distanceToLine / max(fwidth(cell), vec2(0.000001));
        return 1.0 - min(1.5 * min(line.x, line.y), 1.0);
      }

      void main() {
        float major = gridLine(sectionSize);
        float fade = 1.0 - smoothstep(100.0, 150.0, distance(gridXY, cameraPosition.xy));
        gl_FragColor = vec4(mix(gridColor, sectionColor, major), max(gridLine(3.0), major) * fade);
      }
    `,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.renderOrder = -Infinity
  mesh.frustumCulled = false
  return mesh
}
