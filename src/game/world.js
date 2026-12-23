import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BATTERY_CELLS, cellToWorld, getPelletCells } from './maze.js';

const GHOST_COLORS = {
  blinky: 0xff2a2a,
  pinky: 0xff77cc,
  inky: 0x00e5ff,
  clyde: 0xff9d2e,
};

export class ArenaWorld {
  constructor(canvas, onProgress) {
    this.canvas = canvas;
    this.onProgress = onProgress;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050811);
    this.scene.fog = new THREE.FogExp2(0x050811, 0.022);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    this.scene.environmentIntensity = 0.65;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      48,
      window.innerWidth / window.innerHeight,
      0.1,
      120
    );
    this.camera.position.set(0.5, 16, 15);

    this.ambientMixer = null;
    this.pacManRig = null;
    this.pacManTopPivot = null;
    this.pacManBotPivot = null;
    this.pacManLight = null;

    this.ghosts = {};
    this.batteries = new Map();
    this.doors = [];
    this.pelletMesh = null;
    this.pelletList = [];
    this.pelletDummy = new THREE.Object3D();

    this._setupLighting();
  }

  _setupLighting() {
    const hemi = new THREE.HemisphereLight(0x88b4ff, 0x101820, 0.95);
    this.scene.add(hemi);

    const keyDir = new THREE.DirectionalLight(0xeef6ff, 1.9);
    keyDir.position.set(-7, 18, 9);
    keyDir.castShadow = true;
    keyDir.shadow.mapSize.set(2048, 2048);
    keyDir.shadow.camera.near = 2;
    keyDir.shadow.camera.far = 45;
    keyDir.shadow.camera.left = -12;
    keyDir.shadow.camera.right = 12;
    keyDir.shadow.camera.top = 14;
    keyDir.shadow.camera.bottom = -12;
    keyDir.shadow.bias = -0.0006;
    this.scene.add(keyDir);

    // Zone accent lights matching the 4 sectors of the diorama
    // Top Labs & Garden
    const labsLight = new THREE.PointLight(0x88ccff, 6.5, 14, 1.4);
    labsLight.position.set(0.5, 2.5, -5.5);
    this.scene.add(labsLight);

    // Toxic Containment (bottom-left)
    const toxicLight = new THREE.PointLight(0x39ff6a, 10, 11, 1.5);
    toxicLight.position.set(-4.5, 1.4, 7.2);
    this.scene.add(toxicLight);

    // Nuclear Reactor Hall (bottom-right)
    const reactorLight = new THREE.PointLight(0x00e5ff, 11, 11, 1.5);
    reactorLight.position.set(5.2, 1.6, 7.2);
    this.scene.add(reactorLight);

    // Central Hall Hub
    const hubLight = new THREE.PointLight(0xffcf6b, 5.5, 10, 1.4);
    hubLight.position.set(0.5, 2.6, 0.2);
    this.scene.add(hubLight);
  }

  async load() {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('./draco/');

    const gltfLoader = new GLTFLoader();
    gltfLoader.setDRACOLoader(dracoLoader);

    const gltf = await new Promise((resolve, reject) => {
      gltfLoader.load(
        './models/pac-man_remaster.glb',
        resolve,
        (xhr) => {
          if (xhr.lengthComputable && this.onProgress) {
            this.onProgress(Math.min(100, Math.round((xhr.loaded / xhr.total) * 100)));
          }
        },
        reject
      );
    });
    dracoLoader.dispose();

    const root = gltf.scene;
    root.traverse((obj) => {
      if (obj.isMesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
        if (obj.material) {
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const mat of mats) {
            if (mat.name === 'water' || mat.name === 'Toxic_water_mat') {
              mat.transparent = true;
              mat.depthWrite = false;
            }
          }
        }
      }
    });
    this.scene.add(root);
    root.updateMatrixWorld(true);

    this._setupAmbientAnimations(root, gltf.animations);
    this._setupPacMan(root);
    this._setupGhosts(root);
    this._setupBatteries(root);
    this._setupDoors(root);
    this._setupPellets();
  }

  _setupAmbientAnimations(root, animations) {
    if (!animations || animations.length === 0) return;
    const clip = animations[0];
    const ambientTracks = clip.tracks.filter((track) => {
      const lower = track.name.toLowerCase();
      return (
        lower.startsWith('fan') ||
        lower.startsWith('turbo_generator') ||
        lower.startsWith('labs_vent')
      );
    });
    if (ambientTracks.length > 0) {
      const ambientClip = new THREE.AnimationClip('AmbientMachinery', clip.duration, ambientTracks);
      this.ambientMixer = new THREE.AnimationMixer(root);
      this.ambientMixer.clipAction(ambientClip).play();
    }
  }

  _findMeshUnder(node) {
    let found = null;
    node.traverse((c) => {
      if (!found && c.isMesh) found = c;
    });
    return found;
  }

  _setupPacMan(root) {
    const topCtrl = root.getObjectByName('pac_man_controller_477');
    const topBody = root.getObjectByName('pac-man_top_body_476');
    const botBody = root.getObjectByName('pac_man_bottom_body_778');

    this.pacManRig = new THREE.Group();
    this.pacManRig.name = 'PacManPlayerRig';
    this.pacManRig.position.set(0.5, 0.37, 6.5);

    this.pacManTopPivot = new THREE.Group();
    this.pacManBotPivot = new THREE.Group();

    const topMesh = topBody ? this._findMeshUnder(topBody) : null;
    const botMesh = botBody ? this._findMeshUnder(botBody) : null;

    if (topMesh) {
      topMesh.parent.remove(topMesh);
      topMesh.position.set(0, 0, 0);
      topMesh.rotation.set(0, 0, 0);
      topMesh.scale.set(1, 1, 1);
      // Clone material so Pac-Man pops cleanly with bright golden-yellow emissive
      topMesh.material = topMesh.material.clone();
      topMesh.material.emissiveIntensity = 1.15;
      this.pacManTopPivot.add(topMesh);
    }
    if (botMesh) {
      botMesh.parent.remove(botMesh);
      botMesh.position.set(0, 0, 0);
      botMesh.rotation.set(0, 0, 0);
      botMesh.scale.set(1, 1, 1);
      if (topMesh) {
        botMesh.material = topMesh.material;
      }
      this.pacManBotPivot.add(botMesh);
    }

    if (topCtrl) topCtrl.visible = false;
    if (botBody) botBody.visible = false;

    this.pacManRig.add(this.pacManTopPivot);
    this.pacManRig.add(this.pacManBotPivot);

    // Subtle warm spotlight / point light carried by Pac-Man
    this.pacManLight = new THREE.PointLight(0xffd54f, 4.2, 5.5, 1.7);
    this.pacManLight.position.set(0, 0.35, 0);
    this.pacManRig.add(this.pacManLight);

    this.scene.add(this.pacManRig);
  }

  _setupGhosts(root) {
    const specs = [
      { id: 'blinky', ctrlName: 'blinky_controller_479', rotateY: -Math.PI / 2 },
      { id: 'pinky', ctrlName: 'pinky_controller_483', rotateY: -Math.PI / 2 },
      { id: 'inky', ctrlName: 'inky_controller_485', rotateY: 0 },
      { id: 'clyde', ctrlName: 'clyde_controller_481', rotateY: 0 },
    ];

    for (const spec of specs) {
      const origCtrl = root.getObjectByName(spec.ctrlName);
      const rig = new THREE.Group();
      rig.name = `GhostRig_${spec.id}`;
      const meshPivot = new THREE.Group();
      meshPivot.rotation.y = spec.rotateY;

      let normalMat = null;
      let frightenedMat = null;
      let flashMat = null;
      let eyesMat = null;
      let ghostMesh = null;

      if (origCtrl) {
        ghostMesh = this._findMeshUnder(origCtrl);
        if (ghostMesh) {
          ghostMesh.parent.remove(ghostMesh);
          ghostMesh.position.set(0, 0, 0);
          ghostMesh.rotation.set(0, 0, 0);
          ghostMesh.scale.set(1, 1, 1);

          normalMat = ghostMesh.material.clone();
          normalMat.emissive = new THREE.Color(GHOST_COLORS[spec.id]);
          normalMat.emissiveIntensity = 0.25;
          ghostMesh.material = normalMat;

          frightenedMat = new THREE.MeshStandardMaterial({
            color: 0x1e56ff,
            emissive: 0x1b4dff,
            emissiveIntensity: 0.9,
            roughness: 0.35,
            metalness: 0.15,
          });

          flashMat = new THREE.MeshStandardMaterial({
            color: 0xffffff,
            emissive: 0xd9ecff,
            emissiveIntensity: 1.1,
            roughness: 0.3,
            metalness: 0.1,
          });

          eyesMat = new THREE.MeshStandardMaterial({
            color: 0xe6f9ff,
            emissive: 0x7cecff,
            emissiveIntensity: 1.4,
            transparent: true,
            opacity: 0.38,
            roughness: 0.2,
          });

          meshPivot.add(ghostMesh);
        }
        origCtrl.visible = false;
      }

      // Glowing eye/aura indicator (stays bright even when ghost is eaten!)
      const eyeGroup = new THREE.Group();
      const eyeGeo = new THREE.SphereGeometry(0.055, 10, 10);
      const eyeBallMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x9bf6ff,
        emissiveIntensity: 1.8,
      });
      const leftEye = new THREE.Mesh(eyeGeo, eyeBallMat);
      leftEye.position.set(-0.085, 0.08, 0.21);
      const rightEye = new THREE.Mesh(eyeGeo, eyeBallMat);
      rightEye.position.set(0.085, 0.08, 0.21);
      eyeGroup.add(leftEye, rightEye);
      eyeGroup.visible = false;

      const auraLight = new THREE.PointLight(GHOST_COLORS[spec.id], 2.2, 3.6, 1.8);
      auraLight.position.set(0, 0.25, 0);

      rig.add(meshPivot, eyeGroup, auraLight);
      this.scene.add(rig);

      this.ghosts[spec.id] = {
        id: spec.id,
        rig,
        meshPivot,
        ghostMesh,
        eyeGroup,
        auraLight,
        baseColor: GHOST_COLORS[spec.id],
        normalMat,
        frightenedMat,
        flashMat,
        eyesMat,
      };
    }
  }

  _setupBatteries(root) {
    for (const bInfo of BATTERY_CELLS) {
      const node = root.getObjectByName(bInfo.name);
      if (!node) continue;
      // Add subtle emerald/cyan emissive boost so batteries stand out clearly as Power Cells
      node.traverse((c) => {
        if (c.isMesh && c.material) {
          c.material = c.material.clone();
          c.material.emissive = new THREE.Color(0x38ff9c);
          c.material.emissiveIntensity = 1.15;
        }
      });
      const haloGeo = new THREE.RingGeometry(0.16, 0.23, 20);
      const haloMat = new THREE.MeshBasicMaterial({
        color: 0x38ff9c,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.72,
      });
      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.y = -0.14;
      node.add(halo);
      const light = new THREE.PointLight(0x38ff9c, 2.1, 2.6, 2);
      light.position.set(0, 0.12, 0);
      node.add(light);

      this.batteries.set(`${bInfo.ix},${bInfo.iz}`, {
        node,
        light,
        baseY: node.position.y,
        ix: bInfo.ix,
        iz: bInfo.iz,
        collected: false,
      });
    }
  }

  _setupDoors(root) {
    const halves = [];
    const box = new THREE.Box3();
    const center = new THREE.Vector3();

    root.traverse((obj) => {
      if (obj.name && obj.name.startsWith('door_section')) {
        box.setFromObject(obj);
        if (!box.isEmpty()) {
          box.getCenter(center);
          halves.push({
            obj,
            restPos: obj.position.clone(),
            worldCenter: center.clone(),
          });
        }
      }
    });

    const used = new Set();
    for (let i = 0; i < halves.length; i++) {
      if (used.has(i)) continue;
      let bestJ = -1;
      let bestDist = 1.1;
      for (let j = i + 1; j < halves.length; j++) {
        if (used.has(j)) continue;
        const d = halves[i].worldCenter.distanceTo(halves[j].worldCenter);
        if (d < bestDist) {
          bestDist = d;
          bestJ = j;
        }
      }
      if (bestJ !== -1) {
        used.add(i);
        used.add(bestJ);
        const a = halves[i];
        const b = halves[bestJ];
        const mid = new THREE.Vector3().addVectors(a.worldCenter, b.worldCenter).multiplyScalar(0.5);
        const dirA = new THREE.Vector3().subVectors(a.worldCenter, mid);
        dirA.y = 0;
        if (dirA.lengthSq() < 1e-6) dirA.set(0, 0, 1);
        dirA.normalize();
        const dirB = dirA.clone().negate();

        this.doors.push({
          mid,
          openProgress: 0,
          a: { obj: a.obj, restPos: a.restPos, slideDir: dirA },
          b: { obj: b.obj, restPos: b.restPos, slideDir: dirB },
        });
      }
    }
  }

  _setupPellets() {
    this.pelletList = getPelletCells().map((cell) => ({
      ...cell,
      collected: false,
      ...cellToWorld(cell.ix, cell.iz),
    }));

    const geo = new THREE.OctahedronGeometry(0.085, 1);
    const mat = new THREE.MeshStandardMaterial({
      color: 0xffe48f,
      emissive: 0xffb703,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.3,
    });

    this.pelletMesh = new THREE.InstancedMesh(geo, mat, this.pelletList.length);
    this.pelletMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pelletMesh.castShadow = false;
    this.pelletMesh.receiveShadow = false;
    this.scene.add(this.pelletMesh);
    this.updatePelletsVisual(0);
  }

  resetCollectibles() {
    for (const p of this.pelletList) {
      p.collected = false;
    }
    for (const b of this.batteries.values()) {
      b.collected = false;
      b.node.visible = true;
      b.light.intensity = 1.5;
    }
    this.updatePelletsVisual(0);
  }

  updatePelletsVisual(timeSec) {
    if (!this.pelletMesh) return;
    const bob = Math.sin(timeSec * 3.5) * 0.025;
    for (let i = 0; i < this.pelletList.length; i++) {
      const p = this.pelletList[i];
      if (p.collected) {
        this.pelletDummy.position.set(p.x, -10, p.z);
        this.pelletDummy.scale.setScalar(0.0001);
      } else {
        this.pelletDummy.position.set(p.x, 0.25 + bob, p.z);
        this.pelletDummy.rotation.set(0, timeSec * 1.8 + i * 0.2, 0);
        this.pelletDummy.scale.setScalar(1);
      }
      this.pelletDummy.updateMatrix();
      this.pelletMesh.setMatrixAt(i, this.pelletDummy.matrix);
    }
    this.pelletMesh.instanceMatrix.needsUpdate = true;
  }

  updateBatteriesVisual(timeSec) {
    for (const b of this.batteries.values()) {
      if (b.collected) continue;
      b.node.rotation.y = timeSec * 2.1;
      b.node.position.y = b.baseY + Math.sin(timeSec * 3.2 + b.ix) * 0.04;
      b.light.intensity = 1.35 + Math.sin(timeSec * 5.0) * 0.35;
    }
  }

  updateDoors(dt, actors, onDoorOpen) {
    const slideDist = 0.44;
    for (const door of this.doors) {
      let near = false;
      for (const act of actors) {
        const dx = act.x - door.mid.x;
        const dz = act.z - door.mid.z;
        if (dx * dx + dz * dz < 2.25) {
          near = true;
          break;
        }
      }
      const prev = door.openProgress;
      const target = near ? 1 : 0;
      const speed = near ? 8.5 : 4.5;
      door.openProgress += (target - door.openProgress) * Math.min(1, dt * speed);
      if (prev < 0.15 && door.openProgress >= 0.15 && onDoorOpen) {
        onDoorOpen();
      }
      const offset = door.openProgress * slideDist;
      door.a.obj.position.set(
        door.a.restPos.x + door.a.slideDir.x * offset,
        door.a.restPos.y,
        door.a.restPos.z + door.a.slideDir.z * offset
      );
      door.b.obj.position.set(
        door.b.restPos.x + door.b.slideDir.x * offset,
        door.b.restPos.y,
        door.b.restPos.z + door.b.slideDir.z * offset
      );
    }
  }

  setGhostVisual(id, mode, timeSec, frightenedRemaining) {
    const g = this.ghosts[id];
    if (!g || !g.ghostMesh) return;
    if (mode === 'EATEN') {
      g.ghostMesh.material = g.eyesMat;
      g.eyeGroup.visible = true;
      g.auraLight.color.setHex(0x7cecff);
      g.auraLight.intensity = 2.6;
    } else if (mode === 'FRIGHTENED') {
      const flashing = frightenedRemaining <= 2.0 && Math.floor(timeSec * 8) % 2 === 0;
      g.ghostMesh.material = flashing ? g.flashMat : g.frightenedMat;
      g.eyeGroup.visible = false;
      g.auraLight.color.setHex(flashing ? 0xffffff : 0x1b4dff);
      g.auraLight.intensity = 3.0;
    } else {
      g.ghostMesh.material = g.normalMat;
      g.eyeGroup.visible = false;
      g.auraLight.color.setHex(g.baseColor);
      g.auraLight.intensity = 2.2;
    }
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }
}
