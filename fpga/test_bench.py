"""Read-only audit of the complete offline iCEBreaker replay evidence."""
import hashlib
import json
import re
import subprocess
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
HERE=ROOT/'fpga'
OUT=ROOT/'out'/'fpga'
ABSENT=0xffff

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()

class OfflineReplayAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.impl=json.loads((HERE/'implementation.json').read_bytes())
        cls.gen=json.loads((HERE/'generation.json').read_bytes())

    def test_generation_is_reproducible(self):
        result=subprocess.run(['node','fpga/generate.mjs','--check','fpga'],cwd=ROOT,
                              stdout=subprocess.PIPE,stderr=subprocess.STDOUT,check=False)
        self.assertEqual(result.returncode,0,result.stdout.decode('utf8','replace'))

    def test_scope_and_target(self):
        value=self.impl
        self.assertEqual(value['schema'],'pullinlab-fpga-implementation-v1')
        self.assertEqual(value['target'],{'board':'iCEBreaker v1.0e','device':'iCE40UP5K-SG48',
          'clockMHz':12,'pcf':'fpga/icebreaker.pcf','pins':{'CLK':35,'TX':9}})
        self.assertTrue(value['offlineOnly'])
        self.assertFalse(value['physicalBoardTested'])
        self.assertFalse(value['serialOrUsbAccessed'])
        self.assertEqual(value['uart'],{'baud':1000000,'format':'8N1','header':'PL20v001',
          'frameCount':5120,'recordBytes':16,'streamBytes':81928,'clockTicksPerBit':12})
        choices=re.search(r"choices=\(([^)]*)\)",(HERE/'bench.py').read_text(encoding='utf8')).group(1)
        self.assertEqual(re.findall(r"'([^']+)'",choices),
          ['generate','rtl','synth','gates','route','all','audit'])

    def test_source_and_artifact_hashes(self):
        for name,digest in self.impl['sourcesSha256'].items():
            self.assertEqual(sha(ROOT/name),digest,name)
        for name,digest in self.impl['artifactsSha256'].items():
            self.assertEqual(sha(ROOT/name),digest,name)

    def test_generated_stream_fields_and_order(self):
        self.assertEqual(self.gen['caseIds'],[9,171,173,23248])
        self.assertEqual(self.gen['rules'],[{'threshold':1504,'n':1},{'threshold':1504,'n':4},
          {'threshold':1536,'n':4},{'threshold':1696,'n':1}])
        self.assertEqual(self.gen['delays'],[0,8,16,24,32,48,64,96,128,256])
        raw=(HERE/'expected.bin').read_bytes()
        self.assertEqual(raw[:8],b'PL20v001')
        self.assertEqual(len(raw),81928)
        self.assertEqual(hashlib.sha256(raw).hexdigest(),self.gen['expectedSha256'])
        alarms=cuts=overflows=0
        lengths={row['id']:row['observationTicks'] for row in self.gen['cases']}
        for frame in range(5120):
            record=raw[8+16*frame:24+16*frame]
            case_slot=frame//1280
            phase=(frame//40)%32
            rule=(frame//10)%4
            delay_index=frame%10
            case_id=int.from_bytes(record[0:4],'big')
            delay=int.from_bytes(record[6:8],'big')
            first=int.from_bytes(record[8:10],'big')
            cut=int.from_bytes(record[10:12],'big')
            flags=record[13]
            self.assertEqual(case_id,self.gen['caseIds'][case_slot])
            self.assertEqual((record[4],record[5],delay),(phase,rule,self.gen['delays'][delay_index]))
            self.assertEqual(flags&0xf0,0)
            expected_samples=(lengths[case_id]+31-phase)//32
            self.assertEqual(record[15],expected_samples)
            if first==ABSENT:
                self.assertEqual(flags&0x5,0)
                self.assertEqual(record[14],0)
            else:
                self.assertEqual(flags&0x5,0x5)
                self.assertEqual(first%32,phase)
            if cut==ABSENT:self.assertEqual(flags&0x8,0)
            else:
                self.assertEqual(flags&0x8,0x8)
                self.assertNotEqual(first,ABSENT)
                self.assertEqual(cut-first,delay)
            alarms+=bool(flags&1);overflows+=bool(flags&2);cuts+=bool(flags&8)
        self.assertEqual({'alarms':alarms,'cuts':cuts,'overflows':overflows},self.gen['summary'])

    def test_simulation_routing_and_bitstreams(self):
        results=self.impl['results']
        for key in ('rtl','genericNetlist'):
            self.assertEqual(results[key]['frames'],5120)
            self.assertEqual(results[key]['bytes'],81928)
            self.assertEqual(results[key]['fieldErrors'],0)
            self.assertEqual(results[key]['mismatches'],0)
        routes=results['routes']
        self.assertEqual([row['seed'] for row in routes],[1,2,3])
        for row in routes:
            self.assertEqual(row['constraintMHz'],12)
            self.assertGreaterEqual(row['achievedMHz'],12)
            self.assertEqual(row['utilization']['ICESTORM_RAM'],{'available':30,'used':12})
            self.assertEqual(row['utilization']['SB_IO'],{'available':39,'used':2})
            self.assertEqual(row['bitstreamBytes'],104090)
        self.assertEqual(results['synthesis']['cells']['SB_RAM40_4K'],12)

    def test_no_absolute_paths_in_record(self):
        text=(HERE/'implementation.json').read_text(encoding='utf8')
        self.assertIsNone(re.search(r'[A-Za-z]:[\\/]|/home/|/Users/',text))

if __name__=='__main__':unittest.main()
