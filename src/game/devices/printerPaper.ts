import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer.js';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial.js';
import { Color3 } from '@babylonjs/core/Maths/math.color.js';
import { Vector3 } from '@babylonjs/core/Maths/math.vector.js';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh.js';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder.js';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode.js';
import type { Scene } from '@babylonjs/core/scene.js';
import { onLanguageChange } from '../../i18n/index.js';
import { prepareMaterial, type AtmosphereSource } from '../models.js';
import type { DocId } from '../story/arc.js';
import { drawDoc, SHEET, type DocStage } from '../story/docPicture.js';
import { SoftSheet } from './softSheet.js';

/** Papier wysunięty na tyle klipu Feed, gdy w połowie rysunku skończył się tusz. */
export const STUCK_AT = 1.15;
/** Kartka w metrach: tyle samo, co wysunięty papier z modelu drukarki. */
export const PAPER = { width: 0.6, length: 0.79 } as const;

/** Punkty drukarki w jej układzie: przód to +Z, góra to +Y. */
export const PRINTER_AT = {
  /** Podajnik nad wałkiem i szczelina, w której znika papier. */
  tray: new Vector3(0, 0.86, -0.3),
  slot: new Vector3(0, 0.6, -0.06),
  outlet: new Vector3(0, 0.3, 0.42),
  /** Gniazdo wkładu pod klapką na prawym boku drukarki. */
  ink: new Vector3(0.52, 0.72, 0.06),
} as const;

/** Tekstura wydruku i papier, którego nie ma w pliku drukarki. */
export class PrinterPaper {
  readonly meshes: AbstractMesh[];
  /** Trzy kartki w dłoniach Pixa. Ostatnia z nich pokazuje potem oderwany wydruk. */
  readonly sheets: readonly SoftSheet[];
  readonly #texture: DynamicTexture;
  readonly #lamp: PBRMaterial;
  readonly #kept: SoftSheet;
  readonly #body: TransformNode;
  readonly #lid: TransformNode;
  /** Klapka wkładu od zamkniętej (0) do otwartej (1). */
  lid = 0;
  #shown: { doc: DocId; stage: DocStage } | undefined;
  #time = 0;
  isLampOn = false;
  hasKept = false;

