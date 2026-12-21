import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { LoadedModelBundle, AxisMode } from '../utils/zipSceneLoader';

export interface CameraSnapshot {
  position: [number, number, number];
  target: [number, number, number];
  near: number;
  far: number;
}

export interface ViewportHandle {
  resetCamera: (distance?: number, near?: number, far?: number) => void;
  focusOnBox: (box: THREE.Box3) => void;
  getCameraSnapshot: () => CameraSnapshot;
  restoreCameraSnapshot: (snap: CameraSnapshot) => void;
  setActiveModel: (bundle: LoadedModelBundle | null, wireframe: boolean) => void;
  setWireframe: (bundle: LoadedModelBundle | null, enabled: boolean) => void;
  setPixelRatioCap: (ratio: number) => void;
  getMaxAnisotropy: () => number;
  requestRender: () => void;
}

interface ViewportCanvasProps {
  activeTabId: string;
  activeBundle: LoadedModelBundle | null;
  axisMode: AxisMode;
  wireframe: boolean;
  ambientIntensity: number;
  isSoftwareGl: boolean;
  onViewportReady: (handle: ViewportHandle) => void;
  onFpsSample: (fps: number) => void;
  onCameraMoved?: (tabId: string, snap: CameraSnapshot) => void;
  onContextLost?: (tabId: string) => void;
}

