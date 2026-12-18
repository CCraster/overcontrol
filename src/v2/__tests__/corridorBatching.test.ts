import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDamCorridorRig, createSanctuaryCorridorRig, createStageCorridorRig } from '../v2BiomeCorridors';
import { CORRIDOR_TILE_LENGTH, createScrollingCorridorRig } from '../v2PlayableAssets';
import { PlayableFirstScene } from '../PlayableFirstScene';
import type { V2Materials } from '../v2Models';

describe('G5 场景批处理回归：createScrollingCorridorRig 材质组完整保留', () => {
  it('全部 8 个预期静态材质组与 3 个特效平面均完整进入每一块循环瓦片', () => {
    const mk = (name: string) => {
      const m = new THREE.MeshBasicMaterial();
      m.name = name;
      return m;
    };

    const mats = {
      concrete: mk('concrete'),
      concreteDark: mk('concreteDark'),
      obsidian: mk('obsidian'),
      aiHazard: mk('aiHazard'),
      gunmetal: mk('gunmetal'),
      glowCyan: mk('glowCyan'),
      glowRed: mk('glowRed'),
      glowOrange: mk('glowOrange'),
      baySign: mk('baySign'),
    } as unknown as V2Materials;

    const serverLed = mk('serverLed');
    const scanGrid = mk('scanGrid');
    const shaft = mk('shaft');

    const rig = createScrollingCorridorRig(mats, serverLed, scanGrid, shaft);

    const expectedMatNames = [
      'concrete',
      'concreteDark',
      'obsidian',
      'aiHazard',
      'gunmetal',
      'glowCyan',
      'glowRed',
      'glowOrange',
      'serverLed',
      'scanGrid',
      'shaft',
    ];

    const strips = rig.group.children.filter((o): o is THREE.InstancedMesh => o instanceof THREE.InstancedMesh);
    expect(strips).toHaveLength(expectedMatNames.length);
    const matrix = new THREE.Matrix4();
    for (const distance of [0, 12, CORRIDOR_TILE_LENGTH + 8]) {
      rig.update(distance);
      for (let tile = 0; tile < 3; tile++) {
        const names = strips.map(strip => {
          expect(strip.count).toBe(3);
          strip.getMatrixAt(tile, matrix);
          expect(rig.group.position.z + matrix.elements[14]).toBeCloseTo(
            12 + distance % CORRIDOR_TILE_LENGTH - tile * CORRIDOR_TILE_LENGTH,
          );
          return (strip.material as THREE.Material).name;
        });
        expect(names.sort()).toEqual([...expectedMatNames].sort());
      }
    }
    rig.dispose();
  });

  it('第二幕巨涡大坝与第三幕奇点圣殿 3D 滚动生态瓦片正常构建、更新与释放', () => {
    const dam = createDamCorridorRig();
    expect(dam.actId).toBe('act2');
    expect(dam.group.children.length).toBeGreaterThanOrEqual(4); // 3 tiles + rain instanced mesh
    dam.update(42.5, 3.2, 0.2);
    dam.update(180.0, 9.8, 1.0);
    dam.dispose();

    const sanct = createSanctuaryCorridorRig();
    expect(sanct.actId).toBe('act3');
    expect(sanct.group.children.length).toBe(3); // 3 块循环瓦片，远景地标只挂载一次
    sanct.update(64.2, 5.1, 0.0);
    sanct.update(210.0, 12.4, 1.0);
    sanct.dispose();
  });
});

