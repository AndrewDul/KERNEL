import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder.js';
import type { Mesh } from '@babylonjs/core/Meshes/mesh.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { t, type TextKey } from '../../../i18n/index.js';
import type { SkyState } from '../../daytime/skyState.js';
import type { Interior } from '../interiors.js';

const W = 512;
const H = 384;
/** Obraz odświeża się osiem razy na sekundę i tylko wtedy, gdy ktoś może go zobaczyć. */
const FRAME = 1 / 8;

type Show = 'ident' | 'news' | 'weather' | 'trip' | 'parts' | 'service' | 'lake' | 'delivery';
/** Ramówka powtarza się co 132 sekundy zegara świata, a warianty reklam zmieniają się co godzinę. */
const SLOTS: readonly (readonly [readonly Show[], number])[] = [
  [['ident'], 6], [['news'], 26], [['trip', 'lake'], 22], [['weather'], 26], [['parts', 'delivery'], 22], [['ident'], 6], [['service', 'trip'], 24],
];
export const LOOP = SLOTS.reduce((sum, [, time]) => sum + time, 0);

/** Program o danej godzinie: co leci i od ilu sekund. Zależy tylko od zegara, więc nie gubi miejsca. */
export function onAir(hour: number): { show: Show; time: number; length: number } {
  let time = (((hour * 3600) % LOOP) + LOOP) % LOOP;
  const variant = Math.floor(hour);
  for (const [shows, length] of SLOTS) {
    if (time < length) {
      return { show: shows[variant % shows.length] ?? 'ident', time, length };
    }
    time -= length;
  }
  return { show: 'ident', time: 0, length: 6 };
}

const image = (path: string): HTMLImageElement => {
  const element = new Image();
  element.src = `${import.meta.env.BASE_URL}assets/${path}`;
  return element;
};

/** Stacja „Kanał Wieś”: reklamy, wiadomości i prognoza rysowane na bieżąco. */
export class Television {
  readonly #texture: DynamicTexture;
  readonly #screen: Mesh;
  readonly #map = image('map/pierwszy-oddech/map.webp');
  readonly #icons = ['cpu', 'servo', 'ram', 'fan', 'gpu'].map((id) => image(`icons/items/${id}.webp`));
  #age = 1;
  #isOn = true;

  constructor(scene: Scene, interior: Interior) {
    this.#texture = new DynamicTexture('telewizja', { width: W, height: H }, scene, true);
    // Scena czeka z pierwszym obrazem na każdą teksturę, więc pusta musi być od razu gotowa.
    this.#texture.update(true);
    const material = new PBRMaterial('telewizja', scene);
    material.unlit = true;
    material.albedoTexture = this.#texture;
    material.backFaceCulling = false;
    this.#screen = CreatePlane('telewizja', { width: 0.88, height: 0.66 }, scene);
    // Reguła nie rozpoznaje PBRMaterial jako pochodnej Material.
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    this.#screen.material = material;
    this.#screen.isPickable = false;
    this.#screen.parent = interior.node;
    // Środek szkła z furniture.py: telewizor stoi przodem do sali.
    this.#screen.position.set(3.48 - 0.292, 0.95, -4.35 - 0.12);
    this.#screen.rotation.y = Math.PI / 2;
    this.#screen.scaling.x = -1;
  }

  get mesh(): Mesh {
    return this.#screen;
  }

  set isOn(isOn: boolean) {
    this.#isOn = isOn;
    this.#age = 1;
  }

  update(dt: number, isSeen: boolean, hour: number, sky: SkyState): void {
    this.#screen.setEnabled(isSeen && this.#isOn);
    if (!isSeen || !this.#isOn) {
      return;
    }
    this.#age += dt;
    if (this.#age < FRAME) {
      return;
    }
    this.#age = 0;
    this.#draw(this.#texture.getContext() as unknown as CanvasRenderingContext2D, hour, sky);
    this.#texture.update(true);
  }

