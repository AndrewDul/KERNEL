/** Kolory w shaderach są podane jak w CSS, a scena liczy światło liniowo. */
const LINEAR = `
vec3 linear(vec3 c){ return pow(max(c, vec3(0.0)), vec3(2.2)); }
float hash(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
`;

export const FLAT_VERTEX = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
uniform mat4 worldViewProjection;
varying vec2 vUV;
void main(){ vUV = uv; gl_Position = worldViewProjection * vec4(position, 1.0); }`;

/** Najwięcej hologramów, których światło odbija się w posadzce. */
export const MOST_SPOTS = 6;

/**
 * Tło całego ekranu. Miejsca są w jednostkach wzorca graficznego: ekran ma 941 jednostek
 * wysokości, a oś Y biegnie w dół.
 */
export const BACKDROP_FRAGMENT = `
precision highp float;
varying vec2 vUV;
uniform sampler2D glyphs;
uniform sampler2D mirror;
uniform float aspect, time, horizon, rain, grid;
uniform vec4 pix;                        // środek X, stopy Y, wysokość postaci, widoczność
uniform vec4 spots[${String(MOST_SPOTS)}];      // X, Y, szerokość, moc
uniform vec3 spotColors[${String(MOST_SPOTS)}];
${LINEAR}
const float SIZE = 941.0;

float glyph(vec2 cell, float digit){
  if (cell.x < 0.0 || cell.x > 1.0 || cell.y < 0.0 || cell.y > 1.0) return 0.0;
  return texture2D(glyphs, vec2((cell.x + digit) * 0.5, 1.0 - cell.y)).r;
}

// Poziome smugi szczotkowanej, mokrej posadzki.
float brushed(vec2 p){
  float a = hash(floor(p.y / 2.0) + floor(p.x / 230.0 + hash(floor(p.y / 2.0)) * 7.0) * 17.0);
  float b = 0.5 + 0.5 * sin(p.y * 0.83 + sin(p.x * 0.011 + p.y * 0.07) * 2.0);
  return mix(a, b, 0.5);
}

// Kolumna cyfr. Pod horyzontem widać jej rozmyte odbicie.
vec3 column(vec2 p, float id, float spacing, float rowSize, float seed, float gain){
  vec3 sum = vec3(0.0);
  float r1 = hash(id + seed), r2 = hash(id * 1.7 + seed + 3.1), r3 = hash(id * 2.3 + seed + 7.7);
  if (r3 < 0.12) return sum;
  float x = p.x - (id + 0.5 + (r1 - 0.5) * 0.55) * spacing;
  float trail = rowSize * mix(8.0, 18.0, r2);
  float travel = horizon + trail * 1.4;
  float head = fract(r1 * 7.3 + time * mix(0.026, 0.06, r3)) * travel;
  vec3 color = linear(r2 < 0.66 ? vec3(0.76, 0.38, 1.0) : vec3(0.86, 0.83, 0.95));
  float power = gain * mix(0.35, 1.0, hash(id * 3.7 + seed))
    // Za logo i Pixem deszcz jest przygaszony.
    * mix(0.22, 1.0, smoothstep(330.0, 470.0, abs(p.x - x - aspect * 0.5 * SIZE)));
  if (p.y < horizon) {
    float d = (head - p.y) / trail;
    float shape = smoothstep(0.0, 0.3, d) * (1.0 - smoothstep(0.4, 1.0, d));
    float row = floor(p.y / rowSize);
    float digit = step(0.5, hash(row * 5.3 + id * 11.0 + floor(time * 0.7 + r1 * 9.0)));
    float width = rowSize * 0.45;
    vec2 cell = vec2(x / width + 0.5, fract(p.y / rowSize) * 1.46 - 0.23);
    float mark = glyph(cell, digit);
    sum += color * shape * shape * power * (mark * 1.55 + 0.05 * exp(-pow(x / width, 2.0) * 2.2));
  } else {
    float up = horizon - (p.y - horizon) * 1.55;
    float d = (head - up) / trail;
    float shape = smoothstep(-0.12, 0.3, d) * (1.0 - smoothstep(0.35, 1.15, d));
    float spread = rowSize * mix(0.22, 0.4, clamp((p.y - horizon) / 190.0, 0.0, 1.0));
    float fade = exp(-(p.y - horizon) / 85.0);
    sum += color * shape * power * fade * exp(-pow(x / spread, 2.0)) * mix(0.12, 0.62, brushed(p));
  }
  return sum;
}

