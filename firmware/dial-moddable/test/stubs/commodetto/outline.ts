export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

class Path {
  points: [number, number][] = [];
  arc(x: number, y: number, radius: number, start: number, end: number) {
    const steps = 32;
    for (let index = 0; index <= steps; index++) {
      const angle = start + ((end - start) * index) / steps;
      this.points.push([x + Math.cos(angle) * radius, y + Math.sin(angle) * radius]);
    }
  }
  closePath() {}
}

const boundsOf = (points: [number, number][], grow: number): Bounds => {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const x = Math.min(...xs) - grow;
  const y = Math.min(...ys) - grow;
  return { x, y, width: Math.max(...xs) + grow - x, height: Math.max(...ys) + grow - y };
};

export class Outline {
  constructor(public bounds: Bounds) {}
  scale(factor: number) {
    this.bounds = { x: this.bounds.x * factor, y: this.bounds.y * factor, width: this.bounds.width * factor, height: this.bounds.height * factor };
    return this;
  }
  translate(dx: number, dy: number) {
    this.bounds = { ...this.bounds, x: this.bounds.x + dx, y: this.bounds.y + dy };
    return this;
  }
  static CanvasPath = Path;
  static LINECAP_BUTT = 0;
  static LINECAP_ROUND = 1;
  static LINEJOIN_ROUND = 1;
  static RoundRectPath(x: number, y: number, width: number, height: number, _radius: number) {
    const path = new Path();
    path.points.push([x, y], [x + width, y + height]);
    return path;
  }
  static SVGPath(_data: string) {
    const path = new Path();
    path.points.push([0, 0], [24, 24]);
    return path;
  }
  static fill(path: Path) {
    return new Outline(boundsOf(path.points, 0));
  }
  static stroke(path: Path, weight = 1, _cap = 0, _join = 0) {
    return new Outline(boundsOf(path.points, weight / 2));
  }
}
