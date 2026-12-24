import sys; sys.path.insert(0,'..')
from kilnborn_common import *
# Emberwake pass 3: four-legged fast striker. Long low body on tall splayed legs, two raked vent fins, spiked nose. About 3.0 m long, 2.1 m tall to the fins.
cer = yzslab('body',[[-1100,1250],[-700,1500],[400,1560],[1250,1400],[1250,1130],[400,1050],[-700,1000]],0,700,'ceramic body, side profile')
cer += yzslab('shoulder',[[-1000,1400],[-150,1600],[-100,1080],[-1000,1080]],0,900,'broad shoulder plate')
cer += yzslab('rump',[[500,1560],[1300,1430],[1300,1130],[500,1100]],0,840,'rump plate')
cer += yzslab('crest',[[-900,1500],[300,1572],[900,1560],[300,1500]],0,360,'dorsal crest where the fins root')
iron = yzslab('belly',[[-700,1010],[1150,1070],[1150,860],[-700,860]],0,560,'belly mechanism')
bronze = yzslab('nose',[[-1000,1330],[-1800,1100],[-1000,1010]],0,300,'nose spike')
glow=[]
limb=[]
for s,sn in ((-1,'L'),(1,'R')):
    cer += yzslab(f'fin{sn}',[[-500,1560],[900,1560],[1550,2250],[150,2100]],s*260,100,'raked vent fin')
    glow += yzslab(f'ribs{sn}',[[-300,1580],[750,1580],[1250,2050],[250,1970]],s*260-s*70,50,'glowing vent ribs')
    glow += yzslab(f'eye{sn}',[[-1000,1250],[-700,1290],[-700,1200]],s*150,70,'eye slit')
    for rn,yh,dirn in (('F',-500,1),('B',800,-1)):
        x=s*600
        iron += yzdisc(f'hip{sn}{rn}',yh,1330,300,s*500,150,'hip joint')
        limb += yzslab(f'th{sn}{rn}',[[yh-170,1440],[yh+170,1440],[yh+dirn*300+170,780],[yh+dirn*300-170,740]],x,230,'thigh plate')
        bronze += yzdisc(f'kn{sn}{rn}',yh+dirn*300,780,230,s*(abs(x)+130),90,'knee joint')
        iron += yzslab(f'sh{sn}{rn}',[[yh+dirn*300-100,830],[yh+dirn*300+100,830],[yh+dirn*(-30)+90,240],[yh+dirn*(-30)-50,240]],x+s*40,170,'shin')
        bronze += yzslab(f'hoof{sn}{rn}',[[yh+dirn*(-30)-80,280],[yh+dirn*(-30)+200,280],[yh+dirn*(-30)+300,0],[yh+dirn*(-30)-140,0]],x+s*40,230,'hoof')
open('body.part.txt','w').write(part('Emberwake body','Ceramic','#e3d3b4',cer,0.0025))
open('limb.part.txt','w').write(part('Emberwake thighs','Ceramic','#d6c4a0',limb,0.0025))
open('iron.part.txt','w').write(part('Emberwake limbs','Cast iron','#4c4944',iron,0.0072))
open('bronze.part.txt','w').write(part('Emberwake bronze','Bronze','#a88438',bronze,0.0085))
open('glow.part.txt','w').write(part('Emberwake vents','Glass','#f0a020',glow,0.0025))
