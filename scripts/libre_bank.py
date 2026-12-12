"""Generate original multisamples. Requires NumPy only for rebuilding the shipped pack."""
from pathlib import Path
import math
import numpy as np
from pack import Pack, zone
from banks import encoded
from libre_programs import PROGRAMS, combinations, drum_kit
from libre_timbres import LOOP_ROOTS, fill, limit, taper, zones_of

RATE=31250
ROOT=Path(__file__).resolve().parents[1]


def piano(root, strength):
    f=440*2**((root-69)/12)
    seconds=max(1.05,min(4.6,3.8-(root-48)*.039))
    t=np.arange(round(seconds*RATE))/RATE
    rng=np.random.default_rng(root*101+round(strength*10))
    body=np.zeros_like(t)
    stiffness=.000045+.00000036*max(0,root-39)
    for h in range(1,min(46,int(RATE*.45/f))+1):
        freq=f*h*math.sqrt((1+stiffness*h*h)/(1+stiffness))
        if freq>=RATE*.47:break
        strike=np.sin(h*math.pi/7.6)
        level=(.25+.75*abs(strike))*np.exp(-h/(6+19*strength))/h**(1.09-.18*strength)
        decay=np.exp(-t*(.86+(root-24)*.014+h*.18)/(1+.18*strength))
        phase=rng.uniform(-.27,.27)
        tone=.70*np.sin(2*np.pi*freq*t+phase)+.30*np.sin(2*np.pi*freq*(1.00061+root*.000002)*t+phase)
        body+=tone*level*decay
    noise=rng.normal(size=len(t))
    hammer=(noise-np.roll(noise,1))*.026*strength*np.exp(-t/.008)
    out=(body+hammer)*(1-np.exp(-t/.0017))
    out+=.035*np.sin(2*np.pi*112*t)*np.exp(-t/.052)*(1-np.exp(-t/.002))
    out*=np.minimum(1,(seconds-t)/.075)
    return out/max(abs(out))*(.48+.38*strength)


def quantize(sound):
    return np.round(np.clip(sound,-1,1)*32767).astype('<i2').tobytes()


def program(name, osc=0, octave=0, attack=0, decay=55, sustain=80, release=28, second=None):
    raw=bytearray(143)
    raw[:10]=name.encode('ascii')[:10].ljust(10,b' ')
    raw[10]=int(second is not None)
    raw[12:16]=bytes([osc,octave%256,second or 0,0])
    raw[19:23]=bytes([96,46,15,0])
    raw[23:27]=bytes([96,35,0,0])
    raw[32]=2
    raw[34]=9
    # VERIFIED: LM-1 effect pattern bytes store effect n as n-1 and Thru as 0x21 (original owner's manual, table *11); 1 is effect 2, a hall.
    raw[38:47]=bytes([1,0x21,13,13,0,0,0,0,31])
    raw[47:55]=bytes([16,0,65,13,20,0,0,0])
    for offset in (0,40):
        b=63+offset
        raw[b+8:b+15]=bytes([89,60,0,5,0,0,12])
        raw[b+15:b+23]=bytes([0,72,30,30,48,0,30,0])
        raw[b+23:b+36]=bytes([88,60,0,66,0,0,attack,99,decay,sustain,60,sustain,release])
    return encoded(raw)


def main():
    bank=Pack('Libre Studio','MIT original procedural PCM')
    keys=list(range(24,109,6))
    zones=[]
    for i,root in enumerate(keys):
        lo=0 if i==0 else root-2
        hi=127 if i+1==len(keys) else root+3
        for strength,vl,vh in [(0.23,1,49),(.62,50,91),(1,92,127)]:
            s=bank.sample(quantize(piano(root,strength)),RATE)
            zones.append(zone(s,root,lo,hi,velLo=vl,velHi=vh))
    bank.sound(0,'Hammer piano',zones)
    waves=[(1,'Tine keys',[1,.16,.12,.02,.08,.04]),(5,'Tonewheel',[1,.51,.28,0,.22,0,0,.13]),
           (31,'Bowed ensemble',[.7,.42,.3,.2,.17,.14,.12,.1]),(16,'Finger bass',[1,.5,.28,.14,.05]),
           (28,'Air flute',[1,.08,.22,.02,.045]),(30,'Vowel choir',[.5,.19,.35,.8,.42,.08,.18,.11]),
           (91,'Saw',[1/h for h in range(1,32)]),(99,'Sine',[1])]
    for k,name,harmonics in waves:
        zs=[]
        for root,lo,hi in zones_of(LOOP_ROOTS):
            f=440*2**((root-69)/12);top=limit(hi-root,RATE)
            period=round(RATE/f*12)
            t=np.arange(period)*12*2*np.pi/period
            w=sum(a*taper(h*f,top)*np.sin(h*t) for h,a in enumerate(harmonics,1) if h*f<top)
            s=bank.sample(quantize(.78*w/max(abs(w))),RATE)
            zs.append(zone(s,root,lo,hi,tune=1200*math.log2(f/(12*RATE/period)),loopStart=0,loopEnd=period))
        bank.sound(k,name,zs)
    fill(bank,RATE,quantize)
    program_list=[program('Hammer 8ft'),program('House 16ft',octave=-1),program('Velvet EP',1,decay=82,sustain=15,release=36),
                  program('Reed Wheel',5,sustain=99),program('Long Bow',31,attack=43,release=62),
                  program('CopperBass',16,release=15),program('Air Column',28,second=54),program('Afterglow',30,attack=37,second=31),
                  program('Twin Saw',91,second=91),program('Sine Bell',99,decay=58,sustain=5)]
    import base64
    drum=bytearray(base64.b64decode(program('Studio Kit')))
    drum[10]=2; program_list.append(encoded(drum))
    program_list+=PROGRAMS+[drum_kit('Kit 31-60',1),drum_kit('Kit 61-89',2)]
    g=bytearray(861)
    for n in range(89):  # three kits of 30 drum sounds from C2 up
        o=21+n//30*210+n%30*7;g[o:o+3]=bytes([n+1,36+n%30,5])
    comb=bytearray(124);comb[:10]=b'Keys + Air';comb[10]=1;comb[11:36]=base64.b64decode(program_list[0])[38:63]
    for i in range(8):
        o=36+i*11
        comb[o:o+11]=bytes([0 if i==0 else 4,90 if i==0 else 38,0,0,5,127,0,127,1,15,0 if i<2 else 16])
    slot={base64.b64decode(p)[:10].decode().strip():i for i,p in enumerate(program_list)}
    if len(program_list)!=100 or len(slot)!=100:raise ValueError(f'{len(program_list)} programs, {len(slot)} names')
    bank.meta['banks']=[dict(id='studio',model='lm1',label='Libre Studio',programs=program_list,
                              combis=[encoded(comb)]+combinations(slot),globalData=encoded(g),sources=['procedural'])]
    bank.write(ROOT/'assets/libre.dmw')

if __name__=='__main__':main()
