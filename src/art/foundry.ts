import Phaser from 'phaser';
import { makeCanvas, register, ORIGINS } from './canvas';
import { WALL_STYLE, WALL_HU } from './wallArt';
import { FIXTURES3D } from './fixtures3d';

/** Width, face height and frame count before the 2:1 wall projection. */
export const fixtures: Record<string, [number, number, number]> = {
  turbine: [220, 206, 8], loom: [142, 185, 8], display: [287, 150, 8], vent: [151, 110, 1],
  logic: [144, 112, 1], gpu: [176, 94, 1], fracture: [64, 126, 1],
  files: [88, 72, 1], html: [88, 72, 1], excel: [88, 72, 1],
};

const props = ['repair_console','mol_recharge_berth','cave_file_shelf','cave_power_panel',
  'cat_module_nest','circuit_crate','cable_coil','broken_monitor','gpu_discarded',
  'broken_controller','controller_board','heap_monitors','tipped_server','broken_printer',
  'board_bench','data_archive','gpu_stack'];

export function loadFoundry(scene: Phaser.Scene): void {
  const dir = 'assets/foundry/';
  const keys = [...props,'surface-office','surface-bin','surface-cave','lift-cabin',
    'office_cpu_panel','office_cable_channel','cave_circuit_hole',
    ...['bag','quests','pad','menu','map','chip'].map(k => 'hud-' + k)];
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) keys.push('pcb-' + i + '-' + j);
  for (const key of keys) scene.load.image(key, dir + key + '.png');
  scene.load.spritesheet('lift-leaves', dir + 'lift-leaves.png', { frameWidth: 140, frameHeight: 183 });
  // Fixtures with depth (tools/fixtures3d.py): pushed out of the wall, standing pieces lean on the floor.
  for (const [k, m] of Object.entries(FIXTURES3D)) {
    scene.load.spritesheet('fixture3d-' + k, dir + 'fixture3d-' + k + '.png', { frameWidth: m.fw, frameHeight: m.fh });
  }
}

export function prepareFoundry(scene: Phaser.Scene): void {
  for (const key of props) ORIGINS[key] = [.5,.84];
  for (const [style, art] of Object.entries(WALL_STYLE)) {
    const source = scene.textures.get('surface-' + style).getSourceImage() as HTMLImageElement;
    for (const side of ['L','R']) for (const upper of [false,true]) {
      const h = upper ? WALL_HU : art.h;
      for (let phase = 0; phase < 2; phase++) {
        const {cv, ctx} = makeCanvas(176,h+88);
        ctx.setTransform(1,side === 'L' ? .5 : -.5,0,1,0,side === 'L' ? 0 : 88);
        ctx.drawImage(source,phase*source.width/2,0,source.width/2,source.height,0,0,176,h);
        ctx.fillStyle = upper ? 'rgba(18,32,44,.32)' : side === 'R' ? 'rgba(25,35,56,.20)' : 'rgba(37,46,52,.05)';
        ctx.fillRect(0,0,176,h);
        if (!upper) {
          ctx.fillStyle = '#293846'; ctx.fillRect(0,h-13,176,13);
          ctx.fillStyle = style === 'cave' ? '#cca06b' : '#6dabb1'; ctx.fillRect(0,h-11,176,2);
        }
        register(scene, ['skin',style,side,Number(upper),phase].join('-'),cv,0,0);
      }
    }
  }
  const chip = scene.textures.get('hud-chip').getSourceImage() as HTMLImageElement;
  const {cv,ctx} = makeCanvas(33,29);
  ctx.drawImage(chip,1,1,31,27);
  register(scene,'bit',cv,16.5,25);
}