  #draw(c: CanvasRenderingContext2D, hour: number, sky: SkyState): void {
    const { show, time, length } = onAir(hour);
    c.save();
    c.textBaseline = 'alphabetic';
    if (show === 'ident') {
      this.#ident(c, time);
    } else if (show === 'news') {
      this.#news(c, time, length);
    } else if (show === 'weather') {
      this.#weather(c, time, hour, sky);
    } else if (show === 'parts' || show === 'delivery' || show === 'service') {
      this.#parts(c, show, time);
    } else {
      this.#trip(c, show, time, length);
    }
    this.#frame(c, hour);
    c.restore();
  }

  #ident(c: CanvasRenderingContext2D, time: number): void {
    const glow = c.createLinearGradient(0, 0, 0, H);
    glow.addColorStop(0, '#12445a');
    glow.addColorStop(1, '#0a1c2a');
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
    const s = Math.min(1, time / 1.4);
    c.translate(W / 2, H / 2 - 20);
    c.strokeStyle = '#ffcf5e';
    c.lineWidth = 12;
    c.beginPath();
    c.arc(0, 0, 76 * s, 0, 2 * Math.PI);
    c.stroke();
    c.fillStyle = '#7fe3d4';
    for (let k = 0; k < 8; k++) {
      c.save();
      c.rotate((k * Math.PI) / 4 + time * 0.35);
      c.fillRect(-7, -112 * s, 14, 22);
      c.restore();
    }
    c.fillStyle = '#f4f7ec';
    c.font = 'bold 74px "Space Grotesk", sans-serif';
    c.textAlign = 'center';
    c.fillText('W1', 0, 26);
    c.font = '600 30px "Space Grotesk", sans-serif';
    c.fillText(t('tv.station'), 0, 150);
  }

  #footage(c: CanvasRenderingContext2D, x: number, z: number, span: number, box: readonly [number, number, number, number]): void {
    const { naturalWidth: size } = this.#map;
    if (size === 0) {
      c.fillStyle = '#35502c';
      c.fillRect(...box);
      return;
    }
    // Zdjęcia z lotu to prawdziwa mapa wsi: 192 m na całą szerokość.
    const scale = size / 192;
    const height = (span * box[3]) / box[2];
    c.drawImage(this.#map, (x + 96 - span / 2) * scale, (z + 96 - height / 2) * scale, span * scale, height * scale, ...box);
  }

  #title(c: CanvasRenderingContext2D, key: TextKey, y: number, size = 40, colour = '#ffffff'): void {
    c.font = `bold ${String(size)}px "Space Grotesk", sans-serif`;
    c.textAlign = 'left';
    const text = t(key);
    const lines: string[] = [''];
    for (const word of text.split(' ')) {
      const line = `${lines.at(-1) ?? ''} ${word}`.trim();
      if (c.measureText(line).width > W - 56) {
        lines.push(word);
      } else {
        lines[lines.length - 1] = line;
      }
    }
    for (const [index, line] of lines.entries()) {
      c.fillStyle = 'rgb(0 0 0 / 55%)';
      c.fillText(line, 30, y + index * size * 1.12 + 2);
      c.fillStyle = colour;
      c.fillText(line, 28, y + index * size * 1.12);
    }
  }

  #news(c: CanvasRenderingContext2D, time: number, length: number): void {
    const items = [
      { key: 'tv.news1', at: [-61, -17] },
      { key: 'tv.news2', at: [-19, -36] },
      { key: 'tv.news3', at: [70, -8] },
    ] as const;
    const index = Math.min(2, Math.floor((time / length) * 3));
    const local = time - (index * length) / 3;
    const item = items[index] ?? items[0];
    this.#footage(c, item.at[0] + local * 0.5, item.at[1] - local * 0.3, 34 - local, [0, 0, W, H]);
    c.fillStyle = 'rgb(12 40 60 / 88%)';
    c.fillRect(0, H - 142, W, 104);
    c.fillStyle = '#ffcf5e';
    c.fillRect(0, H - 142, 10, 104);
    c.font = 'bold 22px "Space Grotesk", sans-serif';
    c.textAlign = 'left';
    c.fillText(t('tv.news').toUpperCase(), 28, H - 114);
    this.#title(c, item.key, H - 82, 28);
  }

  #weather(c: CanvasRenderingContext2D, time: number, hour: number, { nightFactor }: SkyState): void {
    c.fillStyle = nightFactor > 0.5 ? '#142447' : '#3f8fc0';
    c.fillRect(0, 0, W, H);
    this.#title(c, 'tv.weather', 62, 40);
    // Godziny pochodzą z zegara świata, a tarcza z jego nieba: słońce 4:45–20:45.
    for (let k = 0; k < 4; k++) {
      const at = (Math.floor(hour) + k * 3) % 24;
      const isDay = at >= 5 && at < 21;
      const x = 74 + k * 122;
      const y = 186 + Math.sin(time * 1.4 + k) * 4;
      c.fillStyle = 'rgb(255 255 255 / 14%)';
      c.fillRect(x - 52, 104, 104, 176);
      c.fillStyle = isDay ? '#ffd256' : '#e8eefc';
      c.beginPath();
      c.arc(x, y, 27, 0, 2 * Math.PI);
      c.fill();
      if (!isDay) {
        c.fillStyle = nightFactor > 0.5 ? '#21335a' : '#4f98c4';
        c.beginPath();
        c.arc(x + 12, y - 8, 23, 0, 2 * Math.PI);
        c.fill();
      } else if (at >= 5 && at < 8) {
        c.fillStyle = 'rgb(240 246 250 / 85%)';
        c.fillRect(x - 38, y + 12, 76, 8);
        c.fillRect(x - 26, y + 25, 56, 7);
      }
      c.fillStyle = '#fff';
      c.textAlign = 'center';
      c.font = 'bold 25px "Space Grotesk", sans-serif';
      c.fillText(`${String(at)}:00`, x, 136);
      c.fillText(`${String(Math.round(18 + 8 * Math.max(0, Math.sin(((at - 6) / 15) * Math.PI)) - (isDay ? 0 : 3)))}°`, x, 262);
    }
    this.#title(c, nightFactor > 0.5 ? 'tv.weatherNight' : 'tv.weatherDay', H - 62, 25);
  }

  #trip(c: CanvasRenderingContext2D, show: Show, time: number, length: number): void {
    const isLake = show === 'lake';
    const share = time / length;
    this.#footage(c, isLake ? 60 + share * 14 : -30 + share * 20, isLake ? -8 : -70 + share * 26, isLake ? 30 : 42, [0, 0, W, H]);
    // Łódka albo liść przepływa przez cały spot.
    const x = 40 + share * (W - 80);
    c.fillStyle = isLake ? '#7a4a26' : '#e7f3d4';
    c.beginPath();
    c.ellipse(x, 214 + Math.sin(time * 2) * 5, 42, 13, 0, 0, Math.PI);
    c.fill();
    c.fillStyle = '#f4f7ec';
    c.fillRect(x - 3, 172 + Math.sin(time * 2) * 5, 5, 42);
    this.#title(c, isLake ? 'tv.lake1' : 'tv.trip1', 74, 42);
    if (share > 0.4) {
      this.#title(c, isLake ? 'tv.lake2' : 'tv.trip2', H - 76, 28, '#ffe08a');
    }
  }

  #parts(c: CanvasRenderingContext2D, show: Show, time: number): void {
    const colours = { parts: ['#b43a1e', '#f08a2a'], delivery: ['#1b6b57', '#4fc09a'], service: ['#2a3f8c', '#5f8fe0'] } as const;
    const [dark, light] = colours[show as keyof typeof colours];
    const glow = c.createRadialGradient(W / 2, 190, 20, W / 2, 190, 330);
    glow.addColorStop(0, light);
    glow.addColorStop(1, dark);
    c.fillStyle = glow;
    c.fillRect(0, 0, W, H);
    c.fillStyle = 'rgb(255 255 255 / 10%)';
    for (let k = 0; k < 7; k++) {
      c.save();
      c.translate(W / 2, 190);
      c.rotate((k / 7) * 2 * Math.PI + time * 0.18);
      c.fillRect(0, -24, 420, 48);
      c.restore();
    }
    const icon = this.#icons[(Math.floor(time / 3) + (show === 'service' ? 1 : 0)) % this.#icons.length];
    const pop = Math.min(1, ((time % 3) / 0.35));
    if (icon !== undefined && icon.naturalWidth > 0) {
      const size = 190 * (0.7 + 0.3 * pop);
      c.drawImage(icon, W / 2 - size / 2, 206 - size / 2, size, size);
    }
    this.#title(c, show === 'parts' ? 'tv.parts1' : show === 'delivery' ? 'tv.delivery1' : 'tv.service1', 66, 38);
    this.#title(c, show === 'parts' ? 'tv.parts2' : show === 'delivery' ? 'tv.delivery2' : 'tv.service2', H - 72, 26, '#fff0c2');
  }

  /** Znak stacji, zegar świata i linie starego kineskopu. */
  #frame(c: CanvasRenderingContext2D, hour: number): void {
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = 'rgb(8 24 36 / 80%)';
    c.fillRect(0, H - 38, W, 38);
    c.fillStyle = '#ffcf5e';
    c.font = 'bold 22px "Space Grotesk", sans-serif';
    c.textAlign = 'left';
    c.fillText(`W1  ${t('tv.station')}`, 18, H - 12);
    c.textAlign = 'right';
    c.fillStyle = '#f4f7ec';
    const minutes = Math.floor((hour % 1) * 60);
    c.fillText(`${String(Math.floor(hour) % 24)}:${String(minutes).padStart(2, '0')}`, W - 18, H - 12);
    c.fillStyle = 'rgb(0 0 0 / 13%)';
    for (let y = 0; y < H; y += 4) {
      c.fillRect(0, y, W, 1.5);
    }
  }

  dispose(): void {
    this.#screen.dispose(false, true);
    this.#texture.dispose();
  }
}
