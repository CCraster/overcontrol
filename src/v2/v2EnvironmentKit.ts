import * as THREE from 'three';
import { GeometryBatcher, createToonGradientMap } from './v2Models';
import { createIndustrialSign, createIndustrialTexture, type IndustrialSurface } from './v2Textures';

type Point = [number, number, number];
type Finish = keyof ReturnType<typeof createEnvironmentKit>['materials'];
type Pattern = IndustrialSurface | 'GATE-404' | 'MANUAL';
type Paint = 'frame' | Exclude<Finish, 'paint' | 'comicInk'> | `#${string}` | THREE.Color;

/** 一套材质由所属场景或对象池持有。复制瓦片只共享资源，不分别释放。 */
export function createEnvironmentKit() {
  const ramp = createToonGradientMap();
  const textures: THREE.Texture[] = [];
  const surfaces = new Map<THREE.Material, Pattern>();
  function toon(name: string, color: string, pattern?: Pattern) {
    const material = new THREE.MeshToonMaterial({
      name, color, gradientMap: ramp,
      emissive: name === 'paint' ? '#172437' : new THREE.Color(color).multiply(new THREE.Color('#364964')),
      vertexColors: name === 'paint',
    });
    if (pattern) surfaces.set(material, pattern);
    return material;
  }
  const materials = {
    concrete: toon('concrete', '#9fb3c6', 'concrete'),
    steel: toon('steel', '#788ba1', 'steel'),
    copper: toon('copper', '#d58a56', 'louver'),
    ceramic: toon('ceramic', '#ccd5dd', 'armor'),
    safety: toon('safety', '#f2b830', 'stripe'),
    joint: toon('joint', '#29384c'),
    paint: toon('paint', '#ffffff'),
    gate: toon('gate', '#ffffff', 'GATE-404'),
    manual: toon('manual', '#ffffff', 'MANUAL'),
    comicInk: new THREE.MeshToonMaterial({ name: 'comicInk', color: '#10192a', gradientMap: ramp, side: THREE.BackSide }),
  };
  const geometries: THREE.BufferGeometry[] = [];
  const box = new THREE.BoxGeometry();
  const cylinder = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  geometries.push(box, cylinder);

  function build(batch: GeometryBatcher<Finish>, outline: number) {
    const built = batch.buildGroup(materials, new Set(), outline);
    geometries.push(...built.geometries);
    for (const mesh of built.group.children) {
      // 只为当前关卡实际使用的表面创建贴图。
      const material = (mesh as THREE.Mesh<THREE.BufferGeometry, THREE.MeshToonMaterial>).material;
      const surface = surfaces.get(material);
      if (surface && !material.map) {
        const texture = surface === 'GATE-404' || surface === 'MANUAL'
          ? createIndustrialSign(surface) : createIndustrialTexture(surface);
        textures.push(texture);
        material.map = texture;
      }
      mesh.layers.set(1);
    }
    return built.group;
  }

  return {
    materials, box, cylinder, build,
    dispose() {
      geometries.forEach(g => g.dispose());
      textures.forEach(t => t.dispose());
      Object.values(materials).forEach(m => m.dispose());
      ramp.dispose();
    },
  };
}

export type EnvironmentKit = ReturnType<typeof createEnvironmentKit>;

/** 每个可独立运动的刚体只构建一次。统一坐标顺序为中心、尺寸、欧拉角。 */
export class IndustrialBatch {
  private readonly batch = new GeometryBatcher<Finish>();
  constructor(private readonly kit: EnvironmentKit) {}

  private add(geometry: THREE.BufferGeometry, paint: Paint, center: Point, size?: Point, rotation?: Point) {
    // 素色钢架与其他涂装共享顶点色，给移动吊架和远景机构留出绘制预算。
    if (paint === 'frame') paint = '#34465d';
    if (typeof paint !== 'string' || paint.startsWith('#')) {
      this.batch.add(geometry, 'paint', center, rotation, size, paint);
    } else {
      this.batch.add(geometry, paint as Finish, center, rotation, size);
    }
  }

