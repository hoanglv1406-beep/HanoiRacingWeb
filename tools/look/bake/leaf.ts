// Nướng khóm lá từ cây quét thật của Poly Haven: cắt một khối cầu quanh chỗ lá dày, chụp thẳng thành ảnh màu có độ trong suốt.
// scripts/build-leaves.mjs mở trang này trong Chrome.
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

declare global { interface Window { bake: (url: string, radius: number, thin: number, shots: number, pixels: number) => Promise<string[]> } }

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true, premultipliedAlpha: false });
document.body.append(renderer.domElement); renderer.setClearColor(0, 0);

window.bake = async (url, radius, thin, shots, pixels) => {
  const scene = new THREE.Scene(), { scene: tree } = await new GLTFLoader().loadAsync(url), ball = { value: new THREE.Vector4() };
  tree.updateMatrixWorld(true); scene.add(tree);
  const points: THREE.Vector3[] = [];
  tree.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const { map, name } = node.material as THREE.MeshStandardMaterial, leaves = name.endsWith("leaves");
    if (!leaves && !name.endsWith("branches")) { node.visible = false; return; } // thân lớn che hết lá
    const material = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      shader.uniforms.ball = ball;
      shader.vertexShader = shader.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt;").replace("#include <project_vertex>", "#include <project_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz;");
      // Ảnh lá gốc để nền đen thay cho trong suốt. Lá phía sau tối dần cho khóm lá có chiều sâu.
      shader.fragmentShader = shader.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt; uniform vec4 ball;")
        .replace("#include <color_fragment>", `vec3 from = vAt - ball.xyz; vec3 way = normalize(from) * 5.0; // mép khóm lá lồi lõm, không tròn vo
          if (length(from) > ball.w * (0.80 + 0.11 * sin(way.x * 1.7 + way.y) + 0.09 * sin(way.y * 2.3 - way.z * 1.9 + 2.0))) discard;
          // Chỉ lấy một lát mỏng để khóm lá thưa, thấy trời qua kẽ lá.
          if (abs(dot(from, normalize(cameraPosition - ball.xyz))) > ball.w * ${thin.toFixed(2)}) discard;
          ${leaves ? "if (max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)) < 0.032) discard;" : ""}
          diffuseColor.rgb *= mix(0.45, 1.1, smoothstep(-0.4, 0.3, dot(from, normalize(cameraPosition - ball.xyz)) / ball.w));`);
    };
    node.material = material;
    if (leaves) { const at = node.geometry.getAttribute("position"), step = Math.ceil(at.count / 60000); for (let i = 0; i < at.count; i += step) points.push(new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(node.matrixWorld)); }
  });
  // Chỗ nhiều lá nhất, các lần chụp cách xa nhau.
  const picked: THREE.Vector3[] = [], ranked = points.filter((_, i) => i % 97 === 0).map((at) => ({ at, near: points.reduce((n, p) => n + Number(p.distanceToSquared(at) < radius * radius * 0.8), 0) })).sort((a, b) => b.near - a.near);
  for (const { at } of ranked) if (picked.length < shots && picked.every((p) => p.distanceTo(at) > radius * 2.2)) picked.push(at);
  renderer.setSize(pixels, pixels, false);
  const camera = new THREE.OrthographicCamera(-radius, radius, radius, -radius, 1, 60);
  return picked.map((at, i) => {
    ball.value.set(at.x, at.y, at.z, radius * 0.98);
    camera.position.copy(at).add(new THREE.Vector3(Math.sin(i * 2.1) * 12, 12, Math.cos(i * 2.1) * 12)); camera.lookAt(at); camera.updateMatrixWorld();
    renderer.render(scene, camera);
    return renderer.domElement.toDataURL("image/png");
  });
};
