import * as THREE from "three";
import type { RoadGraph } from "./mapData";

/** Tim đường OSM vẽ đè lên map để soi độ khớp: vàng là một chiều, xanh là hai chiều. */
export function createCenterlines(graph: RoadGraph): THREE.LineSegments {
  const position: number[] = [], color: number[] = [];
  for (const { points, oneway } of graph.edges) {
    for (let i = 0; i + 1 < points.length; i += 1) {
      for (const [x, y, z] of [points[i]!, points[i + 1]!]) {
        position.push(x, y + 0.1, z);
        color.push(...(oneway ? [1, 0.75, 0] : [0, 0.8, 1]));
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false }));
  lines.renderOrder = 10;
  lines.visible = false;
  return lines;
}
