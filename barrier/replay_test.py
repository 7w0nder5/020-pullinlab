"""Recreate seven decision records and reject mutations of their claims."""
import json
import subprocess
from copy import deepcopy
from pathlib import Path
from unittest import TestCase,main
from replay import replay,unique

ROOT=Path(__file__).resolve().parent.parent

class TestReplay(TestCase):
    def test_decisions_and_changes(self):
        for key in ('edge','next','plain','tight','low','tension','long'):
            raw=subprocess.check_output(['node','tools/barrier.mjs','--case',key,'--record'],cwd=ROOT)
            item=json.loads(raw,object_pairs_hook=unique)
            self.assertIs(replay(item),key!='next')
            edits=[
                (('checks',0),False),(('weights',1),-1),(('limitMv',),99999),
                (('settings','mv'),3),(('settings','pct'),10),(('settings','ends'),1),
                (('settings','model'),'Stretch'),(('stressMpa',),'0'),(('youngGpa',),'100'),
                (('exact','margins',0),'42/1'),(('format',),'PullInLab/32'),
                (('proved',),int(item['proved']))
            ]
            for path,value in edits:
                with self.subTest(case=key,path=path):
                    bad=deepcopy(item)
                    current=bad
                    for part in path[:-1]:current=current[part]
                    current[path[-1]]=value
                    with self.assertRaises(ValueError):replay(bad)
    def test_duplicate_key(self):
        with self.assertRaises(ValueError):
            json.loads('{"proved":false,"proved":true}',object_pairs_hook=unique)

if __name__=='__main__':main()
