import sys; sys.path.insert(0,'..')
from kilnborn_common import *
# Emberwake: four-legged fast striker, long low body, two vent fins, spiked nose. About 3.0 m long, 1.9 m tall to the fins.
cer = yzslab('body',[[-1100,1000],[-700,1260],[400,1300],[1250,1180],[1250,940],[400,860],[-700,820]],0,780,'ceramic body, side profile')
cer += yzslab('shoulder',[[-900,1250],[-200,1330],[-200,900],[-900,900]],0,900,'broad shoulder plate')
iron = yzslab('belly',[[-700,800],[1150,860],[1150,700],[-700,700]],0,620,'belly mechanism')
bronze = yzslab('nose',[[-1100,1040],[-1700,860],[-1100,800]],0,300,'nose spike')
glow=[]
for s,sn in ((-1,'L'),(1,'R')):
    cer += yzslab(f'fin{sn}',[[-500,1280],[600,1280],[1100,1950],[200,1800]],s*260,90,'vent fin')
    glow += yzslab(f'ribs{sn}',[[-300,1300],[500,1300],[850,1700],[250,1640]],s*260+(-s)*60,40,'glowing vent ribs')
    for rn,yh in (('F',-600),('B',750)):
        x=s*560
        iron += xzslab(f'th{sn}{rn}',[[x-110,1050],[x+110,1050],[x+60,620],[x-80,620]],yh-120,240,'thigh') if False else []
        iron += yzslab(f'th{sn}{rn}',[[yh-140,1080],[yh+140,1080],[yh-80,640],[yh-330,600]],x,200,f'thigh {sn}{rn}')
        iron += yzslab(f'sh{sn}{rn}',[[yh-330,640],[yh-100,640],[yh+120,230],[yh-30,230]],x,180,'shin')
        bronze += yzslab(f'hoof{sn}{rn}',[[yh-40,260],[yh+200,260],[yh+260,0],[yh-120,0]],x,200,'hoof')
open('body.part.txt','w').write(part('Emberwake body','Ceramic','#e3d3b4',cer,0.0025))
open('iron.part.txt','w').write(part('Emberwake limbs','Cast iron','#4c4944',iron,0.0072))
open('bronze.part.txt','w').write(part('Emberwake bronze','Bronze','#a88438',bronze,0.0085))
open('glow.part.txt','w').write(part('Emberwake vents','Glass','#f0a020',glow,0.0025))
