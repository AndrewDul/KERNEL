"""Spis modeli. Nazwa pliku to nazwa rzeczy z src/game/items/defs.ts."""
import computer
import extras
import gadgets
import mol_legs
import office, stations
import screens
import story

MODELS = {
    'pc': computer.pc, 'motherboard': computer.motherboard, 'psu': computer.psu, 'hdd': computer.hdd,
    'server': computer.server, 'keyboard': computer.keyboard,
    'tv': screens.tv, 'monitor': screens.monitor, 'laptop': screens.laptop, 'phone': screens.phone,
    'camera': gadgets.camera, 'radio': gadgets.radio, 'printer': gadgets.printer,
    'robotWreck': gadgets.robot_wreck, 'droneWreck': gadgets.drone_wreck,
    **extras.ITEMS,
    **story.ITEMS,
    **mol_legs.ITEMS,
    **office.ITEMS, **stations.ITEMS,
}
