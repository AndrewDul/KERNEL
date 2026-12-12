/**
 * A* over a square tile grid with 8 neighbours (no corner cutting), using a binary heap and buffers
 * that are allocated once and reused, so a search never creates garbage or scans long open lists.
 */
export class GridAStar {
  private readonly g: Float32Array;
  private readonly from: Int32Array;
  private readonly seen: Uint32Array;
  private readonly closed: Uint32Array;
  private heap: Int32Array;
  private heapF: Float32Array;
  private size = 0;
  private gen = 0;

  constructor(private readonly n: number) {
    const m = n * n;
    this.g = new Float32Array(m);
    this.from = new Int32Array(m);
    this.seen = new Uint32Array(m);
    this.closed = new Uint32Array(m);
    this.heap = new Int32Array(1024);
    this.heapF = new Float32Array(1024);
  }

  private push(node: number, f: number): void {
    if (this.size === this.heap.length) {
      const h = new Int32Array(this.size * 2), hf = new Float32Array(this.size * 2);
      h.set(this.heap);
      hf.set(this.heapF);
      this.heap = h;
      this.heapF = hf;
    }
    let k = this.size++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (this.heapF[p] <= f) break;
      this.heap[k] = this.heap[p];
      this.heapF[k] = this.heapF[p];
      k = p;
    }
    this.heap[k] = node;
    this.heapF[k] = f;
  }

  private pop(): number {
    const top = this.heap[0];
    const last = this.heap[--this.size], lf = this.heapF[this.size];
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && this.heapF[c + 1] < this.heapF[c]) c++;
      if (this.heapF[c] >= lf) break;
      this.heap[k] = this.heap[c];
      this.heapF[k] = this.heapF[c];
      k = c;
    }
    this.heap[k] = last;
    this.heapF[k] = lf;
    return top;
  }

  /** Tile centres from the tile after (si, sj) up to (gi, gj), or null when it cannot be reached. */
  search(si: number, sj: number, gi: number, gj: number, pass: (i: number, j: number) => boolean, maxIter = 20000): { i: number; j: number }[] | null {
    const N = this.n;
    if (si < 0 || sj < 0 || si >= N || sj >= N || gi < 0 || gj < 0 || gi >= N || gj >= N) return null;
    if (si === gi && sj === gj) return [];
    const gen = ++this.gen;
    this.size = 0;
    const start = si * N + sj, goal = gi * N + gj;
    this.seen[start] = gen;
    this.g[start] = 0;
    this.from[start] = -1;
    this.push(start, Math.hypot(si - gi, sj - gj));
    let iter = 0;
    while (this.size && iter++ < maxIter) {
      const cur = this.pop();
      if (this.closed[cur] === gen) continue;
      if (cur === goal) {
        const out: { i: number; j: number }[] = [];
        for (let n = cur; n !== start; n = this.from[n]) out.push({ i: Math.floor(n / N) + 0.5, j: (n % N) + 0.5 });
        return out.reverse();
      }
      this.closed[cur] = gen;
      const ci = Math.floor(cur / N), cj = cur % N;
      const gc = this.g[cur];
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
          const n = ni * N + nj;
          if (this.closed[n] === gen || !pass(ni, nj)) continue;
          if (di && dj && (!pass(ci + di, cj) || !pass(ci, cj + dj))) continue;
          const ng = gc + (di && dj ? 1.41421 : 1);
          if (this.seen[n] !== gen || ng < this.g[n]) {
            this.seen[n] = gen;
            this.g[n] = ng;
            this.from[n] = cur;
            this.push(n, ng + Math.hypot(ni - gi, nj - gj));
          }
        }
      }
    }
    return null;
  }
}
