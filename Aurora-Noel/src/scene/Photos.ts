import * as T from 'three';

export type PhotoItem = {
    id: string;
    url: string;
    name: string;
    mesh: T.Mesh;
};

export class PhotoOrnaments {
    readonly group = new T.Group();
    items: PhotoItem[] = [];
    focus = -1;

    private loader = new T.TextureLoader();
    private frameMat = new T.MeshStandardMaterial({
        color: '#f3e6c8',
        roughness: 0.55,
        metalness: 0.1,
    });

    add(url: string, name: string, id?: string) {
        const key = id ?? `${Date.now()}_${Math.random().toString(16).slice(2)}`;
        const texture = this.loader.load(url);
        texture.colorSpace = T.SRGBColorSpace;

        const photoMat = new T.MeshBasicMaterial({ map: texture });
        const photo = new T.Mesh(new T.PlaneGeometry(0.42, 0.52), photoMat);
        photo.position.z = 0.02;

        const frame = new T.Mesh(new T.PlaneGeometry(0.5, 0.62), this.frameMat);
        const g = new T.Group();
        g.add(frame);
        g.add(photo);

        // 绕树螺旋分布
        const i = this.items.length;
        const t = (i % 12) / 12;
        const y = -1.8 + (i % 8) * 0.45;
        const r = 1.55 + (i % 3) * 0.18;
        const a = t * Math.PI * 2 + i * 0.35;
        g.position.set(Math.cos(a) * r, y, Math.sin(a) * r);
        g.lookAt(0, y, 0);
        g.scale.setScalar(0.95);

        // 用一个 invisible mesh 方便射线检测
        const pick = new T.Mesh(
            new T.PlaneGeometry(0.5, 0.62),
            new T.MeshBasicMaterial({ visible: false }),
        );
        g.add(pick);

        this.group.add(g);
        this.items.push({ id: key, url, name, mesh: pick });
        return key;
    }

    remove(id: string) {
        const idx = this.items.findIndex((p) => p.id === id);
        if (idx < 0) return;
        const item = this.items[idx];
        item.mesh.parent && this.group.remove(item.mesh.parent);
        URL.revokeObjectURL(item.url);
        this.items.splice(idx, 1);
        if (this.focus === idx) this.focus = -1;
        else if (this.focus > idx) this.focus -= 1;
    }

    clear() {
        [...this.items].forEach((p) => this.remove(p.id));
        this.focus = -1;
    }

    // 根据屏幕坐标找最近照片（0~1 的 x,y）
    pickAt(
        camera: T.Camera,
        x: number,
        y: number,
    ): number {
        const ray = new T.Raycaster();
        const ndc = new T.Vector2(x * 2 - 1, 1 - y * 2);
        ray.setFromCamera(ndc, camera);
        const meshes = this.items.map((p) => p.mesh);
        const hits = ray.intersectObjects(meshes, false);
        if (!hits.length) {
            this.focus = -1;
            return -1;
        }
        const hit = hits[0].object;
        const index = this.items.findIndex((p) => p.mesh === hit);
        this.focus = index;
        return index;
    }

    get focused(): boolean {
        return this.focus >= 0;
    }

    get focusedItem(): PhotoItem | null {
        return this.focus >= 0 ? this.items[this.focus] : null;
    }
}