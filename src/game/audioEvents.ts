/**
 * Zdarzenia dla przyszłego dźwięku. Gra ogłasza je w chwili kontaktu, a słuchacza jeszcze nie ma.
 * Nazwy są stałe, więc nagrania da się podpiąć bez zmian w mechanikach.
 */
export type SoundCue =
  | 'search.dig' | 'carry.lift' | 'carry.drop'
  | 'tool.take' | 'tool.putBack' | 'step.screw' | 'step.bolt' | 'step.solder' | 'step.plug'
  | 'printer.feed' | 'printer.tear' | 'step.latch' | 'step.cover' | 'step.part' | 'build.done' | 'device.start'
  | 'drop.warning' | 'drop.fall' | 'drop.land'
  | 'medusa.notice' | 'medusa.alarm' | 'medusa.lost' | 'medusa.stunned'
  | 'emp.charge' | 'emp.pulse' | 'emp.beam' | 'emp.shock' | 'emp.recover'
  | 'powerbank.on' | 'powerbank.hit'
  | 'owl.wake' | 'owl.fly' | 'owl.land' | 'owl.warn'
  | 'arcade.start' | 'arcade.jump' | 'arcade.pick' | 'arcade.shot' | 'arcade.hit' | 'arcade.win' | 'arcade.lose';

type Listener = (cue: SoundCue, at?: { x: number; y: number; z: number }) => void;
const listeners = new Set<Listener>();

export function onSound(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const cue: Listener = (name, at) => {
  for (const listener of listeners) {
    listener(name, at);
  }
};
