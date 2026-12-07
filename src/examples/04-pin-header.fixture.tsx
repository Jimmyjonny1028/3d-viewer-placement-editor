import type { AnyCircuitElement } from "circuit-json"
import { CircuitJson3dPlacementViewer } from "../index"
import powerIndicator from "./power-indicator.circuit.json"

function PowerIndicator() {
  return (
    <div style={{ position: "fixed", inset: 0 }}>
      <CircuitJson3dPlacementViewer
        circuitJson={powerIndicator as AnyCircuitElement[]}
        boardTitle="Power indicator"
      />
    </div>
  )
}

export default { "Power indicator": PowerIndicator }
