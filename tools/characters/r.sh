#!/bin/bash
# ./r.sh echo podglad views=34,przod size=1024
cd "$(dirname "$0")" && PYTHONDONTWRITEBYTECODE=1 "/d/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b -P make.py -- "$@" 2>&1 | grep --line-buffered -v "^[0-9:.]* *\(render\|bake\)\|Fra:\|^$\|Blender quit\|Blender 5"
