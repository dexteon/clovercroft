import * as THREE from 'three';
import type { Cell } from '../engine/types';

/** World-space center (y = 0) of a grid cell. */
export function cellToWorldPos(cell: Cell, size: number, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(cell.col - (size - 1) / 2, 0, cell.row - (size - 1) / 2);
}

/** Maps pointer events on the canvas to grid cells by raycasting a y = 0 plane. */
export class GridRaycaster {
  private readonly camera: THREE.Camera;
  private readonly dom: HTMLElement;
  private size: number;
  /** Raised cells (hills) and their top height. The ray hits a hill top before the ground behind it. */
  private raised: (cell: Cell) => boolean = () => false;
  private raisedHeight = 0;
  private readonly topPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private readonly ndc = new THREE.Vector2();
  private readonly hit = new THREE.Vector3();

  constructor(camera: THREE.Camera, dom: HTMLElement, size: number) {
    this.camera = camera;
    this.dom = dom;
    this.size = size;
  }

  setSize(size: number): void {
    this.size = size;
  }

  /** Which cells are raised (hills) and how high their tops are. */
  setRaised(fn: (cell: Cell) => boolean, height: number): void {
    this.raised = fn;
    this.raisedHeight = height;
  }

  private toCell(p: THREE.Vector3): Cell | null {
    const half = (this.size - 1) / 2;
    const col = Math.round(p.x + half);
    const row = Math.round(p.z + half);
    if (row < 0 || col < 0 || row >= this.size || col >= this.size) return null;
    return { row, col };
  }

  /** Cell under a client-space pointer position, or null when off the grid. */
  cellAt(clientX: number, clientY: number): Cell | null {
    const rect = this.dom.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    // Check raised tops first (they are nearer the camera), then the ground plane.
    if (this.raisedHeight > 0) {
      this.topPlane.constant = -this.raisedHeight;
      if (this.raycaster.ray.intersectPlane(this.topPlane, this.hit)) {
        const c = this.toCell(this.hit);
        if (c && this.raised(c)) return c;
      }
    }
    if (!this.raycaster.ray.intersectPlane(this.plane, this.hit)) return null;
    return this.toCell(this.hit);
  }
}
