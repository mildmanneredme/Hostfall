import sys; sys.path.insert(0,'..')
from kilnborn_common import *
# Emberwake: four-legged fast striker, long low body on tall legs, two vent fins, spiked nose. About 3.0 m long, 2.1 m tall to the fins.
cer = yzslab('body',[[-1100,1250],[-700,1500],[400,1560],[1250,1400],[1250,1150],[400,1050],[-700,1000]],0,740,'ceramic body, side profile')
cer += yzslab('shoulder',[[-900,1450],[-150,1580],[-150,1100],[-900,1100]],0,860,'broad shoulder plate')
iron = yzslab('belly',[[-700,1010],[1150,1070],[1150,900],[-700,900]],0,600,'belly mechanism')
bronze = yzslab('nose',[[-1100,1300],[-1750,1130],[-1100,1050]],0,300,'nose spike')
glow=[]
for s,sn in ((-1,'L'),(1,'R')):
    cer += yzslab(f'fin{sn}',[[-400,1520],[700,1520],[1250,2100],[300,1950]],s*250,90,'vent fin')
    glow += yzslab(f'ribs{sn}',[[-200,1540],[600,1540],[950,1900],[350,1840]],s*250-s*60,40,'glowing vent ribs')
    for rn,yh,dirn in (('F',-500,1),('B',800,-1)):
        x=s*560
        iron += yzslab(f'th{sn}{rn}',[[yh-130,1400],[yh+130,1400],[yh+dirn*300+130,800],[yh+dirn*300-130,760]],x,200,f'thigh {sn}{rn}')
        iron += yzslab(f'sh{sn}{rn}',[[yh+dirn*300-130,820],[yh+dirn*300+110,820],[yh+dirn*(-30)+120,230],[yh+dirn*(-30)-40,230]],x,170,'shin')
        bronze += yzslab(f'hoof{sn}{rn}',[[yh+dirn*(-30)-60,260],[yh+dirn*(-30)+180,260],[yh+dirn*(-30)+250,0],[yh+dirn*(-30)-120,0]],x,200,'hoof')
open('body.part.txt','w').write(part('Emberwake body','Ceramic','#e3d3b4',cer,0.0025))
open('iron.part.txt','w').write(part('Emberwake limbs','Cast iron','#4c4944',iron,0.0072))
open('bronze.part.txt','w').write(part('Emberwake bronze','Bronze','#a88438',bronze,0.0085))
open('glow.part.txt','w').write(part('Emberwake vents','Glass','#f0a020',glow,0.0025))
