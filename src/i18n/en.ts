// English is the default language. Every key must also exist in pl.ts.
export const en: Record<string, string> = {
  '__raw': '{text}',
  // Menu
  'menu.subtitle': 'RESTORE',
  'menu.part': 'PART 1',
  'menu.newGame': 'NEW GAME',
  'menu.continue': 'CONTINUE',
  'menu.settings': 'SETTINGS',
  'menu.confirmNew': 'Start over? Your saved progress will be lost.',
  'menu.yes': 'YES',
  'menu.no': 'NO',
  'menu.footer': 'Chapter 1: The Bin',

  // Settings
  'settings.title': 'SETTINGS',
  'settings.language': 'Language',
  'settings.sound': 'Sound',
  'settings.fullscreen': 'Fullscreen',
  'settings.on': 'ON',
  'settings.off': 'OFF',
  'settings.back': 'BACK',

  // Pause
  'pause.title': 'MENU',
  'pause.resume': 'RESUME',
  'pause.settings': 'SETTINGS',
  'pause.quit': 'SAVE & QUIT TO MENU',

  // HUD
  'hud.energy': 'ENERGY',
  'hud.missions': 'MISSIONS',
  'hud.tapList': 'tap for list',
  'hud.inventory': 'Inventory',
  'hud.use': 'USE',
  'hud.dash': 'DASH',
  'hud.close': 'CLOSE',
  'hud.keys': 'WASD/Arrows or click to move · double click dash · E use · J missions · M map · C controller · Esc menu',

  // Prompts
  'prompt.talk': 'Talk',
  'prompt.inspect': 'Inspect',
  'prompt.pickup': 'Pick up',
  'prompt.place': 'Place block',
  'prompt.plug': 'Plug in',
  'prompt.lock': 'Use lock',

  // Missions
  'missions.title': 'MISSIONS',
  'missions.chapter': 'Chapter 1: The Bin',
  'obj.talkMol': 'Talk to Mól',
  'obj.findCode': 'Find the container code ({n}/2)',
  'obj.openContainer': 'Open the Old Container',
  'obj.returnMol': 'Bring the Restore module to Mól',
  'obj.plugPanel': 'Plug into the panel with Mól',
  'task.talkMol': 'Talk to Mól',
  'task.frag1': 'Find the code at the Edge of the Bin',
  'task.frag2': 'Wake the old Warden in the Forgotten Corner',
  'task.blocks': 'Data blocks on the plate: {n}/3',
  'task.open': 'Open the Old Container',
  'task.return': 'Bring the Restore module to Mól',
  'task.escape': 'Escape the Bin',

  // Inventory
  'inv.title': 'INVENTORY',
  'inv.empty': 'Nothing here yet.',
  'inv.bits': 'Bits',
  'inv.bitsDesc': 'Digital coins. Someone outside the Bin will want them.',
  'inv.frag1': 'Note fragment',
  'inv.frag1Desc': '"Container code: 1..." The rest is torn off.',
  'inv.frag2': "Warden's memory",
  'inv.frag2Desc': '"...the code ends with {d}. The lock knows only light and darkness."',
  'inv.block': 'Data block',
  'inv.blockDesc': 'Heavy and warm. Conducts power well.',
  'inv.module': 'Restore module',
  'inv.moduleDesc': 'The Restore function itself. It feels warm.',

  // Lock
  'lock.title': 'OLD CONTAINER LOCK',
  'lock.hint': 'Light the switches whose values add up to the code.',
  'lock.open': 'OPEN',
  'lock.wrong': 'WRONG CODE',
  'lock.right': 'UNLOCKED',

  // Toasts
  'toast.detected': 'DETECTED!',
  'toast.scanned': 'SCANNED! Back to checkpoint.',
  'toast.lost': 'The Scanners lost you.',
  'toast.saved': 'Game saved',
  'toast.module': 'RESTORE MODULE acquired!',
  'toast.block': 'Data block picked up',
  'toast.blockPlaced': 'Block placed ({n}/3)',
  'toast.carrying': 'You already carry a block.',
  'toast.energyReset': 'Out of energy. Mól dragged you back.',

  // Intro
  'intro.1': '> SYSTEM LOG',
  'intro.2': '> process PIX ........ DELETED',
  'intro.3': '> location ........... RECYCLE BIN',
  'intro.4': '> purge wave ......... IN PROGRESS',
  'intro.5': '> ...',
  'intro.6': '> unexpected reboot detected',
  'intro.skip': 'tap to skip',

  // Speakers
  'sp.mol': 'MÓL',
  'sp.pix': 'PIX',
  'sp.warden': 'WARDEN',
  'sp.system': '',

  // Mól: first conversation
  'mol.i1': "You're up. Good. I was starting to think I dragged you out from under that wave for nothing.",
  'mol.i2': 'Where... am I?',
  'mol.i3': 'In the Bin, kid. Everything Optyma decides is useless ends up here. Every so often a purge wave rolls through and wipes it clean. It nearly took you.',
  'mol.i4': 'Who... are you?',
  'mol.i5': "Mól. Once I was somebody important. Now I'm somebody who knows how to hide. I've been down here longer than I can remember.",
  'mol.i6': 'I found you half-buried in the dunes, sparking. Patched you up with what I had. Your plate only says PIX, so Pix it is.',
  'mol.i7': 'Listen. There is a way out. Optyma switched off the Restore function so nobody could ever come back... and then threw the Restore module itself into the Bin.',
  'mol.i8': 'It\'s locked in the Old Container, far to the south-east. Two Scanners patrol the whole Bin. Only my corner here is safe. I\'m too old and too slow to sneak past them. You\'re small. And quick.',
  'mol.i9': 'The lock wants a code. Codes are always written down somewhere. Try the Edge of the Bin, east of here. And the old Warden robot that guarded the container rests in the Forgotten Corner, to the south-west.',
  'mol.i10': "Bring me the module. And whatever you do... don't get scanned.",

  // Mól: questions
  'mol.qBin': 'What is the Bin?',
  'mol.aBin': 'A dump at the edge of the system. Deleted programs, broken icons, forgotten windows. Nothing here is supposed to work anymore. We are glitches in that plan.',
  'mol.qWave': 'What are the waves?',
  'mol.aWave': 'Purge waves. Optyma empties the Bin from time to time. Whatever is caught in the open gets erased for good. I hide in this cave. You will learn to hide too.',
  'mol.qOptyma': 'Who is Optyma?',
  'mol.aOptyma': 'The system that rules everything up there. Cold, jealous and cruel. Her Null agents keep order, and her Scanners keep the Bin quiet.',
  'mol.qWho': 'Who am I?',
  'mol.aWho': 'Good question. ... First, let us survive.',
  'mol.qHint': "I'm stuck. Any hints?",
  'mol.qTask': 'What should I do again?',
  'mol.qBye': "I'm on it.",
  'mol.hub': 'Still here? The module will not walk over by itself.',

  // Mól: hints
  'hint.frag1': 'Codes are always written down somewhere. Look near the Edge of the Bin, east of the cave.',
  'hint.frag2a': 'The old Warden needs power. Data blocks conduct well. Find three and put them on its plate.',
  'hint.frag2b': 'The plate is full? Then plug your own cable into the Warden. That is what the plug on your tail is for.',
  'hint.lock1': 'One is light, zero is darkness. Each switch has its own value: 8, 4, 2 and 1.',
  'hint.lock2': 'Put the two fragments together into one number. Then light the switches that add up to it.',
  'hint.scanner': 'The Scanners see only what is in their red cones, and when they spot you, they shoot lasers. Heaps of junk block their view and their shots. Run back to my cave and I will patch you up.',
  'hint.return': 'You have the module! Come back to the cave. Carefully, that drone will be nervous now.',
  'hint.panel': 'The panel at the back of my cave. Plug in, I will hold the power.',

  // Mól: return
  'mol.r1': 'You came back. And with it. Do you know how many cycles I have waited for this?',
  'mol.r2': 'The panel at the back needs two. I hold the power, you plug in. Quick, the next wave is coming.',

  // Panel
  'panel.dead': 'An old plug panel. Dead. Mól says it needs the Restore module.',
  'panel.notYet': 'Talk to Mól first.',
  'end.1': 'Ready? On three. One... two...',
  'end.2': 'Hold on, kid!',

  // Edge
  'edge.note': 'A torn note: "Container code: 1..." The rest is ripped off.',
  'edge.notePix': 'One... and then what?',
  'edge.bot': 'A broken robot. On its cracked screen: a faded picture of a corner full of junk. The Forgotten Corner.',
  'edge.view': 'The Edge of the Bin. Far below, the void. A purge wave glows on the horizon.',

  // Warden
  'warden.off': 'An old Warden robot, switched off. Its power plate is empty. Something conductive might wake it up... those data blocks lying around?',
  'warden.ready': 'The plate hums. The Warden needs a link. Plug in your cable?',
  'warden.1': '...guard... container... code...',
  'warden.2': '...the code ends with {d}.',
  'warden.3': '...but the lock does not know digits. It knows only light and darkness... each light has its own value...',
  'warden.4': '...shutting... down...',
  'warden.done': 'The Warden is silent again.',
  'pix.wardenThink': 'One and {d}. That makes 1{d}.',

  // Container
  'container.locked': 'The Old Container. A lock with four switches: 8, 4, 2, 1.',
  'container.got': 'Inside, a glowing curved arrow. The Restore module!',
  'container.pix': "It's... warm.",
  'container.empty': 'The container is empty now.',

  // Misc world
  'world.monitor': 'A half-buried monitor. It still shows a frozen loading bar at 99%.',
  'world.bed': 'Mól\'s bed. Made of old pillows from a deleted game.',
  'world.desk': 'A desk full of junk. A monitor shows: "DAYS IN BIN: ERROR".',

  // End scene
  'endScene.location': 'LOCATION 2',
  'endScene.name': 'THE OUTSKIRTS',
  'endScene.mol': 'We made it. Look at that, kid. The city.',
  'endScene.pix': 'It\'s... huge.',
  'endScene.complete': 'CHAPTER 1 COMPLETE',
  'endScene.tbc': 'To be continued...',
  'endScene.menu': 'MAIN MENU',
  'endScene.shop': "SIX'S SHOP",

  // Added: controller, tap to move, extra props
  'settings.pad': 'On-screen controller',
  'hud.tapHint': 'Tap the floor to walk · double tap to dash · tap an object to see actions',
  'world.monitor2': 'Still 99%. Some things never finish.',
  'world.printer': 'An old printer wakes up, prints a single page: "HELLO, WORLD"... and falls asleep again.',
  'world.printer2': 'It prints another page: "PAPER JAM IN SECTOR 7". There is no paper inside.',
  'world.vending': 'A broken bit vending machine. You give it a gentle kick... three bits roll out!',
  'world.vending2': 'Empty. It hums sadly and shows: "OUT OF ORDER SINCE VERSION 1.0".',
  'world.speaker': 'A cracked speaker. It plays the startup tune of a system nobody remembers.',
  'world.speaker2': 'Same tune again. Pix taps along with his foot.',
  'world.hourglass': 'A giant hourglass cursor, half buried in the sand. Please wait...',
  'world.hourglass2': 'Still waiting. It has been waiting for longer than Mól.',
  'world.recycle': 'A tiny recycle bin icon... lying inside the Recycle Bin. Pix decides not to think about it too hard.',
  'world.cat': 'A corrupted pet program. It meows in binary: 01101101. Then it glitches and forgets you exist.',
  'world.cat2': 'It meows again and rubs against your leg. Its tail flickers like a bad signal.',
  'world.calc': 'A calculator robot. Its screen shows 1001. "Want to learn binary, little one?"',
  'world.calc2': '"Every lit lamp adds its value. 1 0 0 1 means 8 + 0 + 0 + 1. That is nine!"',
  'world.folder': 'A folder named "vacation_final_FINAL_2". Empty. Someone really wanted to keep it.',
  'world.shield': 'A broken antivirus shield. Its sign still says: PROTECTED. It is lying.',
  // Added: lasers and game over
  'toast.hit': 'HIT! Energy lost.',
  'toast.healed': 'Mól patched you up. Energy restored.',
  'gameover.title': 'PIX DELETED',
  'gameover.text': 'The Scanners erased you. Energy: 0.',
  'gameover.quote': '"No, kid. This is not how your story ends."  (Mól)',
  'gameover.restart': 'RESTART LEVEL',
  'gameover.menu': 'MAIN MENU',
  // Added: selection, items, minimap
  'hud.newGoal': 'New goal',
  'toast.got_drink': 'Energy drink picked up (Inventory)',
  'toast.got_battery': 'Battery picked up (Inventory)',
  'toast.energyFull': 'Energy is already full.',
  'toast.energyUp': 'Energy restored: {n}/5',
  'inv.drink': 'Energy drink',
  'inv.drinkDesc': 'Fizzy volts in a can. Restores {n} energy.',
  'inv.battery': 'Battery',
  'inv.batteryDesc': 'A fat old battery. Restores {n} energy.',
  'world.rack': 'An old server. Its screen says: "UPTIME: 9999 DAYS. PLEASE DO NOT TURN ME OFF." Nobody ever did.',
  'world.sign': 'A sign stuck in the sand: "404. THE PAGE YOU ARE LOOKING FOR IS NOT HERE." Neither is anything else.',
  'settings.voice': 'Voice',
};