// Jedna warstwa kolumn. Szerokie odbicie wychodzi poza swoje pole, stąd sąsiednie pola.
vec3 columns(vec2 p, float spacing, float rowSize, float seed, float gain){
  float id = floor(p.x / spacing);
  vec3 sum = column(p, id, spacing, rowSize, seed, gain);
  if (p.y > horizon) {
    sum += column(p, id - 1.0, spacing, rowSize, seed, gain);
    sum += column(p, id + 1.0, spacing, rowSize, seed, gain);
  }
  return sum;
}

void main(){
  vec2 p = vec2(vUV.x * aspect, 1.0 - vUV.y) * SIZE;
  vec2 center = vec2(aspect * 0.5 * SIZE, SIZE * 0.5);
  vec3 color = linear(vec3(0.026, 0.026, 0.039));
  float side = length((p - center) / vec2(aspect * SIZE * 0.62, SIZE * 0.72));

  if (rain > 0.0) {
    vec3 wall = mix(vec3(0.069, 0.064, 0.086), vec3(0.038, 0.036, 0.052), smoothstep(0.3, 1.1, side));
    float below = (p.y - horizon) / (SIZE - horizon);
    vec3 ground = mix(vec3(0.079, 0.073, 0.098), vec3(0.052, 0.051, 0.066), smoothstep(0.0, 0.75, below));
    ground *= 0.9 + 0.2 * brushed(p);
    color = linear(mix(wall, ground, smoothstep(-2.0, 7.0, p.y - horizon)));
    color += columns(p, 71.0, 25.0, 1.0, 1.0);
    color += columns(p + vec2(23.0, 0.0), 53.0, 18.0, 51.0, 0.5);
    color += columns(p + vec2(9.0, 0.0), 37.0, 13.0, 97.0, 0.2);
  }

  if (grid > 0.0) {
    color = linear(mix(vec3(0.047, 0.044, 0.062), vec3(0.024, 0.024, 0.036), smoothstep(0.15, 0.95,
      length((p - vec2(pix.x, 560.0)) / vec2(760.0, 620.0)))));
    vec2 size = vec2(17.0, 22.7);
    vec2 cell = floor(p / size);
    float n = cell.x * 1.31 + cell.y * 57.7;
    float digit = step(0.5, hash(n + floor(time * 0.35 + hash(n) * 5.0)));
    vec2 inner = fract(p / size) * vec2(1.9, 1.9) - vec2(0.45, 0.45);
    float reach = 1.0 - smoothstep(0.44, 0.52, vUV.x) * step(1.0, aspect);
    color += linear(vec3(0.62, 0.56, 0.82)) * glyph(inner, digit) * (0.003 + 0.006 * hash(n + 9.0)) * reach;
    // Miękka plama światła na podłodze pod Pixem.
    vec2 pool = (p - vec2(pix.x, pix.y + 6.0)) / vec2(300.0, 60.0);
    color += linear(vec3(0.2, 0.175, 0.2)) * exp(-dot(pool, pool)) * (0.85 + 0.3 * brushed(p));
  }

  if (pix.w > 0.0) {
    float down = p.y - pix.y;
    vec2 contact = vec2((p.x - pix.x) / (pix.z * 0.27), (down - 1.0) / (down < 0.0 ? 13.0 : 9.0));
    color *= 1.0 - 0.9 * exp(-dot(contact, contact)) * pix.w;
    if (down > -6.0) {
      vec2 uv = vec2(vUV.x, 1.0 - (pix.y - down) / SIZE);
      vec3 image = vec3(0.0);
      for (int i = -2; i <= 2; i++) {
        uv.x = vUV.x + float(i) * (0.0008 + down * 0.000022) / aspect;
        image += texture2D(mirror, uv, 1.0 + down * 0.022).rgb;
      }
      color += min(image / 5.0, vec3(1.0)) * pix.w * exp(-max(down, 0.0) / 46.0)
        * mix(0.09, 0.19, brushed(p)) * smoothstep(-6.0, 3.0, down);
    }
  }

  for (int i = 0; i < ${String(MOST_SPOTS)}; i++) {
    vec4 spot = spots[i];
    if (spot.w <= 0.0) continue;
    float dx = p.x - spot.x, dy = p.y - spot.y;
    float down = max(0.0, dy - spot.z * 0.12);
    float lit = smoothstep(spot.z * 0.05, spot.z * 0.2, dy) * mix(0.55, 1.15, brushed(p * vec2(1.0, 1.4)));
    float core = exp(-pow(dx / (10.0 + down * 0.06), 2.0)) * exp(-down / 26.0) * 0.8;
    float wide = exp(-pow(dx / (spot.z * 0.42), 2.0)) * exp(-down / 34.0) * 0.085;
    float halo = exp(-dot(vec2(dx / spot.z, dy / (spot.z * 0.42)), vec2(dx / spot.z, dy / (spot.z * 0.42)))) * 0.007;
    color += linear(spotColors[i]) * spot.w * ((core + wide) * lit + halo);
  }
  gl_FragColor = vec4(color, 1.0);
}`;

/** Wiązka hologramu. Punkt (0, 0) to soczewka projektora, a jednostką jest piksel wzorca. */
export const BEAM_FRAGMENT = `
precision highp float;
varying vec2 vUV;
uniform vec3 tint;
uniform float time, power;
uniform vec4 area;    // szerokość i wysokość płaszczyzny, dół płaszczyzny, 1 = prostopadłościan napisu
uniform vec4 shape;   // wysokość stożka, połowa jego szerokości, wysokość napisu, połowa soczewki
${LINEAR}
void main(){
  vec2 p = vec2((vUV.x - 0.5) * area.x, vUV.y * area.y + area.z);
  float y = p.y / shape.x;
  float isBox = area.w;
  float spread = mix(shape.w, shape.y, isBox > 0.5 ? clamp(y, 0.0, 1.0) : max(y, 0.0));
  float u = p.x / spread;
  float inside = (1.0 - smoothstep(-1.2, 0.8, (abs(u) - 1.0) * spread)) * smoothstep(-0.01, 0.03, y);

  // Cienkie promienie o stałej grubości, różnej jasności i lekkim migotaniu.
  float rays = 0.0;
  float count = 7.0;
  for (int i = 0; i < 3; i++) {
    float cell = floor(u * count);
    float seed = cell + float(i) * 41.0;
    float away = (fract(u * count) - 0.2 - 0.6 * hash(seed)) / count * spread;
    float bright = hash(seed + 5.0);
    rays += exp(-away * away * 1.6) * bright * bright * (0.8 + 0.2 * sin(time * (0.5 + bright) + seed));
    count *= 2.1;
  }
  float edge = exp(-pow((1.0 - abs(u)) * spread, 2.0) * 0.55);

  float along = mix(2.8, 0.42, smoothstep(0.0, 0.75, y));
  float top = isBox > 0.5
    ? mix(1.0, 0.6, smoothstep(0.96, 1.04, y)) * (1.0 - smoothstep(0.1, 1.0, (p.y - shape.x) / shape.z))
    : 1.0 - smoothstep(0.42, 1.25, y);
  float side = isBox > 0.5 ? 1.0 : 1.0 - smoothstep(0.55, 1.0, abs(u)) * 0.75;
  float k = inside * top * side * along * (0.06 + rays * 0.13 + edge * 0.13 * isBox);

  // Kreski danych wznoszące się od soczewki.
  float middle = smoothstep(2.2, 0.9, abs(p.x));
  float dash = step(0.62, hash(floor(p.y / 11.0 - time * 1.6))) * step(0.12, fract(p.y / 11.0 - time * 1.6));
  k += middle * dash * smoothstep(0.06, 0.2, y) * (1.0 - smoothstep(0.55, 0.95, y)) * 0.75;
  float lane = abs(abs(u) - 0.42) * spread;
  float tick = step(0.8, hash(floor(p.y / 9.0 - time * 1.1) + (u > 0.0 ? 13.0 : 0.0)));
  k += smoothstep(1.6, 0.5, lane) * tick * smoothstep(0.2, 0.35, y) * (1.0 - smoothstep(0.5, 0.75, y)) * 0.55;

  vec2 q = p / vec2(shape.w * 2.1, shape.w * 0.85);
  float source = exp(-dot(q, q));
  float flare = exp(-length(p / vec2(1.0, 0.75)) / (shape.w * 1.7)) * 0.75;
  vec3 color = linear(tint) * (k * 1.25 + flare) + (linear(tint) * 0.7 + 0.5) * source * 1.7;
  // Poświata gaśnie przed krawędzią płaszczyzny, żeby nie było widać cięcia.
  color *= smoothstep(0.0, 26.0, p.y - area.z) * smoothstep(0.0, 0.06, min(vUV.x, 1.0 - vUV.x));
  gl_FragColor = vec4(color * power, 1.0);
}`;
