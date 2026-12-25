/// <reference types="node" />
import { existsSync, readFileSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEVICE_KINDS } from '../src/game/items/defs.js';
import FILES from '../src/game/salvage/files.json';
import { EXPOSED, GRAPHS, hasGraph } from '../src/game/salvage/graphs.js';
import { stepOf, type NodeInfo } from '../src/game/salvage/salvageModel.js';

const MODELS = fileURLToPath(new URL('../public/assets/models/', import.meta.url));

function nodesOf(file: string): Map<string, NodeInfo> {
  const data = readFileSync(MODELS + file);
  const json = JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString('utf8')) as {
    nodes: { name: string; extras?: NodeInfo }[];
  };
  return new Map(json.nodes.map(({ name, extras }) => [name, extras ?? {}]));
}

describe('modele urządzeń', () => {
  it.each(DEVICE_KINDS)('%s ma węzeł dla każdej czynności i nic poza nimi', (kind) => {
    for (const level of ['LOD0', 'LOD1']) {
      const nodes = nodesOf(`salvage/${kind}_${level}.glb`);
      const names = [...nodes.keys()].filter((name) => name !== kind);
      const wanted = GRAPHS[kind].flatMap(({ id, count, item }) => [
        ...(count === 1 ? [id] : Array.from({ length: count }, (_, i) => `${id}_${String(i + 1)}`)),
        // Elementy płyty głównej, do których sięga się także w komputerze.
        ...(item !== undefined && hasGraph(item)
          ? (EXPOSED[item] ?? []).flatMap((inner) => {
              const step = GRAPHS[item].find((other) => other.id === inner);
              return step === undefined || step.count === 1
                ? [`${id}/${inner}`]
                : Array.from({ length: step.count }, (_, i) => `${id}/${inner}_${String(i + 1)}`);
            })
          : []),
      ]);
      const extra = names.filter((name) => !name.startsWith('board/'));
      expect(names, `${kind} ${level}`).toEqual(expect.arrayContaining(wanted));
      expect(extra.filter((name) => !wanted.includes(name))).toEqual([]);
      for (const [name, { of, wire }] of nodes) {
        const step = GRAPHS[kind].find(({ id }) => id === stepOf(name));
        if (step?.kind === 'plug') {
          expect(wire, name).toBeDefined();
          expect(nodes.has(of ?? ''), `${name} → ${of ?? ''}`).toBe(true);
        }
      }
    }
  });

  it('spis rozmiarów zgadza się z plikami, a modele do świata są lekkie', () => {
    for (const [file, size] of Object.entries(FILES)) {
      expect(existsSync(MODELS + file), file).toBe(true);
      expect(statSync(MODELS + file).size / 1e6, file).toBeLessThan(size + 0.02);
      // Pełny szkielet sowy wczytuje się raz, dopiero gdy sowa działa.
      // Biodra Patcha z obiema parami nóg wczytują się raz, dopiero przy wymianie.
      const isRare = file.includes('owlRig') || file.includes('molHips');
      expect(size, file).toBeLessThan(isRare ? 2 : file.includes('LOD1') ? 0.8 : 1.6);
    }
  });
});
