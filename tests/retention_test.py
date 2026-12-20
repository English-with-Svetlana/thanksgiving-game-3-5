import datetime, unittest, sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'tools'))
import build_production as build
class Retention(unittest.TestCase):
 def test_required_conflict_and_expired_cleanup(self):
  now=datetime.datetime.now(datetime.timezone.utc)
  current={'id':'current','retired_at':None,'files':{'current':{},'shared':{}}}
  recent={'id':'recent','retired_at':(now-datetime.timedelta(days=29)).isoformat(),'files':{'old':{},'shared':{}}}
  expired={'id':'expired','retired_at':(now-datetime.timedelta(days=31)).isoformat(),'files':{'expired':{},'shared':{}}}
  cap=build.CAP;build.CAP=10
  try:
   data={'current':b'a'*100,'shared':b'b'*100,'old':b'c'*11}
   with self.assertRaisesRegex(RuntimeError,'Retention conflict'):build.retain([current,recent],data.copy(),now)
   self.assertEqual(len(data['old']),11)
   data['old']=b'c'*8;data['expired']=b'd'*5
   kept=build.retain([current,recent,expired],data,now)
   self.assertEqual(set(kept),{'current','shared','old'})
  finally:build.CAP=cap
if __name__=='__main__':unittest.main()