export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function ViewportCanvas({
  activeTabId,
  activeBundle,
  wireframe,
  ambientIntensity,
  isSoftwareGl,
  onViewportReady,
  onFpsSample,
  onCameraMoved,
  onContextLost,
}: ViewportCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const ambientLightRef = useRef<THREE.AmbientLight | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const activeContainerRef = useRef<THREE.Group | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const requestRenderRef = useRef<() => void>(() => {});

  const callbacksRef = useRef({
    onViewportReady,
    onFpsSample,
    onCameraMoved,
    onContextLost,
  });
  callbacksRef.current = { onViewportReady, onFpsSample, onCameraMoved, onContextLost };

  const activeTabIdRef = useRef(activeTabId);
  activeTabIdRef.current = activeTabId;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x090d16);
    scene.fog = new THREE.FogExp2(0x090d16, 0.00018);
    sceneRef.current = scene;

    // Studio IBL environment so metallic/specular surfaces never go pitch black
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(45, width / height, 0.5, 100000);
    camera.position.set(160, 120, 160);
    cameraRef.current = camera;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.screenSpacePanning = false;
    controls.maxPolarAngle = Math.PI * 0.495;
    controls.minDistance = 2;
    controls.maxDistance = 80000;
    // Mobile touch mappings: 1-finger rotate, 2-finger dolly+pan
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN,
    };
    controlsRef.current = controls;

    // Balanced lighting rig
    const ambient = new THREE.AmbientLight(0xffffff, ambientIntensity);
    scene.add(ambient);
    ambientLightRef.current = ambient;

    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, 0.65);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.45);
    keyLight.position.set(280, 420, 220);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.5);
    rimLight.position.set(-220, 160, -260);
    scene.add(rimLight);

    const grid = new THREE.GridHelper(600, 30, 0x334155, 0x1e293b);
    grid.position.y = -0.05;
    scene.add(grid);
    gridRef.current = grid;

    const modelStage = new THREE.Group();
    scene.add(modelStage);
    activeContainerRef.current = modelStage;

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    // Lightweight FPS sampler via rolling rAF deltas (zero WebGL work)
    let fpsFrames = 0;
    let fpsWindowStart = performance.now();
    let fpsRafId = 0;

    const sampleFpsLoop = (now: number) => {
      if (disposed) return;
      fpsFrames += 1;
      const elapsed = now - fpsWindowStart;
      if (elapsed >= 900) {
        const measured = Math.round((fpsFrames * 1000) / elapsed);
        callbacksRef.current.onFpsSample(Math.max(1, Math.min(measured, 144)));
        fpsFrames = 0;
        fpsWindowStart = now;
      }
      fpsRafId = requestAnimationFrame(sampleFpsLoop);
    };
    fpsRafId = requestAnimationFrame(sampleFpsLoop);

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync === 'function') {
        const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
        gl.flush();
        const poll = () => {
          if (disposed) return;
          const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
          if (state === gl.UNSIGNALED) {
            frameId = window.setTimeout(poll, 5);
          } else {
            if (sync) gl.deleteSync(sync);
            frameId = window.setTimeout(cb, 80);
          }
        };
        frameId = window.setTimeout(poll, 5);
      } else {
        frameId = window.setTimeout(cb, 80);
      }
    }

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        const dampingActive = controls.enableDamping && controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || dampingActive) {
            requestRender();
          }
        };
        if (isSoftwareGl) {
          afterDraw(done);
        } else {
          done();
        }
      });
    };
    requestRenderRef.current = requestRender;

    const handleControlChange = () => {
      requestRender();
      callbacksRef.current.onCameraMoved?.(activeTabIdRef.current, {
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
        near: camera.near,
        far: camera.far,
      });
    };
    controls.addEventListener('change', handleControlChange);

    const handleResize = () => {
      if (!container) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(container);
    window.addEventListener('resize', handleResize);

    const applyWireframeToBundle = (bundle: LoadedModelBundle | null, enabled: boolean) => {
      if (!bundle) return;
      bundle.rootGroup.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || !mesh.material) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if ('wireframe' in mat) {
            (mat as THREE.MeshStandardMaterial).wireframe = enabled;
          }
        }
      });
    };

    const handle: ViewportHandle = {
      resetCamera: (distance = 180, near = 0.5, far = 100000) => {
        camera.near = near;
        camera.far = far;
        camera.updateProjectionMatrix();
        controls.maxDistance = Math.max(5000, far * 0.6);
        const offset = distance * 0.72;
        camera.position.set(offset, distance * 0.58, offset);
        controls.target.set(0, Math.min(20, distance * 0.08), 0);
        controls.update();
        requestRender();
      },
      focusOnBox: (box: THREE.Box3) => {
        if (box.isEmpty()) return;
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const maxDim = Math.max(size.x, size.y, size.z, 10);
        const fovRad = (camera.fov * Math.PI) / 180;
        const dist = Math.max(20, ((maxDim * 0.5) / Math.tan(fovRad * 0.5)) * 1.9);
        const offset = dist * 0.68;
        camera.position.set(center.x + offset, center.y + dist * 0.55, center.z + offset);
        controls.target.copy(center);
        camera.near = Math.max(0.1, Math.min(2, maxDim * 0.001));
        camera.far = Math.max(100000, maxDim * 80);
        camera.updateProjectionMatrix();
        controls.update();
        requestRender();
      },
      getCameraSnapshot: () => ({
        position: [camera.position.x, camera.position.y, camera.position.z],
        target: [controls.target.x, controls.target.y, controls.target.z],
        near: camera.near,
        far: camera.far,
      }),
      restoreCameraSnapshot: (snap: CameraSnapshot) => {
        camera.near = snap.near;
        camera.far = snap.far;
        camera.position.set(snap.position[0], snap.position[1], snap.position[2]);
        camera.updateProjectionMatrix();
        controls.target.set(snap.target[0], snap.target[1], snap.target[2]);
        controls.maxDistance = Math.max(5000, snap.far * 0.6);
        controls.update();
        requestRender();
      },
      setActiveModel: (bundle: LoadedModelBundle | null, wf: boolean) => {
        // Detach previous model without disposing (each tab keeps its own model until closed)
        while (modelStage.children.length > 0) {
          modelStage.remove(modelStage.children[0]);
        }
        if (bundle) {
          applyWireframeToBundle(bundle, wf);
          modelStage.add(bundle.rootGroup);
          // Adjust fog density gently to model scale
          const span = Math.max(100, bundle.alignmentDistance);
          if (scene.fog instanceof THREE.FogExp2) {
            scene.fog.density = Math.min(0.0004, 0.08 / (span * 6));
          }
          if (gridRef.current) {
            const gridSpan = Math.max(200, Math.ceil(span / 100) * 140);
            gridRef.current.scale.setScalar(gridSpan / 600);
          }
        }
        requestRender();
      },
      setWireframe: (bundle: LoadedModelBundle | null, enabled: boolean) => {
        applyWireframeToBundle(bundle, enabled);
        requestRender();
      },
      setPixelRatioCap: (ratio: number) => {
        const clamped = isSoftwareGl ? 1 : Math.max(1, Math.min(ratio, 2));
        if (Math.abs(renderer.getPixelRatio() - clamped) > 0.05) {
          renderer.setPixelRatio(clamped);
          const w = Math.max(1, container.clientWidth);
          const h = Math.max(1, container.clientHeight);
          renderer.setSize(w, h, false);
          requestRender();
        }
      },
      getMaxAnisotropy: () => renderer.capabilities.getMaxAnisotropy(),
      requestRender,
    };

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      callbacksRef.current.onContextLost?.(activeTabIdRef.current);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    callbacksRef.current.onViewportReady(handle);
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      cancelAnimationFrame(fpsRafId);
      clearTimeout(fpsRafId);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
      controls.removeEventListener('change', handleControlChange);
      controls.dispose();
      resizeObserver.disconnect();
      window.removeEventListener('resize', handleResize);
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [isSoftwareGl]);

  // Sync ambient intensity without recreating renderer
  useEffect(() => {
    if (ambientLightRef.current) {
      ambientLightRef.current.intensity = ambientIntensity;
      requestRenderRef.current();
    }
  }, [ambientIntensity]);

  // Keep wireframe synced if prop changes while bundle is mounted
  useEffect(() => {
    if (!activeBundle) return;
    activeBundle.rootGroup.traverse((child) => {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if ('wireframe' in mat) {
          (mat as THREE.MeshStandardMaterial).wireframe = wireframe;
        }
      }
    });
    requestRenderRef.current();
  }, [activeBundle, wireframe]);

  return (
    <div
      ref={mountRef}
      data-testid="three-viewport"
      className="absolute inset-0 w-full h-full select-none"
      aria-label="3D Map Viewport"
    />
  );
}
