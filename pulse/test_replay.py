"""Exercise independently generated JSON, modified records and edge cases."""
import json
import subprocess
import unittest
from copy import deepcopy
from fractions import Fraction as F
from mechanical import exp_lower, half_energy, ROOT
from replay import verify, unique


def run(*args):
    raw=subprocess.check_output(['node','tools/pulse.mjs','--record',*args],cwd=ROOT)
    return json.loads(raw,object_pairs_hook=unique)


class PulseTest(unittest.TestCase):
    def test_examples(self):
        for case in ('edge','delay','stress','long'):
            self.assertTrue(verify(run('--case',case)))
        for case in ('next','noShunt','thin'):
            self.assertFalse(verify(run('--case',case)))

    def test_mutations(self):
        base=run()
        for field,value in [('format','PullInLab-pulse/2'),('last',1023),('limiting',[2]),
                            ('proved',1),('limit',14762),('test',True)]:
            with self.assertRaises(ValueError):
                verify({**base,field:value})
        for field,value in [('width',1025),('width',True),('pct',66),('mv',14762),
                            ('shuntPct',24),('model','stress'),('lengthUm',250)]:
            with self.assertRaises(ValueError):
                verify({**base,'settings':{**base['settings'],field:value}})
        copy=deepcopy(base)
        copy['brackets'][0][3]-=1
        with self.assertRaises(ValueError):
            verify(copy)
        copy=deepcopy(base)
        copy['factor'][1]='1'
        with self.assertRaises(ValueError):
            verify(copy)
        with self.assertRaises(ValueError):
            json.loads('{"width": 0,"width": 1}',object_pairs_hook=unique)

    def test_limits(self):
        x=run('--width','0','--mv','24000')
        self.assertIsNone(x['limit'])
        self.assertTrue(verify(x))
        x=run('--mv','0')
        self.assertIsNone(x['last'])
        self.assertTrue(verify(x))
        x=run('--mv','6284')
        self.assertEqual(x['last'],8192)
        self.assertTrue(verify(x))

    def test_numerical_domain(self):
        self.assertEqual(exp_lower(-1),exp_lower(F(-1)))
        self.assertLess(exp_lower(-1),F(368,1000))
        with self.assertRaises(ValueError):
            exp_lower(-(1<<56))
        with self.assertRaises(ValueError):
            half_energy(0)


if __name__=='__main__':
    unittest.main()
