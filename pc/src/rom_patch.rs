//! Safe exact-length in-memory Spanish text patcher for Shatterhand (EU) NES ROM.

struct TextPatch {
    offset: usize,
    from: &'static [u8],
    to: &'static [u8],
}

const SHATTERHAND_ES_PATCHES: &[TextPatch] = &[
    TextPatch { offset: 0x098f1, from: b"START",      to: b"JUGAR" },
    TextPatch { offset: 0x09a1a, from: b"CONTINUE",   to: b"SEGUIR  " },
    TextPatch { offset: 0x09a25, from: b"END",        to: b"FIN" },
    TextPatch { offset: 0x09d5e, from: b"SCORE",      to: b"PUNT." },
    TextPatch { offset: 0x09d74, from: b"SCORE",      to: b"PUNT." },
    TextPatch { offset: 0x09d85, from: b"CONTINUE",   to: b"SEGUIR  " },
    TextPatch { offset: 0x09df5, from: b"SCORE",      to: b"PUNT." },
    TextPatch { offset: 0x09e0a, from: b"LIFE",       to: b"VIDA" },
    TextPatch { offset: 0x09e25, from: b"ENDING",     to: b"FINAL " },
    TextPatch { offset: 0x09e2f, from: b"STAFF ROLL", to: b"CREDITOS  " },
    TextPatch { offset: 0x09e3d, from: b"LAST DEMO",  to: b"DEMO FIN." },
    TextPatch { offset: 0x09e4a, from: b"TEST MODE",  to: b"MODO TEST" },
    TextPatch { offset: 0x09e6e, from: b"BOSS A",     to: b"JEFE A" },
    TextPatch { offset: 0x09e77, from: b"BOSS B",     to: b"JEFE B" },
    TextPatch { offset: 0x09e80, from: b"BOSS C",     to: b"JEFE C" },
    TextPatch { offset: 0x09e89, from: b"BOSS D",     to: b"JEFE D" },
    TextPatch { offset: 0x09e92, from: b"BOSS E",     to: b"JEFE E" },
    TextPatch { offset: 0x09e9b, from: b"BOSS F",     to: b"JEFE F" },
    TextPatch { offset: 0x0c453, from: b"SOUND",      to: b"AUDIO" },
];

pub fn apply_spanish_patch(raw: &[u8], enabled: bool) -> (Vec<u8>, usize) {
    let mut out = raw.to_vec();
    if !enabled {
        return (out, 0);
    }
    let mut count = 0;
    for p in SHATTERHAND_ES_PATCHES {
        let end = p.offset + p.from.len();
        if end <= out.len() && &out[p.offset..end] == p.from {
            out[p.offset..end].copy_from_slice(p.to);
            count += 1;
        }
    }
    (out, count)
}
