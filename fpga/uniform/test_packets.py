import unittest
from pathlib import Path
import json
import hashlib
import packets


class Transport(unittest.TestCase):
    def test_rebuild_all_records(self):
        raw = packets.reference_sweep()
        self.assertEqual(len(raw),20480)
        self.assertEqual(packets.expand_sweep(raw),(packets.FPGA/'expected.bin').read_bytes())
        for damaged in (raw[:-1], raw[4:]+raw[:4], raw[:4]+raw[:4]+raw[8:],
                        raw[:127]+b'\0'+raw[127:]):
            with self.assertRaises(ValueError):
                packets.expand_sweep(damaged)

    def test_live_threshold_equality_first_last_and_reset(self):
        words,raw = packets.live_vectors()
        self.assertEqual(len(words),262144)
        self.assertEqual(list(packets.live_events(raw)),
                         [(i,i+3 if i<=508 else None) for i in range(512)])
        wrapped = b''.join(packets.pack((1<<23)|(i<<10)) for i in (8191,0,1))
        self.assertEqual(list(packets.live_events(wrapped,8191)),[(8191,None),(0,None),(1,None)])
        for word in (0,1<<23|1,1<<23|512|2):
            with self.assertRaises(ValueError):
                list(packets.live_events(packets.pack(word)))

    def test_all_bit_positions_and_sequence_loss(self):
        for body in (0,0x7fffff,0xffffff,0x800203):
            wire = int.from_bytes(packets.pack(body),'big')
            for bit in range(32):
                with self.assertRaises(ValueError):
                    packets.unpack((wire^(1<<bit)).to_bytes(4,'big'))
        _,raw=packets.live_vectors()
        for msg in (raw[:4]+raw[8:],raw[:4]+raw,raw[1:],b''):
            with self.assertRaises(ValueError):
                list(packets.live_events(msg))

    def test_receiver_with_independent_clock(self):
        # Sample 8N1 at the center of each bit, restarting on each start edge.
        # Include a start detector delayed by up to 1/16 of an RX bit.
        for ppm in (-20000,0,20000):
            for lag in (0,1):
                for byte in range(4):
                    edges=[((10*byte+i)*128+14)//15 for i in range(11)]
                    for bit in range(10):
                        center=edges[0]+(bit+0.5+lag/16)*(128/15)/(1+ppm/1e6)
                        self.assertLess(edges[bit],center)
                        self.assertLess(center,edges[bit+1])

    def test_evidence_and_sources(self):
        meta=json.loads(Path(__file__).with_name('results.json').read_bytes())
        self.assertEqual(meta['externalClockHz']*meta['periodFs'],10**15)
        self.assertFalse(meta['physicalBoardTested'] or meta['analogAdcTested'] or meta['ioTimingVerified'])
        for name,h in meta['sourcesSha256'].items():
            self.assertEqual(hashlib.sha256((packets.FPGA.parent/name).read_bytes()).hexdigest(),h,name)
        for mode,expected in [('live',packets.live_vectors()[1]),('sweep',packets.reference_sweep())]:
            result=meta['results'][mode]
            self.assertEqual(result['rtl'],result['net'])
            self.assertIn('overruns=0 mismatches=0',result['rtl'])
            for stage in ('rtl','net'):
                self.assertEqual(hashlib.sha256(expected).hexdigest(),
                                 meta['artifactsSha256'][mode+'/'+stage+'.bin'])
            self.assertEqual([r['seed'] for r in result['routes']],[1,2,3])
            for route in result['routes']:
                timing=route['timing']
                self.assertAlmostEqual(timing['constraint'],51.2,places=2)
                self.assertGreaterEqual(timing['achieved'],timing['constraint'])


if __name__=='__main__':
    unittest.main()
