"""Decode unmodified 8N1 captures. File input only, no device access."""
import argparse
import json
from pathlib import Path
import struct

FPGA = Path(__file__).resolve().parents[1]
CONFIG = json.loads((FPGA/'generation.json').read_bytes())
COUNT = CONFIG['frameCount']


def crc4(body):
    # Polynomial long division over GF(2), independent of the RTL shift register.
    remainder = body << 4
    for bit in range(27, 3, -1):
        if remainder & (1 << bit):
            remainder ^= 0x13 << (bit - 4)
    return remainder


def pack(body):
    if not 0 <= body < 1 << 24:
        raise ValueError('Message exceeds 24 bits')
    word = (body << 4) | crc4(body)
    return bytes([128 | (word >> 21), (word >> 14) & 127, (word >> 7) & 127, word & 127])


def unpack(packet):
    if len(packet)!=4 or not packet[0]&128 or any(v&128 for v in packet[1:]):
        raise ValueError('Packet framing error')
    word = 0
    for v in packet:
        word = (word << 7) | (v & 127)
    if word & 15 != crc4(word >> 4):
        raise ValueError('CRC mismatch')
    return word >> 4


def messages(raw, live, start=0):
    if not raw or len(raw)%4 or not 0 <= start < 8192:
        raise ValueError('Empty or partial capture, or invalid initial sequence')
    for i in range(0,len(raw),4):
        body = unpack(raw[i:i+4])
        seq = (body >> 10) & 8191
        if body >> 23 != int(live) or seq != (start+i//4)%8192:
            raise ValueError(f'Mode or sequence mismatch at byte {i}')
        yield seq, bool(body&512), body&511


def expand_sweep(raw):
    """Rebuild the fixed PL20v001 experiment. No external sample data inferred."""
    if len(raw)!=4*COUNT:
        raise ValueError('A complete sweep has 5120 packets')
    out = bytearray(b'PL20v001')
    for seq, alarm, details in messages(raw,False):
        group,slot = divmod(seq,len(CONFIG['delays']))
        case,phase = divmod(group//4,32)
        rule = group%4
        delay = CONFIG['delays'][slot]
        length = CONFIG['cases'][case]['observationTicks']
        hold = CONFIG['rules'][rule]['n']
        samples = (length+31-phase)//32
        first,streak = details&31,(details>>5)&7
        tick = 32*first+phase if alarm else 65535
        cut = tick+delay if tick+delay<length else 65535
        if ((not alarm and (first or streak==hold)) or (alarm and not hold<=first+1<=samples)
                or streak>hold or bool(details&256)!=(cut!=65535)):
            raise ValueError(f'Impossible alarm, run length or deadline in record {seq}')
        flags = 5*int(alarm)+8*int(cut!=65535)
        out.extend(struct.pack('>IBBHHHBBBB',CONFIG['cases'][case]['id'],phase,rule,delay,
                               tick,cut,streak,flags,first,samples))
    return bytes(out)


def live_events(raw,start=0):
    for seq,alarm,idx in messages(raw,True,start):
        if (not alarm and idx!=0) or (alarm and idx<3):
            raise ValueError(f'Impossible sample index in live window {seq}')
        yield (seq,idx if alarm else None)


def reference_sweep():
    raw = (FPGA/'expected.bin').read_bytes()
    out = bytearray()
    for seq,(_,_,_,_,_,_,run,flags,first,_) in enumerate(struct.iter_unpack('>IBBHHHBBBB',raw[8:])):
        out += pack((seq<<10) | ((flags&1)<<9) | ((flags&8)<<5) | (run<<5) | first)
    if expand_sweep(out)!=raw:
        raise ValueError('Reference is not exactly representable')
    return bytes(out)


def live_vectors():
    """512 adversarial windows, one for each possible start of a high run."""
    words = []
    out = bytearray()
    for i in range(512):
        row = [1503]*512
        # Isolated 3-code pulses must not fire, even across the window boundary.
        if i>=10:
            row[:3] = [8191,1504,1505]
        n = min(4,512-i)
        row[i:i+n] = [1504]*n
        if i<250:
            row[300:305] = [8191]*5
        first = next((t for t in range(3,512) if min(row[t-3:t+1])>=1504),None)
        out += pack((1<<23) | (i<<10) | (0 if first is None else 512+first))
        words.extend(row)
    return words,bytes(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('mode',choices=['sweep','live'])
    parser.add_argument('capture',type=Path)
    parser.add_argument('--start',type=int,default=0,help='Initial 13-bit sequence, live only')
    parser.add_argument('--output',type=Path,required=True)
    args = parser.parse_args()
    raw = args.capture.read_bytes()
    if args.mode=='live':
        rows=['window,first_alarm_sample']
        for n,idx in live_events(raw,args.start):
            rows.append(f"{n},{'' if idx is None else idx}")
        data=('\n'.join(rows)+'\n').encode()
    else:
        if args.start:parser.error('Sweep must begin at sequence zero')
        data=expand_sweep(raw)
    with args.output.open('xb') as f:
        f.write(data)


if __name__=='__main__':
    main()