  box(paint: Paint, center: Point, size: Point, rotation?: Point) {
    this.add(this.kit.box, paint, center, size, rotation);
  }

  cylinder(paint: Paint, center: Point, size: Point, rotation?: Point) {
    this.add(this.kit.cylinder, paint, center, size, rotation);
  }

  /** 自定义几何在写入合批副本后即可释放。 */
  part(paint: Paint, geometry: THREE.BufferGeometry, center: Point, rotation?: Point) {
    this.add(geometry, paint, center, undefined, rotation);
    geometry.dispose();
  }

  finish(outline = 0) {
    return this.kit.build(this.batch, outline);
  }
}

/** 货台和可破坏路障共用同一套箱体比例，门朝 +Z，侧面压筋沿长边排列。 */
export function addFreightContainer(b: IndustrialBatch, [x, y, z]: Point, [w, h, d]: Point, paint: Paint) {
  b.box(paint, [x, y, z], [w, h, d]);
  const face = z + d / 2;
  b.box('#243649', [x, y, face], [w * 0.96, h * 0.92, 0.05]);
  for (const side of [-1, 1]) {
    const edge = x + side * w / 2;
    const door = x + side * w * 0.235;
    b.box(paint, [door, y, face + 0.04], [w * 0.448, h * 0.86, 0.05]);
    b.cylinder('#b9c8cf', [door, y, face + 0.115], [0.082, h * 0.92, 0.082]);
    b.box('#34465d', [door + side * 0.1, y - h * 0.18, face + 0.15], [0.34, 0.09, 0.08]);
    for (const k of [-1, 1]) {
      const rimY = y + k * (h / 2 - 0.08);
      b.box('#415a71', [edge, rimY, z], [0.105, 0.14, d]);
      for (const end of [-1, 1]) {
        b.box('#afbbc0', [edge, rimY, z + end * (d / 2 - 0.06)], [0.19, 0.19, 0.25]);
      }
    }
    const ribs = Math.ceil(d / 0.54);
    for (let k = 0; k < ribs; k++) {
      b.box(paint, [edge, y, z + d * ((k + 0.5) / ribs - 0.5)], [0.15, h - 0.32, d * 0.52 / ribs]);
    }
  }
}

/** 同形零件共享一次绘制。父矩阵用于把局部挂件绑定到当前帧的主体姿态。 */
export class MovingParts {
  readonly mesh: THREE.InstancedMesh;
  private readonly transform = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private readonly ramp: THREE.Texture | null;
  constructor(group: THREE.Group, name: string, capacity: number, geometry: THREE.BufferGeometry, light = false) {
    this.ramp = light ? null : createToonGradientMap();
    const material = light ? new THREE.MeshBasicMaterial({ toneMapped: false })
      : new THREE.MeshToonMaterial({ gradientMap: this.ramp, emissive: '#101826' });
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.name = name;
    this.mesh.visible = this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(this.mesh);
  }

  begin() { this.mesh.count = 0; }

  add(color: THREE.ColorRepresentation, x: number, y: number, z: number, w: number, h: number, d: number,
      rx = 0, ry = 0, rz = 0, parent?: THREE.Matrix4) {
    const slot = this.mesh.count;
    if (slot >= this.mesh.instanceMatrix.count) throw new Error(this.mesh.name + ' 实例容量不足');
    const t = this.transform;
    t.position.set(x, y, z);
    t.rotation.set(rx, ry, rz);
    t.scale.set(w, h, d);
    t.updateMatrix();
    if (parent) t.matrix.premultiply(parent);
    this.mesh.setMatrixAt(slot, t.matrix);
    this.mesh.setColorAt(slot, this.tint.set(color));
    this.mesh.count++;
  }

  end() {
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.visible) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.ramp?.dispose();
  }
}
