"""Remove iCCP chunks from PNGs (some viewers choke on them): python3 scripts/strip-iccp.py <files…>"""
import struct, sys
for f in sys.argv[1:]:
    d = open(f, 'rb').read()
    if d[:8] != b'\x89PNG\r\n\x1a\n':
        continue
    out, i = d[:8], 8
    while i < len(d):
        n = struct.unpack('>I', d[i:i + 4])[0]
        if d[i + 4:i + 8] != b'iCCP':
            out += d[i:i + 12 + n]
        i += 12 + n
    open(f, 'wb').write(out)
