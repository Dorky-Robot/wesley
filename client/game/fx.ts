import * as THREE from "three";

// Small, short-lived things: sword arcs, sparks, puffs.

interface Spark { mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number; max: number }

export class Fx {
  readonly group = new THREE.Group();
  private sparks: Spark[] = [];
  private slashes: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private rings: Array<{ mesh: THREE.Mesh; life: number }> = [];
  private geo = new THREE.IcosahedronGeometry(0.09, 0);
  private slashGeo = new THREE.RingGeometry(1.1, 2.7, 18, 1, -Math.PI * 0.92, Math.PI * 0.84);
  private ringGeo = new THREE.RingGeometry(0.85, 1, 40);

  burst(x: number, y: number, z: number, color: number, count: number, speed = 5): void {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ color, transparent: true }));
      mesh.position.set(x, y, z);
      const a = Math.random() * Math.PI * 2;
      const up = Math.random();
      const max = 0.45 + Math.random() * 0.4;
      this.sparks.push({ mesh, vx: Math.cos(a) * speed * (1 - up * 0.5), vy: 2 + up * speed, vz: Math.sin(a) * speed * (1 - up * 0.5), life: max, max });
      this.group.add(mesh);
    }
  }

  slash(x: number, y: number, z: number, yaw: number, color = 0xffffff): void {
    const mesh = new THREE.Mesh(this.slashGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false }));
    const holder = new THREE.Group();
    mesh.rotation.x = -Math.PI / 2;
    holder.add(mesh);
    holder.position.set(x, y + 1.0, z);
    holder.rotation.y = yaw;
    this.group.add(holder);
    this.slashes.push({ mesh, life: 0.2 });
  }

  ring(x: number, y: number, z: number, color: number, size = 14): void {
    const mesh = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y + 0.25, z);
    mesh.userData.size = size;
    this.group.add(mesh);
    this.rings.push({ mesh, life: 1 });
  }

  tick(dt: number): void {
    for (const s of this.sparks) {
      s.life -= dt;
      s.vy -= 14 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, s.life / s.max);
      if (s.life <= 0) {
        (s.mesh.material as THREE.Material).dispose();
        this.group.remove(s.mesh);
      }
    }
    this.sparks = this.sparks.filter((s) => s.life > 0);
    for (const s of this.slashes) {
      s.life -= dt;
      (s.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, s.life / 0.2) * 0.75;
      s.mesh.scale.setScalar(1 + (0.2 - s.life) * 1.2);
      if (s.life <= 0) {
        (s.mesh.material as THREE.Material).dispose();
        s.mesh.parent?.removeFromParent();
      }
    }
    this.slashes = this.slashes.filter((s) => s.life > 0);
    for (const r of this.rings) {
      r.life -= dt * 1.1;
      const k = 1 - r.life;
      r.mesh.scale.setScalar(1 + k * (r.mesh.userData.size as number));
      (r.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, r.life) * 0.9;
      if (r.life <= 0) {
        (r.mesh.material as THREE.Material).dispose();
        this.group.remove(r.mesh);
      }
    }
    this.rings = this.rings.filter((r) => r.life > 0);
  }
}