  /** `printed` to siatki i materiał papieru z modelu. Dostają własny obraz zamiast wzoru z atlasu. */
  constructor(body: TransformNode, printed: { meshes: readonly AbstractMesh[]; material: PBRMaterial }, scene: Scene, atmosphere: AtmosphereSource) {
    this.#body = body;
    this.#texture = new DynamicTexture('Printout', { width: SHEET.width * 2, height: SHEET.height * 2 }, scene, true);
    this.#texture.anisotropicFilteringLevel = 8;
    const { material } = printed;
    plain(material, this.#texture);
    for (const mesh of printed.meshes) {
      fillUvs(mesh);
    }
    const paper = new PBRMaterial('Printer sheets', scene);
    plain(paper, undefined);
    prepareMaterial(paper, atmosphere);
    const picture = new PBRMaterial('Printout in hand', scene);
    plain(picture, this.#texture);
    prepareMaterial(picture, atmosphere);
    const sheet = (name: string, look: PBRMaterial): SoftSheet =>
      // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
      new SoftSheet(name, PAPER.width, PAPER.length, look, scene);
    this.sheets = [sheet('Paper 1', paper), sheet('Paper 2', paper), sheet('Paper 3', paper), sheet('Printout', picture)];
    this.#kept = sheet('Kept sheet', paper);
    this.#lamp = new PBRMaterial('Ink lamp', scene);
    this.#lamp.metallic = 0;
    this.#lamp.roughness = 0.4;
    this.#lamp.albedoColor = new Color3(0.1, 0.01, 0.01);
    prepareMaterial(this.#lamp, atmosphere);
    const lamp = CreateBox('Ink lamp', { width: 0.045, height: 0.03, depth: 0.02 }, scene);
    lamp.parent = body;
    lamp.position.set(0.52, 0.58, 0.4);
    lamp.isPickable = false;
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    lamp.material = this.#lamp;
    // Klapka wisi na zawiasie z tyłu gniazda.
    this.#lid = new TransformNode('Ink lid', scene);
    this.#lid.parent = body;
    this.#lid.position.copyFrom(PRINTER_AT.ink).addInPlaceFromFloats(0, 0.012, -0.09);
    const cover = CreateBox('Ink lid', { width: 0.17, height: 0.02, depth: 0.2 }, scene);
    cover.parent = this.#lid;
    cover.position.set(0, 0, 0.1);
    cover.isPickable = false;
    const plate = new PBRMaterial('Ink lid', scene);
    plate.metallic = 0.7;
    plate.roughness = 0.42;
    plate.albedoColor = new Color3(0.1, 0.09, 0.12);
    prepareMaterial(plate, atmosphere);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-class-instance-assignment
    cover.material = plate;
    this.meshes = [...this.sheets, this.#kept].map(({ mesh }) => mesh as AbstractMesh).concat(lamp, cover);
    // Pusta tekstura nigdy nie jest gotowa, a gra czeka na nią przed startem.
    this.draw('mountainMap', 'blank');
    onLanguageChange(() => {
      const shown = this.#shown;
      this.#shown = undefined;
      if (shown !== undefined) {
        this.draw(shown.doc, shown.stage);
      }
    });
  }

  /** Punkt z układu drukarki w świecie. */
  at(point: Vector3): Vector3 {
    return Vector3.TransformCoordinates(point, this.#body.computeWorldMatrix(true));
  }

  direction(x: number, y: number, z: number): Vector3 {
    return Vector3.TransformNormal(new Vector3(x, y, z), this.#body.computeWorldMatrix(true)).normalize();
  }

  draw(doc: DocId, stage: DocStage): void {
    if (this.#shown?.doc === doc && this.#shown.stage === stage) {
      return;
    }
    this.#shown = { doc, stage };
    const paint = this.#texture.getContext() as CanvasRenderingContext2D;
    paint.save();
    paint.setTransform(2, 0, 0, 2, 0, 0);
    drawDoc(paint, doc, stage);
    paint.restore();
    this.#texture.update(false);
  }

  update(dt: number): void {
    this.#time += dt;
    this.#lid.rotation.x = -1.75 * this.lid;
    const level = this.isLampOn ? 0.7 + 0.5 * Math.sin(this.#time * 5) : 0.02;
    this.#lamp.emissiveColor.set(1.6 * level, 0.12 * level, 0.05 * level);
    if (this.hasKept !== this.#kept.mesh.isEnabled(false)) {
      if (this.hasKept) {
        // Ostatnia czysta kartka czeka za szybą, między wałkiem a głowicą.
        this.#kept.lay(
          (share) => this.at(new Vector3(0, 0.545 + 0.12 * Math.max(0, 0.45 - share) ** 2 * 4, -0.2 + 0.46 * share)),
          this.direction(1, 0, 0),
        );
      } else {
        this.#kept.hide();
      }
    }
  }
}

function plain(material: PBRMaterial, texture: DynamicTexture | undefined): void {
  material.albedoTexture = texture ?? null;
  material.albedoColor = texture === undefined ? new Color3(0.72, 0.6, 0.42) : new Color3(0.92, 0.92, 0.92);
  material.metallicTexture = null;
  material.bumpTexture = null;
  material.ambientTexture = null;
  material.emissiveTexture = null;
  material.emissiveColor = new Color3(0.05, 0.045, 0.035);
  material.metallic = 0;
  material.roughness = 0.85;
  material.backFaceCulling = false;
  material.twoSidedLighting = true;
}

/** Rozciąga obraz na całą kartkę, bo w pliku papier zajmuje mały kafel wspólnego atlasu. */
function fillUvs(mesh: AbstractMesh): void {
  const uvs = mesh.getVerticesData(VertexBuffer.UVKind);
  if (uvs === null) {
    return;
  }
  const range = [0, 1].map((offset) => {
    const values = Array.from(uvs).filter((_, index) => index % 2 === offset);
    return { low: values.reduce((a, b) => Math.min(a, b)), high: values.reduce((a, b) => Math.max(a, b)) };
  });
  const filled = Array.from(uvs, (value, index) => {
    const { low, high } = range[index % 2] ?? { low: 0, high: 1 };
    const share = (value - low) / (high - low);
    return index % 2 === 0 ? share : 1 - share;
  });
  mesh.setVerticesData(VertexBuffer.UVKind, filled);
}
