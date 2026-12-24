import sys; sys.path.insert(0,'..')
from kilnborn_common import *
# Emberwake pass 3: four-legged fast striker. Long low body on tall splayed legs, two raked vent fins, spiked nose. About 3.0 m long, 2.1 m tall to the fins.
cer = yzslab('body',[[-1300,1230],[-1050,1380],[-700,1480],[0,1540],[600,1545],[1100,1490],[1320,1380],[1320,1200],[1150,1110],[400,1070],[-300,1070],[-800,1040]],0,640,'ceramic body, side profile')
cer += yzslab('shoulder',[[-1100,1380],[-150,1590],[-100,1100],[-1100,1100]],0,800,'broad shoulder plate')
cer += yzslab('rump',[[400,1560],[900,1540],[1350,1420],[1350,1150],[900,1090],[400,1100]],0,800,'rump plate')
cer += yzslab('crest',[[-900,1500],[300,1572],[900,1560],[300,1500]],0,360,'dorsal crest where the fins root')
iron = yzslab('belly',[[-700,1010],[1150,1070],[1150,860],[-700,860]],0,560,'belly mechanism')
bronze = yzslab('nose',[[-1200,1300],[-2100,1080],[-1200,1020]],0,260,'nose spike')
glow=[]
limb=[]
for s,sn in ((-1,'L'),(1,'R')):
    cer += yzslab(f'fin{sn}',[[-500,1560],[1000,1560],[1750,2350],[100,2200]],s*240,110,'raked vent fin')
    glow += yzslab(f'ribs{sn}',[[-300,1580],[750,1580],[1250,2050],[250,1970]],s*260-s*70,50,'glowing vent ribs')
    glow += yzslab(f'eye{sn}',[[-1000,1250],[-700,1290],[-700,1200]],s*150,70,'eye slit')
    for rn,yh,dirn in (('F',-500,1),('B',800,-1)):
        x=s*680
        iron += yzdisc(f'hip{sn}{rn}',yh,1330,300,s*560,150,'hip joint')
        limb += yzslab(f'th{sn}{rn}',[[yh-170,1440],[yh+170,1440],[yh+dirn*300+170,780],[yh+dirn*300-170,740]],x,230,'thigh plate')
        bronze += yzdisc(f'kn{sn}{rn}',yh+dirn*300,780,230,s*(abs(x)+130),90,'knee joint')
        iron += yzslab(f'sh{sn}{rn}',[[yh+dirn*300-100,830],[yh+dirn*300+100,830],[yh+dirn*(-30)+90,240],[yh+dirn*(-30)-50,240]],x+s*40,170,'shin')
        bronze += yzslab(f'hoof{sn}{rn}',[[yh+dirn*(-30)-80,280],[yh+dirn*(-30)+200,280],[yh+dirn*(-30)+300,0],[yh+dirn*(-30)-140,0]],x+s*40,230,'hoof')
open('body.part.txt','w').write(part('Emberwake body','Ceramic','#e3d3b4',cer,0.0025))
open('limb.part.txt','w').write(part('Emberwake thighs','Ceramic','#d6c4a0',limb,0.0025))
open('iron.part.txt','w').write(part('Emberwake limbs','Cast iron','#4c4944',iron,0.0072))
open('bronze.part.txt','w').write(part('Emberwake bronze','Bronze','#a88438',bronze,0.0085))
open('glow.part.txt','w').write(part('Emberwake vents','Glass','#f0a020',glow,0.0025))
