import {
  AmbientLight,
  BoxGeometry,
  Color,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from 'three';

export interface Stage {
  /** Draws one frame. The caller owns the frame loop. */
  render(): void;
  dispose(): void;
}

/** World units visible vertically at zoom 1. Placeholder until the real camera (M1-T1). */
const VIEW_HEIGHT = 60;

/**
 * Minimal three.js stage: a canvas that fills `container`, resizes with it and
 * shows a lit ground plane. Placeholder scene for M0; terrain arrives in M1.
 */
export function createStage(container: HTMLElement): Stage {
  const renderer = new WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const canvas = renderer.domElement;
  canvas.id = 'game';
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  const scene = new Scene();
  scene.background = new Color(0x10151c);

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  // Classic RTS angle: high, looking down at the origin from the south.
  camera.position.set(0, 80, 60);
  camera.lookAt(0, 0, 0);

  const ground = new Mesh(
    new PlaneGeometry(100, 60),
    new MeshStandardMaterial({ color: 0x4f6b3c, roughness: 1, metalness: 0 }),
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // A single block so the lighting direction is visible on the flat ground.
  const block = new Mesh(
    new BoxGeometry(6, 6, 6),
    new MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.9, metalness: 0 }),
  );
  block.position.set(0, 3, 0);
  scene.add(block);

  scene.add(new AmbientLight(0xffffff, 0.45));
  const sun = new DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(-40, 80, 30);
  scene.add(sun);

  function resize(width: number, height: number): void {
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.left = (-VIEW_HEIGHT * aspect) / 2;
    camera.right = (VIEW_HEIGHT * aspect) / 2;
    camera.top = VIEW_HEIGHT / 2;
    camera.bottom = -VIEW_HEIGHT / 2;
    camera.updateProjectionMatrix();
  }

  const observer = new ResizeObserver((entries) => {
    const rect = entries[0]?.contentRect;
    if (rect) resize(rect.width, rect.height);
  });
  observer.observe(container);
  resize(container.clientWidth, container.clientHeight);

  return {
    render() {
      renderer.render(scene, camera);
    },
    dispose() {
      observer.disconnect();
      ground.geometry.dispose();
      ground.material.dispose();
      block.geometry.dispose();
      block.material.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