describe('1B 瓦片合批与手机中景', () => {
  it.each([
    ['1-1', 21], ['1-2', 15], ['2-1', 19], ['2-2', 28], ['2-3', 16],
    ['3-1', 12], ['3-2', 12], ['3-3', 16],
  ] as const)('%s 限制静态与动态网格总量，滚动复用同一组几何', (stage, budget) => {
    const rig = createStageCorridorRig(stage);
    const tiles = rig.group.children.filter(o => o.name === 'CorridorTile');
    expect(tiles).toHaveLength(3);
    const meshes: THREE.Mesh[] = [];
    rig.group.traverse(o => { if (o instanceof THREE.Mesh) meshes.push(o); });
    expect(meshes.length).toBeLessThanOrEqual(budget);
    for (const tile of tiles) {
      const walls = tile.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);
      expect(walls.length).toBeLessThanOrEqual(9);
      expect(walls.some(m => m.material instanceof THREE.MeshToonMaterial && m.material.name === 'comicInk')).toBe(true);
      for (const wall of walls) {
        if (wall.material instanceof THREE.ShaderMaterial && stage === '2-1') continue;
        if (!(wall.material instanceof THREE.MeshToonMaterial)) throw new Error('静态建筑材质必须使用 Toon');
        expect(wall.material.gradientMap?.minFilter).toBe(THREE.NearestFilter);
      }
      const wheels = tile.children.filter(o => o.name === 'Turbine');
      expect(wheels).toHaveLength(stage === '2-2' ? 2 : 0);
      for (const wheel of wheels) {
        expect(wheel.children).toHaveLength(2);
        expect(wheel.position.y).toBeCloseTo(4.9);
        expect(Math.abs(THREE.MathUtils.radToDeg(wheel.rotation.y))).toBeCloseTo(35);
      }
    }
    const geometry = meshes.map(m => m.geometry);
    rig.update(126, 1.8, 0, 0.5);
    const sun = rig.group.getObjectsByProperty('name', 'Coronagraph');
    expect(sun).toHaveLength(stage === '3-3' ? 1 : 0);
    if (sun.length) {
      const z = sun[0].getWorldPosition(new THREE.Vector3()).z;
      const gap = sun[0].children[0].position.x;
      rig.update(157, 5, 1, 0.5);
      expect(sun[0].getWorldPosition(new THREE.Vector3()).z).toBeCloseTo(z);
      expect(sun[0].children[0].position.x).toBeGreaterThan(gap);
    }
    meshes.forEach((mesh, i) => expect(mesh.geometry).toBe(geometry[i]));
    if (stage === '2-2') {
      // R3-P1-04：2-2 滚动至临界位置（worldZ ≈ 11.51）时，6 座涡轮保持可见，交由 Three.js 视锥裁切，避免 21:9/32:9 超宽屏提前消失
      rig.update(12.3, 2.4, 0, 0.5);
      const allWheels = rig.group.getObjectsByProperty('name', 'Turbine');
      expect(allWheels).toHaveLength(6);
      expect(allWheels.every((w) => w.visible)).toBe(true);
    }
    rig.dispose();
  });

  it.each(['1-1', '2-2', '3-3'] as const)('%s 在 390×844 中景采样岗亭窗面、轮缘或日冕，视线穿过结构间隙', stage => {
    const aspect = 390 / 844;
    const camera = new THREE.PerspectiveCamera(PlayableFirstScene.prototype['computeResponsiveFov'](aspect), aspect, 0.2, 160);
    camera.position.set(0, 6.55, 15.2);
    camera.lookAt(0, 1.42, -10.5);
    camera.updateMatrixWorld();
    const rig = createStageCorridorRig(stage);
    const ray = new THREE.Raycaster();
    ray.layers.enableAll();
    const wheels = rig.group.getObjectsByProperty('name', 'Turbine');
    const surfaces: THREE.Mesh[] = [];
    rig.group.traverse(o => {
      if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh) && o.material.name !== 'comicInk') surfaces.push(o);
    });
    for (let offset = 0; offset < 26.4; offset += 4) {
      rig.update(offset, 3, 0);
      rig.group.updateMatrixWorld();
      let target: THREE.Object3D | undefined;
      const points: THREE.Vector3[] = [];
      if (stage === '1-1') {
        const tile = rig.group.children.find(c => Math.abs(c.position.z + 24) <= 13.2)!;
        for (const s of [-1, 1]) for (const y of [3.4, 4.5]) for (const x of [5.1, 5.97, 6.8])
          points.push(new THREE.Vector3(s * x, y, tile.position.z - 4.84));
      } else {
        const distance = (o: THREE.Object3D) => Math.abs(o.getWorldPosition(new THREE.Vector3()).z + 31.8);
        target = stage === '2-2' ? wheels.sort((a, b) => distance(a) - distance(b))[0] : rig.group.getObjectByName('Coronagraph')!;
        const [radius, depth] = stage === '2-2' ? [2.77, 0.43] : [6.4, 1.5];
        for (let k = 0; k < 24; k++) {
          const a = Math.PI * k / 12;
          points.push(new THREE.Vector3(radius * Math.cos(a), radius * Math.sin(a), depth).applyMatrix4(target.matrixWorld));
        }
      }
      const blockers = surfaces.filter(o => !target || !target.getObjectById(o.id));
      for (const point of points) {
        const ndc = point.clone().project(camera);
        expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y))).toBeLessThan(1);
        ray.set(camera.position, point.clone().sub(camera.position).normalize());
        ray.far = point.distanceTo(camera.position) - 0.2;
        expect(ray.intersectObjects(blockers, false), '滚动距离 ' + offset).toHaveLength(0);
      }
    }
    rig.dispose();
  });
});
