#!/usr/bin/env python3
"""Render assets/Logo.svg to assets/AppIcon.png and mac/Resources/AppIcon.icns.

Needs rsvg-convert (brew install librsvg).
"""
import os, struct, subprocess, tempfile

top = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
asset = lambda name: os.path.join(top, "assets", name)
mac = lambda name: os.path.join(top, "mac", "Resources", name)
# (icns type, pixel size)
entries = [(b"icp4", 16), (b"icp5", 32), (b"icp6", 64), (b"ic07", 128), (b"ic08", 256), (b"ic09", 512),
           (b"ic10", 1024), (b"ic11", 32), (b"ic12", 64), (b"ic13", 256), (b"ic14", 512)]
with tempfile.TemporaryDirectory() as tmp:
    pngs = {}
    for size in {s for _, s in entries}:
        path = os.path.join(tmp, f"{size}.png")
        subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size), asset("Logo.svg"), "-o", path], check=True)
        pngs[size] = open(path, "rb").read()
body = b"".join(kind + struct.pack(">I", len(pngs[s]) + 8) + pngs[s] for kind, s in entries)
open(mac("AppIcon.icns"), "wb").write(b"icns" + struct.pack(">I", len(body) + 8) + body)
open(asset("AppIcon.png"), "wb").write(pngs[1024])
print("Wrote AppIcon.icns and AppIcon.png")
