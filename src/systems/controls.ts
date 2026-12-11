/** Input shared between the HUD (touch controls) and the game world. */
export const controls = {
  joyX: 0,
  joyY: 0,
  use: false,
  dash: false,
  /** True while a dialog, lock or menu is open: the world ignores movement. */
  modal: false,
};

export function consumeUse(): boolean {
  const v = controls.use;
  controls.use = false;
  return v;
}

export function consumeDash(): boolean {
  const v = controls.dash;
  controls.dash = false;
  return v;
}
