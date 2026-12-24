import json,sys
p,f=sys.argv[1],float(sys.argv[2])
d=json.load(open(p))
for part in d['parts']:
    if 'tris' in part: part['tris']=max(8,round(part['tris']*f))
json.dump(d,open(p,'w'),indent=1)
